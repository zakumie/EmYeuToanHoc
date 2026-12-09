import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import { initDatabase, queryAll, runSql } from './db.js';
import { generateWithAI } from './aiService.js';
import { loginHandler, meHandler, requireAdmin, isAdminRequest } from './auth.js';
import path from 'path';
import { fileURLToPath } from 'url';

const app = express();
const PORT = process.env.PORT || 4000;
const clampGrade = (g) => Math.min(Math.max(parseInt(g, 10) || 3, 1), 12);
const positiveNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(cors());
app.use(express.json({ limit: '2mb' }));

await initDatabase(process.env.DB_PATH || './data/toantuduy.sqlite');

// app.get('/', (req, res) => {
//   res.json({ name: 'Toán Tư Duy API', health: '/api/health', frontend: 'http://localhost:5173' });
// });

app.get('/api', (req, res) => {
  res.json({
    name: 'Toán Tư Duy API'
  });
});

app.post('/api/auth/login', loginHandler);
app.get('/api/auth/me', meHandler);

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    providers: {
      gemini: Boolean(process.env.GEMINI_API_KEY)
    }
  });
});

app.get('/api/meta', (req, res) => {
  const topics = queryAll('SELECT * FROM Topics ORDER BY id ASC');
  const levels = queryAll('SELECT * FROM DifficultyLevels ORDER BY sort_order ASC');
  const practice = {
    question_count: Math.floor(positiveNumber(process.env.PRACTICE_QUESTION_COUNT, 10)),
    duration_minutes: positiveNumber(process.env.PRACTICE_DURATION_MINUTES, 15)
  };
  res.json({ topics, levels, practice });
});

app.get('/api/questions', (req, res) => {
  const rows = queryAll('SELECT * FROM QuestionBank ORDER BY created_at DESC');
  const questions = rows.map((r) => ({
    ...r,
    options: JSON.parse(r.options_json || '[]')
  }));
  res.json({ questions });
});

app.post('/api/questions/batch', requireAdmin, (req, res) => {
  const { questions = [], source_provider = 'manual' } = req.body || {};
  let inserted = 0;

  for (const q of questions) {
    if (!q?.question || !q?.correct_answer) continue;
    const id = q.id || crypto.randomUUID();
    const options = Array.isArray(q.options) && q.options.length === 4 ? q.options : [];
    runSql(
      `INSERT INTO QuestionBank
      (id, topic_name, grade, knowledge_point, difficulty_code, question_type, question, options_json, correct_answer, explanation, illustration_desc, skill_tested, source_provider)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        q.topic_name || 'Số và phép tính',
        clampGrade(q.grade),
        q.knowledge_point || '',
        q.difficulty_code || 'easy',
        options.length === 4 ? 'multiple_choice' : 'text',
        String(q.question).trim(),
        JSON.stringify(options),
        String(q.correct_answer).trim(),
        q.explanation || '',
        q.illustration_desc || '',
        q.skill_tested || '',
        source_provider
      ]
    );
    inserted++;
  }

  return res.json({ ok: true, inserted });
});

app.put('/api/questions/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const q = req.body || {};
  runSql(
    `UPDATE QuestionBank
     SET topic_name=?, grade=?, knowledge_point=?, difficulty_code=?, question=?, options_json=?, correct_answer=?, explanation=?, illustration_desc=?, skill_tested=?
     WHERE id=?`,
    [
      q.topic_name,
      clampGrade(q.grade),
      q.knowledge_point || '',
      q.difficulty_code || 'easy',
      q.question,
      JSON.stringify(q.options || []),
      q.correct_answer,
      q.explanation || '',
      q.illustration_desc || '',
      q.skill_tested || '',
      id
    ]
  );
  return res.json({ ok: true });
});

app.delete('/api/questions/:id', requireAdmin, (req, res) => {
  runSql('DELETE FROM QuestionBank WHERE id = ?', [req.params.id]);
  return res.json({ ok: true });
});

app.post('/api/generate', requireAdmin, async (req, res) => {
  try {
    const provider = 'gemini';
    const {
      topic = 'Số và phép tính',
      grade = 3,
      difficulty_code = 'easy',
      count = 3,
      question_type = 'Trắc nghiệm 4 lựa chọn'
    } = req.body || {};

    const levels = queryAll('SELECT * FROM DifficultyLevels WHERE code = ?', [difficulty_code]);
    const difficultyLabel = levels[0]?.label || 'Cơ bản (Dễ)';
    const safeCount = Math.min(Math.max(Number(count) || 3, 1), 10);

    const safeGrade = clampGrade(grade);

    const result = await generateWithAI({
      topic,
      grade: safeGrade,
      difficultyLabel,
      count: safeCount,
      questionType: question_type
    });

    if (!result.questions.length) {
      return res.status(422).json({
        ok: false,
        error: 'AI chưa tạo được câu hỏi hợp lệ đủ 4 phương án. Vui lòng thử lại.'
      });
    }

    const historyId = crypto.randomUUID();
    runSql(
      `INSERT INTO AIQuestionGenerationHistory
      (id, provider, model_name, topic_name, difficulty_code, question_type, requested_count, generated_count, prompt_summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        historyId,
        provider,
        result.model,
        topic,
        difficulty_code,
        question_type,
        safeCount,
        result.questions.length,
        `Lớp ${safeGrade} - ${topic} - ${difficultyLabel}`
      ]
    );

    const enriched = result.questions.map((item) => ({
      ...item,
      id: crypto.randomUUID(),
      difficulty_code,
      grade: safeGrade,
      source_provider: provider
    }));

    return res.json({ ok: true, questions: enriched });
  } catch (err) {
    console.error('POST /api/generate error:', err);
    return res.status(400).json({
      ok: false,
      error: err?.message || 'Lỗi tạo câu hỏi từ AI.'
    });
  }
});

app.get('/api/history', (req, res) => {
  const practiceHistory = queryAll(
    'SELECT * FROM StudentPracticeHistory ORDER BY created_at DESC LIMIT 50'
  );
  const aiHistory = isAdminRequest(req)
    ? queryAll('SELECT * FROM AIQuestionGenerationHistory ORDER BY created_at DESC LIMIT 30')
    : [];
  return res.json({ practiceHistory, aiHistory });
});

app.post('/api/history', (req, res) => {
  const {
    topic_name = 'Tổng hợp',
    difficulty_code = 'all',
    total_questions,
    correct_count,
    duration_seconds = 0,
    details = []
  } = req.body || {};
  const id = crypto.randomUUID();
  runSql(
    `INSERT INTO StudentPracticeHistory (id, topic_name, difficulty_code, total_questions, correct_count, duration_seconds, details_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      topic_name,
      difficulty_code,
      total_questions,
      correct_count,
      Number(duration_seconds) || 0,
      JSON.stringify(details)
    ]
  );
  return res.json({ ok: true, id });
});

app.use((err, req, res, next) => {
  console.error('Unhandled Express error:', err);
  return res.status(500).json({ ok: false, error: 'Lỗi nội bộ máy chủ.' });
});

app.use(express.static(path.join(process.cwd(), 'dist')));

app.get('*', (req, res) => {
  res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Backend Toán Tư Duy chạy tại http://localhost:${PORT}`);
});