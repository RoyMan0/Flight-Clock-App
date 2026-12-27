// Airport Heatmap (desktop only): every recorded arrival and departure of one airport, drawn as
// glowing lines on a canvas over the screen while that module is up. Colour is altitude (one
// scale for arrivals, one for departures); brightness is how many flights used that path.
//
// Paths are added up in a float buffer (FC.HeatField) and tone-mapped on a log scale, so ten
// flights already look good and thousands still show their structure. When the module comes up it
// replays the build-up as a time-lapse, then follows the planes in the air now, a few seconds
// behind real time so they move smoothly between polls.
//
// The model (describe()) only carries the airport, the settings and a tick; flights come from
// GET /api/airport_heatmap/tracks, new ones only. Colours are also in core-src
// plugins/airport_heatmap/render.py (the LED picture): change both.

window.FC = window.FC || {};

(function (FC) {
  const NM_PER_MILE = 0.868976, NM_PER_KM = 0.539957;
  const LIVE_DELAY = 14;                  // seconds behind real time (polls are ~10 s apart)
  const TOP_FT = 30000;                   // top of the colour scales, above the airport
  const STOPS = {                         // [feet above the airport, r, g, b]
    a: [[0, 255, 120, 40], [2500, 255, 50, 40], [6000, 255, 30, 90], [10000, 225, 40, 200],
        [15000, 140, 50, 255], [21000, 60, 80, 255], [30000, 40, 200, 255]],
    d: [[0, 255, 70, 40], [2000, 255, 140, 30], [5000, 255, 225, 50], [9000, 120, 255, 50],
        [15000, 30, 230, 90], [22000, 20, 220, 200], [30000, 40, 170, 255]],
  };
  const LUT_N = 256;
  const LUT = {};
  for (const [kind, stops] of Object.entries(STOPS)) {
    const lut = LUT[kind] = new Float32Array(LUT_N * 3);
    for (let i = 0; i < LUT_N; i++) {
      const ft = i / (LUT_N - 1) * TOP_FT;
      let k = 1;
      while (k < stops.length - 1 && stops[k][0] < ft) k++;
      const a = stops[k - 1], b = stops[k], f = Math.max(0, Math.min(1, (ft - a[0]) / (b[0] - a[0])));
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
    }
  }
  const lutAt = (ft) => 3 * Math.max(0, Math.min(LUT_N - 1, Math.round(ft / TOP_FT * (LUT_N - 1))));
  FC.heatColor = (kind, ft) => { const i = lutAt(ft), l = LUT[kind]; return [l[i], l[i + 1], l[i + 2]]; };

  // ---- the accumulation buffer ---------------------------------------------------------
  FC.HeatField = class {
    constructor(W, H) {
      this.W = W; this.H = H;
      this.acc = new Float32Array(W * H * 4);     // r, g, b (weighted), weight ≈ flights through this pixel
      this.ref = 1.5;                             // the weight shown at full brightness
    }

    clear() { this.acc.fill(0); this.ref = 1.5; }

    // One stretch of a flight: pixel coordinates and feet above the airport at both ends
    line(x0, y0, a0, x1, y1, a1, kind) {
      const W = this.W, H = this.H, acc = this.acc, lut = LUT[kind] || LUT.a;
      if ((x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 >= W && x1 >= W) || (y0 >= H && y1 >= H)) return;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.ceil(len / 0.75)), w = len / n;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const x = x0 + (x1 - x0) * f - 0.5, y = y0 + (y1 - y0) * f - 0.5;
        const ix = Math.floor(x), iy = Math.floor(y);
        if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= H - 1) continue;
        const fx = x - ix, fy = y - iy, c = lutAt(a0 + (a1 - a0) * f);
        const r = lut[c], g = lut[c + 1], b = lut[c + 2];
        for (let k = 0; k < 4; k++) {
          const q = w * (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy);
          const p = ((iy + (k >> 1)) * W + ix + (k & 1)) * 4;
          acc[p] += r * q; acc[p + 1] += g * q; acc[p + 2] += b * q; acc[p + 3] += q;
        }
      }
    }

    // The weight that should read as "full": near the top of what's there, ignoring the few
    // hottest pixels over the runways
    measure() {
      const acc = this.acc, hist = new Uint32Array(256);
      let n = 0;
      for (let p = 3; p < acc.length; p += 28) {
        const w = acc[p];
        if (w > 0.2) { hist[Math.min(255, Math.floor(Math.log2(1 + w) * 16))]++; n++; }
      }
      if (!n) return 1.5;
      let left = n * 0.0012, i = 255;
      while (i > 0 && (left -= hist[i]) > 0) i--;
      return Math.max(1.5, Math.pow(2, i / 16) - 1);
    }

    // Tone-map into RGBA bytes. paper: draw it as ink on this colour instead of light on black
    paint(out, paper) {
      const acc = this.acc, scale = 1 / Math.log(1 + this.ref);
      // Few flights: lift the lone lines. Thousands: hold the crowded middle back, so it keeps its shape
      const curve = Math.max(0.5, Math.min(1.4, 0.25 + 0.11 * Math.log2(1 + this.ref)));
      for (let p = 0; p < acc.length; p += 4) {
        const w = acc[p + 3];
        out[p + 3] = 255;
        if (w <= 0.004) {
          if (paper) { out[p] = paper[0]; out[p + 1] = paper[1]; out[p + 2] = paper[2]; }
          else out[p] = out[p + 1] = out[p + 2] = 0;
          continue;
        }
        const v = Math.pow(Math.log(1 + w) * scale, curve);
        const r = acc[p] / w, g = acc[p + 1] / w, b = acc[p + 2] / w;
        if (paper) {
          const k = Math.min(1, v * 1.15), ink = 0.72 - 0.3 * Math.max(0, v - 0.8);
          out[p] = paper[0] + (r * ink - paper[0]) * k;
          out[p + 1] = paper[1] + (g * ink - paper[1]) * k;
          out[p + 2] = paper[2] + (b * ink - paper[2]) * k;
        } else {
          const k = Math.min(1, v), white = Math.max(0, Math.min(0.75, (v - 0.82) * 1.6));
          out[p] = (r + (255 - r) * white) * k;
          out[p + 1] = (g + (255 - g) * white) * k;
          out[p + 2] = (b + (255 - b) * white) * k;
        }
      }
    }
  };

  // ---- sample flights for the style browser and tests ------------------------------------
  FC.heatDemo = (n = 900, seed = 5) => {
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    const lat0 = 29.9844, lon0 = -95.3414, cos = Math.cos(lat0 * Math.PI / 180), t0 = 1766800000;
    const posts = [38, 142, 218, 322], gates = [8, 70, 98, 172, 196, 262, 285, 350];   // arrival corners, departure headings
    const out = [];
    for (let i = 0; i < n; i++) {
      const arrival = i % 2 === 0, east = rnd() < 0.72, pts = [];
      const add = (x, y, ft) => pts.push(Math.round((lat0 + y / 60) * 1e4), Math.round((lon0 + x / 60 / cos) * 1e4), Math.round(ft / 100));
      const side = east ? 1 : -1, rw = (rnd() < 0.5 ? 1.4 : -1.2);
      const path = [];
      if (arrival) {
        const th = posts[Math.floor(rnd() * 4)] * Math.PI / 180, far = (th + gauss() * 0.35);
        const px = Math.sin(th) * 30 + gauss(), py = Math.cos(th) * 30 + gauss();
        path.push([Math.sin(far) * 82, Math.cos(far) * 82, 27000 + gauss() * 5000], [px, py, 11000 + gauss() * 1200]);
        const down = -side * (12 + rnd() * 9), base = Math.sign(py) * (6 + rnd() * 2);
        if (Math.sign(px) === side) path.push([side * 6, base, 6500]);
        path.push([down, base, 4500 + rnd() * 900], [down - side * 1.5, rw + (base - rw) * 0.3, 3300], [down + side * 2, rw, 2900], [0, rw, 90]);
      } else {
        const th = (gates[Math.floor(rnd() * gates.length)] + gauss() * 4) * Math.PI / 180;
        path.push([0, rw, 90], [side * 3, rw, 1700], [side * 5 + Math.sin(th) * 4, rw + Math.cos(th) * 4, 4300],
                  [Math.sin(th) * 24, Math.cos(th) * 24, 12500 + gauss() * 1500]);
        const out2 = th + gauss() * 0.22;
        path.push([Math.sin(out2) * 80, Math.cos(out2) * 80, 28000 + gauss() * 4000]);
      }
      // Round the corners (Chaikin), like a plane does
      let q = path;
      for (let k = 0; k < 3; k++) {
        const r = [q[0]];
        for (let j = 0; j < q.length - 1; j++) {
          const a = q[j], b = q[j + 1];
          r.push(a.map((v, c) => v * 0.75 + b[c] * 0.25), a.map((v, c) => v * 0.25 + b[c] * 0.75));
        }
        r.push(q[q.length - 1]);
        q = r;
      }
      for (const [x, y, ft] of q) add(x, y, ft);
      out.push([i + 1, t0 + i * 95, t0 + i * 95 + 1100, arrival ? 'a' : 'd', pts]);
    }
    return out;
  };

  const PAPER = [232, 228, 216];
  const FONT = '"Avenir Next", "Segoe UI Light", "Segoe UI", "Helvetica Neue", sans-serif';

  // ---- the layer ---------------------------------------------------------------------------
  FC.Heatmap = class {
    constructor(root) {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'heat';
      this.ctx = this.canvas.getContext('2d');
      root.append(this.canvas);
      this.map = document.createElement('canvas');       // the tone-mapped flights
      this.mctx = this.map.getContext('2d');
      this.small = document.createElement('canvas');     // blurred copies for the glow
      this.sctx = this.small.getContext('2d');
      this.active = false;
      this.model = null;
      this.screen = 'led';
      this.tracks = [];            // [id, start, end, kind, flat]
      this.live = [];
      this.jobs = [];              // flights being drawn: {tr, at, len}
      this.epoch = null; this.lastId = 0; this.tick = null;
      this.skew = 0;               // the app's clock minus ours
      this.loop = this.loop.bind(this);
      window.addEventListener('resize', () => {
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => { if (this.active && this.resize()) this.redraw(false); }, 120);
      });
    }

    get paper() { return this.screen === 'eink'; }

    setScreen(screen) {
      if (screen === this.screen) return;
      this.screen = screen;
      this.dirty = true;
      this.chromeKey = null;
    }

    resize() {
      const r = this.canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      this.dpr = Math.min(dpr, 1600 / Math.max(1, r.width));
      const W = Math.max(200, Math.round(r.width * this.dpr)), H = Math.max(100, Math.round(r.height * this.dpr));
      if (W === this.W && H === this.H) return false;
      this.W = this.canvas.width = this.map.width = W;
      this.H = this.canvas.height = this.map.height = H;
      this.small.width = Math.ceil(W / 4); this.small.height = Math.ceil(H / 4);
      this.field = new FC.HeatField(W, H);
      this.img = this.mctx.createImageData(W, H);
      this.chromeKey = null;
      return true;
    }

    // model: the module's describe(), or null when another module is up
    setModel(model) {
      const on = !!(model && model.code);
      const was = this.model;
      this.model = on ? model : null;
      if (on !== this.active) {
        this.active = on;
        document.body.classList.toggle('heat-on', on);
        if (on) {
          this.resize();
          this.last = 0;
          this.shown = false;                           // replay once the flights are here
          requestAnimationFrame(this.loop);
        }
      }
      if (!on) return;
      if (model.demo) {
        if (!this.shown) { this.tracks = FC.heatDemo(); this.shown = true; this.redraw(false); }
        return;
      }
      if (was && (was.code !== model.code || was.range_mi !== model.range_mi)) { this.shown = false; this.tick = null; }
      if (!this.shown || model.tick !== this.tick || model.epoch !== this.epoch) this.fetchTracks();
    }

    async fetchTracks() {
      if (this.busy) return;
      this.busy = true;
      try {
        const same = this.epoch === this.model.epoch;
        const r = await fetch(`/api/airport_heatmap/tracks?epoch=${this.epoch || ''}&since=${same ? this.lastId : 0}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(r.status);
        const d = await r.json();
        this.skew = d.now - Date.now() / 1000;
        this.tick = d.tick;
        this.live = d.live;
        const fresh = d.epoch !== this.epoch;
        if (fresh) { this.tracks = []; this.epoch = d.epoch; }
        this.tracks = this.tracks.concat(d.tracks);
        if (!this.shown) this.tracks = this.tracks.filter((tr) => tr[0] >= d.first);    // too old by now
        if (this.tracks.length) this.lastId = this.tracks[this.tracks.length - 1][0];
        else this.lastId = 0;
        this.elev = d.elev || 0;
        if (!this.shown || fresh) {
          this.shown = true;
          this.redraw(!!(this.model && this.model.replay));
        } else if (d.tracks.length) {
          // Just landed / just left: its live trail is already on screen, so add it in one go
          for (const tr of d.tracks) { if (this.replay) this.jobs.push(this.job(tr, 0)); else this.trace(tr, 0, Infinity); }
          this.dirty = true;
        }
      } catch (e) { /* the app is busy or closing: the next tick tries again */ }
      this.busy = false;
    }

    // ---- geometry
    project(lat, lon) {
      const m = this.model, k = this.W / 2 / (m.range_mi * NM_PER_MILE);      // px per nm
      const dlon = ((lon - m.lon + 540) % 360) - 180;
      return [this.W / 2 + dlon * 60 * Math.cos(m.lat * Math.PI / 180) * k, this.H / 2 - (lat - m.lat) * 60 * k];
    }

    // Pixel path of a flight, with the length along it: [x, y, feet above the airport, length] …
    path(tr) {
      const flat = tr[4], out = [];
      let len = 0, px = 0, py = 0;
      for (let i = 0; i < flat.length; i += 3) {
        const [x, y] = this.project(flat[i] / 1e4, flat[i + 1] / 1e4);
        if (i) len += Math.hypot(x - px, y - py);
        out.push([x, y, flat[i + 2] * 100 - (this.model.demo ? 0 : this.elev || 0), len]);
        px = x; py = y;
      }
      return out;
    }

    // Add the part of a flight between two lengths along it
    trace(tr, from, to, path) {
      const p = path || this.path(tr);
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1], b = p[i], L = b[3] - a[3];
        if (b[3] <= from || L <= 0) continue;
        if (a[3] >= to) break;
        const f0 = Math.max(0, (from - a[3]) / L), f1 = Math.min(1, (to - a[3]) / L);
        this.field.line(a[0] + (b[0] - a[0]) * f0, a[1] + (b[1] - a[1]) * f0, a[2] + (b[2] - a[2]) * f0,
                        a[0] + (b[0] - a[0]) * f1, a[1] + (b[1] - a[1]) * f1, a[2] + (b[2] - a[2]) * f1, tr[3]);
      }
    }

    // Draw everything again: at once, or as a time-lapse
    redraw(replay) {
      if (!this.field) return;
      this.field.clear();
      this.jobs = [];
      this.replay = null;
      this.dirty = true;
      const n = this.tracks.length;
      if (replay && n > 3) {
        const secs = Math.max(6, Math.min(22, 5 + n / 60));
        const order = this.tracks.slice().sort((a, b) => a[1] - b[1]);
        this.replay = { secs, t: 0, n, done: 0, clock: order[0][1] };
        this.jobs = order.map((tr, i) => this.job(tr, secs * i / n));
      } else {
        for (const tr of this.tracks) this.trace(tr, 0, Infinity);
        this.field.ref = this.field.measure();
      }
    }

    job(tr, at) { return { tr, at: at || (this.replay ? this.replay.t : 0), pos: 0, path: null }; }

    // ---- frames
    step(dt) {
      const heads = [];
      const rp = this.replay;
      if (rp) {
        rp.t += dt;
        const SPAN = 1.8;                                // seconds a flight takes to draw
        const rest = [];
        for (const j of this.jobs) {
          if (j.at > rp.t) { rest.push(j); continue; }
          if (!j.path) { j.path = this.path(j.tr); rp.clock = Math.max(rp.clock, j.tr[1]); rp.done++; }
          const total = j.path[j.path.length - 1][3], f = Math.min(1, (rp.t - j.at) / SPAN);
          const to = total * f;
          this.trace(j.tr, j.pos, to, j.path);
          j.pos = to;
          if (f < 1) { rest.push(j); heads.push([...this.at(j.path, to), j.tr[3]]); }
        }
        this.jobs = rest;
        this.dirty = true;
        if (!rest.length) this.replay = null;
      }
      return heads;
    }

    at(path, len) {
      let i = 1;
      while (i < path.length - 1 && path[i][3] < len) i++;
      const a = path[i - 1], b = path[i], f = b[3] > a[3] ? Math.min(1, (len - a[3]) / (b[3] - a[3])) : 1;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }

    render(dt) {
      if (!this.model || !this.field) return;
      const ctx = this.ctx, W = this.W, H = this.H, heads = this.step(dt);
      if (this.dirty) {
        const want = this.field.measure();
        this.field.ref = this.replay ? this.field.ref + (want - this.field.ref) * Math.min(1, dt * 3) : want;
        this.field.paint(this.img.data, this.paper ? PAPER : null);
        this.mctx.putImageData(this.img, 0, 0);
        this.dirty = false;
      }
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(this.map, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      if (!this.paper) {                                  // the glow: small copies, scaled back up
        this.sctx.imageSmoothingQuality = 'high';
        ctx.globalCompositeOperation = 'lighter';
        for (const [k, a] of [[1, 0.32], [3, 0.3]]) {
          const w = Math.ceil(this.small.width / k), h = Math.ceil(this.small.height / k);
          this.sctx.globalCompositeOperation = 'copy';
          this.sctx.drawImage(this.map, 0, 0, w, h);
          ctx.globalAlpha = a;
          ctx.drawImage(this.small, 0, 0, w, h, 0, 0, W, H);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      if (!this.replay && !this.model.demo) this.drawLive(ctx);
      for (const [x, y, , kind] of heads) this.dot(ctx, x, y, kind, 0.55);
      this.drawChrome(ctx);
    }

    dot(ctx, x, y, kind, size) {
      const r = Math.max(1, this.H / 330) * (size + 0.45) * (this.dpr > 1.5 ? 1.2 : 1);
      if (this.paper) { ctx.fillStyle = '#22221f'; ctx.beginPath(); ctx.arc(x, y, r * 1.2, 0, 7); ctx.fill(); return; }
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
      g.addColorStop(0, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 4, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }

    // The planes in the air now, with the path they've flown so far
    drawLive(ctx) {
      const t = Date.now() / 1000 + this.skew - LIVE_DELAY;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, this.H / 420) * (this.dpr > 1.5 ? 1.2 : 1);
      for (const [, kind, f] of this.live) {
        let prev = null, head = null;
        for (let i = 0; i < f.length; i += 4) {
          let [x, y] = this.project(f[i + 1], f[i + 2]), ft = f[i + 3] - (this.elev || 0);
          const late = f[i] > t;
          if (late) {
            if (!prev) break;
            const k = Math.max(0, (t - prev[3]) / Math.max(0.1, f[i] - prev[3]));
            x = prev[0] + (x - prev[0]) * k; y = prev[1] + (y - prev[1]) * k; ft = prev[2] + (ft - prev[2]) * k;
          }
          if (prev) {
            const c = FC.heatColor(kind, ft).map((v) => Math.round(this.paper ? v * 0.7 : v));
            ctx.strokeStyle = `rgba(${c},.85)`;
            ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(x, y); ctx.stroke();
          }
          prev = head = [x, y, ft, f[i]];
          if (late) break;
        }
        if (head) this.dot(ctx, head[0], head[1], kind, 1);
      }
    }

    // Title, legend, distance scale and a faint lat/lon grid
    drawChrome(ctx) {
      const m = this.model, W = this.W, H = this.H, u = H / 100, px = this.dpr;
      const rp = this.replay;
      const arr = m.arrivals || 0, dep = m.departures || 0, total = arr + dep;
      const key = [W, H, this.paper, m.code, m.name, m.range_mi, m.show_labels, total, m.since].join('|');
      if (key !== this.chromeKey) {
        this.chromeKey = key;
        if (!this.chrome) { this.chrome = document.createElement('canvas'); }
        this.chrome.width = W; this.chrome.height = H;
        if (m.show_labels !== false) this.paintChrome(this.chrome.getContext('2d'), W, H, u, px, total);
      }
      ctx.drawImage(this.chrome, 0, 0);
      if (m.show_labels === false) return;
      // The line that changes: the time-lapse's date, or how much is in the picture
      const size = Math.max(9 * px, 3.5 * u);
      ctx.font = `400 ${size}px ${FONT}`;
      ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = this.paper ? 'rgba(34,34,31,.75)' : 'rgba(255,255,255,.72)';
      const day = (ts, opt) => new Date(ts * 1000).toLocaleString([], opt);
      let text;
      if (rp) text = `${day(rp.clock, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' })}  ·  ${rp.done.toLocaleString()} flights`;
      else if (!total) text = 'Waiting for the first flights…';
      else text = `${arr.toLocaleString()} arrivals  ·  ${dep.toLocaleString()} departures${m.since ? '  ·  since ' + day(m.since, { month: 'short', day: 'numeric' }) : ''}`;
      ctx.fillText(text, W - 3.5 * u, H - 4 * u);
    }

    paintChrome(c, W, H, u, px, total) {
      const m = this.model, ink = this.paper ? '34,34,31' : '255,255,255';
      const small = Math.max(8.5 * px, 3.1 * u);
      // Grid: every half degree or degree, with its number on the left / bottom edge
      const span = m.range_mi / 69, step = span > 1.1 ? 1 : span > 0.55 ? 0.5 : 0.25;
      const cos = Math.cos(m.lat * Math.PI / 180);
      c.lineWidth = Math.max(1, px * 0.6);
      c.font = `400 ${small * 0.85}px ${FONT}`;
      c.setLineDash([u * 0.8, u * 1.6]);
      const deg = (v, a, b) => `${Math.abs(v).toFixed(step < 1 ? 1 : 0)}°${v >= 0 ? a : b}`;
      for (let la = Math.ceil((m.lat - span) / step) * step; la < m.lat + span; la += step) {
        const y = this.project(la, m.lon)[1];
        if (y < 4 * u || y > H - 4 * u) continue;
        c.strokeStyle = `rgba(${ink},.13)`;
        c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
        c.fillStyle = `rgba(${ink},.32)`; c.textAlign = 'left'; c.textBaseline = 'bottom';
        if (y > 40 * u) c.fillText(deg(la, 'N', 'S'), 1.5 * u, y - 0.6 * u);
      }
      for (let lo = Math.ceil((m.lon - span / cos) / step) * step; lo < m.lon + span / cos; lo += step) {
        const x = this.project(m.lat, lo)[0];
        c.strokeStyle = `rgba(${ink},.13)`;
        c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke();
        c.fillStyle = `rgba(${ink},.32)`; c.textAlign = 'left'; c.textBaseline = 'bottom';
        if (x > 12 * u && x < W * 0.5) c.fillText(deg(((lo + 540) % 360) - 180, 'E', 'W'), x + 0.7 * u, H - 1.2 * u);
      }
      c.setLineDash([]);

      // Title, top right: the airport's name, shrunk (then shortened) to fit beside the legend
      let name = String(m.name || m.code).toUpperCase();
      const label = c.measureText('Departures').width / 0.85, x0 = 5.1 * u + label, bw = Math.min(W * 0.2, 46 * u);
      let size = Math.max(12 * px, 6.6 * u);
      c.textAlign = 'right'; c.textBaseline = 'top';
      if ('letterSpacing' in c) c.letterSpacing = `${u * 0.35}px`;
      const wide = Math.min(W * 0.58, W - x0 - bw - 7.5 * u);
      c.font = `300 ${size}px ${FONT}`;
      let w = c.measureText(name).width;
      if (w * 9 * px / size > wide) { name = name.replace(/ (INTERNATIONAL |INTERCONTINENTAL |REGIONAL )?AIRPORT$/, ''); w = c.measureText(name).width; }
      for (let i = 0; i < 4 && w > wide && size > 9 * px; i++) {     // again: the letter spacing doesn't shrink with it
        size = Math.max(9 * px, size * wide / w * 0.99);
        c.font = `300 ${size}px ${FONT}`;
        w = c.measureText(name).width;
      }
      if (w > wide * 1.02) name = m.code;
      if (!this.paper) { c.shadowColor = '#000'; c.shadowBlur = u * 1.5; }
      c.fillStyle = `rgba(${ink},.94)`;
      c.fillText(name, W - 3.5 * u, 4 * u);
      c.font = `400 ${small}px ${FONT}`;
      c.fillStyle = `rgba(${ink},.6)`;
      if (name !== m.code) c.fillText(m.code, W - 3.5 * u, 4 * u + size * 1.25);
      if ('letterSpacing' in c) c.letterSpacing = '0px';

      // Legend, top left: altitude colours for arrivals and departures, then the distance scale
      let y = 4 * u;
      c.textBaseline = 'top'; c.fillStyle = `rgba(${ink},.7)`;
      c.textAlign = 'left'; c.fillText('High', x0, y);
      c.textAlign = 'right'; c.fillText('Low', x0 + bw, y);
      y += small * 1.45;
      c.shadowBlur = 0;
      for (const [kind, text] of [['a', 'Arrivals'], ['d', 'Departures']]) {
        const bh = small * 0.62;
        const g = c.createLinearGradient(x0, 0, x0 + bw, 0);
        for (let i = 0; i <= 12; i++) {
          const col = FC.heatColor(kind, TOP_FT * (1 - i / 12)).map((v) => Math.round(this.paper ? v * 0.75 : v));
          g.addColorStop(i / 12, `rgb(${col})`);
        }
        c.fillStyle = g; c.fillRect(x0, y + small * 0.2, bw, bh);
        c.fillStyle = `rgba(${ink},.7)`; c.textAlign = 'right'; c.fillText(text, x0 - 1.6 * u, y - small * 0.02);
        y += small * 1.25;
      }
      y += small * 0.5;
      const perNm = W / 2 / (m.range_mi * NM_PER_MILE);
      const nice = [2, 5, 10, 20, 25, 50];
      for (const [text, nm] of [['Miles', NM_PER_MILE], ['Km', NM_PER_KM]]) {
        const max = Math.max(...nice.filter((v) => v * nm * perNm <= bw), 2), len = max * nm * perNm;
        const base = y + small * 0.8;
        c.strokeStyle = c.fillStyle = `rgba(${ink},.55)`;
        c.beginPath(); c.moveTo(x0, base); c.lineTo(x0 + len, base);
        for (let i = 0; i <= 5; i++) { const x = x0 + len * i / 5; c.moveTo(x, base); c.lineTo(x, base - small * (i % 5 ? 0.22 : 0.42)); }
        c.stroke();
        c.textAlign = 'right'; c.fillText(text, x0 - 1.6 * u, y);
        c.textAlign = 'left'; c.fillText(String(max), x0 + len + u, y);
        y += small * 1.25;
      }
    }

    loop(ts) {
      if (!this.active) return;
      requestAnimationFrame(this.loop);
      // 30 frames a second is plenty for this; e-ink updates about once a second
      const every = this.paper && !this.replay ? 1000 : 1000 / 31;
      if (this.last && ts - this.last < every) return;
      const dt = this.last ? Math.min(0.2, (ts - this.last) / 1000) : 1 / 30;
      this.last = ts;
      this.render(dt);
    }

    // Tests and snapshots (offscreen windows don't run requestAnimationFrame)
    step30(n = 30) { for (let i = 0; i < n; i++) this.render(1 / 30); }
  };
})(window.FC);
