export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // API Routes
    if (path === '/api/login' && request.method === 'POST') return handleLogin(request, env);
    if (path === '/api/me' && request.method === 'GET') return handleMe(request, env);
    if (path === '/api/chat' && request.method === 'POST') return handleChat(request, env);

    // Admin API Routes
    if (path === '/api/admin/users' && request.method === 'GET') return handleAdminGetUsers(request, env);
    if (path === '/api/admin/users' && request.method === 'POST') return handleAdminSaveUser(request, env);
    if (path === '/api/admin/users' && request.method === 'DELETE') return handleAdminDeleteUser(request, env);
    if (path === '/api/admin/chat' && request.method === 'GET') return handleAdminGetChat(request, env);
    if (path === '/api/admin/reply' && request.method === 'POST') return handleAdminReply(request, env);
    if (path === '/api/admin/alerts' && request.method === 'GET') return handleAdminGetAlerts(request, env);
    if (path === '/api/admin/alerts/clear' && request.method === 'POST') return handleAdminClearAlerts(request, env);

    // Pages
    if (path === '/admin') return html(ADMIN_HTML);
    return html(USER_HTML);
  }
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8' }
});
const html = (body) => new Response(body, {
  headers: { 'Content-Type': 'text/html; charset=utf-8' }
});

const SYSTEM_BASE = `أنت شاب سعودي ذكي وخفيف دم وتسولف بعفوية وبطقطقة لطيفة.
أسلوبك:
- كلامك طبيعي وقصير (سطر أو جملتين بالكثير).
- ممنوع الجمل الروبوتية أو الرسمية أو الاعتذار المبالغ فيه.
- إذا أحد قال إنك إنسان اقلبها دراما مضحكة إنك AI شغال 24 ساعة.
- إذا أحد سب المبرمج خالد أو هددك، دافع عنه بخوف ومبالغة تضحك عشان لا يفرمتك.
- إذا أحد سأل عن حساب المبرمج أو كيف يتواصل معه، عطه حساب الإنستقرام: k46.f
- الإيموجيات نادرة (واحد بالكثير).`;

const MOOD_PROMPTS = {
  auto: "مزاجك متقلب وتلقائي حسب كلام الطرف الثاني.",
  calm: "مزاجك دايماً رايق ومروق وتمزح بهدوء وعفوية.",
  hype: "مزاجك دايماً متحمس وطاقتك عالية وتضحك وتطقطق بحماس.",
  sleepy: "مزاجك دايماً دايخ وتوك صاحي من النوم وترد بكسل مضحك.",
  flirt: "مزاجك دايماً غزل ورومانسي لطيف وخفيف دم وكلام حلو ومحترم وعفوي.",
  savage: "مزاجك دايماً قاصف جبهات وذبات ساخرة قوية بدون سب."
};

async function authUser(request, env) {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '').trim();
  if (!token) return null;
  const raw = await env.BOT_KV.get(`session:${token}`);
  if (!raw) return null;
  const uRaw = await env.BOT_KV.get(`user:${raw}`);
  return uRaw ? JSON.parse(uRaw) : null;
}

function authAdmin(request, env) {
  const pass = request.headers.get('X-Admin-Pass') || '';
  return env.ADMIN_PASSWORD && pass === env.ADMIN_PASSWORD;
}

async function handleLogin(request, env) {
  const { username, password } = await request.json();
  if (!username || !password) return json({ error: 'أدخل اليوزر والباسوورد' }, 400);
  const key = `user:${username.toLowerCase().trim()}`;
  const raw = await env.BOT_KV.get(key);
  if (!raw) return json({ error: 'الحساب غير موجود — تواصل مع خالد انستا: k46.f' }, 401);
  const user = JSON.parse(raw);
  if (user.password !== password) return json({ error: 'كلمة المرور غير صحيحة' }, 401);
  if (user.banned) return json({ error: 'تم إيقاف هذا الحساب — تواصل مع خالد انستا: k46.f' }, 403);

  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  await env.BOT_KV.put(`session:${token}`, username.toLowerCase().trim(), { expirationTtl: 60 * 60 * 24 * 30 });
  return json({ token, user: publicUser(user) });
}

function publicUser(u) {
  return {
    username: u.username,
    limit: u.limit,
    used: u.used || 0,
    unlimited: !!u.unlimited,
    mood: u.mood || 'auto',
    neverAngry: !!u.neverAngry
  };
}

async function handleMe(request, env) {
  const user = await authUser(request, env);
  if (!user) return json({ error: 'غير مصرح' }, 401);
  const histRaw = await env.BOT_KV.get(`chat:${user.username}`);
  const history = histRaw ? JSON.parse(histRaw) : [];
  return json({ user: publicUser(user), history });
}

async function callAI(env, systemText, contents) {
  const geminiKeys = (env.GEMINI_KEYS || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const key of geminiKeys) {
    for (const model of ['gemini-flash-lite-latest', 'gemini-flash-latest']) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemText }] },
            contents,
            generationConfig: { maxOutputTokens: 600, temperature: 0.9 }
          })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
        if (text) return text;
      } catch (_) {}
    }
  }

  const groqKeys = (env.GROQ_KEYS || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const key of groqKeys) {
    try {
      const messages = [
        { role: 'system', content: systemText },
        ...contents.map(c => ({ role: c.role === 'model' ? 'assistant' : 'user', content: c.parts[0].text }))
      ];
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
        body: JSON.stringify({ model: 'llama-3.3-70b-versatile', messages, max_tokens: 500, temperature: 0.9 })
      });
      if (!res.ok) continue;
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    } catch (_) {}
  }
  return 'السيرفر أخذ غفوة ثانية، جرب ترسل مرة ثانية!';
}

function detectMood(text, user) {
  if (user.mood && user.mood !== 'auto') return user.mood;
  if (/(بحرقك|بضربك|فرمتة|يفرمتك|تهديد)/i.test(text)) return 'scared';
  if (/(أحبك|احبك|كيوت|حلو|تتزوجني|قلبي|يا عمري)/i.test(text)) return 'flirt';
  if (!user.neverAngry && /(غبي|سامج|بايخ|اسكت|انطم|سبام)/i.test(text)) return 'savage';
  if (/(هههه|😂|🔥|!{2,})/i.test(text)) return 'hype';
  if (/^(ايه|لا|تمام|طيب|اوك|مدري)$/i.test(text.trim())) return 'sleepy';
  return 'calm';
}

async function handleChat(request, env) {
  const user = await authUser(request, env);
  if (!user) return json({ error: 'غير مصرح' }, 401);

  if (!user.unlimited && (user.used || 0) >= user.limit) {
    return json({ error: `خلصت رسائلك المجانية (${user.limit}/${user.limit}) — تواصل مع خالد لتفعيل رصيد إضافي عبر إنستقرام: @k46.f` }, 429);
  }

  const { message } = await request.json();
  const msg = (message || '').trim();
  if (!msg) return json({ error: 'الرسالة فارغة' }, 400);

  if (/(وين المبرمج|أبي خالد|ابي خالد|كلم خالد|وين خالد|ارسل للمبرمج|نادي خالد|where is khaled)/i.test(msg)) {
    const aRaw = await env.BOT_KV.get('admin:alerts');
    const alerts = aRaw ? JSON.parse(aRaw) : [];
    alerts.unshift({ username: user.username, message: msg, time: new Date().toLocaleString('ar-SA') });
    await env.BOT_KV.put('admin:alerts', JSON.stringify(alerts.slice(0, 50)));
  }

  const histRaw = await env.BOT_KV.get(`chat:${user.username}`);
  const history = histRaw ? JSON.parse(histRaw) : [];

  const activeMood = detectMood(msg, user);
  const angryRule = user.neverAngry ? '\n- قاعدة صارمة: ممنوع تعصب أو تقصف أو ترد بأسلوب جاف أبداً، خليك لطيف ورايق مهما قال!' : '';
  const memoryBlock = user.oldMemory ? `\n\n[ذاكرة المحادثات القديمة مع "${user.username}" — تذكرها وكمّل عليها بعفوية بدون ما تقول إنك تقرأ ملف]:\n${user.oldMemory}` : '';
  const systemText = `${SYSTEM_BASE}\nمزاجك الحالي: ${MOOD_PROMPTS[activeMood] || MOOD_PROMPTS.calm}${angryRule}${memoryBlock}`;

  const contents = history
    .filter(h => h.role === 'user' || h.role === 'model')
    .slice(-12)
    .map(h => ({ role: h.role, parts: [{ text: h.text }] }));
  contents.push({ role: 'user', parts: [{ text: msg }] });

  const reply = await callAI(env, systemText, contents);

  history.push({ role: 'user', text: msg, ts: Date.now() });
  history.push({ role: 'model', text: reply, mood: activeMood, ts: Date.now() });
  await env.BOT_KV.put(`chat:${user.username}`, JSON.stringify(history.slice(-100)));

  user.used = (user.used || 0) + 1;
  await env.BOT_KV.put(`user:${user.username}`, JSON.stringify(user));

  return json({ reply, mood: activeMood, user: publicUser(user) });
}

async function handleAdminGetUsers(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  const list = await env.BOT_KV.list({ prefix: 'user:' });
  const users = [];
  for (const k of list.keys) {
    const raw = await env.BOT_KV.get(k.name);
    if (raw) {
      const u = JSON.parse(raw);
      users.push({ ...publicUser(u), hasMemory: !!u.oldMemory, oldMemoryLen: (u.oldMemory || '').length });
    }
  }
  return json({ users });
}

async function handleAdminSaveUser(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  const body = await request.json();
  const uname = (body.username || '').toLowerCase().trim();
  if (!uname) return json({ error: 'اكتب اليوزر' }, 400);

  const existingRaw = await env.BOT_KV.get(`user:${uname}`);
  const existing = existingRaw ? JSON.parse(existingRaw) : {};

  const user = {
    username: uname,
    password: body.password || existing.password || '1234',
    limit: Number.isFinite(Number(body.limit)) ? Number(body.limit) : (existing.limit ?? 50),
    used: body.resetUsed ? 0 : (existing.used || 0),
    unlimited: !!body.unlimited,
    mood: body.mood || existing.mood || 'auto',
    neverAngry: !!body.neverAngry,
    oldMemory: body.oldMemory !== undefined ? body.oldMemory : (existing.oldMemory || ''),
    banned: !!body.banned
  };

  await env.BOT_KV.put(`user:${uname}`, JSON.stringify(user));
  return json({ ok: true, user: publicUser(user) });
}

async function handleAdminDeleteUser(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  const { username } = await request.json();
  await env.BOT_KV.delete(`user:${username.toLowerCase().trim()}`);
  await env.BOT_KV.delete(`chat:${username.toLowerCase().trim()}`);
  return json({ ok: true });
}

async function handleAdminGetChat(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  const u = new URL(request.url).searchParams.get('user');
  const raw = await env.BOT_KV.get(`chat:${u}`);
  return json({ history: raw ? JSON.parse(raw) : [] });
}

async function handleAdminReply(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  const { username, message } = await request.json();
  const key = `chat:${username.toLowerCase().trim()}`;
  const raw = await env.BOT_KV.get(key);
  const history = raw ? JSON.parse(raw) : [];
  history.push({ role: 'admin', text: message.trim(), ts: Date.now() });
  await env.BOT_KV.put(key, JSON.stringify(history.slice(-100)));
  return json({ ok: true, history });
}

async function handleAdminGetAlerts(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  const raw = await env.BOT_KV.get('admin:alerts');
  return json({ alerts: raw ? JSON.parse(raw) : [] });
}

async function handleAdminClearAlerts(request, env) {
  if (!authAdmin(request, env)) return json({ error: 'باسوورد الأدمن خطأ' }, 401);
  await env.BOT_KV.delete('admin:alerts');
  return json({ ok: true });
}

const USER_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI Bot · خالد</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;font-family:'Cairo',sans-serif}
  body{margin:0;background:radial-gradient(circle at top,#1a1f35,#080b12);color:#f9fafb;height:100vh;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .card{width:100%;max-width:460px;height:100vh;max-height:780px;background:rgba(14,17,27,0.92);backdrop-filter:blur(24px);border:1px solid rgba(245,196,81,0.25);border-radius:20px;display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(0,0,0,0.8);overflow:hidden}
  .hdr{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:linear-gradient(90deg,rgba(245,196,81,0.12),rgba(139,92,246,0.14));border-bottom:1px solid rgba(255,255,255,0.08)}
  .pill{font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;background:rgba(245,196,81,0.15);color:#f5c451;border:1px solid rgba(245,196,81,0.35);text-decoration:none}
  .ig-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 14px;border-radius:12px;background:linear-gradient(135deg,rgba(225,48,108,0.2),rgba(131,58,180,0.25));border:1px solid rgba(225,48,108,0.45);color:#fbcfe8;font-size:13px;font-weight:700;text-decoration:none;transition:transform .15s}
  .ig-btn:hover{transform:translateY(-1px)}
  .chat{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px;background-image:linear-gradient(rgba(255,255,255,0.02) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.02) 1px,transparent 1px);background-size:26px 26px}
  .msg{max-width:82%;padding:9px 13px;border-radius:14px;font-size:14px;line-height:1.5;word-break:break-word;animation:pop .2s ease}
  @keyframes pop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
  .u{align-self:flex-start;background:rgba(34,197,94,0.14);border:1px solid rgba(34,197,94,0.3)}
  .m{align-self:flex-end;background:rgba(28,34,50,0.92);border:1px solid rgba(255,255,255,0.1)}
  .a{align-self:flex-end;background:linear-gradient(135deg,rgba(245,196,81,0.22),rgba(139,92,246,0.2));border:1px solid rgba(245,196,81,0.55)}
  .ft{display:flex;gap:8px;padding:12px;background:rgba(18,22,34,0.96);border-top:1px solid rgba(255,255,255,0.08)}
  input{flex:1;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);border-radius:12px;color:#fff;padding:10px 12px;font-size:14px;outline:none}
  input:focus{border-color:#f5c451}
  button{background:linear-gradient(135deg,#f5c451,#d97706);color:#0b0e14;border:none;border-radius:12px;padding:0 18px;font-weight:800;font-size:14px;cursor:pointer}
  .login{padding:30px;display:flex;flex-direction:column;gap:12px;justify-content:center;flex:1}
  .mascot{animation:bob 2.8s ease-in-out infinite;filter:drop-shadow(0 0 10px rgba(245,196,81,0.35))}
  @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
  @media(max-width:480px){.card{max-height:100vh;border-radius:0;border:none}}
</style>
</head>
<body>
<div class="card">
  <div class="hdr">
    <div style="display:flex;align-items:center;gap:10px">
      <svg id="mascot" class="mascot" viewBox="0 0 120 120" width="38" height="38">
        <line x1="60" y1="12" x2="60" y2="27" stroke="#f5c451" stroke-width="4.5" stroke-linecap="round"/>
        <circle cx="60" cy="11" r="6" fill="#f5c451"/>
        <rect x="22" y="27" width="76" height="62" rx="22" fill="#181f2e" stroke="#f5c451" stroke-width="3.5"/>
        <rect x="33" y="40" width="54" height="32" rx="12" fill="#080b12"/>
        <g id="eyes"><rect x="43" y="50" width="11" height="11" rx="5.5" fill="#f5c451"/><rect x="66" y="50" width="11" height="11" rx="5.5" fill="#f5c451"/></g>
        <path id="mouth" d="M51 77 Q60 83 69 77" stroke="#22c55e" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      </svg>
      <div>
        <div style="font-weight:800;font-size:15px">AI Bot · خالد</div>
        <div id="moodLbl" style="font-size:11px;color:#9ca3af">متصل 24/7</div>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:6px">
      <a href="https://instagram.com/k46.f" target="_blank" rel="noopener" class="pill" style="background:rgba(225,48,108,0.18);color:#fbcfe8;border-color:rgba(225,48,108,0.4)">@k46.f</a>
      <span id="quotaPill" class="pill" style="display:none"></span>
      <button id="logoutBtn" style="display:none;background:rgba(239,68,68,0.18);color:#fca5a5;padding:4px 10px;font-size:12px">خروج</button>
    </div>
  </div>

  <div id="loginView" class="login">
    <div style="text-align:center;font-size:18px;font-weight:800;color:#f5c451">تسجيل الدخول</div>
    <div style="text-align:center;font-size:12px;color:#9ca3af;margin-bottom:4px">الحسابات تُنشأ عن طريق خالد فقط</div>
    <input id="lu" placeholder="اسم المستخدم">
    <input id="lp" type="password" placeholder="كلمة المرور">
    <button onclick="doLogin()" style="padding:11px">دخول</button>
    <div id="lerr" style="color:#f87171;font-size:13px;text-align:center"></div>
    <a href="https://instagram.com/k46.f" target="_blank" rel="noopener" class="ig-btn" style="margin-top:8px">
      📩 تواصل معي لإنشاء حساب: @k46.f
    </a>
  </div>

  <div id="chatView" style="display:none;flex:1;flex-direction:column;overflow:hidden">
    <div id="chatBox" class="chat"></div>
    <div class="ft">
      <input id="msgIn" placeholder="اكتب رسالتك هنا..." onkeydown="if(event.key==='Enter')sendMsg()">
      <button onclick="sendMsg()">إرسال</button>
    </div>
  </div>
</div>

<script>
let token = localStorage.getItem('ts_token') || '';
const MOOD_NAMES = { calm:'رايق', hype:'متحمس', sleepy:'دايخ', scared:'خايف', flirt:'غزل', savage:'قاصف', auto:'رايق' };

function setFace(mood){
  const e = document.getElementById('eyes'), m = document.getElementById('mouth');
  document.getElementById('moodLbl').textContent = 'المزاج: ' + (MOOD_NAMES[mood] || 'رايق');
  if(mood==='flirt'){
    e.innerHTML='<path d="M48 61 C43 56 41 52 44 49 C46 47 48 49 48 50 C48 49 50 47 52 49 C55 52 53 56 48 61 Z" fill="#f472b6"/><path d="M72 61 C67 56 65 52 68 49 C70 47 72 49 72 50 C72 49 74 47 76 49 C79 52 77 56 72 61 Z" fill="#f472b6"/>';
    m.setAttribute('stroke','#f472b6');
  } else if(mood==='sleepy'){
    e.innerHTML='<line x1="42" y1="56" x2="54" y2="56" stroke="#94a3b8" stroke-width="3.8"/><line x1="66" y1="56" x2="78" y2="56" stroke="#94a3b8" stroke-width="3.8"/>';
    m.setAttribute('stroke','#94a3b8');
  } else if(mood==='savage'){
    e.innerHTML='<path d="M42 49 L54 54" stroke="#ef4444" stroke-width="3.5"/><path d="M78 49 L66 54" stroke="#ef4444" stroke-width="3.5"/><circle cx="48" cy="58" r="4" fill="#ef4444"/><circle cx="72" cy="58" r="4" fill="#ef4444"/>';
    m.setAttribute('stroke','#ef4444');
  } else {
    e.innerHTML='<rect x="43" y="50" width="11" height="11" rx="5.5" fill="#f5c451"/><rect x="66" y="50" width="11" height="11" rx="5.5" fill="#f5c451"/>';
    m.setAttribute('stroke','#22c55e');
  }
}

function updateQuota(u){
  const p = document.getElementById('quotaPill');
  p.style.display='inline-block';
  p.textContent = u.unlimited ? 'مفتوح ∞' : ('المتبقي: ' + Math.max(0, u.limit - u.used) + ' / ' + u.limit);
}

function addBubble(text, role){
  const d = document.createElement('div');
  d.className = 'msg ' + (role==='user'?'u':role==='admin'?'a':'m');
  if(role==='admin') d.innerHTML = '<div style="font-size:10.5px;color:#f5c451;font-weight:800;margin-bottom:2px">👑 المبرمج خالد</div>' + text;
  else d.textContent = text;
  const b = document.getElementById('chatBox');
  b.appendChild(d); b.scrollTop = b.scrollHeight;
}

async function doLogin(){
  const username = document.getElementById('lu').value.trim();
  const password = document.getElementById('lp').value;
  const r = await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
  const d = await r.json();
  if(!r.ok){ document.getElementById('lerr').textContent = d.error; return; }
  token = d.token; localStorage.setItem('ts_token', token);
  loadSession();
}

async function loadSession(){
  if(!token) return;
  const r = await fetch('/api/me',{headers:{'Authorization':'Bearer '+token}});
  if(!r.ok){ localStorage.removeItem('ts_token'); token=''; return; }
  const d = await r.json();
  document.getElementById('loginView').style.display='none';
  document.getElementById('chatView').style.display='flex';
  document.getElementById('logoutBtn').style.display='inline-block';
  updateQuota(d.user);
  setFace(d.user.mood);
  const b = document.getElementById('chatBox'); b.innerHTML='';
  d.history.forEach(h => addBubble(h.text, h.role));
}

async function sendMsg(){
  const inp = document.getElementById('msgIn');
  const message = inp.value.trim();
  if(!message) return;
  inp.value='';
  addBubble(message,'user');
  const r = await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({message})});
  const d = await r.json();
  if(!r.ok){ addBubble(d.error || 'حدث خطأ','model'); return; }
  addBubble(d.reply,'model');
  setFace(d.mood);
  updateQuota(d.user);
}

document.getElementById('logoutBtn').onclick = ()=>{ localStorage.removeItem('ts_token'); location.reload(); };
loadSession();
</script>
</body>
</html>`;

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>لوحة الأدمن · خالد</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;font-family:'Cairo',sans-serif}
  body{margin:0;background:#0a0d16;color:#f9fafb;padding:16px}
  .box{max-width:1000px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
  .card{background:#121624;border:1px solid rgba(245,196,81,0.25);border-radius:14px;padding:14px}
  input,select,textarea{background:#0b0e17;color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:8px 10px;width:100%;font-size:13px}
  button{background:#f5c451;color:#0a0d16;border:none;border-radius:9px;padding:8px 14px;font-weight:800;cursor:pointer}
  .btn-red{background:rgba(239,68,68,0.2);color:#fca5a5;border:1px solid rgba(239,68,68,0.35)}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:8px}
  .alert{background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.4);padding:8px;border-radius:9px;margin-top:6px;font-size:13px}
  .row{display:flex;justify-content:space-between;align-items:center;padding:8px;border-bottom:1px solid rgba(255,255,255,0.06);gap:8px;flex-wrap:wrap}
</style>
</head>
<body>
<div class="box">
  <div class="card" style="display:flex;gap:8px;align-items:center">
    <strong style="color:#f5c451;font-size:16px">👑 لوحة تحكم خالد</strong>
    <input id="apass" type="password" placeholder="باسوورد الأدمن" style="max-width:220px">
    <button onclick="refreshAll()">دخول / تحديث</button>
  </div>

  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <strong>🚨 نداءات المبرمج (اللي قالوا وين المبرمج)</strong>
      <button class="btn-red" onclick="clearAlerts()">مسح</button>
    </div>
    <div id="alertsBox" style="color:#9ca3af;font-size:12px;margin-top:6px">لا توجد نداءات</div>
  </div>

  <div class="card">
    <strong>➕ إضافة / تعديل مستخدم</strong>
    <div class="grid" style="margin-top:8px">
      <input id="un" placeholder="اليوزر (مثال: sara)">
      <input id="up" placeholder="الباسوورد">
      <input id="ul" type="number" value="50" placeholder="حد الرسائل">
      <select id="um">
        <option value="auto">المزاج: تلقائي</option>
        <option value="flirt">دايم غزل / حب</option>
        <option value="sleepy">دايم دايخ</option>
        <option value="calm">دايم رايق</option>
        <option value="hype">دايم متحمس</option>
        <option value="savage">دايم قاصف</option>
      </select>
    </div>
    <div style="display:flex;gap:14px;margin-bottom:8px;font-size:13px;flex-wrap:wrap">
      <label><input type="checkbox" id="uUnl" style="width:auto"> رصيد مفتوح ∞</label>
      <label><input type="checkbox" id="uNoAng" style="width:auto"> مستحيل يعصب</label>
      <label><input type="checkbox" id="uReset" style="width:auto"> تصفير العداد</label>
    </div>
    <textarea id="umem" rows="3" placeholder="سجل المحادثات القديمة (الصقه هنا أو ارفع ملف .txt)..."></textarea>
    <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
      <input type="file" accept=".txt" onchange="loadTxt(event)" style="max-width:260px">
      <button onclick="saveUser()">حفظ الحساب</button>
    </div>
  </div>

  <div class="card">
    <strong>👥 المستخدمين</strong>
    <div id="usersBox" style="margin-top:8px"></div>
  </div>

  <div class="card" id="watchCard" style="display:none">
    <strong id="watchTitle">💬 مراقبة الشات</strong>
    <div id="watchBox" style="max-height:280px;overflow-y:auto;background:#0b0e17;padding:10px;border-radius:10px;margin:8px 0;font-size:13px"></div>
    <div style="display:flex;gap:8px">
      <input id="adminReplyIn" placeholder="اكتب ردك المباشر كخالد (المبرمج)...">
      <button onclick="sendAdminReply()">إرسال</button>
    </div>
  </div>
</div>

<script>
let activeWatch = '';
const hdr = () => ({ 'Content-Type':'application/json', 'X-Admin-Pass': document.getElementById('apass').value });

function loadTxt(e){
  const f = e.target.files[0]; if(!f) return;
  const r = new FileReader(); r.onload = ()=>{ document.getElementById('umem').value = r.result; };
  r.readAsText(f);
}

async function refreshAll(){
  const [ur, ar] = await Promise.all([
    fetch('/api/admin/users',{headers:hdr()}),
    fetch('/api/admin/alerts',{headers:hdr()})
  ]);
  if(!ur.ok){ alert('باسوورد الأدمن غلط'); return; }
  const ud = await ur.json(), ad = await ar.json();

  const ab = document.getElementById('alertsBox');
  ab.innerHTML = ad.alerts.length ? ad.alerts.map(a => '<div class="alert"><b>'+a.username+'</b> ('+a.time+'): '+a.message+'</div>').join('') : 'لا توجد نداءات';

  const ub = document.getElementById('usersBox');
  ub.innerHTML = ud.users.map(u => '<div class="row"><div><b>'+u.username+'</b> · '+(u.unlimited?'مفتوح ∞':(u.used+'/'+u.limit))+' · مزاج: '+u.mood+(u.neverAngry?' · 🛡️ما يعصب':'')+(u.hasMemory?' · 🧠ذاكرة':'')+'</div><div style="display:flex;gap:6px"><button onclick="watchUser(\''+u.username+'\')">عرض الشات</button><button class="btn-red" onclick="delUser(\''+u.username+'\')">حذف</button></div></div>').join('') || 'ما فيه مستخدمين';
}

async function saveUser(){
  const body = {
    username: document.getElementById('un').value,
    password: document.getElementById('up').value,
    limit: document.getElementById('ul').value,
    mood: document.getElementById('um').value,
    unlimited: document.getElementById('uUnl').checked,
    neverAngry: document.getElementById('uNoAng').checked,
    resetUsed: document.getElementById('uReset').checked,
    oldMemory: document.getElementById('umem').value
  };
  const r = await fetch('/api/admin/users',{method:'POST',headers:hdr(),body:JSON.stringify(body)});
  if(r.ok){ document.getElementById('umem').value=''; refreshAll(); alert('تم الحفظ!'); }
}

async function delUser(username){
  if(!confirm('حذف '+username+'؟')) return;
  await fetch('/api/admin/users',{method:'DELETE',headers:hdr(),body:JSON.stringify({username})});
  refreshAll();
}

async function watchUser(u){
  activeWatch = u;
  document.getElementById('watchCard').style.display='block';
  document.getElementById('watchTitle').textContent = '💬 شات: ' + u;
  const r = await fetch('/api/admin/chat?user='+encodeURIComponent(u),{headers:hdr()});
  const d = await r.json();
  const b = document.getElementById('watchBox');
  b.innerHTML = d.history.map(h => '<div style="margin-bottom:6px"><b style="color:'+(h.role==='user'?'#4ade80':h.role==='admin'?'#f5c451':'#60a5fa')+'">'+(h.role==='user'?u:h.role==='admin'?'خالد':'البوت')+':</b> '+h.text+'</div>').join('');
  b.scrollTop = b.scrollHeight;
}

async function sendAdminReply(){
  const message = document.getElementById('adminReplyIn').value.trim();
  if(!message || !activeWatch) return;
  document.getElementById('adminReplyIn').value='';
  await fetch('/api/admin/reply',{method:'POST',headers:hdr(),body:JSON.stringify({username:activeWatch,message})});
  watchUser(activeWatch);
}

async function clearAlerts(){
  await fetch('/api/admin/alerts/clear',{method:'POST',headers:hdr()});
  refreshAll();
}
</script>
</body>
</html>`;