'use strict';
/*
 * Christmas Login — zero-dependency Node.js server
 *  - Username/password login (password stored only as a salted scrypt hash in memory)
 *  - 2nd factor: a 6-digit one-time code (OTP), delivered in the first way that is configured:
 *      1. secure-2fa.com API  (SECURE2FA_PUBLIC_KEY + SECURE2FA_SECRET_KEY) - they e-mail and verify the code
 *      2. our own e-mail      (SMTP_* or BREVO_API_KEY, plus MAIL_FROM)
 *    With 1 or 2 the user types the e-mail address to send the code to, right after the password.
 *      3. on screen           (default; fully local, no other site needed)
 *  - Celebration page + music are only served to an authenticated session
 *
 * Run:  node server.js        (see README.md for the e-mail settings)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const tls = require('tls');

/* ------------------------------------------------------------------ config */
function loadDotEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
}
loadDotEnv();

const env = process.env;
const CONFIG = {
  port: Number(env.PORT) || 3000,
  host: env.HOST || '127.0.0.1',
  username: env.APP_USERNAME || 'ITCC22.1A',
  password: env.APP_PASSWORD || 'cyberops',
  otpEmail: env.OTP_EMAIL || '',
  smtpHost: env.SMTP_HOST || '',
  smtpPort: Number(env.SMTP_PORT) || 587,
  smtpUser: env.SMTP_USER || '',
  smtpPass: env.SMTP_PASS || '',
  mailFrom: env.MAIL_FROM || env.SMTP_USER || '',
  otpTtlMs: (Number(env.OTP_TTL_MIN) || 5) * 60 * 1000,
  cookieSecure: env.COOKIE_SECURE === '1',
  trustProxy: env.TRUST_PROXY === '1',
  music: env.MUSIC || '',
  brevoKey: env.BREVO_API_KEY || '',
  s2faPublic: env.SECURE2FA_PUBLIC_KEY || '',
  s2faSecret: env.SECURE2FA_SECRET_KEY || '',
  s2faBase: (env.SECURE2FA_BASE_URL || 'https://api.secure-2fa.com').replace(/\/+$/, ''),
  s2faPad: (env.SECURE2FA_PADDING || 'pkcs7').toLowerCase(), // 'pkcs7' (OpenSSL default) or 'space' (as in their Python example)
  s2faLang: env.SECURE2FA_LANG || '',
};
const S2FA_READY = !!(CONFIG.s2faPublic && CONFIG.s2faSecret);
const API_READY = !!(CONFIG.brevoKey && CONFIG.mailFrom);
const SMTP_READY = API_READY || !!(CONFIG.smtpHost && CONFIG.mailFrom);

const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 0;       // no wait between codes
const ON_SCREEN_COOLDOWN_MS = 0;
const MAX_OTP_TRIES = 5;
const MAX_LOGIN_FAILS = 8;
const LOCKOUT_MS = 15 * 60 * 1000;

/* ---------------------------------------------------------- credentials */
const SALT = crypto.randomBytes(16);
const PASSWORD_HASH = crypto.scryptSync(CONFIG.password, SALT, 32);
const USERNAME_HASH = crypto.createHash('sha256').update(CONFIG.username).digest();

function credentialsOk(username, password) {
  const u = crypto.createHash('sha256').update(String(username)).digest();
  const p = crypto.scryptSync(String(password), SALT, 32);
  // evaluate both comparisons so timing does not reveal which one failed
  const uOk = crypto.timingSafeEqual(u, USERNAME_HASH);
  const pOk = crypto.timingSafeEqual(p, PASSWORD_HASH);
  return uOk && pOk;
}

/* ------------------------------------------------------------- state */
const sessions = new Map(); // sid -> { exp }
const pendings = new Map(); // pid -> { hash, salt, exp, tries, resendAt, resends }
const attempts = new Map(); // ip  -> { fails, until }

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (v.exp < now) sessions.delete(k);
  for (const [k, v] of pendings) if (v.exp < now) pendings.delete(k);
  for (const [k, v] of attempts) if (v.until && v.until < now) attempts.delete(k);
}, 60 * 1000).unref();

/* --------------------------------------------------------------- helpers */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.webm': 'audio/webm',
};
const AUDIO_EXT = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.webm']);

function clientIp(req) {
  if (CONFIG.trustProxy && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name, value, maxAgeSec) {
  let c = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}`;
  if (CONFIG.cookieSecure) c += '; Secure';
  return c;
}

function baseHeaders(extra = {}) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...extra,
  };
}

function sendJson(res, status, obj, extra = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, baseHeaders({ 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...extra }));
  res.end(body);
}

function redirect(res, to) {
  res.writeHead(302, baseHeaders({ Location: to, 'Cache-Control': 'no-store' }));
  res.end();
}

function serveFile(res, baseDir, relPath, { noStore = false, req = null } = {}) {
  const root = path.resolve(baseDir);
  const full = path.resolve(root, '.' + path.sep + relPath);
  if (full !== root && !full.startsWith(root + path.sep)) return notFound(res);
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return notFound(res);
    const ext = path.extname(full).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': noStore ? 'no-store' : 'public, max-age=300',
    };
    // HTTP Range support (Safari/iOS will not play audio without it, and it lets the song be scrubbed)
    const m = req && /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (m && (m[1] || m[2])) {
      let start = m[1] === '' ? Math.max(0, st.size - Number(m[2])) : Number(m[1]);
      let end = m[1] === '' || m[2] === '' ? st.size - 1 : Math.min(Number(m[2]), st.size - 1);
      if (start > end || start >= st.size) {
        res.writeHead(416, baseHeaders({ 'Content-Range': `bytes */${st.size}` }));
        return res.end();
      }
      res.writeHead(206, baseHeaders({ ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 }));
      return fs.createReadStream(full, { start, end }).pipe(res);
    }
    res.writeHead(200, baseHeaders({ ...headers, 'Content-Length': st.size }));
    fs.createReadStream(full).pipe(res);
  });
}

function notFound(res) {
  res.writeHead(404, baseHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
  res.end('Not found');
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return reject(new Error('bad content-type'));
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 4096) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function isAuthed(req) {
  const sid = parseCookies(req).sid;
  const s = sid && sessions.get(sid);
  if (!s) return false;
  if (s.exp < Date.now()) { sessions.delete(sid); return false; }
  return true;
}

function maskEmail(email) {
  if (!email) return 'the console (dev mode)';
  const [name, domain] = email.split('@');
  return `${name[0]}${'*'.repeat(Math.max(2, name.length - 1))}@${domain}`;
}

/* ------------------------------------------------------------------ OTP */
function makeOtpRecord(prev) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const salt = crypto.randomBytes(16);
  const rec = prev || { tries: 0, resends: 0 };
  rec.salt = salt;
  rec.hash = crypto.scryptSync(code, salt, 32);
  rec.exp = Date.now() + CONFIG.otpTtlMs;
  rec.tries = 0;
  rec.resendAt = Date.now() + RESEND_COOLDOWN_MS;
  return { rec, code };
}

function otpMatches(rec, input) {
  const guess = crypto.scryptSync(String(input), rec.salt, 32);
  return crypto.timingSafeEqual(guess, rec.hash);
}

async function deliverOtp(code, to) {
  const minutes = Math.round(CONFIG.otpTtlMs / 60000);
  if (!SMTP_READY) {
    console.log('\n  ┌──────────────────────────────────────────────┐');
    console.log(`  │  DEV MODE — e-mail not configured             │`);
    console.log(`  │  One-time code: ${code}  (valid ${minutes} min)          │`);
    console.log('  └──────────────────────────────────────────────┘\n');
    return;
  }
  const text = `Your Christmas Login verification code is ${code}.\n\nIt expires in ${minutes} minutes. If you did not try to sign in, ignore this e-mail.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;padding:24px;border-radius:12px;background:#0b1d3a;color:#fff;text-align:center">
    <h2 style="margin:0 0 8px">🎄 Your verification code</h2>
    <div style="font-size:34px;letter-spacing:10px;font-weight:bold;background:#fff;color:#c1121f;border-radius:10px;padding:14px 8px;margin:16px 0">${code}</div>
    <p style="margin:0;color:#c9d6ee;font-size:14px">Expires in ${minutes} minutes. If you didn't try to sign in, ignore this e-mail.</p></div>`;
  if (API_READY) { // HTTPS e-mail API (works on hosts that block SMTP ports, e.g. Render free tier)
    const m = CONFIG.mailFrom.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
    const sender = m ? { name: m[1] || 'Christmas Login', email: m[2] } : { name: 'Christmas Login', email: CONFIG.mailFrom };
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': CONFIG.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender, to: [{ email: to }], subject: `Your verification code: ${code}`, htmlContent: html, textContent: text }),
    });
    if (!r.ok) throw new Error(`Brevo API ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  await smtpSend({
    host: CONFIG.smtpHost, port: CONFIG.smtpPort, user: CONFIG.smtpUser, pass: CONFIG.smtpPass,
    from: CONFIG.mailFrom, to, subject: `Your verification code: ${code}`, text, html,
  });
}

/* ------------------------------------------------- secure-2fa.com client
 * Docs: https://secure-2fa.com/using-the-service/
 *   POST {base}/otp/generate  form: encrypted_data = b64( iv(16) + AES-256-CBC("uuid#email") ), public_key
 *   POST {base}/otp/verify    form: encrypted_data = b64( iv(16) + AES-256-CBC("uuid#123456") ), public_key
 */
function s2faKey() {
  const k = CONFIG.s2faSecret.trim();
  if (/^[0-9a-fA-F]{64}$/.test(k)) return Buffer.from(k, 'hex'); // 64 hex chars -> 32 bytes
  const b = Buffer.from(k, 'utf8');                              // 32 ASCII chars -> 32 bytes
  if (b.length !== 32) throw new Error('SECURE2FA_SECRET_KEY must be 32 characters (or 64 hex characters)');
  return b;
}
function s2faEncrypt(plain) {
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-cbc', s2faKey(), iv);
  let data = Buffer.from(plain, 'utf8');
  if (CONFIG.s2faPad === 'space') { c.setAutoPadding(false); data = Buffer.concat([data, Buffer.alloc((16 - (data.length % 16)) % 16, 0x20)]); }
  return Buffer.concat([iv, c.update(data), c.final()]).toString('base64');
}
async function s2faCall(endpoint, plain, extra = {}) {
  const form = new URLSearchParams({ encrypted_data: s2faEncrypt(plain), public_key: CONFIG.s2faPublic, ...extra });
  const r = await fetch(CONFIG.s2faBase + endpoint, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form, signal: AbortSignal.timeout(15000),
  });
  let j = {}; try { j = await r.json(); } catch { /* non-JSON reply */ }
  return { status: r.status, body: j };
}
async function s2faGenerate(uuid, email) {
  const extra = CONFIG.s2faLang ? { lang: CONFIG.s2faLang } : {};
  const { status, body } = await s2faCall('/otp/generate', `${uuid}#${email}`, extra);
  if (status < 200 || status >= 300 || body.success === false) throw new Error(`secure-2fa generate ${status}: ${String(body.message || '').slice(0, 200)}`);
}
async function s2faVerify(uuid, code) { // -> { verified, tooMany }
  const { status, body } = await s2faCall('/otp/verify', `${uuid}#${code}`);
  if (status === 429) return { verified: false, tooMany: true };
  if (status === 401 || (status >= 200 && status < 300 && body.verified === false)) return { verified: false, tooMany: false };
  if (status >= 200 && status < 300 && body.verified === true) return { verified: true, tooMany: false };
  throw new Error(`secure-2fa verify ${status}: ${String(body.message || '').slice(0, 200)}`);
}

/* --------------------------------------------------------- minimal SMTP */
async function smtpSend({ host, port, user, pass, from, to, subject, text, html }) {
  let socket = port === 465 ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  let buf = '';
  let lines = [];
  let error = null;
  const waiters = [];

  const pump = () => {
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 2); }
    while (waiters.length) {
      const idx = lines.findIndex((l) => /^\d{3}( |$)/.test(l));
      if (idx >= 0) {
        const reply = lines.splice(0, idx + 1);
        waiters.shift().resolve({ code: Number(reply[idx].slice(0, 3)), text: reply.join(' | ') });
      } else if (error) waiters.shift().reject(error);
      else break;
    }
  };
  const wire = (s) => {
    s.setTimeout(20000, () => s.destroy(new Error('SMTP timeout')));
    s.on('data', (d) => { buf += d.toString('utf8'); pump(); });
    s.on('error', (e) => { error = e; pump(); });
    s.on('close', () => { if (!error) error = new Error('SMTP connection closed'); pump(); });
  };
  const read = () => new Promise((resolve, reject) => { waiters.push({ resolve, reject }); pump(); });
  const cmd = async (line, ok) => {
    socket.write(line + '\r\n');
    const r = await read();
    if (!ok.includes(r.code)) throw new Error(`SMTP ${r.code}: ${r.text}`);
    return r;
  };
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const addr = (s) => (s.match(/<([^>]+)>/) || [null, s])[1].trim();

  try {
    wire(socket);
    let r = await read();
    if (r.code !== 220) throw new Error(`SMTP greeting failed: ${r.text}`);
    await cmd('EHLO christmas-login.local', [250]);

    if (port !== 465) {
      await cmd('STARTTLS', [220]);
      const plain = socket;
      plain.removeAllListeners('data');
      buf = ''; lines = [];
      socket = tls.connect({ socket: plain, servername: host });
      wire(socket);
      await new Promise((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject); });
      await cmd('EHLO christmas-login.local', [250]);
    }
    if (user) {
      await cmd('AUTH LOGIN', [334]);
      await cmd(b64(user), [334]);
      await cmd(b64(pass), [235]);
    }
    await cmd(`MAIL FROM:<${addr(from)}>`, [250]);
    await cmd(`RCPT TO:<${addr(to)}>`, [250, 251]);
    await cmd('DATA', [354]);

    const boundary = 'b_' + crypto.randomBytes(12).toString('hex');
    const msg = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: =?UTF-8?B?${b64(subject)}?=`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomBytes(12).toString('hex')}@christmas-login.local>`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(text).replace(/(.{76})/g, '$1\r\n'),
      `--${boundary}`,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(html).replace(/(.{76})/g, '$1\r\n'),
      `--${boundary}--`,
      '',
    ].join('\r\n');
    socket.write(msg.replace(/^\./gm, '..') + '\r\n.\r\n');
    r = await read();
    if (r.code !== 250) throw new Error(`SMTP rejected message: ${r.text}`);
    socket.write('QUIT\r\n');
  } finally {
    setTimeout(() => socket.destroy(), 500).unref();
  }
}

/* ---------------------------------------------------- issuing a code */
const EMAIL_RE = /^[^\s@,;<>"'()\[\]\\]+@[^\s@,;<>"'()\[\]\\]+\.[^\s@,;<>"'()\[\]\\]{2,}$/;

async function issueCode(rec, email) { // creates a fresh code and delivers it; throws if delivery fails
  const { code } = makeOtpRecord(rec);
  if (rec.onScreen) { rec.resendAt = Date.now() + ON_SCREEN_COOLDOWN_MS; return { code }; }
  try {
    if (rec.external) { rec.uuid = crypto.randomUUID(); await s2faGenerate(rec.uuid, email); }
    else await deliverOtp(code, email);
  } catch (e) { rec.hash = null; rec.resendAt = 0; throw e; }
  return {};
}

/* --------------------------------------------------------------- routes */
async function handleApi(req, res, pathname) {
  const ip = clientIp(req);

  if (pathname === '/api/me' && req.method === 'GET') return sendJson(res, 200, { authenticated: isAuthed(req) });

  if (pathname === '/api/logout' && req.method === 'POST') {
    const c = parseCookies(req);
    if (c.sid) sessions.delete(c.sid);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': [cookie('sid', '', 0), cookie('otp_pending', '', 0)] });
  }

  if (pathname === '/api/tracks' && req.method === 'GET') {
    if (!isAuthed(req)) return sendJson(res, 401, { error: 'Not signed in' });
    let files = [];
    try {
      files = fs.readdirSync(path.join(__dirname, 'music'))
        .filter((f) => AUDIO_EXT.has(path.extname(f).toLowerCase()))
        .sort();
    } catch { /* no music folder */ }
    return sendJson(res, 200, { selected: CONFIG.music, tracks: files.map((f) => ({ file: f, name: path.basename(f, path.extname(f)).replace(/[_-]+/g, ' ') })) });
  }

  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });

  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { error: 'Bad request' }); }

  /* ---- step 1: username + password ---- */
  if (pathname === '/api/login') {
    const a = attempts.get(ip) || { fails: 0, until: 0 };
    if (a.until > Date.now()) {
      const mins = Math.ceil((a.until - Date.now()) / 60000);
      return sendJson(res, 429, { error: `Too many attempts. Try again in ${mins} minute(s).` });
    }
    if (!credentialsOk(body.username, body.password)) {
      a.fails += 1;
      if (a.fails >= MAX_LOGIN_FAILS) { a.until = Date.now() + LOCKOUT_MS; a.fails = 0; }
      attempts.set(ip, a);
      await sleep(500);
      return sendJson(res, 401, { error: 'Invalid username or password.' });
    }
    attempts.delete(ip);

    // 2nd factor: one-time code. With e-mail delivery configured the user now types the address to send it to
    // (next step); otherwise it is shown on screen right away.
    const external = S2FA_READY, onScreen = !external && !SMTP_READY;
    let rec, code;
    if (onScreen) {
      ({ rec, code } = makeOtpRecord({ tries: 0, sends: 0, onScreen: true, external: false }));
      rec.resendAt = Date.now() + ON_SCREEN_COOLDOWN_MS;
    } else {
      rec = { tries: 0, sends: 0, onScreen: false, external, exp: Date.now() + CONFIG.otpTtlMs, resendAt: 0, hash: null };
    }
    const pid = crypto.randomBytes(24).toString('hex');
    pendings.set(pid, rec);
    return sendJson(res, 200, {
      ok: true, onScreen, needsEmail: !onScreen, code: onScreen ? code : undefined,
      ttlMinutes: Math.round(CONFIG.otpTtlMs / 60000), cooldown: (onScreen ? ON_SCREEN_COOLDOWN_MS : RESEND_COOLDOWN_MS) / 1000,
    }, { 'Set-Cookie': cookie('otp_pending', pid, Math.round(CONFIG.otpTtlMs / 1000)) });
  }

  /* ---- step 2a: choose the e-mail address and send the code (also used for "resend" / "new code") ---- */
  if (pathname === '/api/send-code' || pathname === '/api/resend') {
    const pid = parseCookies(req).otp_pending;
    const rec = pid && pendings.get(pid);
    if (!rec || rec.exp < Date.now()) {
      if (pid) pendings.delete(pid);
      return sendJson(res, 401, { error: 'Session expired. Please sign in again.', restart: true });
    }
    let email = '';
    if (!rec.onScreen) {
      email = String(body.email !== undefined ? body.email : rec.email || '').trim().toLowerCase();
      if (email.length > 254 || !EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
    }
    if (rec.hash && rec.resendAt > Date.now()) {
      return sendJson(res, 429, { error: `Please wait ${Math.ceil((rec.resendAt - Date.now()) / 1000)}s before requesting another code.` });
    }
    rec.email = email;
    let out;
    try { out = await issueCode(rec, email); } catch (e) {
      console.error(`[${rec.external ? 'secure-2fa' : 'mail'}] failed to send OTP:`, e.message);
      return sendJson(res, 502, { error: 'Could not send the verification code right now. Check the server\'s email settings.' });
    }
    return sendJson(res, 200, {
      ok: true, code: out.code, sentTo: rec.onScreen ? '' : maskEmail(email),
      ttlMinutes: Math.round(CONFIG.otpTtlMs / 60000), cooldown: (rec.onScreen ? ON_SCREEN_COOLDOWN_MS : RESEND_COOLDOWN_MS) / 1000,
    });
  }

  /* ---- step 2b: verify the code ---- */
  if (pathname === '/api/verify') {
    const pid = parseCookies(req).otp_pending;
    const rec = pid && pendings.get(pid);
    if (!rec || rec.exp < Date.now()) {
      if (pid) pendings.delete(pid);
      return sendJson(res, 401, { error: 'Code expired. Please sign in again.', restart: true });
    }
    if (!rec.hash) return sendJson(res, 400, { error: 'Request a code first.' });
    const code = String(body.code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) return sendJson(res, 400, { error: 'Enter the 6-digit code.' });
    rec.tries += 1;
    let good, blocked = false;
    if (rec.external) {
      try { const v = await s2faVerify(rec.uuid, code); good = v.verified; blocked = v.tooMany; } catch (e) {
        rec.tries -= 1; console.error('[secure-2fa] verify failed:', e.message);
        return sendJson(res, 502, { error: 'Could not reach the verification service. Please try again.' });
      }
    } else good = otpMatches(rec, code);
    if (!good) {
      if (blocked || rec.tries >= MAX_OTP_TRIES) {
        pendings.delete(pid);
        return sendJson(res, 401, { error: 'Too many wrong codes. Please sign in again.', restart: true });
      }
      await sleep(400);
      return sendJson(res, 401, { error: `Wrong code. ${MAX_OTP_TRIES - rec.tries} attempt(s) left.` });
    }
    pendings.delete(pid);
    const sid = crypto.randomBytes(32).toString('hex');
    sessions.set(sid, { exp: Date.now() + SESSION_TTL_MS });
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': [cookie('sid', sid, SESSION_TTL_MS / 1000), cookie('otp_pending', '', 0)] });
  }

  return sendJson(res, 404, { error: 'Unknown endpoint' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);

    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);

    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });

    if (pathname === '/' || pathname === '/index.html') {
      if (isAuthed(req)) return redirect(res, '/welcome');
      return serveFile(res, path.join(__dirname, 'public'), 'index.html', { noStore: true });
    }
    if (pathname === '/welcome') {
      if (!isAuthed(req)) return redirect(res, '/');
      return serveFile(res, path.join(__dirname, 'private'), 'welcome.html', { noStore: true });
    }
    if (pathname.startsWith('/secure/')) {
      if (!isAuthed(req)) return notFound(res);
      return serveFile(res, path.join(__dirname, 'private'), pathname.slice('/secure/'.length), { noStore: true });
    }
    if (pathname.startsWith('/music/')) {
      if (!isAuthed(req)) return notFound(res);
      const rel = pathname.slice('/music/'.length);
      if (!AUDIO_EXT.has(path.extname(rel).toLowerCase())) return notFound(res);
      return serveFile(res, path.join(__dirname, 'music'), rel, { req });
    }
    // public login assets (css/js only)
    if (/^\/[\w.-]+\.(css|js|svg|ico)$/.test(pathname)) return serveFile(res, path.join(__dirname, 'public'), pathname.slice(1));
    return notFound(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
  }
});

if (S2FA_READY) { try { s2faKey(); } catch (e) { console.error('⚠️  ' + e.message); process.exit(1); } }
server.listen(CONFIG.port, CONFIG.host, () => {
  console.log(`\n🎄  Christmas Login running at http://${CONFIG.host === '0.0.0.0' ? 'localhost' : CONFIG.host}:${CONFIG.port}`);
  console.log(S2FA_READY
    ? `🔐  2nd step: the user types an e-mail address; secure-2fa.com e-mails and checks the code (${CONFIG.s2faBase})`
    : SMTP_READY
    ? `📧  2nd step: the user types an e-mail address; the code is sent via ${API_READY ? 'Brevo API' : CONFIG.smtpHost + ':' + CONFIG.smtpPort}`
    : '🔐  E-mail not configured → the one-time code is shown on screen (add secure-2fa or e-mail settings in .env to e-mail it).');
});
