// Panel window controller: applies the style prefs (screen + case), polls the
// app, and feeds the active screen.
//
//   LED screen        GET /api/display/frame  (raw 64×32 RGB, 10 fps)
//   flip / e-ink      GET /api/display/model  (plugin describe() data, 4 Hz) → layout → Board
//                     plus the frame when the board shows raw pixels (maze, unknown modules)
//
// Preview mode (the gallery): ?fixture=<n>&screen=…&case=…&color=… draws sample
// data from js/fixtures.js and never polls.

(function (FC) {
  const params = new URLSearchParams(location.search);
  const preview = params.has('fixture');
  const body = document.body;
  const screenEl = document.getElementById('screen');
  const offline = document.getElementById('offline');

  const screens = {
    led: new FC.LedScreen(screenEl),
    flipboard: new FC.FlipScreen(screenEl),
    eink: new FC.EinkScreen(screenEl),
  };
  const viz = window.__viz = new FC.Viz(screenEl);   // Now Playing's "viz_*" styles, over any screen

  const heat = window.__heat = new FC.Heatmap(screenEl);   // Airport Heatmap, over any screen

  let prefs = { screen: 'led', case: 'none', case_color: '', led_style: 'round', bezel: true, glow: true, flip_sound: false };
  let state = null;          // {plugin, model} from /api/display/model (or a fixture)
  let frame = null;          // latest raw pixels
  let brightness = 100;
  let lastBoard = '';

  const current = () => screens[prefs.screen] || screens.led;

  // Called by the app (evaluate_js) when settings change, and once at load
  window.applyPrefs = (p) => {
    prefs = { ...prefs, ...p };
    body.dataset.screen = prefs.screen;
    body.dataset.case = prefs.case;
    body.dataset.color = prefs.case_color || '';
    body.classList.toggle('bezel', !!prefs.bezel);
    setTimeout(() => window.placeGrips && window.placeGrips(), 60);   // the case may have changed
    for (const [name, s] of Object.entries(screens)) s.show(name === prefs.screen);
    for (const s of Object.values(screens)) s.applyPrefs(prefs);
    viz.setScreen(prefs.screen);
    heat.setScreen(prefs.screen);
    lastBoard = '';
    resize();
    relayout();
  };

  function resize() {
    body.classList.toggle('fs', window.innerWidth >= screen.width - 1 && window.innerHeight >= screen.height - 1);
    current().resize();
  }
  window.addEventListener('resize', resize);

  // ---- boards (flip / e-ink) ---------------------------------------------------------
  function relayout() {
    if (prefs.screen === 'led' || !state) return;
    const board = FC.buildBoard(state, Date.now());
    const sig = JSON.stringify(board);
    if (sig === lastBoard) return;
    lastBoard = sig;
    current().setBoard(board);
    current().lastBoardObj = board;
  }
  setInterval(relayout, 250);          // layouts page and tick on their own clock

  const wantsFrame = () => prefs.screen === 'led' || !!(current().lastBoardObj && current().lastBoardObj.pixels);

  function gotFrame(px, b) {
    frame = px;
    if (b !== brightness) {
      brightness = b;
      screens.eink.setBrightness(b);
      screenEl.style.setProperty('--dim', String(0.3 + 0.7 * b / 100));
    }
    if (!px) return;
    if (prefs.screen === 'led') screens.led.draw(px, b);
    else current().setFrame(px);
  }

  // ---- live polling ---------------------------------------------------------------
  function same(a, b) {
    if (!a || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  async function pollFrame() {
    const t0 = performance.now();
    if (wantsFrame()) {
      try {
        const r = await fetch('/api/display/frame', { cache: 'no-store' });
        if (!r.ok) throw new Error(r.status);
        const px = new Uint8Array(await r.arrayBuffer());
        const b = parseInt(r.headers.get('X-Brightness') || '100', 10);
        if (b !== brightness || !same(frame, px)) gotFrame(px, b);
        offline.style.display = 'none';
      } catch (e) {
        if (!frame) offline.style.display = 'flex';
      }
    }
    setTimeout(pollFrame, Math.max(0, 100 - (performance.now() - t0)));
  }

  // ---- Now Playing ⏮ ⏯ ⏭ ----------------------------------------------------------
  // Shown (on hover, see panel.css) only while Now Playing is up with a source that can skip
  const npMsg = document.getElementById('np-msg');
  let npMsgTimer = null;
  function npControls() {
    const on = !preview && !!state && state.plugin === 'now_playing' && !!(state.model && state.model.can_skip);
    body.classList.toggle('np-skip', on);
    viz.setModel(state && state.plugin === 'now_playing' ? state.model : null);
    heat.setModel(state && state.plugin === 'airport_heatmap' ? state.model : null);
    body.classList.toggle('np-paused', on && !!state.model.paused);
    document.querySelector('.np-main').title = on && state.model.paused ? 'Play' : 'Pause';
  }
  function npSay(text) {
    npMsg.textContent = text;
    npMsg.classList.add('on');
    clearTimeout(npMsgTimer);
    npMsgTimer = setTimeout(() => npMsg.classList.remove('on'), 4000);
  }
  for (const btn of document.querySelectorAll('.np-btn')) {
    // Keep clicks off the window drag (Windows easy_drag listens for mousedown) and double-click full screen
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('dblclick', (e) => e.stopPropagation());
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (btn.classList.contains('busy')) return;
      btn.classList.add('busy');
      try {
        const action = btn.dataset.action;
        const r = await fetch('/api/now_playing/control', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                                                            body: JSON.stringify({ action }) }).then((r) => r.json());
        if (!r.ok) npSay(r.error || "Couldn't control the music");
        else if (action === 'playpause') body.classList.toggle('np-paused');   // until the next poll confirms it
      } catch (err) {
        npSay("Couldn't control the music");
      }
      setTimeout(() => btn.classList.remove('busy'), 400);
    });
  }

  let lastRev = null, modelTicks = 0;
  async function pollModel() {
    const t0 = performance.now();
    // The LED screen only needs the model for the ⏮ ⏭ buttons, so it asks once a second
    modelTicks++;
    if (prefs.screen !== 'led' || modelTicks % 4 === 0) {
      try {
        const r = await fetch('/api/display/model', { cache: 'no-store' });
        if (!r.ok) throw new Error(r.status);
        const m = await r.json();
        if (m.rev !== lastRev) {
          lastRev = m.rev;
          state = { plugin: m.plugin, model: m.model };
          relayout();
          npControls();
        }
        if (m.brightness !== brightness) gotFrame(frame, m.brightness);
        offline.style.display = 'none';
      } catch (e) {
        if (!state) offline.style.display = 'flex';
      }
    }
    setTimeout(pollModel, Math.max(0, 250 - (performance.now() - t0)));
  }

  // ---- preview (gallery) ---------------------------------------------------------------
  // A stand-in frame for pixel boards: a little maze in LED colours
  function demoFrame() {
    const W = 64, H = 32, px = new Uint8Array(W * H * 3);
    const set = (x, y, c) => { const i = (y * W + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      if (x % 4 === 0 || y % 4 === 0) if (!(rnd() < 0.42 && x % 4 && y % 4 === 0) && !(rnd() < 0.42 && y % 4 && x % 4 === 0)) set(x, y, [40, 90, 255]);
    for (let x = 2; x < 40; x++) set(x, 2, [255, 210, 0]);
    for (let y = 2; y < 22; y++) set(39, y, [255, 210, 0]);
    set(39, 22, [255, 60, 60]);
    return px;
  }

  // Context menu → native menu; double-click → full screen
  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (window.pywebview) window.pywebview.api.context_menu();
  });
  document.addEventListener('dblclick', () => { if (window.pywebview) window.pywebview.api.toggle_fullscreen(); });

  // Resize zones: on the Mac the native view handles the drag before the page sees it; on
  // Windows the page starts it (and keeps the click off easy_drag, which would move the window)
  for (const g of document.querySelectorAll('.grip')) {
    g.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const api = window.pywebview && window.pywebview.api;
      if (e.button === 0 && api && api.resize_start) api.resize_start(Number(g.dataset.x), Number(g.dataset.y));
    });
    g.addEventListener('dblclick', (e) => e.stopPropagation());
  }
  if (preview) body.classList.add('preview');

  // Windows cuts the window to the case's shape (shell_win), so zones on the window's edges
  // would be cut off wherever a case doesn't fill its window (the bedside clock's top, the
  // iMac's and mid-century's rounded sides). There they go on the case body's edges instead.
  const WINDOWS = /Windows/.test(navigator.userAgent);
  function placeGrips() {
    if (!WINDOWS) return;
    const root = document.documentElement.style;
    const part = [document.querySelector('#case .c-body'), document.getElementById('case')]
      .find(el => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    if (!part) return;
    const r = part.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    const cs = getComputedStyle(part);
    // The corner's radius (horizontal / vertical, px or % of the box): pull the corner zone in
    // to about where the curve is, so it lands on the case and not in the cut-away corner
    const [rx, ry] = (cs.borderTopLeftRadius || '0').split(' ');
    const px = (v, size) => v && v.endsWith('%') ? parseFloat(v) / 100 * size : parseFloat(v) || 0;
    const cx = Math.max(0, px(rx, r.width) * 0.29 - 6), cy = Math.max(0, px(ry || rx, r.height) * 0.29 - 6);
    root.setProperty('--gl', Math.max(0, r.left) + 'px');
    root.setProperty('--gt', Math.max(0, r.top) + 'px');
    root.setProperty('--gr', Math.max(0, W - r.right) + 'px');
    root.setProperty('--gb', Math.max(0, H - r.bottom) + 'px');
    root.setProperty('--gcx', cx + 'px');
    root.setProperty('--gcy', cy + 'px');
  }
  window.addEventListener('resize', placeGrips);
  window.placeGrips = placeGrips;
  setTimeout(placeGrips, 300);

  if (preview) {
    const fx = FC.FIXTURES[Number(params.get('fixture'))] || FC.FIXTURES[0];
    state = { plugin: fx.plugin, model: fx.model };
    if (params.get('viz') && fx.plugin === 'now_playing') {     // ?viz=<preset>: preview a visualizer,
      const v = params.get('viz');                              // or one of the Pi's EQ styles (eq_*)
      state.model = { ...fx.model, style: v.startsWith('eq') ? v : 'viz_' + v, position: 42, seed: 7,
                      show_info: params.get('info') !== '0' };
    }
    window.applyPrefs({
      screen: params.get('screen') || 'flipboard', case: params.get('case') || 'none',
      case_color: params.get('color') || '', led_style: params.get('led_style') || 'round',
      bezel: params.get('bezel') !== '0', glow: true,
    });
    if ((params.get('screen') || 'flipboard') === 'led' && !params.get('viz') && params.get('sample') !== '0' && !(fx.model && fx.model.demo)) {
      // The LED screen: this module's real picture from its current data (the app draws it
      // off-screen); sample data can't go through the Pi's renderers
      fetch(`/api/display/sample/${fx.plugin}`, { cache: 'no-store' }).then(async (r) => {
        if (r.status === 200) { gotFrame(new Uint8Array(await r.arrayBuffer()), 100); return; }
        gotFrame(new Uint8Array(64 * 32 * 3), 100);
        offline.textContent = 'NOTHING TO SHOW YET';
        offline.style.display = 'flex';
      }).catch(() => gotFrame(demoFrame(), 100));
    } else {
      gotFrame(demoFrame(), 100);
    }
    npControls();                 // feeds the visualizer in ?viz= previews, and the heatmap
  } else {
    fetch('/api/desktop/settings').then((r) => r.json()).then(window.applyPrefs).catch(() => window.applyPrefs({}));
    pollFrame();
    pollModel();
  }
})(window.FC);
