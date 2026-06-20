// @ts-nocheck
import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import {
  getFirestore, doc, setDoc, getDoc, onSnapshot, updateDoc, arrayUnion
} from 'firebase/firestore';
import {
  getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged
} from 'firebase/auth';
import {
  Send, Sparkles, RefreshCcw, Copy, UserCircle2,
  CheckCircle2, ArrowRight, Shuffle, EyeOff,
  FileDown, RotateCcw, Info, Loader2, ChevronRight
} from 'lucide-react';

// --- Firebase Config & Constants ---
const firebaseConfig = JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG || '{}');
const appId = import.meta.env.VITE_APP_ID || 'mindlink-v1';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const GEN_MODEL = "gemini-2.5-flash-preview-09-2025";
const REACTIONS = [
  { emoji: '🤯', label: 'Keren banget' },
  { emoji: '❤️', label: 'Relate' },
  { emoji: '💡', label: 'Baru tau' },
  { emoji: '😂', label: 'Lucu' },
];

const PHASES = ['Persiapan', 'Diskusi', 'Ringkasan'];
const AVATAR_STYLES = [
  { value: 'pria', label: 'Pria', emoji: '♂️', ring: 'ring-blue-400', border: 'border-blue-400', bg: 'bg-blue-50', text: 'text-blue-600' },
  { value: 'wanita', label: 'Wanita', emoji: '♀️', ring: 'ring-pink-400', border: 'border-pink-400', bg: 'bg-pink-50', text: 'text-pink-600' },
];
const LAST_SESSION_KEY = 'mindlink:last-session';

const getAvatarStyle = (style) => AVATAR_STYLES.find(item => item.value === style) || AVATAR_STYLES[0];

const getRoomIdFromUrl = () => {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('room')?.toUpperCase() || '';
};

const getStoredSession = () => {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(LAST_SESSION_KEY) || 'null');
  } catch {
    return null;
  }
};

const MindLinkMark = ({ className = 'w-8 h-8' }) => (
  <div className={`relative ${className}`}>
    <div className="absolute inset-y-[18%] left-[10%] aspect-square rounded-full border-2 border-[#C26A5A]" />
    <div className="absolute inset-y-[18%] right-[10%] aspect-square rounded-full border-2 border-[#7C6A92]" />
    <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2F2A2A]" />
  </div>
);

// --- Utility: Gemini API with Exponential Backoff ---
async function callGemini(prompt, history = []) {
  const apiKey = ""; // Runtime provides this
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEN_MODEL}:generateContent?key=${apiKey}`;
  
  const contents = history.map(m => ({ role: m.role, parts: [{ text: m.text }] }));
  contents.push({ role: "user", parts: [{ text: prompt }] });

  const payload = {
    contents,
    systemInstruction: {
      parts: [{ text: "Kamu adalah asisten MindLink. Berikan saran pertanyaan diskusi untuk teman atau pasangan yang bermakna, rapi, dan hangat. Balas dalam Bahasa Indonesia." }]
    }
  };

  const fetchWithRetry = async (retries = 0) => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('API Error');
      const data = await response.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || "Maaf, aku lagi buntu.";
    } catch (err) {
      if (retries < 5) {
        const delay = Math.pow(2, retries) * 1000;
        await new Promise(resolve => setTimeout(resolve, delay));
        return fetchWithRetry(retries + 1);
      }
      return "Maaf, terjadi gangguan pada koneksi AI.";
    }
  };

  return await fetchWithRetry();
}

// --- Utility: Image Compression ---
function compressImage(file, maxKB = 80) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, Math.sqrt((maxKB * 1024) / file.size));
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================
// UI Components
// ============================================================

const Button = ({ children, onClick, variant = 'primary', className = '', disabled = false, isLoading = false, size = 'md' }) => {
  const base = 'inline-flex items-center justify-center gap-2 font-semibold rounded-2xl transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed';
  const sizes = { sm: 'px-3 py-1.5 text-xs', md: 'px-5 py-2.5 text-sm', lg: 'px-6 py-3 text-base' };
  const variants = {
    primary: 'bg-[#C26A5A] hover:bg-[#A9584B] active:scale-[0.98] text-white shadow-sm shadow-[#C26A5A]/20',
    secondary: 'bg-[#FFFDF9] border border-[#E7D8CB] text-[#2F2A2A] hover:bg-[#F8F3EC] active:scale-[0.98]',
    outline: 'border border-[#E7D8CB] text-[#8A7F78] hover:border-[#C26A5A]/40 hover:text-[#9D5146] active:scale-[0.98]',
    ghost: 'text-[#8A7F78] hover:bg-[#F8F3EC] hover:text-[#2F2A2A]',
    success: 'bg-[#F1EDF6] border border-[#D7CCE4] text-[#665579] hover:bg-[#E9E1F0]',
    danger: 'bg-red-50 border border-red-200 text-red-600 hover:bg-red-100',
  };
  return (
    <button onClick={onClick} disabled={disabled || isLoading} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}>
      {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </button>
  );
};

const Card = ({ children, className = '' }) => (
  <div className={`bg-[#FFFDF9] rounded-3xl border border-[#E7D8CB]/70 shadow-sm shadow-[#2F2A2A]/5 ${className}`}>{children}</div>
);

const Avatar = ({ photo, name, gender, size = 'md', ring = false, ringColor = '' }) => {
  const sizes = { sm: 'w-8 h-8 text-xs', md: 'w-10 h-10 text-sm', lg: 'w-14 h-14 text-base', xl: 'w-24 h-24 text-2xl' };
  const avatarStyle = getAvatarStyle(gender);
  return (
    <div className={`${sizes[size]} rounded-full overflow-hidden ${avatarStyle.bg} flex items-center justify-center flex-shrink-0 ${ring ? `ring-2 ${ringColor || avatarStyle.ring}` : ''}`}>
      {photo
        ? <img src={photo} alt={name} className="w-full h-full object-cover" />
        : <span className={`font-bold ${avatarStyle.text}`}>{name?.[0] || '?'}</span>
      }
    </div>
  );
};

const PhaseIndicator = ({ status }) => {
  const map = { prep: 0, reveal: 1, summary: 2 };
  const current = map[status] ?? 0;
  return (
    <div className="hidden sm:flex items-center gap-1.5">
      {PHASES.map((p, i) => (
        <React.Fragment key={p}>
          <div className="flex items-center gap-1">
            <div className={`w-2 h-2 rounded-full transition-colors ${i < current ? 'bg-[#E7BFA8]' : i === current ? 'bg-[#C26A5A]' : 'bg-[#E7D8CB]'}`} />
            <span className={`text-[10px] font-semibold uppercase tracking-wider ${i === current ? 'text-[#9D5146]' : 'text-[#B7AAA1]'}`}>{p}</span>
          </div>
          {i < PHASES.length - 1 && <ChevronRight className="w-3 h-3 text-[#D7C7BA]" />}
        </React.Fragment>
      ))}
    </div>
  );
};

const SyncStatus = ({ session }) => {
  if (!session) return null;
  const parts = Object.entries(session.participants || {}).sort((a, b) => a[1].joinedAt - b[1].joinedAt);
  const ready = session.readyUsers || [];
  return (
    <div className="flex items-center gap-3">
      <div className="flex -space-x-2">
        {parts.map(([uid, p]) => (
          <div key={uid} className={`w-8 h-8 rounded-full overflow-hidden border-2 transition-colors ${ready.includes(uid) ? getAvatarStyle(p.gender).border : 'border-[#FFFDF9]'} ${getAvatarStyle(p.gender).bg} flex items-center justify-center text-xs font-bold ${getAvatarStyle(p.gender).text} shadow-sm`}>
            {p.photo ? <img src={p.photo} className="w-full h-full object-cover" alt={p.name} /> : <span>{p.name?.[0]}</span>}
          </div>
        ))}
      </div>
      <div className="text-right hidden sm:block">
        <p className="text-[9px] font-bold text-[#A89B91] uppercase tracking-wide leading-none">Peserta</p>
        <p className="text-xs font-semibold text-[#2F2A2A]">{ready.length}/{parts.length} siap</p>
      </div>
    </div>
  );
};

// ============================================================
// Phase Views
// ============================================================

const ProfileSetup = ({ onEntry, initialRoomId = '' }) => {
  const [profile, setProfile] = useState({ name: '', gender: '', photo: null });
  const [joinId, setJoinId] = useState(initialRoomId);
  const [isLoading, setIsLoading] = useState(false);

  const handlePhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const compressed = await compressImage(file);
    setProfile(p => ({ ...p, photo: compressed }));
  };

  const handleEntry = () => {
    if (!profile.name.trim() || !profile.gender) return;
    setIsLoading(true);
    onEntry(profile, joinId.trim().toUpperCase());
  };

  const isValid = profile.name.trim() && profile.gender;

  return (
    <div className="min-h-screen bg-[#F8F3EC] flex items-center justify-center p-6 text-[#2F2A2A]">
      <Card className="max-w-md w-full p-8 space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 mb-1">
            <MindLinkMark className="w-8 h-8" />
            <h1 className="text-3xl font-black text-[#1F1A1A] tracking-tighter">MindLink</h1>
          </div>
          <p className="text-sm text-[#8A7F78]">Satu pertanyaan. Dua sudut pandang. Satu titik temu.</p>
        </div>

        <div className="flex flex-col items-center gap-2">
          <div className="relative group">
            <div className={`w-24 h-24 rounded-full overflow-hidden border-4 transition-colors ${profile.gender ? getAvatarStyle(profile.gender).border : 'border-[#E7D8CB]'} ${profile.gender ? getAvatarStyle(profile.gender).bg : 'bg-[#F8F3EC]'} flex items-center justify-center`}>
              {profile.photo
                ? <img src={profile.photo} className="w-full h-full object-cover" alt="profil" />
                : <UserCircle2 className="w-14 h-14 text-[#B7AAA1]" />
              }
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="px-3 py-1.5 rounded-full bg-[#C26A5A] text-white text-xs font-bold cursor-pointer hover:bg-[#A9584B] transition-colors">
              Kamera
              <input type="file" accept="image/*" capture="user" className="hidden" onChange={handlePhoto} />
            </label>
            <label className="px-3 py-1.5 rounded-full bg-[#FFFDF9] border border-[#E7D8CB] text-[#8A7F78] text-xs font-bold cursor-pointer hover:border-[#C26A5A]/40 transition-colors">
              Galeri
              <input type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
            </label>
          </div>
          <p className="text-[10px] font-semibold text-[#A89B91] uppercase tracking-widest text-center">Foto profil (opsional)</p>
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#8A7F78] uppercase tracking-wide ml-1">Namamu</label>
            <input
              type="text"
              placeholder=""
              className="w-full px-4 py-3 bg-[#F8F3EC] rounded-2xl border border-transparent focus:border-[#C26A5A]/40 outline-none font-semibold text-sm transition-colors placeholder:text-[#B7AAA1]"
              value={profile.name}
              onChange={e => setProfile(p => ({ ...p, name: e.target.value }))}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#8A7F78] uppercase tracking-wide ml-1">Pilih avatar</label>
            <div className="grid grid-cols-2 gap-2">
              {AVATAR_STYLES.map(option => (
                <button
                  key={option.value}
                  onClick={() => setProfile(p => ({ ...p, gender: option.value }))}
                  className={`py-3 rounded-2xl font-bold text-sm border transition-all ${profile.gender === option.value
                    ? `${option.bg} ${option.text} ${option.border}`
                    : 'bg-[#FFFDF9] text-[#8A7F78] border-[#E7D8CB] hover:border-[#C26A5A]/40'
                    }`}
                >
                  {option.emoji} {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#8A7F78] uppercase tracking-wide ml-1">
              ID Ruang : <span className="text-[#B7AAA1] normal-case font-normal">kosongkan jika buat baru</span>
            </label>
            <input
              type="text"
              placeholder=""
              className="w-full px-4 py-3 bg-[#FFFDF9] border border-[#E7D8CB] rounded-2xl outline-none font-black text-center uppercase tracking-widest text-[#9D5146] focus:border-[#C26A5A]/50 transition-colors text-sm placeholder:text-[#B7AAA1]"
              value={joinId}
              onChange={e => setJoinId(e.target.value.toUpperCase().replace(/\s/g, ''))}
            />
          </div>
        </div>

        <Button
          onClick={handleEntry}
          disabled={!isValid}
          isLoading={isLoading}
          className="w-full py-3.5 text-base"
          size="lg"
        >
          {joinId.trim() ? (
            <><ArrowRight className="w-5 h-5" /> Gabung Ruang</>
          ) : (
            <>Buat Ruang</>
          )}
        </Button>
      </Card>
    </div>
  );
};

const PrepPhase = ({ session, user, sessionId }) => {
  const [inputQ, setInputQ] = useState('');
  const [aiMessages, setAiMessages] = useState([]);
  const [aiInput, setAiInput] = useState('');
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [copyHint, setCopyHint] = useState('');
  const aiEndRef = useRef(null);

  const myQuestions = (session?.questions || []).filter(q => q.creatorId === user.uid);
  const isReady = session?.readyUsers?.includes(user.uid);
  const hasMinQuestion = myQuestions.length >= 1;

  useEffect(() => {
    aiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages, isAiTyping]);

const createQuestionId = () => {
  try {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch {}

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const addQuestion = async () => {
  if (!inputQ.trim()) return;

  try {
    const sessionRef = doc(db, 'artifacts', appId, 'public', 'data', 'sessions', sessionId);

    await updateDoc(sessionRef, {
      questions: arrayUnion({
        id: createQuestionId(),
        text: inputQ.trim(),
        creatorId: user.uid,
      })
    });

    setInputQ('');
  } catch (err) {
    console.error('Gagal simpan pertanyaan:', err);
    alert(`Gagal simpan pertanyaan: ${err?.message || err}`);
  }
};

  const shuffleQuestions = async () => {
    if (!session?.questions?.length) return;
    const sessionRef = doc(db, 'artifacts', appId, 'public', 'data', 'sessions', sessionId);
    const shuffled = [...session.questions].sort(() => Math.random() - 0.5);
    await updateDoc(sessionRef, { questions: shuffled });
  };

  const copyRoomLink = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('room', sessionId);
      navigator.clipboard?.writeText(url.toString());
      setCopyHint('Link tersalin!');
      setTimeout(() => setCopyHint(''), 2000);
    } catch (e) {}
  };

  const toggleReady = async () => {
    const sessionRef = doc(db, 'artifacts', appId, 'public', 'data', 'sessions', sessionId);
    const newReady = isReady
      ? (session.readyUsers || []).filter(id => id !== user.uid)
      : [...(session.readyUsers || []), user.uid];

    const update = { readyUsers: newReady };
    const totalParts = Object.keys(session.participants || {}).length;

    if (newReady.length >= totalParts && totalParts >= 1) {
      update.status = 'reveal';
      update.readyUsers = [];
      update.currentQuestionIndex = 0;
    }
    await updateDoc(sessionRef, update);
  };

  const handleAiChat = async () => {
    if (!aiInput.trim()) return;
    const msg = aiInput.trim();
    setAiInput('');
    const newHistory = [...aiMessages, { role: 'user', text: msg }];
    setAiMessages(newHistory);
    setIsAiTyping(true);
    const res = await callGemini(msg, aiMessages);
    setAiMessages([...newHistory, { role: 'model', text: res }]);
    setIsAiTyping(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="space-y-4">
        <Card className="p-6">
          <div className="flex justify-between items-start mb-4">
            <div>
              <h2 className="font-black text-[#1F1A1A] text-xl">Pertanyaan Rahasia</h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[10px] font-black bg-[#F8E2DA] text-[#9D5146] px-2 py-1 rounded-lg tracking-widest uppercase">
                  ID : {sessionId}
                </span>
                <button onClick={copyRoomLink} className="inline-flex items-center gap-1 text-[10px] font-black text-[#C26A5A] hover:text-[#9D5146] transition-colors border border-[#E7D8CB] px-2 py-1 rounded-lg" title="Salin link ruang">
                  <Copy className="w-3.5 h-3.5" />
                  Salin link
                </button>
                {copyHint && <span className="text-[10px] font-bold text-[#C26A5A]">{copyHint}</span>}
              </div>
            </div>
            {(session?.questions?.length ?? 0) > 1 && (
              <button onClick={shuffleQuestions} className="flex items-center gap-1.5 text-xs text-[#8A7F78] hover:text-[#9D5146] transition-colors border border-[#E7D8CB] hover:border-[#C26A5A]/40 px-2.5 py-1.5 rounded-xl">
                <Shuffle className="w-3.5 h-3.5" /> Acak
              </button>
            )}
          </div>

          <textarea
            value={inputQ}
            onChange={e => setInputQ(e.target.value)}
            placeholder="Tulis hal yang ingin kalian bahas..."
            className="w-full px-4 py-3 bg-[#F8F3EC] rounded-2xl h-32 outline-none border border-transparent focus:border-[#C26A5A]/40 resize-none font-medium text-sm text-[#2F2A2A] placeholder:text-[#B7AAA1] transition-colors"
          />
          <Button onClick={addQuestion} disabled={!inputQ.trim()} className="w-full mt-3">
            Simpan Pertanyaan
          </Button>
        </Card>

        {myQuestions.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-black text-[#A89B91] uppercase tracking-widest px-2">
              Pertanyaanmu ({myQuestions.length}) : Pertanyaan mu tidak dapat dilihat oleh orang lain
            </p>
            {myQuestions.map((q, i) => (
              <div key={q.id} className="flex items-start gap-3 bg-[#FFFDF9] border border-[#E7D8CB]/70 p-3.5 rounded-2xl">
                <span className="w-5 h-5 rounded-full bg-[#F8E2DA] text-[#9D5146] text-[10px] font-black flex items-center justify-center flex-shrink-0 mt-0.5">{i + 1}</span>
                <p className="text-sm font-medium text-[#2F2A2A] leading-snug">{q.text}</p>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 pt-4">
          {!hasMinQuestion && (
            <p className="text-xs text-[#8A7F78] text-center flex items-center justify-center gap-1.5 mb-2">
              <Info className="w-3.5 h-3.5" /> Tambah minimal 1 pertanyaan dulu
            </p>
          )}
          <Button onClick={toggleReady} variant={isReady ? 'success' : 'primary'} disabled={!hasMinQuestion} className="w-full py-3" size="lg">
            {isReady ? <><CheckCircle2 className="w-5 h-5" /> Kamu sudah siap</> : <><CheckCircle2 className="w-5 h-5" /> Siap Mulai</>}
          </Button>
          {isReady && <p className="text-xs text-center text-[#8A7F78] animate-pulse">Menunggu peserta lain...</p>}
        </div>
      </div>

      <div className="flex flex-col bg-[#2F2A2A] rounded-3xl overflow-hidden min-h-[450px]">
        <div className="px-5 py-4 flex items-center gap-2.5 border-b border-white/10">
          <div className="w-7 h-7 rounded-xl bg-[#E7BFA8]/15 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-[#E7BFA8]" />
          </div>
          <span className="font-bold text-sm text-[#FFFDF9] tracking-tight">Pemandu Pertanyaan</span>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {aiMessages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center gap-3 py-16">
              <Sparkles className="w-8 h-8 text-[#8A7F78]" />
              <p className="text-[#D7C7BA] text-sm">Ceritain konteks atau topiknya, nanti aku bantu cari arah pertanyaan.</p>
            </div>
          )}
          {aiMessages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[88%] px-4 py-3 rounded-2xl text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-[#C26A5A] text-white rounded-br-md' : 'bg-white/10 text-[#F8F3EC] rounded-bl-md'}`}>
                {m.text}
              </div>
            </div>
          ))}
          {isAiTyping && <div className="flex items-center gap-2 text-xs text-[#E7BFA8]"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Merangkai kata...</div>}
          <div ref={aiEndRef} />
        </div>
        <div className="p-4 border-t border-white/10 flex gap-2">
          <input type="text" placeholder="Contoh: masa depan, uang, komunikasi..." className="flex-1 bg-white/10 text-[#F8F3EC] px-4 py-2 rounded-xl outline-none text-sm border border-transparent focus:border-[#E7BFA8]/50 transition-colors placeholder:text-[#B7AAA1]" value={aiInput} onChange={e => setAiInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAiChat()} />
          <button onClick={handleAiChat} disabled={!aiInput.trim() || isAiTyping} className="bg-[#C26A5A] hover:bg-[#A9584B] disabled:opacity-40 text-white w-10 h-10 rounded-xl flex items-center justify-center transition-colors"><Send className="w-4 h-4" /></button>
        </div>
      </div>
    </div>
  );
};

const RevealPhase = ({ session, user, sessionId }) => {
  const [summaryText, setSummaryText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const q = session?.questions?.[session.currentQuestionIndex];
  const qId = q?.id;
  const totalParts = Object.keys(session?.participants || {}).length;
  const sessionRef = doc(db, 'artifacts', appId, 'public', 'data', 'sessions', sessionId);
  const questionRound = qId ? session?.rounds?.[qId] : null;
  const currentRound = questionRound?.currentRound || 1;
  const notes = questionRound?.notes?.[currentRound] || {};
  const decisions = questionRound?.decisions?.[currentRound] || {};
  const reactions = questionRound?.reactions?.[currentRound] || {};
  const mySummary = notes[user.uid];
  const myDecision = decisions[user.uid];
  const allSubmitted = Object.keys(session?.participants || {}).every(uid => notes[uid]);
  const decidedCount = Object.keys(decisions).length;

  const submitSummary = async () => {
    if (!summaryText.trim() || !qId) return;
    setIsSubmitting(true);
    await updateDoc(sessionRef, {
      [`rounds.${qId}.currentRound`]: currentRound,
      [`rounds.${qId}.notes.${currentRound}.${user.uid}`]: summaryText.trim(),
    });
    setSummaryText('');
    setIsSubmitting(false);
  };

  const toggleRoundReaction = async (emoji) => {
    if (!qId || !allSubmitted) return;
    const current = reactions[user.uid];
    await updateDoc(sessionRef, {
      [`rounds.${qId}.reactions.${currentRound}.${user.uid}`]: current === emoji ? null : emoji,
    });
  };

  const submitDecision = async (decision) => {
    if (!qId || !allSubmitted) return;

    await updateDoc(sessionRef, {
      [`rounds.${qId}.decisions.${currentRound}.${user.uid}`]: decision,
    });

    const latestSnap = await getDoc(sessionRef);
    const latest = latestSnap.data();
    const latestRound = latest?.rounds?.[qId]?.currentRound || currentRound;
    const latestDecisions = latest?.rounds?.[qId]?.decisions?.[latestRound] || {};
    const participantIds = Object.keys(latest?.participants || {});
    const everyoneDecided = participantIds.every(uid => latestDecisions[uid]);

    if (!everyoneDecided) return;

    const shouldDiscussAgain = Object.values(latestDecisions).includes('discuss_again');
    if (shouldDiscussAgain) {
      await updateDoc(sessionRef, {
        [`rounds.${qId}.currentRound`]: latestRound + 1,
      });
      return;
    }

    if (latest.currentQuestionIndex < latest.questions.length - 1) {
      await updateDoc(sessionRef, {
        currentQuestionIndex: latest.currentQuestionIndex + 1,
      });
    } else {
      await updateDoc(sessionRef, {
        status: 'summary',
      });
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-20">
      <div className="flex items-center justify-center gap-2">
        {session?.questions?.map((_, i) => (
          <div key={i} className={`rounded-full transition-all ${i === session.currentQuestionIndex ? 'w-6 h-2 bg-[#C26A5A]' : i < session.currentQuestionIndex ? 'w-2 h-2 bg-[#E7BFA8]' : 'w-2 h-2 bg-[#E7D8CB]'}`} />
        ))}
        <span className="text-xs text-[#8A7F78] ml-2">{session.currentQuestionIndex + 1} / {session.questions?.length}</span>
      </div>

      <div className="flex items-center justify-center gap-2 text-xs text-[#8A7F78] bg-[#FFFDF9] border border-[#E7D8CB] rounded-full px-4 py-2 w-fit mx-auto">
        <EyeOff className="w-3.5 h-3.5 text-[#C26A5A]" /> Ronde {currentRound}
      </div>

      <Card className="py-16 px-8 text-center border-[#E7BFA8]/70 bg-gradient-to-b from-[#FFFDF9] to-[#F8E2DA]/40">
        <p className="text-2xl font-black text-[#2F2A2A] leading-snug">"{q?.text}"</p>
      </Card>

      {!mySummary ? (
        <div className="space-y-3">
          <div className="text-center space-y-1">
            <p className="text-sm font-bold text-[#2F2A2A]">Diskusikan pertanyaan ini secara langsung.</p>
            <p className="text-xs text-[#8A7F78]">Kalau sudah selesai, tulis hasil diskusi yang kamu tangkap.</p>
          </div>
          <textarea value={summaryText} onChange={e => setSummaryText(e.target.value)} placeholder="Apa yang kamu tangkap dari obrolan tadi?" className="w-full px-5 py-4 bg-[#FFFDF9] border border-[#E7D8CB] rounded-2xl h-36 outline-none focus:border-[#C26A5A]/50 resize-none font-medium text-sm text-[#2F2A2A] shadow-inner placeholder:text-[#B7AAA1]" />
          <Button onClick={submitSummary} disabled={!summaryText.trim()} isLoading={isSubmitting} className="w-full py-3" size="lg">Kirim Kesimpulan</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="text-[10px] font-black text-[#A89B91] uppercase tracking-widest mb-2 px-1">Kesimpulanmu</p>
            <div className="px-5 py-4 bg-[#F8E2DA] border border-[#E7BFA8]/70 rounded-2xl text-[#7A3F37] italic font-medium text-sm">"{mySummary}"</div>
          </div>
          {allSubmitted ? (
            <div className="space-y-4">
              {Object.entries(session.participants).filter(([uid]) => uid !== user.uid).map(([uid, p]) => (
                <div key={uid}>
                  <p className="text-[10px] font-black text-[#A89B91] uppercase tracking-widest mb-2 px-1">Kesimpulan {p.name}</p>
                  <div className="px-5 py-4 bg-[#FFFDF9] border border-[#E7D8CB] rounded-2xl text-[#2F2A2A] italic font-medium text-sm">"{notes[uid]}"</div>
                </div>
              ))}

              <div className="bg-[#FFFDF9] border border-[#E7D8CB] rounded-3xl p-5 space-y-4">
                <div>
                  <p className="font-black text-[#2F2A2A] text-sm">Sudah selaras?</p>
                  <p className="text-xs text-[#8A7F78] mt-1">Kalau ada yang perlu dibahas kembali, maka dapat memilih "bahas lagi".</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {REACTIONS.map(({ emoji, label }) => (
                    <button key={emoji} onClick={() => toggleRoundReaction(emoji)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-all ${reactions[user.uid] === emoji ? 'bg-[#F8E2DA] border-[#C26A5A]/40 text-[#9D5146]' : 'bg-[#FFFDF9] text-[#8A7F78] border-[#E7D8CB]'}`}>
                      {emoji} {label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button onClick={() => submitDecision('discuss_again')} variant={myDecision === 'discuss_again' ? 'success' : 'secondary'} disabled={!!myDecision} className="w-full">
                    <RefreshCcw className="w-4 h-4" /> Bahas Lagi
                  </Button>
                  <Button onClick={() => submitDecision('continue')} variant={myDecision === 'continue' ? 'success' : 'primary'} disabled={!!myDecision} className="w-full">
                    <ArrowRight className="w-4 h-4" /> Lanjut
                  </Button>
                </div>

                {myDecision && <p className="text-xs text-center text-[#8A7F78]">Menunggu keputusan peserta lain... ({decidedCount}/{totalParts})</p>}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 text-xs text-[#8A7F78] py-4"><Loader2 className="w-4 h-4 animate-spin" /> Menunggu semua peserta menulis kesimpulan...</div>
          )}
        </div>
      )}
    </div>
  );
};

const SummaryPhase = ({ session, user, sessionId }) => {
  const parts = Object.entries(session.participants || {}).sort((a, b) => a[1].joinedAt - b[1].joinedAt);
  const getRounds = (qId) => {
    const roundState = session?.rounds?.[qId];
    const notes = roundState?.notes || {};
    return Object.keys(notes).sort((a, b) => Number(a) - Number(b));
  };

  const exportSummary = () => {
    const lines = [`# MindLink : Sesi ${sessionId}\n`, `Tanggal: ${new Date().toLocaleDateString()}\n\n`];
    (session.questions || []).forEach((q, i) => {
      lines.push(`${i + 1}. "${q.text}"\n`);
      const rounds = getRounds(q.id);
      rounds.forEach(round => {
        lines.push(`\nRonde ${round}\n`);
        Object.entries(session.participants).forEach(([uid, p]) => {
          const note = session.rounds?.[q.id]?.notes?.[round]?.[uid] || '---';
          const decision = session.rounds?.[q.id]?.decisions?.[round]?.[uid];
          const reaction = session.rounds?.[q.id]?.reactions?.[round]?.[uid];
          lines.push(`- ${p.name}: ${note}${reaction ? ` ${reaction}` : ''}${decision ? ` (${decision === 'continue' ? 'lanjut' : 'bahas lagi'})` : ''}\n`);
        });
      });
      lines.push('\n');
    });
    const blob = new Blob([lines.join('')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mindlink-${sessionId}.txt`;
    a.click();
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-24">
      <div className="text-center space-y-2 pt-4">
        <h2 className="text-3xl font-black text-[#2F2A2A]">Ringkasan Diskusi</h2>
        <p className="text-[#8A7F78] font-medium">{session.questions?.length} Pertanyaan : {parts.length} Peserta</p>
      </div>

      {(session.questions || []).map((q, idx) => (
        <div key={q.id} className="relative bg-[#FFFDF9] rounded-[32px] p-8 border border-[#E7D8CB] shadow-sm">
          <div className="absolute -top-3 left-6 bg-[#2F2A2A] text-white text-[10px] font-black px-3 py-1 rounded-full">{idx + 1}</div>
          <p className="text-xl font-black text-[#2F2A2A] leading-snug mb-6">"{q.text}"</p>
          <div className="space-y-5">
            {getRounds(q.id).map(round => (
              <div key={round} className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black bg-[#F8E2DA] text-[#9D5146] px-2 py-1 rounded-lg uppercase tracking-widest">Ronde {round}</span>
                  {Number(round) > 1 && <span className="text-xs text-[#8A7F78]">hasil bahas lagi</span>}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {parts.map(([uid, p]) => {
                    const note = session.rounds?.[q.id]?.notes?.[round]?.[uid];
                    const reaction = session.rounds?.[q.id]?.reactions?.[round]?.[uid];
                    const decision = session.rounds?.[q.id]?.decisions?.[round]?.[uid];
                    return (
                      <div key={uid} className="flex flex-col gap-3 p-4 bg-[#F8F3EC] rounded-[24px]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Avatar photo={p.photo} name={p.name} gender={p.gender} size="sm" />
                            <p className="font-bold text-sm text-[#2F2A2A]">{p.name}</p>
                          </div>
                          {reaction && <span className="text-lg">{reaction}</span>}
                        </div>
                        <div className="bg-[#FFFDF9] p-3 rounded-xl text-sm italic text-[#2F2A2A]">"{note || 'Buntu'}"</div>
                        {decision && (
                          <span className={`text-[10px] font-black uppercase tracking-widest ${decision === 'continue' ? 'text-[#9D5146]' : 'text-[#7C6A92]'}`}>
                            {decision === 'continue' ? 'Lanjut' : 'Bahas lagi'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      <div className="pt-4 flex flex-col items-center gap-3">
        <p className="text-[#8A7F78] text-xs text-center">Sesi selesai : simpan ringkasan kalau kamu ingin membacanya lagi.</p>
        <div className="flex gap-2">
          <Button onClick={exportSummary} variant="secondary" size="sm"><FileDown className="w-4 h-4" /> Export</Button>
          <Button onClick={() => {
            localStorage.removeItem(LAST_SESSION_KEY);
            window.location.href = window.location.origin + window.location.pathname;
          }} variant="outline" size="sm"><RotateCcw className="w-4 h-4" /> Sesi Baru</Button>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// Main Application
// ============================================================

export default function App() {
  const urlRoomId = getRoomIdFromUrl();
  const storedSession = getStoredSession();
  const shouldRestoreStoredSession = storedSession?.sessionId && (!urlRoomId || urlRoomId === storedSession.sessionId);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(shouldRestoreStoredSession ? storedSession.profile : null);
  const [sessionId, setSessionId] = useState(shouldRestoreStoredSession ? storedSession.sessionId : null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      try {
        const initialAuthToken = import.meta.env.VITE_INITIAL_AUTH_TOKEN;
        if (initialAuthToken) {
          await signInWithCustomToken(auth, initialAuthToken);
        } else {
          await signInAnonymously(auth);
        }
      } catch (e) {
        await signInAnonymously(auth);
      }
    };
    initAuth();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!user || !sessionId || !profile) return;
    const sessionRef = doc(db, 'artifacts', appId, 'public', 'data', 'sessions', sessionId);
    const participantData = { name: profile.name, gender: profile.gender, photo: profile.photo, joinedAt: Date.now() };

    const setup = async () => {
      const snap = await getDoc(sessionRef);
      if (!snap.exists()) {
        await setDoc(sessionRef, { id: sessionId, status: 'prep', questions: [], readyUsers: [], reflections: {}, reactions: {}, rounds: {}, participants: { [user.uid]: participantData }, currentQuestionIndex: 0 });
      } else {
        const existing = snap.data();
        const existingParticipant = existing.participants?.[user.uid];
        await updateDoc(sessionRef, {
          [`participants.${user.uid}`]: {
            ...participantData,
            joinedAt: existingParticipant?.joinedAt || Date.now(),
          },
        });
      }
    };
    setup();

    return onSnapshot(sessionRef, (s) => {
      if (s.exists()) setSession(s.data());
    }, () => {});
  }, [user, sessionId, profile]);

  const handleEntry = (prof, roomId) => {
    const nextSessionId = roomId || Math.random().toString(36).substring(2, 8).toUpperCase();
    setProfile(prof);
    setSessionId(nextSessionId);
    try {
      localStorage.setItem(LAST_SESSION_KEY, JSON.stringify({ profile: prof, sessionId: nextSessionId }));
      const url = new URL(window.location.href);
      url.searchParams.set('room', nextSessionId);
      window.history.replaceState({}, '', url.toString());
    } catch {}
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-[#F8F3EC]"><Loader2 className="text-[#C26A5A] w-8 h-8 animate-spin" /></div>;
  if (!profile) return <ProfileSetup onEntry={handleEntry} initialRoomId={urlRoomId} />;
  if (!session) return <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F8F3EC]"><Loader2 className="text-[#C26A5A] w-8 h-8 animate-spin" /><p className="text-sm text-[#8A7F78]">Menghubungkan ruang...</p></div>;

  return (
    <div className="min-h-screen bg-[#F8F3EC] text-[#2F2A2A] font-sans">
      <nav className="sticky top-0 z-30 bg-[#FFFDF9]/90 backdrop-blur-md border-b border-[#E7D8CB] px-6 py-3">
        <div className="max-w-5xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-2 cursor-pointer" onClick={() => window.location.reload()}>
            <MindLinkMark className="w-7 h-7" />
            <span className="font-black text-xl tracking-tighter text-[#2F2A2A]">MindLink</span>
          </div>
          <div className="flex items-center gap-4">
            <PhaseIndicator status={session.status} />
            <SyncStatus session={session} />
          </div>
        </div>
      </nav>
      <main className="max-w-5xl mx-auto p-6">
        {session.status === 'prep' && <PrepPhase session={session} user={user} sessionId={sessionId} />}
        {session.status === 'reveal' && <RevealPhase session={session} user={user} sessionId={sessionId} />}
        {session.status === 'summary' && <SummaryPhase session={session} user={user} sessionId={sessionId} />}
      </main>
    </div>
  );
}
