function buildPrompt({ topic, grade = 3, difficultyLabel, count, questionType }) {
  const level = grade <= 5 ? 'tiểu học' : grade <= 9 ? 'THCS' : 'THPT';
  const ageMin = grade + 5;
  const ageMax = grade + 6;
  return `Bạn là giáo viên Toán ${level} giỏi tại Việt Nam. Hãy tạo chính xác ${count} câu hỏi Toán tư duy lớp ${grade} theo chương trình GDPT 2018.
- Lớp: ${grade}
- Chủ đề: ${topic}
- Mức độ khó: ${difficultyLabel}
- Dạng bài: ${questionType || 'Trắc nghiệm 4 lựa chọn'}

YÊU CẦU BẮT BUỘC:
1. Nội dung và kiến thức phù hợp đúng chương trình lớp ${grade}; ngôn ngữ trong sáng, gần gũi, dễ hiểu với học sinh ${ageMin}–${ageMax} tuổi (lớp ${grade}).
2. Mỗi câu hỏi có ĐÚNG 4 phương án trắc nghiệm khác nhau, trong đó chỉ có 1 đáp án chính xác khớp tuyệt đối với một phần tử trong mảng options.
3. Lời giải chia rõ từng bước (Bước 1, Bước 2...) để trẻ tự đọc hiểu.
4. Có mô tả hình minh họa trực quan giúp trẻ dễ hình dung đề bài.

Trả về DUY NHẤT một JSON object hợp lệ theo cấu trúc sau (không bọc markdown):
{
  "questions": [
    {
      "topic": "${topic}",
      "knowledge_point": "Kiến thức trọng tâm cần kiểm tra",
      "difficulty": "${difficultyLabel}",
      "skill_tested": "Kỹ năng tư duy được rèn luyện",
      "question": "Nội dung câu hỏi rõ ràng",
      "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
      "correct_answer": "Phương án đúng (phải trùng khớp 100% với 1 trong 4 phương án ở options)",
      "explanation": "Bước 1: ...\\nBước 2: ...",
      "illustration_desc": "Mô tả hình minh họa sinh động cho học sinh lớp ${grade}"
    }
  ]
}`;
}

function safeJsonParse(raw, fallbackObj) {
  if (!raw || typeof raw !== 'string') return fallbackObj;
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return fallbackObj;

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error(
      'AI trả về định dạng không phải JSON hoàn chỉnh. Hãy thử giảm số lượng câu hỏi.'
    );
  }
}

export async function generateWithAI({
  topic,
  grade = 3,
  difficultyLabel,
  count = 3,
  questionType
}) {
  const prompt = buildPrompt({ topic, grade, difficultyLabel, count, questionType });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong server/.env');
  }
  const model = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.7
        }
      })
    }
  );

  const rawBody = await res.text();
  const data = safeJsonParse(rawBody, {});

  if (!res.ok) {
    throw new Error(data.error?.message || `Lỗi kết nối Google Gemini API (HTTP ${res.status})`);
  }

  const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!candidateText) {
    throw new Error('Google Gemini trả về nội dung rỗng.');
  }

  const parsed = safeJsonParse(candidateText, { questions: [] });
  return { model, questions: normalizeQuestions(parsed.questions, topic) };
}

function normalizeQuestions(list = [], fallbackTopic) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (q) =>
        q?.question &&
        Array.isArray(q?.options) &&
        q.options.length === 4 &&
        q?.correct_answer
    )
    .map((q) => ({
      topic_name: q.topic || fallbackTopic,
      knowledge_point: q.knowledge_point || '',
      skill_tested: q.skill_tested || '',
      question: String(q.question).trim(),
      options: q.options.map((o) => String(o).trim()),
      correct_answer: String(q.correct_answer).trim(),
      explanation: String(q.explanation || '').trim(),
      illustration_desc: String(q.illustration_desc || '').trim()
    }));
}