(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PALETTE = ['#ff3b3b', '#ffd166', '#06d6a0', '#4cc9f0', '#f72585', '#ff9f1c', '#b5179e', '#7ae582'];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ===================== graffiti lettering ===================== */
  function paint(el, text, seed) {
    el.textContent = '';
    let s = seed, rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    [...text].forEach((chr, i) => {
      const sp = document.createElement('span');
      sp.className = 'ch';
      sp.setAttribute('aria-hidden', 'true');
      if (chr === ' ') { sp.classList.add('sp'); sp.innerHTML = '&nbsp;'; }
      else {
        sp.textContent = chr;
        if (rnd() < 0.34 && /[A-Za-z]/.test(chr)) { sp.classList.add('drip'); sp.style.setProperty('--dl', (14 + Math.round(rnd() * 38)) + 'px'); }
      }
      sp.style.setProperty('--c', PALETTE[(i + Math.floor(rnd() * 3)) % PALETTE.length]);
      sp.style.setProperty('--r', (rnd() * 10 - 5).toFixed(1) + 'deg');
      sp.style.setProperty('--y', (rnd() * 8 - 4).toFixed(1) + 'px');
      sp.style.setProperty('--d', (i * 55) + 'ms');
      el.appendChild(sp);
    });
  }
  paint($('g1'), 'Merry Christmas', 7);
  paint($('g2'), 'a Happy New Year!', 19);

  /* ===================== string lights ===================== */
  (function lights() {
    const wrap = document.querySelector('.lights');
    const n = Math.max(12, Math.round(innerWidth / 55));
    for (let i = 0; i < n; i++) {
      const b = document.createElement('i');
      const c = PALETTE[i % PALETTE.length];
      b.style.background = c; b.style.boxShadow = `0 0 12px 3px ${c}`;
      b.style.animationDelay = (Math.random() * 1.2).toFixed(2) + 's';
      wrap.appendChild(b);
    }
  })();

  /* ===================== snow ===================== */
  (function snow() {
    if (reduceMotion) return;
    const c = $('snow'), ctx = c.getContext('2d');
    let w, h, flakes = [];
    const fit = () => { w = c.width = innerWidth; h = c.height = innerHeight;
      flakes = Array.from({ length: Math.min(180, Math.round(w / 7)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: Math.random() * 3 + .8, s: Math.random() * 1.2 + .4, d: Math.random() * 6.28 })); };
    fit(); addEventListener('resize', fit);
    (function tick() {
      ctx.clearRect(0, 0, w, h); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath();
      for (const f of flakes) { f.d += .012; f.y += f.s; f.x += Math.sin(f.d) * .6;
        if (f.y > h + 6) { f.y = -6; f.x = Math.random() * w; }
        ctx.moveTo(f.x + f.r, f.y); ctx.arc(f.x, f.y, f.r, 0, 6.283); }
      ctx.fill(); requestAnimationFrame(tick);
    })();
  })();

  /* ===================== built-in songs (public-domain carols) =====================
   * notes: [pitch, beats]   pitch like 'E4', or 'R' for a rest
   * bass : one [root, fifth] pair per bar     beatsPerBar: 4 or 3
   * To add your own song, copy one of these objects. Or simply drop an .mp3 into /music.
   */
  const rep = (a, n) => Array.from({ length: n }, () => a).flat();
  const SONGS = [
    { name: 'Jingle Bells', bpm: 156, bpb: 4, bells: true,
      notes: [
        ['E4',1],['E4',1],['E4',2], ['E4',1],['E4',1],['E4',2], ['E4',1],['G4',1],['C4',1.5],['D4',.5], ['E4',4],
        ['F4',1],['F4',1],['F4',1.5],['F4',.5], ['F4',1],['E4',1],['E4',1],['E4',.5],['E4',.5], ['E4',1],['D4',1],['D4',1],['E4',1], ['D4',2],['G4',2],
        ['E4',1],['E4',1],['E4',2], ['E4',1],['E4',1],['E4',2], ['E4',1],['G4',1],['C4',1.5],['D4',.5], ['E4',4],
        ['F4',1],['F4',1],['F4',1.5],['F4',.5], ['F4',1],['E4',1],['E4',1],['E4',.5],['E4',.5], ['G4',1],['G4',1],['F4',1],['D4',1], ['C4',4],
      ],
      bass: [['C3','G2'],['C3','G2'],['C3','G2'],['C3','G2'],['F3','C3'],['C3','G2'],['G2','D3'],['G2','D3'],
             ['C3','G2'],['C3','G2'],['C3','G2'],['C3','G2'],['F3','C3'],['C3','G2'],['G2','D3'],['C3','G2']] },

    { name: 'We Wish You a Merry Christmas', bpm: 150, bpb: 3, bells: true,
      notes: [
        ['R',2],['D4',1],
        ['G4',1],['G4',.5],['A4',.5],['G4',.5],['F#4',.5], ['E4',1],['E4',1],['E4',1],
        ['A4',1],['A4',.5],['B4',.5],['A4',.5],['G4',.5], ['F#4',1],['D4',1],['D4',1],
        ['B4',1],['B4',.5],['C5',.5],['B4',.5],['A4',.5], ['G4',1],['E4',1],['D4',.5],['D4',.5],
        ['E4',1],['A4',1],['F#4',1], ['G4',2],['R',1],
      ],
      bass: [['G2','D3'],['G2','D3'],['C3','G2'],['D3','A2'],['D3','A2'],['E3','B2'],['C3','G2'],['D3','A2'],['G2','D3']] },

    { name: 'Deck the Halls', bpm: 138, bpb: 4, bells: true,
      notes: [
        ['D5',1.5],['C5',.5],['B4',1],['A4',1], ['G4',1],['A4',1],['B4',1],['G4',1],
        ['A4',.5],['B4',.5],['C5',.5],['A4',.5],['B4',1.5],['A4',.5], ['G4',1],['F#4',1],['G4',2],
        ['D5',1.5],['C5',.5],['B4',1],['A4',1], ['G4',1],['A4',1],['B4',1],['G4',1],
        ['A4',.5],['B4',.5],['C5',.5],['A4',.5],['B4',1.5],['A4',.5], ['G4',1],['D4',1],['G4',2],
      ],
      bass: [['G2','D3'],['G2','D3'],['D3','A2'],['G2','D3'],['G2','D3'],['G2','D3'],['D3','A2'],['G2','D3']] },

    { name: 'Silent Night (calm)', bpm: 76, bpb: 3, bells: false,
      notes: [
        ['G4',1.5],['A4',.5],['G4',1], ['E4',3], ['G4',1.5],['A4',.5],['G4',1], ['E4',3],
        ['D5',2],['D5',1], ['B4',3], ['C5',2],['C5',1], ['G4',3],
        ['A4',2],['A4',1], ['C5',1.5],['B4',.5],['A4',1], ['G4',1.5],['A4',.5],['G4',1], ['E4',3],
        ['A4',2],['A4',1], ['C5',1.5],['B4',.5],['A4',1], ['G4',1.5],['A4',.5],['G4',1], ['E4',3],
        ['D5',2],['D5',1], ['F5',1.5],['D5',.5],['B4',1], ['C5',3], ['E5',3],
        ['C5',1],['G4',1],['E4',1], ['G4',1.5],['F4',.5],['D4',1], ['C4',3],
      ],
      bass: ['C3','C3','C3','C3','G2','G2','C3','C3','F3','F3','C3','C3','F3','F3','C3','C3','G2','G2','C3','C3','C3','G2','C3']
            .map((r) => [r, r]) },
  ];

  const SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  const freq = (n) => { const m = n.match(/^([A-G]#?)(\d)$/); return 440 * Math.pow(2, (SEMI[m[1]] + 12 * (+m[2] + 1) - 69) / 12); };

  /* ===================== synth engine ===================== */
  let ctx = null, master = null, noiseBuf = null;
  let timer = null, nextTime = 0, evIdx = 0, evBeat = 0, curSong = null, events = [];

  function ensureCtx() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    const delay = ctx.createDelay(); delay.delayTime.value = .24;
    const fb = ctx.createGain(); fb.gain.value = .25;
    const wet = ctx.createGain(); wet.gain.value = .22;
    master.connect(comp); master.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(comp);
    comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * .3, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function note(f, t, dur, { type = 'triangle', vol = .3, lp = 3200, detune = 0 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    l.type = 'lowpass'; l.frequency.value = lp;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + .012);
    g.gain.exponentialRampToValueAtTime(vol * .55, t + Math.min(.12, dur * .5));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(l); l.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + .05);
  }
  function lead(name, t, dur) {
    const f = freq(name);
    note(f, t, dur * .94, { type: 'triangle', vol: .34 });
    note(f, t, dur * .9, { type: 'square', vol: .06, lp: 2400, detune: 6 });
    note(f * 2, t, dur * .4, { type: 'sine', vol: .05 }); // glassy sparkle
  }
  function bell(t, accent) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 7200; hp.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(accent ? .22 : .11, t); g.gain.exponentialRampToValueAtTime(.0001, t + .11);
    s.connect(hp); hp.connect(g); g.connect(master); s.start(t); s.stop(t + .14);
  }

  function buildEvents(song) {
    const out = []; let b = 0;
    for (const [p, len] of song.notes) { out.push({ b, p, len }); b += len; }
    return { out, total: Math.ceil(b / song.bpb) * song.bpb };
  }

  function scheduleUntil(limit) {
    const spb = 60 / curSong.bpm;
    while (nextTime < limit) {
      const ev = events[evIdx];
      const t = nextTime;
      if (ev.p !== 'R') lead(ev.p, t, ev.len * spb);
      // accompaniment for beats that begin inside this note's span handled per-beat below
      const next = events[evIdx + 1];
      const startBeat = ev.b, endBeat = ev.b + ev.len;
      // schedule bass + bells for every half-beat that starts within this note
      for (let hb = Math.ceil(startBeat * 2) / 2; hb < endBeat - 1e-6; hb += .5) {
        const tt = t + (hb - startBeat) * spb;
        const bar = Math.floor(hb / curSong.bpb), pos = hb - bar * curSong.bpb;
        const chord = curSong.bass[bar % curSong.bass.length];
        if (pos === 0) note(freq(chord[0]), tt, spb * 1.6, { type: 'triangle', vol: .38, lp: 700 });
        else if (curSong.bpb === 4 && pos === 2) note(freq(chord[1]), tt, spb * 1.2, { type: 'triangle', vol: .3, lp: 700 });
        else if (curSong.bpb === 3 && (pos === 1 || pos === 2)) note(freq(chord[1]) * 2, tt, spb * .5, { type: 'sine', vol: .08, lp: 1500 });
        if (curSong.bells) bell(tt, Number.isInteger(hb));
      }
      nextTime += ev.len * spb;
      evIdx += 1;
      if (evIdx >= events.length) { evIdx = 0; nextTime += (curSong.total - (ev.b + ev.len)) * spb; }
    }
  }

  function startSynth(songIdx) {
    ensureCtx(); stopSynth();
    curSong = SONGS[songIdx];
    const built = buildEvents(curSong); events = built.out; curSong.total = built.total;
    evIdx = 0; nextTime = ctx.currentTime + .15;
    master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(0.6, ctx.currentTime);
    timer = setInterval(() => scheduleUntil(ctx.currentTime + .35), 60);
  }
  function stopSynth() { if (timer) { clearInterval(timer); timer = null; } }

  /* ===================== automatic music (no player) =====================
   * Which song plays? (first match wins)
   *   1. MUSIC=... in .env  -> a file in /music (e.g. MUSIC=jingle.mp3) or a built-in title (e.g. MUSIC=Deck the Halls)
   *   2. any audio files you put in /music (played one after another, repeating)
   *   3. built-in "Jingle Bells"
   */
  const audio = new Audio(); audio.preload = 'auto';
  const hint = $('tapHint'), muteBtn = $('muteBtn');
  let queue = [], qi = 0, playing = false, muted = false;

  function applyMute() {
    audio.muted = muted; if (master) master.gain.value = muted ? 0 : 0.6;
    muteBtn.textContent = muted ? '\u{1F507}' : '\u{1F50A}';
    muteBtn.setAttribute('aria-label', muted ? 'Unmute music' : 'Mute music');
  }

  async function playItem(i) {
    qi = (i + queue.length) % queue.length;
    const t = queue[qi];
    stopSynth(); audio.pause();
    try {
      if (t.kind === 'synth') {
        ensureCtx(); if (ctx.state !== 'running') await ctx.resume();
        if (ctx.state !== 'running') throw new Error('blocked');
        startSynth(t.idx); applyMute();
      } else {
        audio.src = '/music/' + encodeURIComponent(t.file); audio.muted = muted;
        await audio.play();
      }
      playing = true; hint.hidden = true;
    } catch (_) { playing = false; hint.hidden = false; }
  }

  audio.addEventListener('ended', () => playItem(qi + 1));
  audio.addEventListener('error', () => { if (queue.length > 1) playItem(qi + 1); });
  muteBtn.addEventListener('click', (e) => { e.stopPropagation(); muted = !muted; applyMute(); });
  $('logoutBtn').addEventListener('click', async () => {
    stopSynth(); audio.pause();
    try { await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', credentials: 'same-origin' }); } catch (_) {}
    location.href = '/';
  });

  // If the browser still blocks sound (e.g. page was reloaded), the first click/tap/key starts it.
  function unlock() {
    removeEventListener('pointerdown', unlock); removeEventListener('keydown', unlock);
    if (!playing) playItem(qi);
  }
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);

  (async function init() {
    let files = [], wanted = '';
    try {
      const r = await fetch('/api/tracks', { credentials: 'same-origin' });
      if (r.ok) { const j = await r.json(); files = j.tracks.map((t) => t.file); wanted = (j.selected || '').trim().toLowerCase(); }
    } catch (_) {}
    const synthIdx = (name) => SONGS.findIndex((s) => s.name.toLowerCase().includes(name));
    const fileIdx = (name) => files.findIndex((f) => f.toLowerCase().includes(name));
    if (wanted && fileIdx(wanted) >= 0) queue = [{ kind: 'file', file: files[fileIdx(wanted)] }];
    else if (wanted && synthIdx(wanted) >= 0) queue = [{ kind: 'synth', idx: synthIdx(wanted) }];
    else if (files.length) queue = files.map((f) => ({ kind: 'file', file: f }));
    else queue = [{ kind: 'synth', idx: 0 }];
    applyMute();
    playItem(0); // shows the small "tap anywhere" banner only if the browser blocks autoplay
  })();
})();
