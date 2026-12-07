import fs from 'fs';
import path from 'path';
import initSqlJs from 'sql.js';

let db = null;
let dbFilePath = '';

export async function initDatabase(customPath = './data/toantuduy.sqlite') {
  const SQL = await initSqlJs();
  dbFilePath = path.resolve(process.cwd(), customPath);
  fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });

  if (fs.existsSync(dbFilePath)) {
    const fileBuffer = fs.readFileSync(dbFilePath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS Topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      description TEXT,
      grade INTEGER DEFAULT 3
    );

    CREATE TABLE IF NOT EXISTS DifficultyLevels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      label TEXT NOT NULL,
      sort_order INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS QuestionBank (
      id TEXT PRIMARY KEY,
      topic_id INTEGER,
      topic_name TEXT NOT NULL,
      grade INTEGER DEFAULT 3,
      knowledge_point TEXT,
      difficulty_code TEXT NOT NULL,
      question_type TEXT DEFAULT 'multiple_choice',
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_answer TEXT NOT NULL,
      explanation TEXT,
      illustration_desc TEXT,
      skill_tested TEXT,
      source_provider TEXT DEFAULT 'manual',
      approved INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (topic_id) REFERENCES Topics(id)
    );

    CREATE TABLE IF NOT EXISTS AIQuestionGenerationHistory (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      model_name TEXT,
      topic_name TEXT NOT NULL,
      difficulty_code TEXT NOT NULL,
      question_type TEXT,
      requested_count INTEGER NOT NULL,
      generated_count INTEGER NOT NULL,
      prompt_summary TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS StudentPracticeHistory (
      id TEXT PRIMARY KEY,
      topic_name TEXT NOT NULL,
      difficulty_code TEXT,
      total_questions INTEGER NOT NULL,
      correct_count INTEGER NOT NULL,
      duration_seconds INTEGER DEFAULT 0,
      details_json TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const questionCols = queryAll('PRAGMA table_info(QuestionBank)');
  if (!questionCols.some((c) => c.name === 'grade')) {
    db.run('ALTER TABLE QuestionBank ADD COLUMN grade INTEGER DEFAULT 3');
  }

  seedInitialData();
  saveDatabase();
  return db;
}

export function saveDatabase() {
  if (!db || !dbFilePath) return;
  const data = db.export();
  fs.writeFileSync(dbFilePath, Buffer.from(data));
}

export function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

export function runSql(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.run(params);
  stmt.free();
  saveDatabase();
}

function seedInitialData() {
  const levels = [
    ['easy', 'Cơ bản (Dễ)', 1],
    ['medium', 'Vận dụng (Vừa)', 2],
    ['hard', 'Tư duy nâng cao (Thử thách)', 3]
  ];
  for (const [code, label, order] of levels) {
    runSql(
      'INSERT OR IGNORE INTO DifficultyLevels (code, label, sort_order) VALUES (?, ?, ?)',
      [code, label, order]
    );
  }

  const topics = [
    ['Số và phép tính', 'Cộng, trừ trong phạm vi 100.000; bảng nhân, chia; tính giá trị biểu thức'],
    ['Tính nhanh & Quy luật', 'Tính thuận tiện, tìm số còn thiếu trong dãy số có quy luật'],
    ['Toán có lời văn', 'Giải toán bằng hai bước tính, bài toán gấp lên/giảm đi một số lần'],
    ['Hình học & Đo lường', 'Chu vi, diện tích hình chữ nhật, hình vuông; đơn vị đo độ dài, khối lượng, thời gian'],
    ['Tư duy logic', 'Suy luận sắp xếp, đếm hình, bài toán trồng cây và bài toán tuổi']
  ];
  for (const [name, desc] of topics) {
    runSql(
      'INSERT OR IGNORE INTO Topics (name, description, grade) VALUES (?, ?, 3)',
      [name, desc]
    );
  }

  const existing = queryAll('SELECT COUNT(*) as count FROM QuestionBank');
  if ((existing[0]?.count || 0) === 0) {
    const samples = [
      {
        id: 'q-seed-1',
        topic_name: 'Tính nhanh & Quy luật',
        knowledge_point: 'Tính chất phân phối của phép nhân đối với phép cộng',
        difficulty_code: 'easy',
        question: 'Tính nhanh giá trị của biểu thức: 25 × 4 + 25 × 6',
        options: ['200', '250', '300', '150'],
        correct_answer: '250',
        explanation:
          'Bước 1: Thấy cả hai tích đều có số 25.\nBước 2: Đặt 25 ra ngoài: 25 × (4 + 6) = 25 × 10.\nBước 3: 25 × 10 = 250.',
        illustration_desc:
          '4 nhóm 25 ngôi sao màu xanh cộng thêm 6 nhóm 25 ngôi sao màu vàng tạo thành 10 nhóm 25 ngôi sao.',
        skill_tested: 'Tính nhẩm thuận tiện'
      },
      {
        id: 'q-seed-2',
        topic_name: 'Toán có lời văn',
        knowledge_point: 'Giải bài toán bằng hai bước tính',
        difficulty_code: 'medium',
        question:
          'Có 5 hộp bút, mỗi hộp có 8 chiếc bút chì. Cô giáo đã phát thưởng hết 13 chiếc. Hỏi còn lại bao nhiêu chiếc bút chì?',
        options: ['27 chiếc', '40 chiếc', '37 chiếc', '23 chiếc'],
        correct_answer: '27 chiếc',
        explanation:
          'Bước 1: Tìm tổng số bút chì ban đầu: 8 × 5 = 40 (chiếc).\nBước 2: Tìm số bút chì còn lại: 40 − 13 = 27 (chiếc).',
        illustration_desc:
          '5 hộp bút, mỗi hộp vẽ 8 cây bút chì, gạch chéo 13 cây đã phát.',
        skill_tested: 'Phân tích bài toán có lời văn 2 bước'
      },
      {
        id: 'q-seed-3',
        topic_name: 'Hình học & Đo lường',
        knowledge_point: 'Chu vi hình vuông',
        difficulty_code: 'easy',
        question:
          'Một tấm thiệp hình vuông có độ dài mỗi cạnh là 6 cm. Chu vi của tấm thiệp đó là bao nhiêu?',
        options: ['12 cm', '24 cm', '36 cm', '18 cm'],
        correct_answer: '24 cm',
        explanation:
          'Bước 1: Nhớ lại quy tắc: Muốn tính chu vi hình vuông ta lấy độ dài một cạnh nhân với 4.\nBước 2: Phép tính: 6 × 4 = 24 (cm).',
        illustration_desc: 'Hình vuông màu cam có ghi số 6 cm ở cả 4 cạnh.',
        skill_tested: 'Vận dụng công thức chu vi hình vuông'
      }
    ];

    for (const q of samples) {
      runSql(
        `INSERT INTO QuestionBank
        (id, topic_name, knowledge_point, difficulty_code, question_type, question, options_json, correct_answer, explanation, illustration_desc, skill_tested, source_provider)
        VALUES (?, ?, ?, ?, 'multiple_choice', ?, ?, ?, ?, ?, ?, 'seed')`,
        [
          q.id,
          q.topic_name,
          q.knowledge_point,
          q.difficulty_code,
          q.question,
          JSON.stringify(q.options),
          q.correct_answer,
          q.explanation,
          q.illustration_desc,
          q.skill_tested
        ]
      );
    }
  }
}