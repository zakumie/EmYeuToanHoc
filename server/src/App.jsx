import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CloudUpload,
  Home,
  Lightbulb,
  LogIn,
  LogOut,
  Pencil,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Trophy,
  X
} from 'lucide-react';
import mammoth from 'mammoth';
import { apiUrl } from './api.js';

const LOCAL_FALLBACK_KEY = 'toan-tu-duy-lop-3-fallback-v2';
const ADMIN_TOKEN_KEY = 'toan-tu-duy-lop-3-admin-token';
const getAdminToken = () => localStorage.getItem(ADMIN_TOKEN_KEY) || '';
const uid = () => crypto.randomUUID?.() || String(Date.now() + Math.random());
const norm = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,]/g, '');

const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const DEFAULT_PRACTICE_CONFIG = { question_count: 10, duration_minutes: 15 };
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
const questionGrade = (q) => Number(q?.grade) || 3;

const emptyDraft = (topic = 'Số và phép tính') => ({
  topic_name: topic,
  grade: 3,
  knowledge_point: '',
  difficulty_code: 'easy',
  skill_tested: '',
  question: '',
  options: ['', '', '', ''],
  correct_answer: '',
  explanation: '',
  illustration_desc: ''
});

const formatTime = (totalSeconds) => {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function pickMixedQuestions(pool, count, bucketKey) {
  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const buckets = new Map();
  for (const q of pool) {
    const key = bucketKey(q);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(q);
  }
  const queues = shuffle([...buckets.values()].map(shuffle));
  const picked = [];
  while (picked.length < count && queues.some((b) => b.length)) {
    for (const b of queues) {
      if (picked.length >= count) break;
      if (b.length) picked.push(b.shift());
    }
  }
  return shuffle(picked);
}

const DEFAULT_TOPICS = [
  'Số và phép tính',
  'Tính nhanh & Quy luật',
  'Toán có lời văn',
  'Hình học & Đo lường',
  'Tư duy logic'
];

const INITIAL_FALLBACK_QUESTIONS = [
  {
    id: 'q-fb-1',
    topic_name: 'Tính nhanh & Quy luật',
    grade: 3,
    knowledge_point: 'Tính thuận tiện',
    difficulty_code: 'easy',
    skill_tested: 'Tính nhẩm nhanh',
    question: 'Tính nhanh giá trị biểu thức: 25 × 4 + 25 × 6',
    options: ['200', '250', '300', '150'],
    correct_answer: '250',
    explanation: 'Bước 1: Đặt 25 làm thừa số chung: 25 × (4 + 6).\nBước 2: Tính 25 × 10 = 250.',
    illustration_desc: '4 nhóm 25 ngôi sao xanh và 6 nhóm 25 ngôi sao vàng gộp thành 10 nhóm.',
    source_provider: 'local'
  },
  {
    id: 'q-fb-2',
    topic_name: 'Toán có lời văn',
    grade: 3,
    knowledge_point: 'Giải toán hai bước',
    difficulty_code: 'medium',
    skill_tested: 'Phân tích đề bài',
    question:
      'Có 5 hộp bút, mỗi hộp 8 chiếc. Đã dùng hết 13 chiếc. Hỏi còn lại bao nhiêu chiếc bút?',
    options: ['27 chiếc', '40 chiếc', '37 chiếc', '23 chiếc'],
    correct_answer: '27 chiếc',
    explanation: 'Bước 1: Tổng số bút ban đầu là 8 × 5 = 40 (chiếc).\nBước 2: Còn lại 40 − 13 = 27 (chiếc).',
    illustration_desc: '5 hộp bút, mỗi hộp có 8 cây bút chì, gạch đi 13 cây đã dùng.',
    source_provider: 'local'
  }
];

function readLocalFallback() {
  try {
    const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        questions: Array.isArray(parsed.questions) ? parsed.questions : INITIAL_FALLBACK_QUESTIONS,
        practiceHistory: Array.isArray(parsed.practiceHistory) ? parsed.practiceHistory : [],
        aiHistory: Array.isArray(parsed.aiHistory) ? parsed.aiHistory : []
      };
    }
  } catch {}
  return {
    questions: INITIAL_FALLBACK_QUESTIONS,
    practiceHistory: [],
    aiHistory: []
  };
}

function writeLocalFallback(payload) {
  try {
    localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(payload));
  } catch {}
}

export default function App() {
  const [questions, setQuestions] = useState([]);
  const [practiceHistory, setPracticeHistory] = useState([]);
  const [aiHistory, setAiHistory] = useState([]);
  const [backendOnline, setBackendOnline] = useState(true);

  const [topicsList, setTopicsList] = useState(DEFAULT_TOPICS);
  const [levelsList, setLevelsList] = useState([
    { code: 'easy', label: 'Cơ bản (Dễ)' },
    { code: 'medium', label: 'Vận dụng (Vừa)' },
    { code: 'hard', label: 'Tư duy nâng cao (Thử thách)' }
  ]);
  const [providersStatus, setProvidersStatus] = useState({ openai: false, gemini: false });
  const [practiceConfig, setPracticeConfig] = useState(DEFAULT_PRACTICE_CONFIG);
  const practiceQuestionCount = practiceConfig.question_count;
  // Thời gian tỉ lệ theo số câu thực tế (ngân hàng câu hỏi có thể ít hơn cấu hình)
  const secondsForQuestions = (n) =>
    Math.round((practiceConfig.duration_minutes * 60 * n) / practiceConfig.question_count);

  const [page, setPage] = useState('home');
  const [filter, setFilter] = useState('Tất cả');
  const [fontScale, setFontScale] = useState(1);

  const [draft, setDraft] = useState(emptyDraft());
  const [editingId, setEditingId] = useState(null);

  const [aiForm, setAiForm] = useState({
    provider: 'gemini',
    grade: 3,
    topic: 'Số và phép tính',
    difficulty_code: 'easy',
    count: 3,
    question_type: 'Trắc nghiệm 4 lựa chọn'
  });
  const [generatingAI, setGeneratingAI] = useState(false);

  const [reviewItems, setReviewItems] = useState([]);
  const [reviewSource, setReviewSource] = useState('gemini');
  const [showReviewModal, setShowReviewModal] = useState(false);

  const [session, setSession] = useState([]);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState({});
  const [checked, setChecked] = useState({});
  const [practiceGrade, setPracticeGrade] = useState(3);
  const [practiceTopic, setPracticeTopic] = useState('Tất cả');
  const [timeLeft, setTimeLeft] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const [usedSeconds, setUsedSeconds] = useState(0);
  const endTimeRef = useRef(0);
  const startedAtRef = useRef(0);
  const finishedRef = useRef(false);
  const finishRef = useRef(null);
  const [toast, setToast] = useState('');

  const [isAdmin, setIsAdmin] = useState(Boolean(getAdminToken()));
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const fileRef = useRef(null);

  function logoutAdmin() {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setIsAdmin(false);
    setAiHistory([]);
  }

  async function authFetch(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${getAdminToken()}` }
    });
    if (res.status === 401) {
      logoutAdmin();
      setToast('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
    return res;
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Đăng nhập thất bại.');
      }
      localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
      setIsAdmin(true);
      setLoginForm({ username: '', password: '' });
      await refreshAll();
    } catch (err) {
      setLoginError(
        err instanceof TypeError ? 'Không kết nối được máy chủ. Hãy bật backend.' : err.message
      );
    } finally {
      setLoggingIn(false);
    }
  }

  useEffect(() => {
    document.documentElement.style.setProperty('--font-scale', String(fontScale));
  }, [fontScale]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  async function refreshAll() {
    try {
      const [hRes, mRes, qRes, histRes] = await Promise.all([
        fetch(apiUrl('/api/health')),
        fetch(apiUrl('/api/meta')),
        fetch(apiUrl('/api/questions')),
        fetch(apiUrl('/api/history'), {
          headers: getAdminToken() ? { Authorization: `Bearer ${getAdminToken()}` } : {}
        })
      ]);

      if (!hRes.ok || !qRes.ok) {
        throw new Error('Backend chưa phản hồi đúng.');
      }

      setBackendOnline(true);
      const hData = await hRes.json();
      if (hData.providers) setProvidersStatus(hData.providers);

      if (mRes.ok) {
        const mData = await mRes.json();
        if (mData.topics?.length) setTopicsList(mData.topics.map((t) => t.name));
        if (mData.levels?.length) setLevelsList(mData.levels);
        if (mData.practice?.question_count > 0 && mData.practice?.duration_minutes > 0) {
          setPracticeConfig(mData.practice);
        }
      }

      const qData = await qRes.json();
      const loadedQ = qData.questions || [];
      setQuestions(loadedQ);

      let loadedPractice = [];
      let loadedAi = [];
      if (histRes.ok) {
        const histData = await histRes.json();
        loadedPractice = histData.practiceHistory || [];
        loadedAi = histData.aiHistory || [];
      }
      setPracticeHistory(loadedPractice);
      setAiHistory(loadedAi);

      writeLocalFallback({
        questions: loadedQ,
        practiceHistory: loadedPractice,
        aiHistory: loadedAi
      });
    } catch {
      setBackendOnline(false);
      const fb = readLocalFallback();
      setQuestions(fb.questions);
      setPracticeHistory(fb.practiceHistory);
      setAiHistory(fb.aiHistory);
    }
  }

  useEffect(() => {
    refreshAll();
    if (getAdminToken()) {
      fetch(apiUrl('/api/auth/me'), { headers: { Authorization: `Bearer ${getAdminToken()}` } })
        .then((res) => {
          if (res.status === 401) logoutAdmin();
        })
        .catch(() => {});
    }
  }, []);

  const allTopicFilters = useMemo(() => {
    const set = new Set([...topicsList, ...questions.map((q) => q.topic_name).filter(Boolean)]);
    return ['Tất cả', ...set];
  }, [topicsList, questions]);

  const filteredQuestions =
    filter === 'Tất cả' ? questions : questions.filter((q) => q.topic_name === filter);

  const currentQ = session[idx];
  const isAnsweredCorrectly = (item, ans) => {
    if (!item || !ans) return false;
    return norm(ans) === norm(item.correct_answer);
  };

  const correctCount = session.filter((x) => isAnsweredCorrectly(x, answers[x.id])).length;
  const doneCount = session.filter((x) => checked[x.id]).length;
  const answeredCount = session.filter((x) => String(answers[x.id] || '').trim()).length;

  function startPractice(topic = 'Tất cả') {
    const pool = questions.filter(
      (x) => questionGrade(x) === practiceGrade && (topic === 'Tất cả' || x.topic_name === topic)
    );
    if (!pool.length) {
      setToast(
        topic === 'Tất cả'
          ? `Chưa có câu hỏi nào cho Lớp ${practiceGrade}.`
          : `Chưa có câu hỏi Lớp ${practiceGrade} trong chủ đề này.`
      );
      return;
    }
    // Trộn đều chủ đề + mức độ khi chọn "Tất cả", chỉ trộn mức độ khi đã chọn chủ đề
    const picked = pickMixedQuestions(
      pool,
      practiceQuestionCount,
      topic === 'Tất cả'
        ? (q) => `${q.topic_name}|${q.difficulty_code}`
        : (q) => q.difficulty_code
    );
    const totalSeconds = secondsForQuestions(picked.length);
    startedAtRef.current = Date.now();
    endTimeRef.current = startedAtRef.current + totalSeconds * 1000;
    finishedRef.current = false;
    setTimeLeft(totalSeconds);
    setTimedOut(false);
    setUsedSeconds(0);
    setPracticeTopic(topic);
    setSession(picked);
    setIdx(0);
    setAnswers({});
    setChecked({});
    setPage('practice');
  }

  finishRef.current = handleFinishPractice;

  useEffect(() => {
    if (page !== 'practice' || !session.length) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setTimeLeft(left);
      if (left <= 0) finishRef.current?.(true);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [page, session]);

  async function handleGenerateAI(e) {
    e.preventDefault();
    setGeneratingAI(true);
    try {
      const res = await authFetch(apiUrl('/api/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(aiForm)
      });

      const rawText = await res.text();
      if (!rawText) {
        throw new Error(
          `Máy chủ trả về phản hồi rỗng (HTTP ${res.status}). Hãy kiểm tra server đang chạy ở cổng 3001.`
        );
      }

      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`Phản hồi từ máy chủ không phải JSON hợp lệ (HTTP ${res.status}).`);
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'AI không tạo được câu hỏi.');
      }

      setReviewItems(data.questions || []);
      setReviewSource(aiForm.provider);
      setShowReviewModal(true);
      setToast(`Đã tạo ${data.questions.length} câu hỏi. Hãy kiểm duyệt trước khi lưu.`);
    } catch (err) {
      setToast(err?.message || 'Có lỗi khi gọi AI.');
    } finally {
      setGeneratingAI(false);
    }
  }

  async function saveApprovedQuestions() {
    const valid = reviewItems.filter((q) => q.question?.trim() && q.correct_answer?.trim());
    if (!valid.length) {
      setToast('Không có câu hỏi hợp lệ để lưu.');
      return;
    }

    if (!backendOnline) {
      const nextQ = [...valid, ...questions];
      setQuestions(nextQ);
      writeLocalFallback({ questions: nextQ, practiceHistory, aiHistory });
      setShowReviewModal(false);
      setReviewItems([]);
      setToast(`Đã lưu ${valid.length} câu hỏi vào bộ nhớ tạm.`);
      return;
    }

    try {
      const res = await authFetch(apiUrl('/api/questions/batch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questions: valid, source_provider: reviewSource })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error('Lỗi lưu câu hỏi vào SQLite.');
      setShowReviewModal(false);
      setReviewItems([]);
      await refreshAll();
      setToast(`Đã lưu ${data.inserted} câu hỏi vào SQLite.`);
    } catch (err) {
      setToast(err.message);
    }
  }

  async function handleSaveManual(e) {
    e.preventDefault();
    if (!draft.question.trim() || !draft.correct_answer.trim()) {
      setToast('Vui lòng nhập nội dung câu hỏi và đáp án chính xác.');
      return;
    }
    const cleanOptions = draft.options.map((o) => o.trim()).filter(Boolean);
    const payload = {
      ...draft,
      options: cleanOptions.length === 4 ? cleanOptions : []
    };

    if (!backendOnline) {
      const nextQ = editingId
        ? questions.map((x) => (x.id === editingId ? { ...payload, id: editingId } : x))
        : [{ ...payload, id: uid(), source_provider: 'local' }, ...questions];
      setQuestions(nextQ);
      writeLocalFallback({ questions: nextQ, practiceHistory, aiHistory });
      setEditingId(null);
      setDraft(emptyDraft(topicsList[0]));
      setToast('Đã lưu câu hỏi vào bộ nhớ tạm.');
      return;
    }

    try {
      if (editingId) {
        const res = await authFetch(apiUrl(`/api/questions/${editingId}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Cập nhật thất bại.');
        setToast('Đã cập nhật câu hỏi.');
      } else {
        const res = await authFetch(apiUrl('/api/questions/batch'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ questions: [payload], source_provider: 'manual' })
        });
        if (!res.ok) throw new Error('Lưu câu hỏi thất bại.');
        setToast('Đã lưu câu hỏi mới vào SQLite.');
      }
      setEditingId(null);
      setDraft(emptyDraft(topicsList[0]));
      await refreshAll();
    } catch (err) {
      setToast(err.message);
    }
  }

  async function handleDeleteQuestion(id) {
    if (!confirm('Xóa câu hỏi này?')) return;
    if (!backendOnline) {
      const nextQ = questions.filter((y) => y.id !== id);
      setQuestions(nextQ);
      writeLocalFallback({ questions: nextQ, practiceHistory, aiHistory });
      setToast('Đã xóa câu hỏi.');
      return;
    }
    const res = await authFetch(apiUrl(`/api/questions/${id}`), { method: 'DELETE' });
    if (res.ok) {
      await refreshAll();
      setToast('Đã xóa câu hỏi.');
    }
  }

  function startEditQuestion(q) {
    const opts = Array.isArray(q.options) && q.options.length === 4 ? q.options : ['', '', '', ''];
    setDraft({
      topic_name: q.topic_name || 'Số và phép tính',
      grade: questionGrade(q),
      knowledge_point: q.knowledge_point || '',
      difficulty_code: q.difficulty_code || 'easy',
      skill_tested: q.skill_tested || '',
      question: q.question || '',
      options: opts,
      correct_answer: q.correct_answer || '',
      explanation: q.explanation || '',
      illustration_desc: q.illustration_desc || ''
    });
    setEditingId(q.id);
    document.getElementById('manual-form')?.scrollIntoView({ behavior: 'smooth' });
  }

  function parseDocxText(text) {
    const out = [];
    let cur = null;
    const flush = () => {
      if (cur?.question && cur?.correct_answer) {
        out.push({
          id: uid(),
          topic_name: 'Số và phép tính',
          grade: 3,
          knowledge_point: '',
          difficulty_code: 'easy',
          skill_tested: '',
          question: cur.question.trim(),
          options: [],
          correct_answer: cur.correct_answer.trim(),
          explanation: (cur.explanation || '').trim(),
          illustration_desc: ''
        });
      }
    };
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^câu\s*\d+/i.test(line)) {
        flush();
        cur = {
          question: line.replace(/^câu\s*\d+\s*[:.)-]?\s*/i, ''),
          correct_answer: '',
          explanation: ''
        };
      } else if (cur && /^(đáp án|answer)\s*:/i.test(line)) {
        cur.correct_answer = line.replace(/^(đáp án|answer)\s*:\s*/i, '').trim();
      } else if (cur && /^(giải thích|lời giải|explanation)\s*:/i.test(line)) {
        cur.explanation = line.replace(/^(giải thích|lời giải|explanation)\s*:\s*/i, '').trim();
      } else if (cur) {
        cur.question += '\n' + line;
      }
    }
    flush();
    return out;
  }

  async function handleImportDocx(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setToast('Vui lòng chọn file Word (.docx).');
      return;
    }
    try {
      const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      const parsed = parseDocxText(value);
      if (!parsed.length) {
        setToast('Không tìm thấy câu hỏi đúng định dạng trong file .docx.');
        return;
      }
      setReviewItems(parsed);
      setReviewSource('docx');
      setShowReviewModal(true);
    } catch (e) {
      console.error(e);
      setToast('Không thể đọc file Word.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleFinishPractice(timeUp = false) {
    if (finishedRef.current) return;
    finishedRef.current = true;

    const totalSeconds = secondsForQuestions(session.length);
    const used = Math.min(
      totalSeconds,
      Math.round((Date.now() - startedAtRef.current) / 1000)
    );
    setTimedOut(timeUp === true);
    setUsedSeconds(used);
    // Chuyển sang trang kết quả ngay để khóa bài làm
    setPage('result');

    const gradeLabel = `Lớp ${practiceGrade}`;
    const newRecord = {
      id: uid(),
      topic_name: `${gradeLabel} · ${practiceTopic === 'Tất cả' ? 'Tổng hợp' : practiceTopic}`,
      difficulty_code: 'all',
      total_questions: session.length,
      correct_count: correctCount,
      duration_seconds: used,
      created_at: new Date().toISOString()
    };

    if (!backendOnline) {
      const nextHist = [newRecord, ...practiceHistory].slice(0, 50);
      setPracticeHistory(nextHist);
      writeLocalFallback({ questions, practiceHistory: nextHist, aiHistory });
      return;
    }

    try {
      await fetch(apiUrl('/api/history'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newRecord,
          details: session.map((item) => ({
            id: item.id,
            question: item.question,
            userAnswer: answers[item.id] || '',
            correctAnswer: item.correct_answer,
            isCorrect: isAnsweredCorrectly(item, answers[item.id])
          }))
        })
      });
      await refreshAll();
    } catch (err) {
      console.error(err);
    }
  }

  const navItems = [
    ['home', 'Trang chủ', Home],
    ['practice', 'Luyện tập', Calculator],
    ['manage', 'Quản lý & AI', ClipboardList],
    ['progress', 'Kết quả học tập', Trophy]
  ];

  const isFocusPractice = page === 'practice' && Boolean(currentQ);

  return (
    <div className="layout">
      {!isFocusPractice && (
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-icon">
              <Sparkles size={20} />
            </div>
            <div>
              <b>Toán Tư Duy</b>
              <small>LỚP {practiceGrade} · SQLITE & AI</small>
            </div>
          </div>
          <p className="nav-label">MENU CHÍNH</p>
          <nav>
            {navItems.map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                className={page === key ? 'active' : ''}
                onClick={() => (key === 'practice' ? startPractice() : setPage(key))}
              >
                <Icon size={19} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="side-tip">
            <Lightbulb size={18} />
            <b>Học chậm mà chắc!</b>
            <p>Đọc kỹ từng dòng đề bài và nhìn gợi ý hình vẽ trước khi chọn đáp án.</p>
            <small>
              {backendOnline ? '● Đã kết nối SQLite API' : '○ Chế độ bộ nhớ tạm (chưa bật Server)'}
            </small>
          </div>
        </aside>
      )}

      <main className={`main ${isFocusPractice ? 'focus-mode' : ''}`}>
        <header>
          <div>
            <span className="eyebrow">KHÔNG GIAN HỌC TẬP LỚP {practiceGrade}</span>
            <h1>
              {{
                home: 'Chào mừng con!',
                manage: 'Quản lý câu hỏi & AI',
                practice: 'Giờ luyện tập',
                result: 'Kết quả luyện tập',
                progress: 'Tiến độ học tập'
              }[page]}
            </h1>
          </div>

          <div className="header-right">
            {isAdmin && (
              <button
                type="button"
                className="btn outline"
                onClick={() => {
                  logoutAdmin();
                  setToast('Đã đăng xuất.');
                }}
              >
                <LogOut size={16} />
                <span>Đăng xuất</span>
              </button>
            )}
            <div className="font-sizer" title="Điều chỉnh cỡ chữ câu hỏi và đáp án">
              <button
                type="button"
                onClick={() => setFontScale((s) => Math.max(0.85, Number((s - 0.08).toFixed(2))))}
              >
                A-
              </button>
              <span>{Math.round(fontScale * 100)}%</span>
              <button
                type="button"
                onClick={() => setFontScale((s) => Math.min(1.25, Number((s + 0.08).toFixed(2))))}
              >
                A+
              </button>
            </div>
            <span className="date">
              {new Date().toLocaleDateString('vi-VN', {
                weekday: 'long',
                day: '2-digit',
                month: 'long'
              })}
            </span>
          </div>
        </header>

        {page === 'home' && (
          <section className="content">
            <div className="grade-bar">
              <div className="grade-bar-title">
                <span className="eyebrow">BƯỚC 1</span>
                <h2>Con học lớp mấy?</h2>
                <small>
                  Mỗi lượt luyện tập gồm {practiceQuestionCount} câu · làm trong{' '}
                  {practiceConfig.duration_minutes} phút
                </small>
              </div>
              <div className="grade-options" role="radiogroup" aria-label="Chọn lớp">
                {GRADES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    role="radio"
                    aria-checked={practiceGrade === g}
                    className={`grade-chip ${practiceGrade === g ? 'active' : ''}`}
                    onClick={() => setPracticeGrade(g)}
                  >
                    Lớp {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="hero">
              <div>
                <span>🌟 KHÁM PHÁ TOÁN TƯ DUY LỚP {practiceGrade}</span>
                <h2>
                  Mỗi bài toán là một
                  <br />
                  <em>cuộc phiêu lưu!</em>
                </h2>
                <p>
                  Chữ to rõ ràng, nút bấm dễ chạm, có lời giải từng bước giúp con tự tin chinh phục
                  các dạng toán lớp {practiceGrade}.
                </p>
                <button type="button" className="btn white" onClick={() => startPractice()}>
                  <span>Bắt đầu luyện tập</span>
                  <ChevronRight size={18} />
                </button>
              </div>
              <div className="owl">
                🦉<i>7 × 8 = 56</i>
                <b>25 × 4 + 25 × 6 = 250</b>
              </div>
            </div>

            <div className="stats">
              <Stat icon={<BookOpen size={20} />} value={questions.length} label="Câu hỏi hiện có" />
              <Stat
                icon={<Trophy size={20} />}
                value={practiceHistory.length}
                label="Lượt luyện tập"
              />
              <Stat
                icon={<CheckCircle2 size={20} />}
                value={practiceHistory.reduce((acc, h) => acc + Number(h.correct_count || 0), 0)}
                label="Tổng câu trả lời đúng"
              />
            </div>

            <div className="section-head">
              <div>
                <span className="eyebrow">CHỌN CHỦ ĐỀ · LỚP {practiceGrade}</span>
                <h2>Con muốn luyện tập chủ đề nào hôm nay?</h2>
              </div>
              <button type="button" className="text-link" onClick={() => setPage('manage')}>
                Quản lý & tạo câu hỏi AI →
              </button>
            </div>

            <div className="topics">
              {topicsList.map((topicName, i) => (
                <button
                  type="button"
                  className="topic"
                  key={topicName}
                  onClick={() => startPractice(topicName)}
                >
                  <span>{['🧠', '🔢', '📐', '🧩', '⭐'][i % 5]}</span>
                  <div>
                    <b>{topicName}</b>
                    <small>
                      {
                        questions.filter(
                          (q) => q.topic_name === topicName && questionGrade(q) === practiceGrade
                        ).length
                      }{' '}
                      câu hỏi
                    </small>
                  </div>
                  <ChevronRight size={18} />
                </button>
              ))}
            </div>
          </section>
        )}

        {page === 'manage' && !isAdmin && (
          <section className="content">
            <form className="panel login-panel" onSubmit={handleAdminLogin}>
              <div className="ai-badge">
                <LogIn size={15} />
                <span>ĐĂNG NHẬP QUẢN TRỊ</span>
              </div>
              <h3>Vui lòng đăng nhập để quản lý câu hỏi & AI</h3>
              <label>
                Tên đăng nhập
                <input
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={loginForm.username}
                  onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                  required
                />
              </label>
              <label>
                Mật khẩu
                <input
                  type="password"
                  autoComplete="current-password"
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  required
                />
              </label>
              {loginError && <p className="login-error">{loginError}</p>}
              <button type="submit" className="btn primary" disabled={loggingIn}>
                <LogIn size={16} />
                <span>{loggingIn ? 'Đang đăng nhập...' : 'Đăng nhập'}</span>
              </button>
            </form>
          </section>
        )}

        {page === 'manage' && isAdmin && (
          <section className="content">
            <div className="panel ai-panel">
              <div className="ai-badge">
                <Bot size={15} />
                <span>TẠO CÂU HỎI TỰ ĐỘNG BẰNG AI (GEMINI)</span>
              </div>
              <h3>Cấu hình sinh câu hỏi Toán</h3>
              <p>
                Trạng thái API Key Gemini trên máy chủ:{' '}
                <strong>{providersStatus.gemini ? 'Đã cấu hình' : 'Chưa cấu hình'}</strong>. Kết quả
                sẽ mở bảng để phụ huynh kiểm duyệt trước khi lưu vào SQLite.
              </p>

              <form className="form-grid" onSubmit={handleGenerateAI}>
                <label>
                  Nhà cung cấp AI
                  <select value="gemini" disabled>
                    <option value="gemini">Gemini (Google)</option>
                  </select>
                </label>

                <label>
                  Lớp
                  <select
                    value={aiForm.grade}
                    onChange={(e) => setAiForm({ ...aiForm, grade: Number(e.target.value) })}
                  >
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        Lớp {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Chủ đề Toán
                  <select
                    value={aiForm.topic}
                    onChange={(e) => setAiForm({ ...aiForm, topic: e.target.value })}
                  >
                    {topicsList.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Cấp độ khó
                  <select
                    value={aiForm.difficulty_code}
                    onChange={(e) => setAiForm({ ...aiForm, difficulty_code: e.target.value })}
                  >
                    {levelsList.map((lv) => (
                      <option key={lv.code} value={lv.code}>
                        {lv.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Số lượng câu hỏi (1 - 10)
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={aiForm.count}
                    onChange={(e) => setAiForm({ ...aiForm, count: Number(e.target.value) || 3 })}
                  />
                </label>

                <label>
                  Dạng bài
                  <input
                    value={aiForm.question_type}
                    onChange={(e) => setAiForm({ ...aiForm, question_type: e.target.value })}
                    placeholder="Ví dụ: Trắc nghiệm 4 lựa chọn"
                  />
                </label>

                <div className="actions wide">
                  <button type="submit" className="btn primary" disabled={generatingAI}>
                    <Sparkles size={17} />
                    <span>
                      {generatingAI ? 'Đang tạo câu hỏi bằng AI...' : 'Tạo câu hỏi & Duyệt'}
                    </span>
                  </button>
                </div>
              </form>
            </div>

            <div className="import">
              <CloudUpload size={26} />
              <div>
                <b>Nhập câu hỏi từ file Word (.docx)</b>
                <p>Định dạng mẫu: Câu 1: ... · Đáp án: ... · Giải thích: ...</p>
              </div>
              <button type="button" className="btn outline" onClick={() => fileRef.current?.click()}>
                Chọn file Word
              </button>
              <input
                ref={fileRef}
                hidden
                type="file"
                accept=".docx"
                onChange={(e) => handleImportDocx(e.target.files?.[0])}
              />
            </div>

            <div className="panel" id="manual-form">
              <h3>{editingId ? 'Chỉnh sửa câu hỏi' : 'Thêm câu hỏi mới (4 lựa chọn)'}</h3>
              <form className="form-grid" onSubmit={handleSaveManual}>
                <label className="wide">
                  Nội dung câu hỏi
                  <textarea
                    rows="3"
                    value={draft.question}
                    onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                    placeholder="Nhập câu hỏi Toán..."
                  />
                </label>

                {OPTION_LABELS.map((badge, i) => (
                  <label key={badge}>
                    Phương án {badge}
                    <input
                      value={draft.options[i] || ''}
                      onChange={(e) => {
                        const nextOpts = [...draft.options];
                        nextOpts[i] = e.target.value;
                        setDraft({ ...draft, options: nextOpts });
                      }}
                      placeholder={`Lựa chọn ${badge}`}
                    />
                  </label>
                ))}

                <label>
                  Đáp án chính xác
                  <input
                    value={draft.correct_answer}
                    onChange={(e) => setDraft({ ...draft, correct_answer: e.target.value })}
                    placeholder="Nhập đáp án đúng"
                  />
                </label>

                <label>
                  Lớp
                  <select
                    value={draft.grade}
                    onChange={(e) => setDraft({ ...draft, grade: Number(e.target.value) })}
                  >
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        Lớp {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Chủ đề
                  <select
                    value={draft.topic_name}
                    onChange={(e) => setDraft({ ...draft, topic_name: e.target.value })}
                  >
                    {topicsList.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Cấp độ
                  <select
                    value={draft.difficulty_code}
                    onChange={(e) => setDraft({ ...draft, difficulty_code: e.target.value })}
                  >
                    {levelsList.map((lv) => (
                      <option key={lv.code} value={lv.code}>
                        {lv.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Kiến thức cần kiểm tra
                  <input
                    value={draft.knowledge_point}
                    onChange={(e) => setDraft({ ...draft, knowledge_point: e.target.value })}
                  />
                </label>

                <label>
                  Kỹ năng được kiểm tra
                  <input
                    value={draft.skill_tested}
                    onChange={(e) => setDraft({ ...draft, skill_tested: e.target.value })}
                  />
                </label>

                <label className="wide">
                  Mô tả hình minh họa
                  <input
                    value={draft.illustration_desc}
                    onChange={(e) => setDraft({ ...draft, illustration_desc: e.target.value })}
                    placeholder="Mô tả hình vẽ minh họa dễ hiểu cho trẻ"
                  />
                </label>

                <label className="wide">
                  Giải thích từng bước
                  <textarea
                    rows="3"
                    value={draft.explanation}
                    onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                    placeholder="Bước 1: ...&#10;Bước 2: ..."
                  />
                </label>

                <div className="actions wide">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      setEditingId(null);
                      setDraft(emptyDraft(topicsList[0]));
                    }}
                  >
                    Làm mới
                  </button>
                  <button type="submit" className="btn primary">
                    <Save size={17} />
                    <span>{editingId ? 'Cập nhật' : 'Lưu câu hỏi'}</span>
                  </button>
                </div>
              </form>
            </div>

            <div className="list-head">
              <h3>Ngân hàng câu hỏi ({filteredQuestions.length})</h3>
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                {allTopicFilters.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="question-list">
              {filteredQuestions.map((item, i) => (
                <div className="question-row" key={item.id}>
                  <span>{i + 1}</span>
                  <div>
                    <b>{item.question}</b>
                    <small>
                      Lớp {questionGrade(item)} · {item.topic_name} · {item.difficulty_code} · Đáp án:{' '}
                      {item.correct_answer}
                    </small>
                  </div>
                  <button type="button" title="Sửa" onClick={() => startEditQuestion(item)}>
                    <Pencil size={16} />
                  </button>
                  <button type="button" title="Xóa" onClick={() => handleDeleteQuestion(item.id)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>

            <div className="backup">
              <div>
                <b>Đồng bộ dữ liệu</b>
                <p>Tải lại danh sách câu hỏi và lịch sử từ máy chủ.</p>
              </div>
              <button type="button" className="btn outline" onClick={refreshAll}>
                <RotateCcw size={16} />
                <span>Tải lại dữ liệu</span>
              </button>
            </div>
          </section>
        )}

        {page === 'practice' && currentQ && (
          <section className="practice">
            <div className="practice-head">
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  if (confirm('Thoát lượt luyện tập hiện tại?')) setPage('home');
                }}
              >
                <ChevronLeft size={18} />
                <span>Thoát luyện tập</span>
              </button>
              <span>
                Lớp {practiceGrade} ·{' '}
                {practiceTopic === 'Tất cả' ? 'Tổng hợp nhiều chủ đề' : practiceTopic}
              </span>
              <span className={`timer ${timeLeft <= 60 ? 'danger' : ''}`}>
                ⏱ {formatTime(timeLeft)}
              </span>
            </div>

            <div className="track">
              <div style={{ width: `${((idx + 1) / session.length) * 100}%` }} />
            </div>

            <div className="meta">
              <b>
                CÂU HỎI {idx + 1} / {session.length}
              </b>
              <span>{doneCount} câu đã kiểm tra</span>
            </div>

            <div className="practice-card">
              <div className="practice-top">
                <div className="practice-qmark">?</div>
                <span className="eyebrow">CÙNG SUY NGHĨ NÀO!</span>
              </div>

              <h2>{currentQ.question}</h2>

              {currentQ.illustration_desc && (
                <div className="illustration-box">
                  <strong>🎨 Hình minh họa: </strong>
                  {currentQ.illustration_desc}
                </div>
              )}

              {Array.isArray(currentQ.options) && currentQ.options.length === 4 ? (
                <div className="options-grid">
                  {currentQ.options.map((opt, optIdx) => {
                    const isChecked = Boolean(checked[currentQ.id]);
                    const isSelected = answers[currentQ.id] === opt;
                    const isRightOpt = norm(opt) === norm(currentQ.correct_answer);

                    let stateClass = '';
                    if (isChecked) {
                      if (isRightOpt) stateClass = 'correct';
                      else if (isSelected) stateClass = 'wrong';
                    } else if (isSelected) {
                      stateClass = 'selected';
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={isChecked}
                        className={`option-btn ${stateClass}`}
                        onClick={() => setAnswers({ ...answers, [currentQ.id]: opt })}
                      >
                        <span className="opt-badge">{OPTION_LABELS[optIdx]}</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="answer-box">
                  <input
                    className="answer"
                    value={answers[currentQ.id] || ''}
                    onChange={(e) => setAnswers({ ...answers, [currentQ.id]: e.target.value })}
                    disabled={Boolean(checked[currentQ.id])}
                    placeholder="Nhập đáp án của con..."
                  />
                </div>
              )}

              {!checked[currentQ.id] ? (
                <div className="check-wrap">
                  <button
                    type="button"
                    className="btn primary check"
                    disabled={!String(answers[currentQ.id] || '').trim()}
                    onClick={() => setChecked({ ...checked, [currentQ.id]: true })}
                  >
                    <span>Kiểm tra đáp án</span>
                    <CheckCircle2 size={18} />
                  </button>
                </div>
              ) : (
                <div
                  className={`feedback ${
                    isAnsweredCorrectly(currentQ, answers[currentQ.id]) ? 'good' : 'retry'
                  }`}
                >
                  <b>
                    {isAnsweredCorrectly(currentQ, answers[currentQ.id])
                      ? '✓ Chính xác! Con làm tốt lắm!'
                      : '💡 Mình cùng xem lại từng bước nhé!'}
                  </b>
                  <p>
                    Đáp án đúng: <strong>{currentQ.correct_answer}</strong>
                  </p>
                  {currentQ.explanation && (
                    <div className="steps">
                      <b>Giải thích từng bước:</b>
                      <p>{currentQ.explanation}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="controls">
              <button
                type="button"
                className="btn outline"
                disabled={!idx}
                onClick={() => setIdx((n) => n - 1)}
              >
                <ChevronLeft size={18} />
                <span>Câu trước</span>
              </button>

              {idx < session.length - 1 ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setIdx((n) => n + 1)}
                >
                  <span>Câu tiếp theo</span>
                  <ChevronRight size={18} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => handleFinishPractice(false)}
                >
                  <Trophy size={18} />
                  <span>Nộp bài & xem kết quả</span>
                </button>
              )}
            </div>
          </section>
        )}

        {page === 'result' && (
          <section className="result">
            <div className="panel result-card">
              <div className="trophy">🏆</div>
              <span className="eyebrow">
                {timedOut ? '⏰ HẾT GIỜ - BÀI LÀM ĐÃ ĐƯỢC KHÓA' : 'HOÀN THÀNH LUYỆN TẬP'}
              </span>
              <h2>{timedOut ? 'Đã hết thời gian làm bài!' : 'Con đã cố gắng tuyệt vời!'}</h2>
              <div className="score">
                {Math.round((correctCount / Math.max(session.length, 1)) * 100)}%
              </div>
              <p>
                {correctCount} câu đúng trên tổng số {session.length} câu
              </p>
              <p>
                Lớp {practiceGrade} · Đã trả lời {answeredCount}/{session.length} câu · Chưa làm{' '}
                {session.length - answeredCount} câu · Thời gian: {formatTime(usedSeconds)} /{' '}
                {formatTime(secondsForQuestions(session.length))}
              </p>
              <button
                type="button"
                className="btn primary"
                onClick={() => startPractice(practiceTopic)}
              >
                <RotateCcw size={16} />
                <span>Luyện tập lại</span>
              </button>{' '}
              <button type="button" className="btn outline" onClick={() => setPage('home')}>
                Về trang chủ
              </button>
            </div>

            <div className="panel">
              <h3>Ôn lại các câu đã làm</h3>
              {session.map((item, i) => (
                <div className="review" key={item.id}>
                  <b>
                    Câu {i + 1}: {item.question}
                  </b>
                  <small>
                    {isAnsweredCorrectly(item, answers[item.id])
                      ? '✓ Đúng'
                      : answers[item.id]
                        ? '✗ Sai'
                        : '— Chưa làm'}{' '}
                    · Con chọn: {answers[item.id] || 'Chưa chọn'} · Đáp án đúng:{' '}
                    {item.correct_answer}
                  </small>
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'progress' && (
          <section className="content">
            <div className="stats">
              <Stat
                icon={<ClipboardList size={20} />}
                value={practiceHistory.length}
                label="Lượt luyện tập"
              />
              <Stat
                icon={<CheckCircle2 size={20} />}
                value={practiceHistory.reduce((acc, h) => acc + Number(h.correct_count || 0), 0)}
                label="Tổng câu đúng"
              />
              <Stat
                icon={<Sparkles size={20} />}
                value={aiHistory.length}
                label="Lượt sinh câu hỏi AI"
              />
            </div>

            <div className="panel">
              <h3>Lịch sử luyện tập của học sinh</h3>
              {practiceHistory.length ? (
                practiceHistory.map((h) => (
                  <div className="history" key={h.id}>
                    <span>🏅</span>
                    <div>
                      <b>{h.topic_name}</b>
                      <small>{new Date(h.created_at).toLocaleString('vi-VN')}</small>
                    </div>
                    <strong>
                      {h.correct_count}/{h.total_questions} câu đúng
                    </strong>
                  </div>
                ))
              ) : (
                <div className="empty">Chưa có lượt luyện tập nào được lưu.</div>
              )}
            </div>
          </section>
        )}

        <footer>© 2026 Toán Tư Duy Lớp {practiceGrade} · Học vui, tư duy tốt mỗi ngày</footer>
      </main>

      {toast && (
        <div className="toast">
          <CheckCircle2 size={18} />
          <span>{toast}</span>
        </div>
      )}

      {showReviewModal && (
        <div className="backdrop">
          <div className="modal">
            <div className="modal-head">
              <div>
                <span className="eyebrow">PHỤ HUYNH KIỂM DUYỆT TRƯỚC KHI LƯU</span>
                <h3>Kiểm tra {reviewItems.length} câu hỏi</h3>
              </div>
              <button type="button" onClick={() => setShowReviewModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="preview-list">
              {reviewItems.map((item, idxItem) => (
                <div className="preview" key={item.id || idxItem}>
                  <div className="preview-top">
                    <strong>Câu {idxItem + 1}</strong>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() =>
                        setReviewItems((prev) => prev.filter((_, i) => i !== idxItem))
                      }
                    >
                      <Trash2 size={15} />
                      <span>Bỏ câu này</span>
                    </button>
                  </div>

                  <label>
                    Câu hỏi
                    <textarea
                      rows="2"
                      value={item.question}
                      onChange={(e) => {
                        const next = [...reviewItems];
                        next[idxItem] = { ...next[idxItem], question: e.target.value };
                        setReviewItems(next);
                      }}
                    />
                  </label>

                  {Array.isArray(item.options) && item.options.length === 4 && (
                    <div className="opt-edit-grid">
                      {item.options.map((optVal, oIdx) => (
                        <label key={oIdx}>
                          Phương án {OPTION_LABELS[oIdx]}
                          <input
                            value={optVal}
                            onChange={(e) => {
                              const next = [...reviewItems];
                              const nextOpts = [...next[idxItem].options];
                              nextOpts[oIdx] = e.target.value;
                              next[idxItem] = { ...next[idxItem], options: nextOpts };
                              setReviewItems(next);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  <label>
                    Đáp án chính xác
                    <input
                      value={item.correct_answer}
                      onChange={(e) => {
                        const next = [...reviewItems];
                        next[idxItem] = { ...next[idxItem], correct_answer: e.target.value };
                        setReviewItems(next);
                      }}
                    />
                  </label>

                  <label>
                    Mô tả hình minh họa
                    <input
                      value={item.illustration_desc || ''}
                      onChange={(e) => {
                        const next = [...reviewItems];
                        next[idxItem] = { ...next[idxItem], illustration_desc: e.target.value };
                        setReviewItems(next);
                      }}
                    />
                  </label>

                  <label>
                    Giải thích từng bước
                    <textarea
                      rows="2"
                      value={item.explanation || ''}
                      onChange={(e) => {
                        const next = [...reviewItems];
                        next[idxItem] = { ...next[idxItem], explanation: e.target.value };
                        setReviewItems(next);
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>

            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setShowReviewModal(false)}>
                Hủy
              </button>
              <button type="button" className="btn primary" onClick={saveApprovedQuestions}>
                <Save size={17} />
                <span>Lưu câu hỏi ({reviewItems.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon, value, label }) {
  return (
    <div className="stat">
      <div className="stat-icon">{icon}</div>
      <div>
        <b>{value}</b>
        <small>{label}</small>
      </div>
    </div>
  );
}