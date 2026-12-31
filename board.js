/* Game board window */
(function () {
  const $ = (id) => document.getElementById(id);
  const sfx = FF.makeSfx();
  let S = FF.loadState() || FF.defaultState();
  let audioOn = false;
  let lastQid = -1, lastView = null;
  let shownScores = [0, 0], shownBank = 0;

  /* ---------- scale stage to window ---------- */
  function fit() {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    const st = $('stage');
    st.style.transform = `translate(${(innerWidth - 1920 * k) / 2}px,${(innerHeight - 1080 * k) / 2}px) scale(${k})`;
  }
  addEventListener('resize', fit); fit();

  /* ---------- bus ---------- */
  const bus = FF.makeBus((type, d) => {
    if (type === 'state') { S = d; render(); }
    else if (type === 'fx') fx(d);
    else if (type === 'ping') announce();
  });
  function announce() { bus.send('board', { audio: audioOn }); }
  announce(); setInterval(announce, 3000);
  bus.send('hello', {});

  /* ---------- audio gate ---------- */
  function enableAudio() {
    if (audioOn) return;
    audioOn = true; sfx.unlock();
    $('gate').classList.add('gone');
    announce();
    $('hint').classList.add('show'); setTimeout(() => $('hint').classList.remove('show'), 5000);
  }
  document.addEventListener('click', enableAudio);
  document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') toggleFS(); else enableAudio(); });
  document.addEventListener('dblclick', toggleFS);
  function toggleFS() {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {});
  }

  /* ---------- helpers ---------- */
  function tween(el, from, to, ms, cb) {
    const t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = Math.round(from + (to - from) * k);
      if (k < 1) requestAnimationFrame(step); else if (cb) cb();
    })(t0);
  }
  function setNum(el, from, to) {
    if (from === to) { el.textContent = to; return; }
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    tween(el, from, to, 900);
  }
  function fitText(t) { const n = t.length; return n > 30 ? 30 : n > 24 ? 36 : n > 18 ? 42 : n > 14 ? 48 : 54; }

  /* ---------- render ---------- */
  function render() {
    // views
    ['intro', 'board', 'fm', 'winner'].forEach((v) => $('v-' + v).classList.toggle('active', S.view === v));
    if (S.view === 'winner' && lastView !== 'winner') confetti();
    lastView = S.view;

    // team names
    $('iv-a').textContent = S.teams[0].name; $('iv-b').textContent = S.teams[1].name;
    [0, 1].forEach((i) => {
      $('tn' + i).textContent = S.teams[i].name;
      const was = shownScores[i], now = S.teams[i].score;
      if (was !== now) { setNum($('ts' + i), was, now); $('ts' + i).classList.add('score-pop'); setTimeout(() => $('ts' + i).classList.remove('score-pop'), 700); shownScores[i] = now; }
      else $('ts' + i).textContent = now;
    });

    // control / steal markers
    const ctlIdx = S.phase === 'steal' ? S.stealTeam : S.control;
    [0, 1].forEach((i) => {
      const el = $('team' + i);
      el.classList.toggle('ctl', ctlIdx === i);
      el.classList.toggle('steal', ctlIdx === i && S.phase === 'steal');
      $('tf' + i).textContent = S.phase === 'steal' && ctlIdx === i ? 'STEAL!' : 'IN CONTROL';
    });

    // round info
    $('b-round').textContent = S.round ? 'ROUND ' + S.round : 'GET READY';
    $('b-mult').textContent = S.mult > 1 ? '×' + S.mult : '';

    // bank
    const bank = S.answers.filter((a) => a.r).reduce((s, a) => s + a.p, 0) * S.mult;
    if (bank !== shownBank) { setNum($('b-bank'), shownBank, bank); shownBank = bank; } else $('b-bank').textContent = bank;

    // strikes
    [...$('strikes').children].forEach((el, i) => el.classList.toggle('on', i < S.strikes));

    // question bar
    const qb = $('qbar'); qb.textContent = S.question || ''; qb.classList.toggle('show', !!(S.showQ && S.question));

    renderTiles();
    renderFM();
    if (S.view === 'winner') {
      const [a, b] = S.teams; const tie = a.score === b.score;
      const w = a.score >= b.score ? a : b;
      $('win-name').textContent = tie ? 'IT’S A TIE!' : w.name;
      $('win-score').textContent = tie ? a.score + ' – ' + b.score : w.score + ' POINTS';
    }
  }

  function renderTiles() {
    const grid = $('grid');
    const n = S.answers.length;
    if (S.qid !== lastQid) {
      lastQid = S.qid;
      grid.innerHTML = '';
      grid.className = 'grid' + (n <= 4 ? ' single n' + n : '');
      const slots = n <= 4 ? n : 8;
      for (let i = 0; i < slots; i++) {
        const a = S.answers[i];
        const t = document.createElement('div');
        t.className = 'tile enter' + (a ? '' : ' empty');
        t.style.animationDelay = (i * 60) + 'ms';
        if (a) {
          t.innerHTML = `<div class="inner">
            <div class="face front"><div class="num">${i + 1}</div></div>
            <div class="face back"><div class="atext" style="font-size:${fitText(a.t)}px">${FF.esc(a.t)}</div><div class="apts">${a.p}</div></div>
          </div>`;
        }
        grid.appendChild(t);
      }
    }
    [...grid.children].forEach((t, i) => {
      const a = S.answers[i]; if (!a) return;
      const flipped = a.r || a.m;
      t.classList.toggle('flipped', !!flipped);
      t.classList.toggle('missed', !!a.m && !a.r);
    });
  }

  /* ---------- fast money ---------- */
  let fmBuilt = -1;
  function renderFM() {
    const fm = S.fm;
    const g = $('fm-grid');
    if (fmBuilt !== fm.id) {
      fmBuilt = fm.id; g.innerHTML = '';
      for (let i = 0; i < 5; i++) {
        const r = document.createElement('div'); r.className = 'fm-row';
        r.innerHTML = `<div class="fm-cell a1"><span></span></div><div class="fm-cell pts p1"><span></span></div><div class="fm-cell pts p2"><span></span></div><div class="fm-cell a2"><span></span></div>`;
        g.appendChild(r);
      }
    }
    let total = 0;
    [...g.children].forEach((row, i) => {
      [['a1', fm.p1[i], 1], ['p1', fm.p1[i], 2], ['p2', fm.p2[i], 2], ['a2', fm.p2[i], 1]].forEach(([cls, slot, need]) => {
        const cell = row.querySelector('.' + cls); if (!cell || !slot) return;
        const on = slot.st >= need;
        const span = cell.firstElementChild;
        if (on) { span.textContent = need === 1 ? (slot.t || '—') : slot.p; if (need === 1) span.style.fontSize = fitText(slot.t || '') - 8 + 'px'; }
        cell.classList.toggle('on', on);
        if (need === 2) cell.classList.toggle('zero', on && !(slot.p > 0));
      });
      [fm.p1[i], fm.p2[i]].forEach((s) => { if (s && s.st >= 2) total += Number(s.p) || 0; });
    });
    $('fm-total').textContent = total;
    $('fm-target').textContent = (fm.target || 200) + ' POINTS TO WIN';
  }
  setInterval(() => {
    const t = S.fm && S.fm.timer; const el = $('fm-timer');
    if (t && t.running) {
      const left = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
      el.textContent = left; el.classList.add('on'); el.classList.toggle('low', left <= 5);
    } else if (t && !t.running) { el.textContent = 0; el.classList.add('on'); el.classList.remove('low'); }
    else { el.classList.remove('on', 'low'); }
  }, 100);

  /* ---------- fx ---------- */
  function fx(d) {
    switch (d.t) {
      case 'sound':
        if (audioOn) sfx.play(d.id);
        if (d.id === 'you-said') flashEl($('youSaid'), 'show', 1800);
        if (d.id === 'ding' || d.id === 'correct') { $('frame').classList.add('glow'); setTimeout(() => $('frame').classList.remove('glow'), 350); }
        break;
      case 'stop': sfx.stop(); break;
      case 'strike': strikeFx(d.n || 1); break;
      case 'banner': $('banner').textContent = d.text; flashEl($('banner'), 'show', 2200); break;
      case 'confetti': confetti(); break;
    }
  }
  function flashEl(el, cls, ms) {
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms);
  }
  let strikeTimer;
  function strikeFx(n) {
    n = Math.min(3, Math.max(1, n));
    const el = $('strike-fx');
    const X = '<div class="xbox"><svg viewBox="0 0 200 200" stroke-linecap="round"><path d="M38 38 L162 162 M162 38 L38 162" stroke="#fff" stroke-width="50" fill="none"/><path d="M38 38 L162 162 M162 38 L38 162" stroke="url(#xg)" stroke-width="34" fill="none"/></svg></div>';
    el.className = 'n' + n; el.innerHTML = X.repeat(n);
    void el.offsetWidth; el.classList.add('show');
    const st = $('stage'); st.classList.remove('shake');
    clearTimeout(strikeTimer);
    strikeTimer = setTimeout(() => { el.classList.add('hide'); el.classList.remove('show'); }, 1700);
  }

  /* ---------- confetti ---------- */
  let confettiRun = 0;
  function confetti() {
    const cv = $('confetti'), cx = cv.getContext('2d'); const run = ++confettiRun;
    const cols = ['#ffd34d', '#ff5a4a', '#5aa0ff', '#fff', '#7dff9a', '#ff8ad8'];
    const P = Array.from({ length: 260 }, () => ({ x: Math.random() * 1920, y: -Math.random() * 1000, vx: (Math.random() - .5) * 6, vy: 3 + Math.random() * 7, r: 8 + Math.random() * 14, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6, va: (Math.random() - .5) * .4 }));
    const t0 = performance.now();
    (function loop(t) {
      if (run !== confettiRun) return;
      cx.clearRect(0, 0, 1920, 1080);
      P.forEach((p) => { p.x += p.vx; p.y += p.vy; p.a += p.va; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.a); cx.fillStyle = p.c; cx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); cx.restore(); });
      if (t - t0 < 9000) requestAnimationFrame(loop); else cx.clearRect(0, 0, 1920, 1080);
    })(t0);
  }

  render();
})();
