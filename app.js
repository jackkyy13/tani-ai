/**
 * ============================================================
 *  TaniAI — app.js (Vanilla JavaScript ES6+, tanpa framework)
 *  ------------------------------------------------------------
 *  - Login Google Identity Services (GIS), sesi di localStorage
 *  - Riwayat chat & konteks tanaman: hanya di HP pengguna
 *  - Kompresi foto via <canvas> (maks 900px, JPEG ~0.7)
 *  - Speech-to-Text bahasa Indonesia (Web Speech API, id-ID)
 *  - Komunikasi ke Google Apps Script: POST Content-Type
 *    text/plain;charset=utf-8 (menghindari preflight CORS)
 * ============================================================
 */

'use strict';

/* ================= 1. KONFIGURASI (WAJIB DIISI) ================= */

const CONFIG = {
  // URL Web App Google Apps Script (hasil Deploy → Web app). Contoh:
  // 'https://script.google.com/macros/s/AKfycb.../exec'
  GAS_URL: 'https://script.google.com/macros/s/AKfycbyopspVf432rJQr19TUfarwsMtZBHnXQzCiSBvc7RBT6s_drzWHfQsSlsMTbsgg3M7hVQ/exec',

  // OAuth Client ID dari Google Cloud Console (harus sama dengan
  // OAUTH_CLIENT_ID di Code.gs). Contoh:
  // '1234567890-abc123.apps.googleusercontent.com'
  GOOGLE_CLIENT_ID: '385962104398-uqpjhtteok2pov3332g0ckaq2cr8g4q5.apps.googleusercontent.com'
};

const IS_CONFIGURED =
  !CONFIG.GAS_URL.includes('PASTE_') &&
  !CONFIG.GOOGLE_CLIENT_ID.includes('PASTE_');

/* ========================= 2. STATE ============================ */

const LS_SESSION = 'taniai_session_v1'; // sesi login
const LS_HISTORY = 'taniai_history_v1'; // riwayat obrolan (lokal saja)
const LS_PLANT = 'taniai_plant_v1';     // konteks tanaman aktif

const MAX_STORE = 200;   // pesan maksimum disimpan di HP
const MAX_SEND = 20;     // riwayat maksimum dikirim ke AI (teks saja)
const IMG_MAX_PX = 900;  // sisi terpanjang foto setelah kompresi
const IMG_QUALITY = 0.7; // kualitas JPEG canvas

const state = {
  session: null,       // { token, exp, profile:{id,email,name,picture} }
  messages: [],        // { role:'user'|'ai', text, ts, imgThumb? }
  pendingImage: null,  // { base64, w, h, thumb }
  sending: false,
  listening: false,
  plant: ''
};

const mic = { rec: null, base: '' };

const $ = (id) => document.getElementById(id);

/* ========================= 3. INIT ============================= */

document.addEventListener('DOMContentLoaded', init);

function init() {
  bindEvents();
  setupSpeech();
  state.messages = loadHistory();
  state.plant = localStorage.getItem(LS_PLANT) || '';

  const sess = loadSession();
  if (sess) {
    state.session = sess;
    enterChat();
  } else {
    showScreen('login');
    renderPlantChip();
    if (!IS_CONFIGURED) $('configWarning').classList.remove('hidden');
  }
  whenGisReady(initGis);
  registerSW();
}

function registerSW() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline-only fitur, abaikan */ });
  }
}

/* ================= 4. LOGIN (Google Identity) ================== */

function whenGisReady(cb, tries = 0) {
  if (window.google && google.accounts && google.accounts.id) { cb(); return; }
  if (!IS_CONFIGURED) return; // tanpa client id, GIS tak bisa jalan
  if (tries > 40) { // ±10 detik
    $('gisFail').classList.remove('hidden');
    return;
  }
  setTimeout(() => whenGisReady(cb, tries + 1), 250);
}

function initGis() {
  try {
    google.accounts.id.initialize({
      client_id: CONFIG.GOOGLE_CLIENT_ID,
      callback: onGoogleCredential,
      cancel_on_tap_outside: true,
      auto_select: false
    });
    if (screenVisible('login')) renderGoogleButton();
  } catch (err) {
    console.error('GIS init gagal:', err);
  }
}

function renderGoogleButton() {
  if (!window.google || !google.accounts || !google.accounts.id) return;
  const el = $('googleBtn');
  if (!el || el.dataset.rendered === '1') return;
  el.dataset.rendered = '1';
  google.accounts.id.renderButton(el, {
    type: 'standard',
    theme: 'filled_blue',
    size: 'large',
    shape: 'pill',
    text: 'signin_with',
    logo_alignment: 'left',
    width: 300
  });
}

function onGoogleCredential(resp) {
  const token = resp && resp.credential;
  const payload = token ? decodeJwtPayload(token) : null;
  if (!payload || !payload.sub) {
    toast('Data masuk tidak bisa dibaca. Coba tekan tombol masuk lagi ya.', 'warn');
    return;
  }
  state.session = {
    token: token,
    exp: Number(payload.exp) || Math.floor(Date.now() / 1000) + 3500,
    profile: {
      id: payload.sub,
      email: payload.email || '',
      name: payload.name || 'Petani',
      picture: payload.picture || ''
    }
  };
  saveSession();
  enterChat();
  registerToServer(); // latar belakang, chat tetap bisa lanjut
}

async function registerToServer() {
  try {
    const data = await gasPost({ action: 'login', token: state.session.token }, 30000);
    if (data && data.ok) {
      toast(data.firstTime
        ? 'Pendaftaran berhasil. Selamat datang, ' + shortName() + '!'
        : 'Selamat datang kembali, ' + shortName() + '!');
    } else {
      toast((data && data.error) || 'Pendaftaran di server gagal dicatat.', 'warn');
    }
  } catch (err) {
    toast('Server pendaftaran tidak terjangkau. Cek sinyal / URL Web App.', 'warn');
  }
}

function shortName() {
  const p = state.session && state.session.profile;
  return p && p.name ? String(p.name).trim().split(/\s+/)[0] : 'Petani';
}

function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SESSION) || 'null');
    if (!s || !s.token || !s.profile) return null;
    if (!s.exp || s.exp * 1000 < Date.now() + 30000) return null; // kedaluwarsa
    return s;
  } catch (err) {
    return null;
  }
}

function saveSession() {
  try { localStorage.setItem(LS_SESSION, JSON.stringify(state.session)); } catch (err) { /* abaikan */ }
}

function sessionExpired() {
  try { localStorage.removeItem(LS_SESSION); } catch (err) { /* abaikan */ }
  state.session = null;
  removeTyping();
  showScreen('login');
  if (window.google && google.accounts && google.accounts.id) {
    try { google.accounts.id.disableAutoSelect(); } catch (err) { /* abaikan */ }
  }
  toast('Sesi masuk sudah habis. Silakan tekan tombol masuk lagi ya.', 'warn');
}

function logout() {
  askConfirm(
    'Keluar dari TaniAI?',
    'Riwayat obrolan tetap tersimpan di HP ini dan muncul lagi saat kamu masuk kembali.',
    'Ya, keluar',
    () => {
      if (window.google && google.accounts && google.accounts.id) {
        try { google.accounts.id.disableAutoSelect(); } catch (err) { /* abaikan */ }
      }
      try { localStorage.removeItem(LS_SESSION); } catch (err) { /* abaikan */ }
      state.session = null;
      stopListening();
      showScreen('login');
      renderGoogleButton();
      toast('Sudah keluar. Sampai jumpa di lahan!');
    }
  );
}

/* ================== 5. TAMPILAN & NAVIGASI ===================== */

function showScreen(name) {
  $('screen-login').classList.toggle('hidden', name !== 'login');
  $('screen-chat').classList.toggle('hidden', name !== 'chat');
}

function screenVisible(name) {
  return !$('screen-' + name).classList.contains('hidden');
}

function enterChat() {
  const p = state.session.profile;
  $('userLabel').textContent = p.name ? p.name : (p.email || 'Petani');
  showScreen('chat');
  renderPlantChip();
  renderChat();
}

function renderChat() {
  const list = $('chatList');
  list.innerHTML = '';
  state.messages.forEach((m) => list.appendChild(buildBubble(m)));
  $('emptyState').classList.toggle('hidden', state.messages.length > 0);
  scrollBottom();
}

function appendBubble(m) {
  $('emptyState').classList.add('hidden');
  $('chatList').appendChild(buildBubble(m));
  scrollBottom();
}

function buildBubble(m) {
  const wrap = document.createElement('div');
  wrap.className = m.role === 'user' ? 'flex flex-col items-end' : 'flex flex-col items-start';

  const bubble = document.createElement('div');
  bubble.className = m.role === 'user'
    ? 'max-w-[85%] rounded-2xl rounded-br-md bg-leaf text-white px-4 py-2.5 text-[15px] leading-relaxed shadow-sm'
    : 'max-w-[88%] rounded-2xl rounded-bl-md bg-white border border-line px-4 py-2.5 text-[15px] leading-relaxed shadow-sm prose-tani';

  if (m.imgThumb) {
    const im = document.createElement('img');
    im.src = m.imgThumb;
    im.alt = 'Foto tanaman yang dikirim';
    im.className = 'mb-2 rounded-xl border border-line max-h-44 w-auto';
    bubble.appendChild(im);
  }

  const body = document.createElement('div');
  if (m.role === 'user') {
    body.textContent = m.text;
  } else {
    body.innerHTML = renderMarkdown(m.text); // sudah di-escape di dalam
  }
  bubble.appendChild(body);
  wrap.appendChild(bubble);
  return wrap;
}

function scrollBottom() {
  requestAnimationFrame(() => {
    const sc = $('chatScroll');
    sc.scrollTop = sc.scrollHeight;
  });
}

/* ====================== 6. KIRIM PESAN ========================= */

async function sendMessage() {
  if (state.sending || !state.session) return;

  const inputEl = $('textInput');
  const text = inputEl.value.trim();
  const img = state.pendingImage;
  if (!text && !img) return;

  if (!navigator.onLine) {
    toast('Sinyal internet sedang tidak ada. Coba lagi saat sinyal kembali ya.', 'warn');
    return;
  }

  const displayText = text || 'Tolong periksa tanaman saya ini, Pak.';
  const payloadText = state.plant
    ? '[Tanaman yang sedang dibahas: ' + state.plant + ']\n' + displayText
    : displayText;

  inputEl.value = '';
  autoResize();
  clearPendingImage();
  updateSendState();

  const userMsg = { role: 'user', text: displayText, ts: Date.now(), imgThumb: img ? img.thumb : undefined };
  state.messages.push(userMsg);
  appendBubble(userMsg);
  saveHistory();

  setSending(true);
  showTyping();

  try {
    const history = state.messages.slice(0, -1).slice(-MAX_SEND).map((m) => ({
      role: m.role,
      text: m.text + (m.role === 'user' && m.imgThumb ? ' (petani mengirim foto tanaman)' : '')
    }));

    const payload = { action: 'chat', token: state.session.token, history, message: payloadText };
    if (img) { payload.image = img.base64; payload.image_mime = 'image/jpeg'; }

    const data = await gasPost(payload, 90000);

    if (data && data.ok && data.reply) {
      removeTyping();
      pushAiMessage(data.reply);
    } else if (data && data.code === 'UNAUTHORIZED') {
      removeTyping();
      sessionExpired();
    } else {
      removeTyping();
      toast((data && data.error) || 'Jawaban gagal didapat. Coba kirim ulang ya.', 'warn');
    }
  } catch (err) {
    removeTyping();
    if (err && err.name === 'AbortError') {
      toast('Server lama merespons (sinyal lemah?). Coba kirim ulang ya.', 'warn');
    } else if (err && err.message === 'RESP_HTML') {
      toast('Server menolak permintaan. Pastikan URL Web App benar & akses di-set "Anyone".', 'warn');
    } else if (!navigator.onLine) {
      toast('Koneksi terputus saat mengirim. Cek sinyal lalu kirim ulang ya.', 'warn');
    } else {
      toast('Gagal menghubungi server. Cek sinyal internet lalu coba lagi.', 'warn');
    }
  } finally {
    setSending(false);
  }
}

function pushAiMessage(text) {
  const msg = { role: 'ai', text: text, ts: Date.now() };
  state.messages.push(msg);
  appendBubble(msg);
  saveHistory();
}

function setSending(v) {
  state.sending = v;
  const b = $('btnSend');
  b.disabled = v || (!$('textInput').value.trim() && !state.pendingImage);
  b.classList.toggle('opacity-40', v);
}

function updateSendState() {
  if (state.sending) return;
  $('btnSend').disabled = !$('textInput').value.trim() && !state.pendingImage;
}

function showTyping() {
  removeTyping();
  const d = document.createElement('div');
  d.id = 'typingBubble';
  d.className = 'flex flex-col items-start';
  d.innerHTML =
    '<div class="rounded-2xl rounded-bl-md bg-white border border-line px-4 py-3 shadow-sm flex items-center gap-1.5">' +
    '<span class="typing-dot w-2 h-2 rounded-full bg-leaf"></span>' +
    '<span class="typing-dot w-2 h-2 rounded-full bg-leaf"></span>' +
    '<span class="typing-dot w-2 h-2 rounded-full bg-leaf"></span>' +
    '</div>';
  $('chatList').appendChild(d);
  scrollBottom();
}

function removeTyping() {
  const t = $('typingBubble');
  if (t) t.remove();
}

/* ============== 7. KOMPRESI FOTO (canvas → Base64) ============= */

async function handleFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type)) {
    toast('File harus berupa foto ya (JPG/PNG).', 'warn');
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    toast('Ukuran foto terlalu besar (maksimal 12 MB).', 'warn');
    return;
  }
  try {
    const img = await loadImage(file);
    const w = img.width;
    const h = img.height;
    const scale = Math.min(1, IMG_MAX_PX / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, cw, ch);

    let quality = IMG_QUALITY;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    // jaringan pas-pasan: turunkan kualitas bila hasil masih besar
    while (dataUrl.length > 1000000 && quality > 0.4) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    const thumb = makeThumb(img);
    state.pendingImage = { base64: dataUrl.split(',')[1], w: cw, h: ch, thumb };
    showPendingImage();
    updateSendState();
  } catch (err) {
    toast('Foto gagal dimuat. Coba potret ulang ya.', 'warn');
  }
}

async function loadImage(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (err) { /* fallback di bawah */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('IMG_FAIL')); };
    img.src = url;
  });
}

function makeThumb(img) {
  const scale = Math.min(1, 160 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * scale));
  c.height = Math.max(1, Math.round(img.height * scale));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.5);
}

function showPendingImage() {
  const p = state.pendingImage;
  if (!p) return;
  $('imgThumb').src = p.thumb;
  $('imgMeta').textContent = p.w + ' × ' + p.h + ' px · dikompres otomatis biar cepat kirim';
  $('imgPreview').classList.remove('hidden');
}

function clearPendingImage() {
  state.pendingImage = null;
  $('imgPreview').classList.add('hidden');
  $('fileInput').value = '';
  $('galleryInput').value = '';
}

/* ============ 8. INPUT SUARA (Web Speech API, id-ID) =========== */

function setupSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('btnMic');
  if (!SR) {
    btn.classList.add('hidden'); // browser tidak mendukung → sembunyikan
    btn.classList.remove('flex');
    return;
  }
  const rec = new SR();
  rec.lang = 'id-ID';
  rec.continuous = true;
  rec.interimResults = true;

  rec.onresult = (ev) => {
    let txt = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      txt += ev.results[i][0].transcript;
    }
    const el = $('textInput');
    el.value = (mic.base + txt).trim();
    autoResize();
    updateSendState();
  };
  rec.onerror = (ev) => {
    stopListening();
    const msgs = {
      'not-allowed': 'Izin mikrofon diblokir. Aktifkan izin mikrofon untuk TaniAI di pengaturan browser ya.',
      'service-not-allowed': 'Layanan suara diblokir HP ini. Coba lewat browser lain (Chrome).',
      'no-speech': 'Tidak ada suara terdeteksi. Dekatkan mulut ke HP lalu coba lagi ya.',
      'audio-capture': 'Mikrofon tidak terdeteksi di HP ini.',
      'network': 'Pengenalan suara butuh internet. Cek sinyal ya.'
    };
    toast(msgs[ev.error] || 'Pengenalan suara bermasalah. Coba lagi ya.', 'warn');
  };
  rec.onend = () => {
    if (state.listening) stopListening(); // berhenti sendiri
  };
  mic.rec = rec;
  // browser mendukung → tampilkan tombol mic
  btn.classList.remove('hidden');
  btn.classList.add('flex');
}

function toggleMic() {
  if (state.listening) stopListening();
  else startListening();
}

function startListening() {
  if (!mic.rec) return;
  mic.base = $('textInput').value.trim() ? $('textInput').value.trim() + ' ' : '';
  try { mic.rec.start(); } catch (err) { /* sudah jalan */ }
  state.listening = true;
  $('recHint').classList.remove('hidden');
  $('btnMic').classList.add('mic-active');
}

function stopListening() {
  state.listening = false;
  if (mic.rec) {
    try { mic.rec.stop(); } catch (err) { /* abaikan */ }
  }
  $('recHint').classList.add('hidden');
  $('btnMic').classList.remove('mic-active');
}

/* ================= 9. RIWAYAT & KONTEKS TANAMAN ================ */

function saveHistory() {
  try {
    localStorage.setItem(LS_HISTORY, JSON.stringify(state.messages.slice(-MAX_STORE)));
  } catch (err) {
    // kuota penuh → simpan versi ringkas tanpa gambar
    try {
      const slim = state.messages.slice(-MAX_STORE).map((m) => ({ role: m.role, text: m.text, ts: m.ts }));
      localStorage.setItem(LS_HISTORY, JSON.stringify(slim));
    } catch (err2) { /* biarkan; riwayat lama tetap ada */ }
  }
}

function loadHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_HISTORY) || '[]');
    return Array.isArray(arr) ? arr.slice(-MAX_STORE) : [];
  } catch (err) {
    return [];
  }
}

function clearHistory() {
  askConfirm(
    'Bersihkan riwayat obrolan?',
    'Seluruh riwayat di HP ini akan dihapus permanen. Data kamu di Google Sheets tidak tersentuh.',
    'Ya, hapus',
    () => {
      state.messages = [];
      try { localStorage.removeItem(LS_HISTORY); } catch (err) { /* abaikan */ }
      renderChat();
      toast('Riwayat sudah dibersihkan.');
    }
  );
}

function setPlant(p) {
  state.plant = p;
  try {
    if (p) localStorage.setItem(LS_PLANT, p);
    else localStorage.removeItem(LS_PLANT);
  } catch (err) { /* abaikan */ }
  renderPlantChip();
}

function renderPlantChip() {
  const row = $('plantChipRow');
  if (state.plant) {
    $('plantChipText').textContent = state.plant;
    row.classList.remove('hidden');
  } else {
    row.classList.add('hidden');
  }
}

/* =================== 10. KOMUNIKASI KE GAS ===================== */

/**
 * POST ke Google Apps Script dengan Content-Type text/plain;charset=utf-8
 * → request "simple", tidak memicu preflight OPTIONS (CORS aman).
 */
async function gasPost(payload, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 60000);
  try {
    const res = await fetch(CONFIG.GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
      redirect: 'follow'
    });
    const txt = await res.text();
    try {
      return JSON.parse(txt);
    } catch (err) {
      throw new Error('RESP_HTML');
    }
  } finally {
    clearTimeout(timer);
  }
}

/* =================== 11. MODAL, TOAST, UTIL ==================== */

let modalOnOk = null;

function askConfirm(title, desc, okLabel, onOk) {
  $('modalTitle').textContent = title;
  $('modalDesc').textContent = desc;
  $('modalOk').textContent = okLabel || 'Ya';
  modalOnOk = onOk;
  $('modal').classList.remove('hidden');
  $('modal').classList.add('flex');
}

function closeModal() {
  $('modal').classList.add('hidden');
  $('modal').classList.remove('flex');
  modalOnOk = null;
}

let toastTimer = null;

function toast(msg, kind) {
  const t = $('toast');
  t.textContent = msg;
  t.style.background = kind === 'warn' ? '#b45309' : '#163f24';
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 4500);
}

function autoResize() {
  const el = $('textInput');
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 128) + 'px';
}

function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(part);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    return null;
  }
}

/**
 * Render Markdown minimal untuk jawaban AI (aman dari XSS:
 * teks di-escape dulu, lalu **tebal**, poin "- " dan "1. "
 * diubah jadi elemen HTML sederhana).
 */
function renderMarkdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let out = '';
  let listType = null;
  const closeList = () => {
    if (listType) { out += listType === 'ul' ? '</ul>' : '</ol>'; listType = null; }
  };
  const inline = (s) => s
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>');

  for (const raw of lines) {
    const line = escapeHtml(raw).trim();
    if (!line) { closeList(); continue; }
    let m;
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) {
      closeList();
      out += '<p class="mt-1 font-bold">' + inline(m[1]) + '</p>';
      continue;
    }
    if ((m = line.match(/^[-•]\s+(.*)$/))) {
      if (listType !== 'ul') { closeList(); out += '<ul class="list-disc pl-5 space-y-0.5">'; listType = 'ul'; }
      out += '<li>' + inline(m[1]) + '</li>';
      continue;
    }
    if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
      if (listType !== 'ol') { closeList(); out += '<ol class="list-decimal pl-5 space-y-0.5">'; listType = 'ol'; }
      out += '<li>' + inline(m[1]) + '</li>';
      continue;
    }
    closeList();
    out += '<p>' + inline(line) + '</p>';
  }
  closeList();
  return out || '<p></p>';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* ====================== 12. EVENT BINDING ====================== */

function bindEvents() {
  $('btnPhoto').addEventListener('click', () => $('fileInput').click());
  $('btnGallery').addEventListener('click', () => $('galleryInput').click());
  $('fileInput').addEventListener('change', (e) => handleFile(e.target.files[0]));
  $('galleryInput').addEventListener('change', (e) => handleFile(e.target.files[0]));
  $('btnRemoveImg').addEventListener('click', () => { clearPendingImage(); updateSendState(); });
  $('btnSend').addEventListener('click', sendMessage);
  $('btnMic').addEventListener('click', toggleMic);
  $('btnClear').addEventListener('click', clearHistory);
  $('btnLogout').addEventListener('click', logout);
  $('btnReloadGis').addEventListener('click', () => location.reload());

  $('textInput').addEventListener('input', () => { autoResize(); updateSendState(); });
  $('textInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) {
      e.preventDefault();
      sendMessage();
    }
  });

  // chip contoh pertanyaan → langsung kirim
  document.querySelectorAll('[data-q]').forEach((b) =>
    b.addEventListener('click', () => {
      $('textInput').value = b.dataset.q;
      autoResize();
      updateSendState();
      sendMessage();
    })
  );

  // chip pilihan tanaman → konteks tersimpan lokal
  document.querySelectorAll('[data-plant]').forEach((b) =>
    b.addEventListener('click', () => setPlant(b.dataset.plant))
  );
  $('plantChip').addEventListener('click', () => { setPlant(''); toast('Konteks tanaman dihapus.'); });

  // modal
  $('modalCancel').addEventListener('click', closeModal);
  $('modalOk').addEventListener('click', () => {
    const fn = modalOnOk;
    closeModal();
    if (fn) fn();
  });

  // status koneksi
  window.addEventListener('online', () => toast('Sinyal internet kembali. Silakan lanjut ya.'));
  window.addEventListener('offline', () => toast('Koneksi internet terputus.', 'warn'));
}
