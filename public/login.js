(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const loginForm = $('loginForm'), emailForm = $('emailForm'), otpForm = $('otpForm'), card = $('card');
  let needsEmail = false;
  let cooldownTimer = null;

  /* ---------- tiny snow ---------- */
  (function snow() {
    const c = $('snow'), ctx = c.getContext('2d');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let w, h, flakes = [];
    const fit = () => { w = c.width = innerWidth; h = c.height = innerHeight;
      flakes = Array.from({ length: Math.min(140, Math.round(w / 9)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: Math.random() * 2.6 + .8, s: Math.random() * 1 + .4, d: Math.random() * Math.PI * 2 })); };
    fit(); addEventListener('resize', fit);
    (function tick() {
      ctx.clearRect(0, 0, w, h); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath();
      for (const f of flakes) { f.d += .01; f.y += f.s; f.x += Math.sin(f.d) * .5;
        if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; }
        ctx.moveTo(f.x, f.y); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); }
      ctx.fill(); requestAnimationFrame(tick);
    })();
  })();

  /* ---------- helpers ---------- */
  async function post(url, data) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(data || {}) });
    let j = {}; try { j = await r.json(); } catch (_) {}
    return { ok: r.ok, status: r.status, data: j };
  }
  function showError(el, msg) {
    el.textContent = msg; el.hidden = false;
    card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
  }
  const clearError = (el) => { el.hidden = true; el.textContent = ''; };

  let countTimer = null, expiresAt = 0;
  function showCode(code, minutes) { // on-screen one-time code card + countdown
    $('codeShown').textContent = code; $('codeCard').hidden = false; $('codeCard').classList.remove('expired');
    expiresAt = Date.now() + minutes * 60000; clearInterval(countTimer);
    const tick = () => {
      const left = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
      $('countdown').textContent = left ? `expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'expired';
      if (!left) { clearInterval(countTimer); $('codeCard').classList.add('expired'); $('codeShown').textContent = '••••••'; }
    };
    tick(); countTimer = setInterval(tick, 1000);
  }
  function startCooldown(sec) {
    const label = $('resendBtn').dataset.label || 'New code';
    const btn = $('resendBtn'); clearInterval(cooldownTimer);
    if (!(sec > 0)) { btn.disabled = false; btn.textContent = label; return; }
    let left = sec; btn.disabled = true; btn.textContent = `${label} (${left}s)`;
    cooldownTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) { clearInterval(cooldownTimer); btn.disabled = false; btn.textContent = label; }
      else btn.textContent = `${label} (${left}s)`;
    }, 1000);
  }
  function toStep1() {
    clearInterval(cooldownTimer); clearInterval(countTimer);
    $('codeCard').hidden = true;
    otpForm.hidden = true; emailForm.hidden = true; loginForm.hidden = false; $('email').value = '';
    clearError($('emailError'));
    $('password').value = ''; $('code').value = '';
    clearError($('loginError')); clearError($('otpError')); $('password').focus();
  }

  /* ---------- step 1 ---------- */
  $('togglePw').addEventListener('click', () => {
    const pw = $('password'), show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    $('togglePw').textContent = show ? 'Hide' : 'Show';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault(); clearError($('loginError'));
    const username = $('username').value.trim(), password = $('password').value;
    if (!username || !password) return showError($('loginError'), 'Enter your username and password.');
    const btn = $('loginBtn'); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const { ok, data } = await post('/api/login', { username, password });
      if (!ok) return showError($('loginError'), data.error || 'Sign-in failed.');
      needsEmail = !!data.needsEmail;
      $('resendBtn').dataset.label = needsEmail ? 'Resend code' : 'New code';
      $('backBtn').textContent = needsEmail ? '← Change email' : '← Start over';
      loginForm.hidden = true;
      if (needsEmail) { emailForm.hidden = false; $('email').focus(); }       // ask where to send the code
      else {                                                                  // show the code on screen
        $('otpSub').innerHTML = 'Your one-time code is shown below.<br>Type it in to finish signing in.';
        showCode(data.code, data.ttlMinutes); otpForm.hidden = false; $('code').focus(); startCooldown(data.cooldown ?? 0);
      }
    } catch (_) {
      showError($('loginError'), 'Cannot reach the server.');
    } finally { btn.disabled = false; btn.textContent = 'Continue'; }
  });

  /* ---------- step 2a: e-mail address ---------- */
  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault(); clearError($('emailError'));
    const email = $('email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showError($('emailError'), 'Enter a valid email address.');
    const btn = $('emailBtn'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const { ok, data } = await post('/api/send-code', { email });
      if (!ok) { showError($('emailError'), data.error || 'Could not send the code.'); if (data.restart) setTimeout(toStep1, 1800); return; }
      $('otpSub').innerHTML = `We sent a 6-digit code to <strong></strong>.<br>It expires in ${data.ttlMinutes} minutes.`;
      $('otpSub').querySelector('strong').textContent = data.sentTo;
      $('codeCard').hidden = true; $('code').value = ''; clearError($('otpError'));
      emailForm.hidden = true; otpForm.hidden = false; $('code').focus(); startCooldown(data.cooldown ?? 30);
    } catch (_) {
      showError($('emailError'), 'Cannot reach the server.');
    } finally { btn.disabled = false; btn.textContent = 'Send my code'; }
  });
  $('emailBack').addEventListener('click', toStep1);

  /* ---------- step 2b: the code ---------- */
  $('code').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    if (e.target.value.length === 6) otpForm.requestSubmit();
  });
  otpForm.addEventListener('submit', async (e) => {
    e.preventDefault(); clearError($('otpError'));
    const code = $('code').value.trim();
    if (!/^\d{6}$/.test(code)) return showError($('otpError'), 'Enter the 6-digit code.');
    const btn = $('otpBtn'); btn.disabled = true; btn.textContent = 'Verifying…';
    try {
      const { ok, data } = await post('/api/verify', { code });
      if (ok) { await enterWelcome(); return; }
      showError($('otpError'), data.error || 'Verification failed.');
      $('code').value = '';
      if (data.restart) setTimeout(toStep1, 1800); else $('code').focus();
    } catch (_) {
      showError($('otpError'), 'Cannot reach the server.');
    } finally { btn.disabled = false; btn.textContent = 'Verify & sign in'; }
  });

  // Swap the page in place (instead of navigating) so the browser lets the music start right away.
  async function enterWelcome() {
    try {
      const r = await fetch('/welcome', { credentials: 'same-origin' });
      if (!r.ok) throw new Error('bad');
      const html = await r.text();
      clearInterval(countTimer); clearInterval(cooldownTimer);
      history.replaceState(null, '', '/welcome');
      document.open(); document.write(html); document.close();
    } catch (_) { location.href = '/welcome'; }
  }

  $('resendBtn').addEventListener('click', async () => {
    clearError($('otpError')); $('resendBtn').disabled = true;
    const { ok, data } = await post('/api/resend');
    if (ok) { if (data.code) showCode(data.code, data.ttlMinutes || 5); $('code').value = ''; startCooldown(data.cooldown ?? 30); $('code').focus(); }
    else { showError($('otpError'), data.error || 'Could not resend.'); if (data.restart) setTimeout(toStep1, 1800); else $('resendBtn').disabled = false; }
  });
  $('backBtn').addEventListener('click', () => { // "Change email" goes back one step, "Start over" to the password
    if (!needsEmail) return toStep1();
    clearInterval(cooldownTimer); clearError($('otpError')); $('code').value = '';
    otpForm.hidden = true; emailForm.hidden = false; $('email').focus();
  });
})();
