/* Quorum Quarrel — shared code (host + board) */
(function () {
  const SOUND_FILES = {
    intro: 'sounds/intro.wav',
    wrong: 'sounds/wrong.wav',
    correct: 'sounds/correct.wav',
    'you-said': 'sounds/you-said.wav',
    ding: 'sounds/ding.wav',
  };

  const STATE_KEY = 'ff-state-v1';
  const MSG_KEY = 'ff-msg';

  function defaultState() {
    return {
      view: 'intro',            // intro | board | fm | winner
      teams: [{ name: 'TEAM A', score: 0 }, { name: 'TEAM B', score: 0 }],
      round: 0,
      mult: 1,
      qid: 0,
      question: '',
      answers: [],              // {t, p, r (counted/revealed), m (shown after round, not counted)}
      strikes: 0,
      control: null,            // 0 | 1 | null
      phase: 'faceoff',         // faceoff | play | steal | over
      stealTeam: null,
      awarded: false,
      showQ: false,
      used: [],
      fm: { id: 0, qs: [], p1: [], p2: [], timer: null, target: 200 },
    };
  }

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STATE_KEY));
      if (s && s.teams) return Object.assign(defaultState(), s);
    } catch (e) {}
    return null;
  }
  function saveState(s) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {}
  }

  /* ---- message bus: BroadcastChannel + localStorage fallback ---- */
  function makeBus(onmsg) {
    let bc = null;
    try { bc = new BroadcastChannel('ff'); } catch (e) {}
    const id = Math.random().toString(36).slice(2);
    const seen = new Set();
    let n = 0;
    function handle(m) {
      if (!m || m.from === id || seen.has(m.mid)) return;
      seen.add(m.mid);
      if (seen.size > 300) seen.delete(seen.values().next().value);
      onmsg(m.type, m.data);
    }
    if (bc) bc.onmessage = (e) => handle(e.data);
    window.addEventListener('storage', (e) => {
      if (e.key === MSG_KEY && e.newValue) {
        try { handle(JSON.parse(e.newValue)); } catch (_) {}
      }
    });
    return {
      send(type, data) {
        const m = { from: id, mid: id + ':' + (++n) + ':' + Date.now(), type, data };
        if (bc) bc.postMessage(m);
        try { localStorage.setItem(MSG_KEY, JSON.stringify(m)); } catch (e) {}
      },
    };
  }

  /* ---- sound player ---- */
  function makeSfx() {
    const els = {};
    Object.entries(SOUND_FILES).forEach(([k, src]) => {
      const a = new Audio(src);
      a.preload = 'auto';
      els[k] = a;
    });
    return {
      play(id) {
        const a = els[id];
        if (!a) return;
        try { a.currentTime = 0; } catch (e) {}
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
      },
      stop() {
        Object.values(els).forEach((a) => { try { a.pause(); a.currentTime = 0; } catch (e) {} });
      },
      unlock() {
        // play+pause silently so later play() calls are allowed
        Object.values(els).forEach((a) => {
          const v = a.volume; a.volume = 0;
          const p = a.play();
          const done = () => { try { a.pause(); a.currentTime = 0; } catch (e) {} a.volume = v; };
          if (p && p.then) p.then(done).catch(() => { a.volume = v; }); else done();
        });
      },
    };
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* keep the screen awake while the game is open (Screen Wake Lock API; Electron app also blocks display sleep) */
  let wakeLock = null;
  async function acquireWake() {
    try { if (navigator.wakeLock && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') acquireWake(); });
  ['click', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, acquireWake, { passive: true }));
  acquireWake();
  const awake = () => !!wakeLock || /Electron\//.test(navigator.userAgent);

  window.FF = { defaultState, loadState, saveState, makeBus, makeSfx, esc, SOUND_FILES, awake };
})();
