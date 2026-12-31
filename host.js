/* Host / presenter screen */
(function () {
  const $ = (id) => document.getElementById(id);
  const Q = window.FF_QUESTIONS || [];
  const sfxLocal = FF.makeSfx();
  let S = FF.loadState() || FF.defaultState();
  let lastBoardSeen = 0, boardAudio = false;

  /* ---------- bus ---------- */
  const bus = FF.makeBus((type, d) => {
    if (type === 'hello') bus.send('state', S);
    if (type === 'board') { lastBoardSeen = Date.now(); boardAudio = !!d.audio; updateChip(); }
  });
  function persist() { FF.saveState(S); }
  function commit() { persist(); bus.send('state', S); render(); }
  function fx(d) { bus.send('fx', d); }
  function sound(id) {
    fx({ t: 'sound', id });
    if ($('localAudio').checked) sfxLocal.play(id);
  }
  function banner(text) { fx({ t: 'banner', text }); }
  const bankValue = () => S.answers.filter((a) => a.r).reduce((s, a) => s + a.p, 0) * S.mult;
  const rnd = (n) => Math.floor(Math.random() * n);
  const tn = (i) => (i == null ? '—' : S.teams[i].name);

  /* ---------- questions ---------- */
  function pickRandom(min) {
    const used = new Set(S.used);
    let pool = [];
    for (let i = 0; i < Q.length; i++) if (!used.has(i) && Q[i].a.length >= min) pool.push(i);
    if (!pool.length) { S.used = []; for (let i = 0; i < Q.length; i++) if (Q[i].a.length >= min) pool.push(i); }
    const i = pool[rnd(pool.length)]; S.used.push(i); return Q[i];
  }
  function loadQuestion(q) {
    S.qid++; S.question = q.q;
    S.answers = q.a.slice(0, 8).map(([t, p]) => ({ t, p, r: false, m: false }));
    S.strikes = 0; S.control = null; S.phase = 'faceoff'; S.stealTeam = null; S.awarded = false; S.showQ = false;
    S.view = 'board';
    commit();
  }
  function nextRound() {
    if (S.round && !S.awarded && bankValue() > 0 && !confirm('The bank from this round has not been awarded. Start the next round anyway?')) return;
    S.round++; S.mult = S.round >= 5 ? 3 : S.round === 4 ? 2 : 1;
    loadQuestion(pickRandom(+$('minAns').value));
  }
  function swapQuestion() { if (!S.round) S.round = 1; loadQuestion(pickRandom(+$('minAns').value)); }

  /* ---------- game actions ---------- */
  function reveal(i) {
    const a = S.answers[i]; if (!a || a.r || a.m) return;
    a.r = true; sound('correct'); commit();
    if (S.answers.every((x) => x.r || x.m) && S.phase === 'play') banner('BOARD CLEARED!');
  }
  function strike(counted) {
    let n = 1;
    if (counted && S.phase === 'play') {
      S.strikes = Math.min(3, S.strikes + 1); n = S.strikes;
      if (S.strikes >= 3) { S.phase = 'steal'; S.stealTeam = S.control == null ? null : 1 - S.control; }
    }
    fx({ t: 'strike', n }); sound('wrong'); commit();
    if (S.phase === 'steal' && S.strikes >= 3 && counted && n === 3) setTimeout(() => banner('STEAL!'), 2000);
  }
  function unstrike() {
    if (S.strikes > 0) { S.strikes--; if (S.phase === 'steal') { S.phase = 'play'; S.stealTeam = null; } commit(); }
  }
  function setControl(i) { S.control = S.control === i ? null : i; if (S.control != null && S.phase === 'faceoff') S.phase = 'play'; commit(); }
  function award(i) {
    if (S.awarded && !confirm('This round was already awarded. Award again?')) return;
    const b = bankValue(); S.teams[i].score += b; S.awarded = true; S.phase = 'over';
    banner('+' + b); sound('ding'); commit();
  }
  function adjust(i, d) { S.teams[i].score = Math.max(0, S.teams[i].score + d); commit(); }
  function revealRest() {
    const rest = S.answers.map((a, i) => (a.r || a.m ? -1 : i)).filter((i) => i >= 0);
    rest.forEach((i, k) => setTimeout(() => { S.answers[i].m = true; sound('ding'); commit(); }, k * 900));
  }
  function setView(v) { S.view = v; commit(); }
  function resetGame() {
    if (!confirm('Reset the whole game (scores, round, Fast Money)?')) return;
    const names = S.teams.map((t) => t.name); const used = S.used;
    S = FF.defaultState(); S.teams.forEach((t, i) => (t.name = names[i])); S.used = used; commit();
  }

  /* ---------- fast money ---------- */
  function fmNew() {
    const qs = []; const used = new Set(S.used);
    while (qs.length < 5) { const q = pickRandom(5); qs.push(q); }
    const blank = () => Array.from({ length: 5 }, () => ({ t: '', p: 0, st: 0 }));
    S.fm = { id: (S.fm.id || 0) + 1, qs, p1: blank(), p2: blank(), timer: null, target: +$('fmTarget').value || 200 };
    S.view = 'fm'; fmBuilt = -1; commit();
  }
  function fmStep(pl, i) {
    const slot = S.fm['p' + pl][i];
    if (slot.st >= 2) return;
    slot.st++;
    if (slot.st === 2) sound(slot.p > 0 ? 'ding' : 'wrong'); else sound('you-said');
    commit();
  }
  let fmBuilt = -1;
  function renderFMHost() {
    const fm = S.fm;
    if (!fm.qs.length) { $('fm-table').innerHTML = '<div class="hint">Press “New Fast Money Set” to draw 5 questions.</div>'; fmBuilt = -1; return; }
    if (fmBuilt !== fm.id) {
      fmBuilt = fm.id;
      const wrap = document.createElement('div');
      wrap.innerHTML = '<div class="fmhead"><span></span><span>PLAYER 1</span><span>PLAYER 2</span></div>';
      fm.qs.forEach((q, i) => {
        const row = document.createElement('div'); row.className = 'fmrow';
        const opts = '<option value="">— board answer —</option>' + q.a.map((a, k) => `<option value="${k}">${FF.esc(a[0])} (${a[1]})</option>`).join('') + '<option value="x">Not on board (0)</option>';
        const cell = (pl) => `<div class="fmcell" data-pl="${pl}" data-i="${i}"><select>${opts}</select>
          <div class="l"><input type="text" placeholder="answer said" class="tx"><input type="number" class="pt" min="0" max="100" value="0"></div>
          <div class="l"><button class="btn blue go">Show answer</button><button class="btn rs" title="Hide again">&#8634;</button><span class="st"></span></div></div>`;
        row.innerHTML = `<span class="n">${i + 1}</span>${cell(1)}${cell(2)}<div class="fq">${FF.esc(q.q)}</div>`;
        wrap.appendChild(row);
      });
      const tbl = $('fm-table'); tbl.innerHTML = ''; tbl.appendChild(wrap);
      tbl.querySelectorAll('.fmcell').forEach((c) => {
        const pl = +c.dataset.pl, i = +c.dataset.i, slot = () => S.fm['p' + pl][i];
        c.querySelector('select').onchange = (e) => {
          const v = e.target.value; if (v === '') return;
          const s = slot();
          if (v === 'x') { s.p = 0; c.querySelector('.pt').value = 0; } else { const a = S.fm.qs[i].a[+v]; s.t = a[0]; s.p = a[1]; c.querySelector('.tx').value = a[0]; c.querySelector('.pt').value = a[1]; }
          persist();
        };
        c.querySelector('.tx').oninput = (e) => { slot().t = e.target.value.toUpperCase(); persist(); };
        c.querySelector('.pt').oninput = (e) => { slot().p = +e.target.value || 0; persist(); };
        c.querySelector('.go').onclick = () => fmStep(pl, i);
        c.querySelector('.rs').onclick = () => { slot().st = 0; commit(); };
      });
    }
    $('fm-table').querySelectorAll('.fmcell').forEach((c) => {
      const s = S.fm['p' + c.dataset.pl][+c.dataset.i];
      const go = c.querySelector('.go');
      go.textContent = s.st === 0 ? 'Show answer' : s.st === 1 ? 'Show points' : '✓ shown';
      go.disabled = s.st >= 2;
      c.querySelector('.st').textContent = s.st >= 2 ? s.p + ' pts' : '';
    });
    let total = 0;
    [...fm.p1, ...fm.p2].forEach((s) => { if (s.st >= 2) total += +s.p || 0; });
    $('h-fmtotal').textContent = total + ' / ' + (fm.target || 200);
  }
  function fmTimer(sec) {
    S.fm.timer = { endsAt: Date.now() + sec * 1000, total: sec, running: true };
    S.view = 'fm'; commit();
  }
  setInterval(() => {
    const t = S.fm.timer, el = $('h-timer');
    if (t && t.running) {
      const left = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
      el.textContent = left; el.classList.toggle('low', left <= 5);
      if (Date.now() >= t.endsAt) { t.running = false; sound('wrong'); commit(); }
    } else el.textContent = t ? '0' : '';
  }, 200);

  /* ---------- render ---------- */
  function render() {
    $('h-round').textContent = S.round; $('mult').value = String(S.mult);
    const ph = $('h-phase'); ph.className = 'phase ' + S.phase;
    ph.textContent = !S.question ? 'no question' : { faceoff: 'Face-off', play: 'Playing', steal: 'STEAL', over: 'Round over' }[S.phase];
    $('qtext').innerHTML = S.question ? FF.esc(S.question) : 'Press <b>Next Round</b> to load the first question.';
    $('btn-showq').textContent = S.showQ ? 'Hide question on board' : 'Show question on board';
    $('btn-showq').classList.toggle('on', S.showQ);

    const al = $('alist'); al.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const a = S.answers[i]; const b = document.createElement('button');
      b.className = 'arow' + (a ? (a.r ? ' r' : a.m ? ' m' : '') : ' empty');
      if (a) { b.innerHTML = `<span class="n">${i + 1}</span><span class="t">${FF.esc(a.t)}</span><span class="p">${a.p}</span>`; b.onclick = () => reveal(i); }
      al.appendChild(b);
    }
    // teams
    [0, 1].forEach((i) => {
      const box = $('tb' + i);
      if (!box.dataset.built) {
        box.dataset.built = 1;
        box.innerHTML = `<input type="text" maxlength="22"><div class="sc"></div>
          <div class="adj"><button class="btn" data-d="-10">−10</button><button class="btn" data-d="-1">−1</button><button class="btn" data-d="1">+1</button><button class="btn" data-d="10">+10</button></div>
          <button class="btn blue ctlbtn" style="width:100%">Has control</button>`;
        box.querySelector('input').oninput = (e) => { S.teams[i].name = e.target.value.toUpperCase(); persist(); bus.send('state', S); $('awn' + i).textContent = S.teams[i].name; };
        box.querySelectorAll('.adj button').forEach((bt) => (bt.onclick = () => adjust(i, +bt.dataset.d)));
        box.querySelector('.ctlbtn').onclick = () => setControl(i);
      }
      const inp = box.querySelector('input'); if (document.activeElement !== inp) inp.value = S.teams[i].name;
      box.querySelector('.sc').textContent = S.teams[i].score;
      const ctl = (S.phase === 'steal' ? S.stealTeam : S.control) === i;
      box.classList.toggle('ctl', ctl);
      box.querySelector('.ctlbtn').textContent = S.phase === 'steal' && ctl ? 'STEALING' : S.control === i ? '★ Has control (click to clear)' : 'Has control';
      $('awn' + i).textContent = S.teams[i].name;
    });
    const bv = bankValue();
    $('h-bank').textContent = bv; $('h-bankx').textContent = S.mult > 1 ? `(face value × ${S.mult})` : '';
    [...$('h-strikes').children].forEach((el, i) => el.classList.toggle('on', i < S.strikes));
    document.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === S.view));

    // hint
    const h = $('h-hint'); h.className = 'hint';
    const all = S.answers.length && S.answers.every((a) => a.r || a.m);
    if (!S.question) h.textContent = '';
    else if (S.awarded) { h.textContent = 'Round finished — press Next Round.'; }
    else if (S.phase === 'steal') { h.className = 'hint alert'; h.textContent = `STEAL: ${tn(S.stealTeam)} confer and get ONE guess. On the board? Click the answer, then “Award bank → ${tn(S.stealTeam)}”. Miss? Press X, then award to ${tn(S.control)}.`; }
    else if (all) { h.className = 'hint good'; h.textContent = 'Board cleared! Award the bank to the playing team.'; }
    else if (S.phase === 'faceoff') h.textContent = 'FACE-OFF: Ask the question. Use “X — face-off” for a miss. When a team wins control, click “Has control” for that team.';
    else h.textContent = `${tn(S.control)} is playing — click an answer when it’s on the board, STRIKE when it isn’t (3 strikes = steal).`;

    $('aw0').classList.toggle('on', S.phase === 'steal' ? S.stealTeam === 0 : false);
    $('aw1').classList.toggle('on', S.phase === 'steal' ? S.stealTeam === 1 : false);
    renderFMHost();
    updateChip();
  }

  function updateChip() {
    const c = $('chip-board'); const ok = Date.now() - lastBoardSeen < 8000;
    c.className = 'chip ' + (ok ? (boardAudio ? 'ok' : 'warn') : '');
    c.textContent = !ok ? 'Board: not connected' : boardAudio ? 'Board connected · sound ON' : 'Board connected · click the board window to enable sound';
  }
  setInterval(updateChip, 2000);

  /* ---------- wiring ---------- */
  setInterval(() => { const c = $('chip-awake'); const a = FF.awake(); c.textContent = a ? 'Screen: staying awake' : 'Screen: may sleep'; c.className = 'chip ' + (a ? 'ok' : 'warn'); }, 1500);
  $('openBoard').onclick = () => { window.open('board.html', 'ff-board', 'width=1280,height=720'); setTimeout(() => bus.send('ping', {}), 800); };
  $('btn-next').onclick = nextRound; $('btn-swap').onclick = swapQuestion;
  $('btn-showq').onclick = () => { S.showQ = !S.showQ; commit(); };
  $('mult').onchange = (e) => { S.mult = +e.target.value; commit(); };
  $('btn-strike').onclick = () => strike(S.phase === 'play');
  $('btn-xface').onclick = () => strike(false);
  $('btn-unstrike').onclick = unstrike; $('btn-reveal-rest').onclick = revealRest;
  $('aw0').onclick = () => award(0); $('aw1').onclick = () => award(1);
  document.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { setView(b.dataset.v); if (b.dataset.v === 'winner') fx({ t: 'confetti' }); }));
  $('fm-new').onclick = fmNew;
  $('fmTarget').onchange = (e) => { S.fm.target = +e.target.value || 200; commit(); };
  document.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => fmTimer(+b.dataset.t)));
  $('fm-stop').onclick = () => { S.fm.timer = null; commit(); };

  function soundBtn(id) {
    if (id === 'stop') { fx({ t: 'stop' }); sfxLocal.stop(); return; }
    if (id === 'intro') { S.view = 'intro'; commit(); }
    if (id === 'wrong') { strike(false); return; }
    sound(id);
  }
  document.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => soundBtn(b.dataset.s)));

  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag) || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (/^[1-8]$/.test(k)) reveal(+k - 1);
    else if (k === 'x') $('btn-strike').click();
    else if (k === 'f') soundBtn('wrong');
    else if (k === 'c') soundBtn('correct');
    else if (k === 'd') soundBtn('ding');
    else if (k === 'y') soundBtn('you-said');
    else if (k === 'i') soundBtn('intro');
    else if (k === 's') soundBtn('stop');
  });

  /* search dialog */
  function runSearch() {
    const term = $('sq').value.trim().toLowerCase(); const out = [];
    for (let i = 0; i < Q.length && out.length < 60; i++) {
      if (!term || Q[i].q.toLowerCase().includes(term) || Q[i].a.some((a) => a[0].toLowerCase().includes(term))) out.push(i);
    }
    $('sres').innerHTML = out.map((i) => `<button data-i="${i}">${FF.esc(Q[i].q)}<br><small>${Q[i].a.map((a) => FF.esc(a[0]) + ' ' + a[1]).join(' · ')}</small></button>`).join('') || '<small>No matches</small>';
    $('scount').textContent = `${out.length}${out.length === 60 ? '+' : ''} shown of ${Q.length.toLocaleString()} questions`;
    $('sres').querySelectorAll('button[data-i]').forEach((b) => (b.onclick = () => { if (!S.round) S.round = 1; S.used.push(+b.dataset.i); loadQuestion(Q[+b.dataset.i]); $('dlg-search').close(); }));
  }
  $('btn-search').onclick = () => { $('dlg-search').showModal(); $('sq').focus(); runSearch(); };
  $('sq').oninput = runSearch;

  /* custom question dialog */
  $('btn-custom').onclick = () => $('dlg-custom').showModal();
  $('cload').onclick = () => {
    const lines = $('ctext').value.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 3) { alert('Enter a question plus at least 2 answers.'); return; }
    const a = lines.slice(1, 9).map((l) => { const [t, p] = l.split('|'); return [t.trim().toUpperCase(), parseInt(p, 10) || 0]; });
    if (!S.round) S.round = 1; loadQuestion({ q: lines[0], a }); $('dlg-custom').close();
  };

  // header extras
  const reset = document.createElement('button'); reset.className = 'btn'; reset.textContent = 'New Game'; reset.onclick = resetGame;
  $('chip-board').parentNode.appendChild(reset);

  bus.send('state', S); bus.send('ping', {});
  render();
})();
