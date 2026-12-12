/* DocuVideo motion toolbox. Every function is a pure function of time: call it inside seek(t). */
(() => {
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = {
    linear: (x) => x,
    out: (x) => 1 - Math.pow(1 - x, 3),
    inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    back: (x) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2),
    elastic: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * (2 * Math.PI / 3)) + 1),
  };
  const p = (t, at, dur = 0.6, kind = "out") => ease[kind](clamp((t - at) / dur));
  const rand = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  // Enter (and optionally exit) an element. from: left right up down zoom pop blur fade
  function show(el, t, o = {}) {
    const { at = 0, dur = 0.6, out = null, from = "up", dist = 120, rotate = 0 } = o;
    const raw = clamp((t - at) / dur);
    const e = from === "pop" ? ease.back(raw) : ease.out(raw);
    const x = out === null ? 0 : p(t, out, 0.35, "inOut");
    const d = (1 - e) * dist;
    let tx = from === "left" ? -d : from === "right" ? d : 0;
    const ty = (from === "up" ? d : from === "down" ? -d : 0) - x * 60;
    const scale = from === "pop" ? lerp(0.4, 1, e) : from === "zoom" ? lerp(1.35, 1, e) : 1;
    el.style.opacity = clamp(raw * 1.6) * (1 - x);
    el.style.filter = from === "blur" ? `blur(${(1 - e) * 24}px)` : "";
    el.style.transform = `translate(${tx}px,${ty}px) scale(${scale}) rotate(${(1 - e) * rotate}deg)`;
  }

  function canvas(z = 0) {
    const c = document.createElement("canvas");
    c.width = innerWidth; c.height = innerHeight;
    c.style.cssText = `position:fixed;left:0;top:0;pointer-events:none;z-index:${z}`;
    document.body.appendChild(c);
    return c;
  }

  // style: aurora (soft moving light), bokeh (floating dots), grid, paper (light with drifting shapes)
  function background(c, t, o = {}) {
    const { style = "aurora", base = "#0f1224", colors = ["#6c5ce7", "#00cec9", "#fd79a8"] } = o;
    const g = c.getContext("2d"), w = c.width, h = c.height;
    g.globalAlpha = 1; g.fillStyle = base; g.fillRect(0, 0, w, h);
    if (style === "aurora" || style === "paper") {
      colors.forEach((col, i) => {
        const x = w * (0.5 + 0.42 * Math.sin(t * 0.23 + i * 2.1));
        const y = h * (0.5 + 0.38 * Math.cos(t * 0.19 + i * 1.7));
        const r = Math.max(w, h) * 0.45;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, col); grad.addColorStop(1, "transparent");
        g.globalAlpha = style === "paper" ? 0.28 : 0.45;
        g.fillStyle = grad; g.fillRect(0, 0, w, h);
      });
    }
    if (style === "bokeh" || style === "aurora" || style === "paper") {
      for (let i = 0; i < 45; i++) {
        const x = rand(i) * w + Math.sin(t * 0.5 + i) * 30;
        const y = ((rand(i + 99) * h - t * (12 + rand(i + 7) * 30)) % h + h) % h;
        g.globalAlpha = 0.08 + 0.22 * rand(i + 3);
        g.fillStyle = colors[i % colors.length];
        g.beginPath(); g.arc(x, y, 3 + rand(i + 5) * (style === "bokeh" ? 40 : 9), 0, 7); g.fill();
      }
    }
    if (style === "grid") {
      g.strokeStyle = colors[0]; g.globalAlpha = 0.22; g.lineWidth = 2;
      const s = 90, off = (t * 30) % s;
      for (let x = off; x < w; x += s) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = off; y < h; y += s) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    }
    g.globalAlpha = 1;
  }

  // Countdown ring. Draw on its own canvas (it clears the canvas each call).
  function countdown(c, t, o = {}) {
    const { at = 0, dur = 3, x = c.width / 2, y = c.height / 2, r = 100, color = "#ffd166", text = "#ffffff" } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (t < at || t >= at + dur) return;
    const left = dur - (t - at);
    g.lineWidth = r * 0.16; g.lineCap = "round";
    g.strokeStyle = "rgba(127,127,127,.3)"; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.stroke();
    g.strokeStyle = color; g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (left / dur)); g.stroke();
    g.fillStyle = text; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `bold ${r * (0.9 + 0.2 * (1 - p(left % 1, 0, 1)))}px sans-serif`;
    g.fillText(String(Math.ceil(left)), x, y);
  }

  // Confetti burst. Use its own canvas.
  function confetti(c, t, o = {}) {
    const { at = 0, x = c.width / 2, y = c.height / 2, count = 140, life = 2.2 } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    const s = t - at;
    if (s < 0 || s > life) return;
    const cols = ["#ffd166", "#ef476f", "#06d6a0", "#118ab2", "#c77dff"];
    for (let i = 0; i < count; i++) {
      const a = rand(i) * 2 * Math.PI, v = 250 + rand(i + 1) * 750;
      g.save();
      g.globalAlpha = clamp((life - s) * 2);
      g.translate(x + Math.cos(a) * v * s * 0.8, y + Math.sin(a) * v * s * 0.8 + 600 * s * s);
      g.rotate(s * 8 * (rand(i + 2) - 0.5));
      g.fillStyle = cols[i % cols.length]; g.fillRect(-9, -5, 18, 10);
      g.restore();
    }
  }

  function camera(el, t, o = {}) {
    const { at = 0, dur = 5, from = 1, to = 1.08 } = o;
    el.style.transform = `scale(${lerp(from, to, p(t, at, dur, "inOut"))})`;
  }

  function shake(el, t, o = {}) {
    const { at = 0, dur = 0.5, power = 22 } = o;
    const s = t - at;
    el.style.transform = s < 0 || s > dur ? "" : `translateX(${Math.sin(s * 60) * power * (1 - s / dur)}px)`;
  }

  function typewriter(el, t, text, o = {}) {
    const { at = 0, cps = 22 } = o;
    el.textContent = Array.from(text).slice(0, Math.max(0, Math.floor((t - at) * cps))).join("");
  }

  ease.spring = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-6 * x) * Math.cos(x * 9));
  ease.expo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
  ease.smooth = (x) => x * x * (3 - 2 * x);

  // Show an element only inside [at,end) with a short fade. Returns seconds since it appeared (0 when hidden).
  function scene(el, t, o = {}) {
    const { at = 0, end = Infinity, fade = 0.35 } = o;
    const on = t >= at && t < end;
    const a = clamp((t - at) / fade), b = end === Infinity ? 1 : clamp((end - t) / fade);
    el.style.opacity = on ? Math.min(a, b) : 0;
    el.style.visibility = on ? "visible" : "hidden";
    return on ? t - at : 0;
  }

  // Split an element's text into word or char spans (once). Use by:"word" for Bangla.
  function split(el, by = "word") {
    if (el.dataset.split !== by) {
      const text = el.textContent;
      el.textContent = "";
      let parts;
      if (by === "char") {
        parts = window.Intl && Intl.Segmenter
          ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (x) => x.segment)
          : Array.from(text);
      } else parts = text.split(/(\s+)/);
      parts.forEach((s) => {
        if (!s) return;
        if (/^\s+$/.test(s)) { el.appendChild(document.createTextNode(s)); return; }
        const u = document.createElement("span");
        u.dataset.u = "1"; u.textContent = s; u.style.display = "inline-block";
        el.appendChild(u);
      });
      el.dataset.split = by;
    }
    return [...el.querySelectorAll("[data-u]")];
  }

  // Staggered text reveal. by: word|char. from: up down left right pop blur fade
  function reveal(el, t, o = {}) {
    const { at = 0, by = "word", stagger = 0.07, dur = 0.55, from = "up", dist = 60, kind = "out" } = o;
    split(el, by).forEach((u, i) => {
      const raw = clamp((t - at - i * stagger) / dur);
      const e = from === "pop" ? ease.back(raw) : ease[kind](raw);
      const d = (1 - e) * dist;
      const tx = from === "left" ? -d : from === "right" ? d : 0;
      const ty = from === "up" ? d : from === "down" ? -d : 0;
      u.style.opacity = clamp(raw * 1.8);
      u.style.filter = from === "blur" ? `blur(${(1 - e) * 16}px)` : "";
      u.style.transform = `translate(${tx}px,${ty}px) scale(${from === "pop" ? lerp(0.5, 1, e) : 1})`;
    });
  }

  // Draw an SVG path/line/circle as if by hand (stroke must be set).
  function draw(node, t, o = {}) {
    const { at = 0, dur = 1, kind = "inOut" } = o;
    const len = node.getTotalLength ? node.getTotalLength() : 1000;
    node.style.strokeDasharray = len;
    node.style.strokeDashoffset = len * (1 - p(t, at, dur, kind));
  }

  function counter(el, t, o = {}) {
    const { at = 0, dur = 1.2, from = 0, to = 100, decimals = 0, prefix = "", suffix = "", kind = "out" } = o;
    el.textContent = prefix + lerp(from, to, p(t, at, dur, kind)).toFixed(decimals) + suffix;
  }

  // Clip-path reveal (and optional exit at `out`). dir: left right up down circle
  function wipe(el, t, o = {}) {
    const { at = 0, dur = 0.7, dir = "left", out = null, kind = "inOut" } = o;
    const r = (1 - p(t, at, dur, kind)) * 100;
    const x = out === null ? 0 : p(t, out, dur, kind) * 100;
    let c;
    if (dir === "circle") c = `circle(${(1 - r / 100) * (1 - x / 100) * 150}% at 50% 50%)`;
    else if (dir === "left") c = `inset(0 ${r}% 0 ${x}%)`;
    else if (dir === "right") c = `inset(0 ${x}% 0 ${r}%)`;
    else if (dir === "up") c = `inset(${r}% 0 ${x}% 0)`;
    else c = `inset(${x}% 0 ${r}% 0)`;
    el.style.clipPath = r <= 0 && x <= 0 ? "none" : c;
  }

  // Full-screen colour panel that sweeps across and away: a scene transition.
  // Swap scenes at at+dur/2 (when the screen is covered). dir: left right up down
  function curtain(el, t, o = {}) {
    const { at = 0, dur = 0.8, dir = "left", color = null } = o;
    const half = dur / 2;
    const k = p(t, at, half, "inOut") + p(t, at + half, half, "inOut") - 1;
    const on = t >= at && t < at + dur;
    const v = k * 100, axis = dir === "up" || dir === "down" ? "Y" : "X";
    const sign = dir === "left" || dir === "up" ? 1 : -1;
    el.style.cssText += ";position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:50";
    if (color) el.style.background = color;
    el.style.visibility = on ? "visible" : "hidden";
    el.style.transform = `translate${axis}(${-sign * v}%)`;
    return at + half;
  }

  // Animated strike-through line across an element (e.g. a word being replaced).
  function strike(el, t, o = {}) {
    const { at = 0, dur = 0.4, color = "#ef476f", thickness = 8 } = o;
    let bar = el.querySelector("[data-strike]");
    if (!bar) {
      if (getComputedStyle(el).position === "static") el.style.position = "relative";
      bar = document.createElement("span");
      bar.dataset.strike = "1";
      bar.style.cssText = `position:absolute;left:-2%;top:52%;width:104%;height:${thickness}px;border-radius:9px;background:${color};transform-origin:left center;pointer-events:none`;
      el.appendChild(bar);
    }
    bar.style.transform = `scaleX(${p(t, at, dur, "out")})`;
  }

  // Highlighter-pen swipe behind text.
  function mark(el, t, o = {}) {
    const { at = 0, dur = 0.5, color = "rgba(255,209,102,.75)" } = o;
    el.style.backgroundImage = `linear-gradient(${color},${color})`;
    el.style.backgroundRepeat = "no-repeat";
    el.style.backgroundPosition = "0 88%";
    el.style.backgroundSize = `${p(t, at, dur, "out") * 100}% 38%`;
  }

  // Soft neon glow on text. pulse 0..1 adds a gentle breathing.
  function glow(el, t, o = {}) {
    const { at = 0, dur = 0.6, color = "#ffd166", size = 28, pulse = 0 } = o;
    const k = p(t, at, dur, "out") * (1 + pulse * 0.35 * Math.sin(t * 4));
    el.style.textShadow = k > 0.01 ? `0 0 ${size * k}px ${color}, 0 0 ${size * 2 * k}px ${color}` : "";
  }

  // Film grain + vignette on its own top canvas (z-index high, drawn each frame).
  const grainCache = [];
  function finish(c, t, o = {}) {
    const { grain = 0.06, vignette = 0.45, fps = 12 } = o;
    const g = c.getContext("2d"), w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    if (vignette > 0) {
      const r = Math.hypot(w, h) / 2;
      const gr = g.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r);
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, `rgba(0,0,0,${vignette})`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    if (grain > 0) {
      const f = Math.floor(t * fps) % 6;
      if (!grainCache[f]) {
        const tile = document.createElement("canvas");
        tile.width = tile.height = 160;
        const tg = tile.getContext("2d"), img = tg.createImageData(160, 160);
        for (let i = 0; i < img.data.length; i += 4) {
          img.data[i] = img.data[i + 1] = img.data[i + 2] = rand(i * 0.37 + f * 977) * 255;
          img.data[i + 3] = 255;
        }
        tg.putImageData(img, 0, 0);
        grainCache[f] = g.createPattern(tile, "repeat");
      }
      g.globalAlpha = grain; g.fillStyle = grainCache[f]; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
    }
  }

  // Built-in line icons (24x24, no network needed). Use: el.innerHTML = FX.icon('check', {size:80, color:'#06d6a0'})
  const L = (a, b, c, d) => `<line x1='${a}' y1='${b}' x2='${c}' y2='${d}'/>`;
  const ICONS = {
    check: `<polyline points='4 12.5 9.5 18 20 6.5'/>`,
    x: L(5, 5, 19, 19) + L(19, 5, 5, 19),
    plus: L(12, 4, 12, 20) + L(4, 12, 20, 12),
    minus: L(4, 12, 20, 12),
    'arrow-right': L(4, 12, 20, 12) + `<polyline points='13 5 20 12 13 19'/>`,
    'arrow-left': L(20, 12, 4, 12) + `<polyline points='11 5 4 12 11 19'/>`,
    'arrow-up': L(12, 20, 12, 4) + `<polyline points='5 11 12 4 19 11'/>`,
    'arrow-down': L(12, 4, 12, 20) + `<polyline points='5 13 12 20 19 13'/>`,
    star: `<polygon points='12 2.5 14.9 8.9 21.8 9.6 16.6 14.3 18.1 21.2 12 17.7 5.9 21.2 7.4 14.3 2.2 9.6 9.1 8.9'/>`,
    heart: `<path d='M12 21C4 15.5 3 11.5 3 8.8a4.8 4.8 0 0 1 9-2.3 4.8 4.8 0 0 1 9 2.3c0 2.7-1 6.7-9 12.2z'/>`,
    bulb: `<path d='M9 18h6M10 21.5h4'/><path d='M12 2.5a6.5 6.5 0 0 0-4 11.6c.8.7 1 1.5 1 2.4h6c0-.9.2-1.7 1-2.4A6.5 6.5 0 0 0 12 2.5z'/>`,
    clock: `<circle cx='12' cy='12' r='9.5'/><polyline points='12 6.5 12 12 16 14'/>`,
    book: `<path d='M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z'/><path d='M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3'/>`,
    play: `<polygon points='7 4 20 12 7 20'/>`,
    sparkles: `<path d='M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z'/><path d='M19 15v5M16.5 17.5h5'/>`,
    target: `<circle cx='12' cy='12' r='9.5'/><circle cx='12' cy='12' r='5.5'/><circle cx='12' cy='12' r='1.5'/>`,
    trophy: `<path d='M7 4h10v5a5 5 0 0 1-10 0z'/><path d='M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3'/>` + L(12, 14, 12, 18) + L(9, 18, 15, 18) + L(8, 21, 16, 21),
    flag: L(5, 21, 5, 3) + `<path d='M5 4h13l-3 4.5 3 4.5H5'/>`,
    bell: `<path d='M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z'/><path d='M10 21h4'/>`,
    mic: `<rect x='9' y='3' width='6' height='11' rx='3'/><path d='M5.5 11a6.5 6.5 0 0 0 13 0'/>` + L(12, 17.5, 12, 21),
    speaker: `<polygon points='4 9 8 9 13 5 13 19 8 15 4 15'/><path d='M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12'/>`,
    eye: `<path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/>`,
    question: `<circle cx='12' cy='12' r='9.5'/><path d='M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7'/>` + L(12, 17, 12, 17.1),
    warning: `<path d='M12 3L22 20H2z'/>` + L(12, 10, 12, 14.5) + L(12, 17.5, 12, 17.6),
    sun: `<circle cx='12' cy='12' r='4'/>` + L(12, 2, 12, 4.5) + L(12, 19.5, 12, 22) + L(2, 12, 4.5, 12) + L(19.5, 12, 22, 12) + L(4.9, 4.9, 6.7, 6.7) + L(17.3, 17.3, 19.1, 19.1) + L(4.9, 19.1, 6.7, 17.3) + L(17.3, 6.7, 19.1, 4.9),
    cloud: `<path d='M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 10a4 4 0 0 1-1 8z'/>`,
    globe: `<circle cx='12' cy='12' r='9.5'/><ellipse cx='12' cy='12' rx='4' ry='9.5'/>` + L(2.5, 12, 21.5, 12),
    chat: `<path d='M4 5h16v11H10l-5 4v-4H4z'/>`,
    pencil: `<path d='M4 20l1-5L16 4l4 4L9 19z'/>` + L(14, 6, 18, 10),
    flame: `<path d='M12 22c4 0 7-2.8 7-7 0-3-1.8-5-3.5-7-.3 1.5-1 2.5-2.2 3 .3-3-1-6-3.3-8-.3 3-2 5-3.4 6.8C5.5 11.5 5 13 5 15c0 4.2 3 7 7 7z'/>`,
    bolt: `<polygon points='13 2 4.5 13.5 11 13.5 10 22 19.5 10 13 10'/>`,
    'circle-check': `<circle cx='12' cy='12' r='9.5'/><polyline points='7.5 12.5 10.5 15.5 16.5 9'/>`,
    'circle-x': `<circle cx='12' cy='12' r='9.5'/>` + L(9, 9, 15, 15) + L(15, 9, 9, 15),
    home: `<path d='M3 11l9-8 9 8'/><path d='M5 10v10h14V10'/>`,
    user: `<circle cx='12' cy='8' r='4'/><path d='M4 21a8 8 0 0 1 16 0'/>`,
  };
  function icon(name, o = {}) {
    const { size = 64, color = 'currentColor', stroke = 2, fill = 'none' } = o;
    const body = ICONS[name];
    if (!body) return '';
    return `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 24 24' fill='${fill}' stroke='${color}' stroke-width='${stroke}' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`;
  }
  icon.names = Object.keys(ICONS);

  const line = (i) => (window.VOICE || [])[i] || { start: 0, end: 0, text: "", words: [] };

  // Karaoke caption synced to voice line i. Spoken word is highlighted.
  function captions(el, t, i, o = {}) {
    const { color = "#ffd166", idle = "", scale = 1.08 } = o;
    const v = line(i);
    let words = v.words;
    const written = v.text.split(/\s+/).filter(Boolean);
    // Speech timings come without punctuation; show the written words when they line up.
    if (words.length === written.length) words = words.map((w, n) => ({ ...w, text: written[n] }));
    if (!words.length) {
      const parts = written, step = (v.end - v.start) / (parts.length || 1);
      words = parts.map((w, n) => ({ text: w, start: v.start + n * step, end: v.start + (n + 1) * step }));
    }
    if (el.dataset.line !== String(i)) {
      el.dataset.line = String(i);
      el.replaceChildren(...words.map((w) => {
        const s = document.createElement("span");
        s.textContent = w.text; s.style.cssText = "display:inline-block;margin:0 .18em";
        return s;
      }));
    }
    [...el.children].forEach((s, n) => {
      const on = words[n] && t >= words[n].start && t < (words[n + 1]?.start ?? words[n].end + 0.3);
      s.style.color = on ? color : idle;
      s.style.transform = on ? `scale(${scale})` : "";
    });
  }

  // Children of box enter one by one at times[i] (use VOICE word starts). o = show() options.
  function stagger(box, t, times, o = {}) {
    [...box.children].forEach((el, i) => show(el, t, { ...o, at: times[Math.min(i, times.length - 1)] ?? 0 }));
  }

  // Animated horizontal bars. items: [{label, value, color}]. Builds its rows once, then is a pure function of t.
  function bars(box, t, items, o = {}) {
    const { at = 0, dur = 1, delay = 0.15, max = Math.max(...items.map((x) => x.value)), height = 56, size = 40,
      color = "#4cc9f0", track = "rgba(255,255,255,.12)", valueFmt = (v) => String(Math.round(v)) } = o;
    if (!box.dataset.bars) {
      box.dataset.bars = "1";
      box.replaceChildren(...items.map((it) => {
        const row = document.createElement("div");
        row.style.cssText = `display:flex;align-items:center;gap:20px;margin:22px 0;font-size:${size}px`;
        row.innerHTML = `<span style="min-width:220px"></span><div style="flex:1;height:${height}px;background:${track};border-radius:${height / 2}px;overflow:hidden"><div style="height:100%;width:0;border-radius:${height / 2}px"></div></div><b style="min-width:90px;text-align:right"></b>`;
        row.children[0].textContent = it.label;
        return row;
      }));
    }
    [...box.children].forEach((row, i) => {
      const it = items[i];
      const e = p(t, at + i * delay, dur);
      const fill = row.children[1].firstChild;
      fill.style.width = `${(it.value / max) * e * 100}%`;
      fill.style.background = it.color || color;
      row.children[2].textContent = valueFmt(it.value * e);
    });
  }

  const sfx = (at, name, volume = 0.8) => { (window.SFX = window.SFX || []).push({ at, name, volume }); };

  window.FX = { clamp, lerp, ease, p, rand, show, canvas, background, countdown, confetti, camera, shake, typewriter, line, captions, sfx,
    scene, split, reveal, draw, counter, wipe, curtain, strike, mark, glow, finish, icon, stagger, bars };

  // ---- Motion Mode helpers (added; nothing above was changed). All are pure functions of t: call them inside seek(t). ----

  // TV static on a canvas from FX.canvas(). Visible only in [at, at+dur]; clears otherwise.
  const staticTile = document.createElement("canvas");
  function noise(c, t, o = {}) {
    const { at = 0, dur = 1, intensity = 0.6, fps = 24, scale = 6, bars = true } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (t < at || t > at + dur) return;
    const w = Math.max(1, Math.ceil(c.width / scale)), h = Math.max(1, Math.ceil(c.height / scale));
    staticTile.width = w; staticTile.height = h;
    const tg = staticTile.getContext("2d"), img = tg.createImageData(w, h);
    const f = Math.floor((t - at) * fps);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rand(i * 0.173 + f * 7919) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    tg.putImageData(img, 0, 0);
    const fade = Math.max(0, Math.min(p(t, at, 0.08, "linear"), 1 - p(t, at + dur - 0.12, 0.12, "linear")));
    g.imageSmoothingEnabled = false;
    g.globalAlpha = intensity * fade;
    g.drawImage(staticTile, 0, 0, c.width, c.height);
    if (bars) {
      g.globalAlpha = intensity * 0.5 * fade; g.fillStyle = "#fff";
      for (let k = 0; k < 3; k++) g.fillRect(0, rand(f * 3 + k) * c.height, c.width, 2 + rand(f + k * 11) * c.height * 0.01);
    }
    g.globalAlpha = 1;
  }

  // CRT scanlines with a slow rolling band, on its own canvas (clear and redrawn each frame).
  function scanlines(c, t, o = {}) {
    const { opacity = 0.12, gap = 4, roll = 0.15, color = "0,0,0" } = o;
    const g = c.getContext("2d"), w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = `rgba(${color},${opacity})`;
    for (let y = 0; y < h; y += gap) g.fillRect(0, y, w, gap / 2);
    if (roll > 0) {
      const y = ((t * roll) % 1) * (h + 200) - 100;
      const gr = g.createLinearGradient(0, y - 100, 0, y + 100);
      gr.addColorStop(0, "rgba(255,255,255,0)");
      gr.addColorStop(0.5, `rgba(255,255,255,${opacity * 0.6})`);
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, y - 100, w, 200);
    }
  }

  // RGB-split jitter inside [at, at+dur]. Use on a wrapper element, not on one controlled by FX.show.
  function glitch(el, t, o = {}) {
    const { at = 0, dur = 0.5, power = 12, fps = 30, color1 = "rgba(255,0,60,.8)", color2 = "rgba(0,220,255,.8)" } = o;
    if (t < at || t > at + dur) {
      if (el.dataset.glitch) { el.style.transform = ""; el.style.textShadow = ""; delete el.dataset.glitch; }
      return;
    }
    const f = Math.floor((t - at) * fps), k = 0.3 + 0.7 * rand(f * 13);
    el.dataset.glitch = "1";
    el.style.transform = `translate(${(rand(f * 3 + 1) - 0.5) * 2 * power * k}px,${(rand(f * 5 + 2) - 0.5) * power * 0.3 * k}px) skewX(${(rand(f * 7 + 3) - 0.5) * 6 * k}deg)`;
    el.style.textShadow = `${-power * 0.5}px 0 ${color1}, ${power * 0.5}px 0 ${color2}`;
  }

  // Random opacity dropouts inside [at, at+dur]. Use on a wrapper element.
  function flicker(el, t, o = {}) {
    const { at = 0, dur = 1, min = 0.25, fps = 20 } = o;
    if (t < at || t > at + dur) {
      if (el.dataset.flicker) { el.style.opacity = ""; delete el.dataset.flicker; }
      return;
    }
    el.dataset.flicker = "1";
    el.style.opacity = rand(Math.floor((t - at) * fps) * 11 + 5) < 0.35 ? min : 1;
  }

  // Clock text. Counts from `from` seconds at `rate`, stops at `freeze` (optional). format: hms (HH:MM:SS) or ms (MM:SS). Negative from = T-minus.
  function clock(el, t, o = {}) {
    const { at = 0, from = 0, rate = 1, freeze = null, prefix = "", format = "hms" } = o;
    const s = from + Math.max(0, Math.min(t, freeze === null ? Infinity : freeze) - at) * rate;
    const a = Math.abs(Math.trunc(s)), d = (n) => String(n).padStart(2, "0");
    const body = format === "ms" ? `${d(Math.floor(a / 60))}:${d(a % 60)}` : `${d(Math.floor(a / 3600))}:${d(Math.floor(a / 60) % 60)}:${d(a % 60)}`;
    el.textContent = `${prefix}${s < 0 ? "-" : ""}${body}`;
  }

  // Move an SVG node (transform attribute) or HTML element (px) along an SVG path. Returns progress 0..1.
  function along(el, pathNode, t, o = {}) {
    const { at = 0, dur = 1, kind = "inOut", rotate = false } = o;
    const k = p(t, at, dur, kind), len = pathNode.getTotalLength();
    const pt = pathNode.getPointAtLength(len * k);
    let ang = 0;
    if (rotate) {
      const q = pathNode.getPointAtLength(Math.min(len, len * k + 1)), r = pathNode.getPointAtLength(Math.max(0, len * k - 1));
      ang = Math.atan2(q.y - r.y, q.x - r.x) * 180 / Math.PI;
    }
    if (el instanceof SVGElement) el.setAttribute("transform", `translate(${pt.x} ${pt.y}) rotate(${ang})`);
    else el.style.transform = `translate(${pt.x}px,${pt.y}px) rotate(${ang}deg)`;
    return k;
  }

  // Looping expanding ring (give it a circle or div): fades out as it grows. Hidden before `at` and after `end`.
  function pulse(el, t, o = {}) {
    const { at = 0, period = 1.2, from = 1, to = 2.2, end = Infinity } = o;
    if (t < at || t > end) { el.style.opacity = "0"; return; }
    const k = ((t - at) % period) / period;
    el.style.opacity = String(0.7 * (1 - k));
    el.style.transformOrigin = "center"; el.style.transformBox = "fill-box";
    el.style.transform = `scale(${lerp(from, to, k)})`;
  }

  Object.assign(window.FX, { noise, scanlines, glitch, flicker, clock, along, pulse });

  // ---- Engine v3: charts, parallax, particles, 3D flip, chroma, motion blur, text morph. All pure functions of t: call inside seek(t). ----
  const fade2 = (t, at, end) => clamp((t - at) / 0.4) * (end === Infinity ? 1 : clamp((end - t) / 0.4));
  const PALETTE = ["#4cc9f0", "#f72585", "#ffd166", "#06d6a0", "#b5179e", "#ff9f1c"];

  // Line chart on its own canvas (clears it). values: [..] or [[..],[..]] for several lines. Draws left to right. colors must be #rrggbb.
  function lineChart(c, t, values, o = {}) {
    const { at = 0, dur = 1.6, x = 80, y = 300, w = c.width - 160, h = 700, colors = PALETTE, width = 10, grid = true,
      fill = true, dots = true, min = null, max = null, gridColor = "rgba(255,255,255,.18)", kind = "inOut" } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (t < at) return;
    const series = Array.isArray(values[0]) ? values : [values];
    const all = series.flat();
    const lo = min === null ? Math.min(0, ...all) : min, hi = max === null ? Math.max(...all) * 1.1 : max;
    const e = p(t, at, dur, kind);
    g.lineCap = "round"; g.lineJoin = "round";
    if (grid) {
      g.strokeStyle = gridColor; g.lineWidth = 2;
      for (let k = 0; k <= 4; k++) { const gy = y + h - (h * k) / 4; g.beginPath(); g.moveTo(x, gy); g.lineTo(x + w, gy); g.stroke(); }
    }
    series.forEach((s, si) => {
      const n = s.length, pos = e * (n - 1), i0 = Math.floor(pos);
      const pts = s.map((v, i) => [x + (w * i) / Math.max(1, n - 1), y + h - ((v - lo) / (hi - lo || 1)) * h]);
      const upto = pts.slice(0, Math.min(n, i0 + 1));
      const f = pos - i0;
      if (f > 0 && i0 + 1 < n) { const a = pts[i0], b = pts[i0 + 1]; upto.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f)]); }
      if (upto.length < 2) return;
      const col = colors[si % colors.length], last = upto[upto.length - 1];
      if (fill) {
        const gr = g.createLinearGradient(0, y, 0, y + h);
        gr.addColorStop(0, col + "66"); gr.addColorStop(1, col + "00");
        g.fillStyle = gr; g.beginPath(); g.moveTo(upto[0][0], y + h);
        upto.forEach((q) => g.lineTo(q[0], q[1]));
        g.lineTo(last[0], y + h); g.closePath(); g.fill();
      }
      g.strokeStyle = col; g.lineWidth = width; g.beginPath();
      upto.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke();
      if (dots) {
        g.fillStyle = col;
        upto.forEach((q, i) => { if (i < upto.length - 1) { g.beginPath(); g.arc(q[0], q[1], width * 0.9, 0, 7); g.fill(); } });
        g.beginPath(); g.arc(last[0], last[1], width * 1.4, 0, 7); g.fill();
      }
    });
  }

  // Pie chart sweeping clockwise on its own canvas. donut 0..1 = inner hole ratio. center: text or fn(progress 0..1) for donuts.
  function pieChart(c, t, values, o = {}) {
    const { at = 0, dur = 1.4, x = c.width / 2, y = c.height / 2, r = 300, colors = PALETTE, donut = 0, gap = 0.02, kind = "inOut",
      center = null, centerColor = "#ffffff", font = "Montserrat" } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (t < at) return;
    const sum = values.reduce((a, b) => a + b, 0) || 1, prog = p(t, at, dur, kind), e = prog * 2 * Math.PI;
    let a0 = -Math.PI / 2, used = 0;
    values.forEach((v, i) => {
      const span = (v / sum) * 2 * Math.PI, sweep = clamp((e - used) / span) * span;
      used += span;
      if (sweep > 0.002) {
        const gp = Math.min(gap, sweep / 3);
        g.fillStyle = colors[i % colors.length]; g.beginPath();
        if (donut > 0) { g.arc(x, y, r, a0 + gp / 2, a0 + sweep - gp / 2); g.arc(x, y, r * donut, a0 + sweep - gp / 2, a0 + gp / 2, true); }
        else { g.moveTo(x, y); g.arc(x, y, r, a0 + gp / 2, a0 + sweep - gp / 2); }
        g.closePath(); g.fill();
      }
      a0 += span;
    });
    if (center !== null && donut > 0) {
      g.fillStyle = centerColor; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `800 ${r * donut * 0.7}px ${font}, sans-serif`;
      g.fillText(typeof center === "function" ? center(prog) : String(center), x, y);
    }
  }
  const donutChart = (c, t, v, o = {}) => pieChart(c, t, v, { donut: 0.6, ...o });

  // Parallax: move layers (back to front) by different amounts. Sets transform, so use wrapper divs. depths default 0.2..1.
  function parallax(layers, t, o = {}) {
    const { at = 0, dur = 4, dx = -160, dy = 0, zoom = 0, depths = null, kind = "inOut" } = o;
    const k = p(t, at, dur, kind), n = layers.length;
    layers.forEach((el, i) => {
      const d = depths ? depths[i] : n === 1 ? 1 : 0.2 + (0.8 * i) / (n - 1);
      el.style.transform = `translate(${dx * d * k}px,${dy * d * k}px) scale(${1 + zoom * d * k})`;
    });
  }

  // Particle presets: each on its own canvas (cleared every call), visible in [at, end).
  function snow(c, t, o = {}) {
    const { at = 0, end = Infinity, count = 120, speed = 140, wind = 40, color = "255,255,255" } = o;
    const g = c.getContext("2d"), w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    if (t < at || t >= end) return;
    const k = fade2(t, at, end), s = t - at;
    for (let i = 0; i < count; i++) {
      const sz = 2 + rand(i + 3) * 6, v = speed * (0.4 + rand(i + 9) * 0.9) * (0.5 + sz / 10);
      const px = (((rand(i) * w + Math.sin(s * 0.8 + i) * 35 + wind * s * (0.4 + rand(i + 4) * 0.6)) % w) + w) % w;
      const py = (((rand(i + 50) * h + v * s) % (h + 20)) + h + 20) % (h + 20) - 10;
      g.globalAlpha = k * (0.35 + rand(i + 7) * 0.55); g.fillStyle = `rgb(${color})`;
      g.beginPath(); g.arc(px, py, sz, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }
  function fire(c, t, o = {}) {
    const { at = 0, end = Infinity, x = c.width / 2, y = c.height * 0.8, w = 260, height = 520, count = 110, life = 1.4, size = 46 } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (t < at || t >= end) return;
    const k = fade2(t, at, end), s = t - at;
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < count; i++) {
      const ph = (((s / life + rand(i)) % 1) + 1) % 1;
      const px = x + (rand(i + 1) - 0.5) * w * (1 - ph * 0.7) + Math.sin(s * 6 + i) * 22 * ph;
      const py = y - ph * height * (0.6 + rand(i + 2) * 0.4);
      const r = size * (1 - ph * 0.75) * (0.6 + rand(i + 3) * 0.7);
      const col = ph < 0.3 ? "255,230,120" : ph < 0.65 ? "255,140,30" : "230,50,20";
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, `rgba(${col},${0.55 * (1 - ph) * k})`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, 7); g.fill();
    }
    g.globalCompositeOperation = "source-over";
  }
  function smoke(c, t, o = {}) {
    const { at = 0, end = Infinity, x = c.width / 2, y = c.height * 0.85, w = 180, height = 800, count = 50, life = 5, size = 120, color = "190,195,205" } = o;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (t < at || t >= end) return;
    const k = fade2(t, at, end), s = t - at;
    for (let i = 0; i < count; i++) {
      const ph = (((s / life + rand(i)) % 1) + 1) % 1;
      const px = x + (rand(i + 1) - 0.5) * w + Math.sin(s * 0.9 + i * 1.7) * 60 * ph + ph * 40;
      const py = y - ph * height;
      const r = size * (0.4 + ph * 1.4) * (0.7 + rand(i + 3) * 0.6);
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, `rgba(${color},${0.22 * Math.sin(Math.PI * ph) * k})`); gr.addColorStop(1, `rgba(${color},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, 7); g.fill();
    }
  }

  // 3D card flip. a turns away; b (optional) turns in at the same spot (both position:absolute, wrappers only). Returns the swap moment.
  function flip(a, b, t, o = {}) {
    const { at = 0, dur = 0.8, axis = "y", kind = "inOut", persp = 1600 } = o;
    const ang = p(t, at, dur, kind) * 180, A = axis === "x" ? "X" : "Y";
    const set = (el, deg, vis) => {
      if (!el) return;
      el.style.backfaceVisibility = "hidden"; el.style.visibility = vis ? "visible" : "hidden";
      el.style.transform = `perspective(${persp}px) rotate${A}(${deg}deg)`;
    };
    set(a, ang, ang < 90);
    set(b, ang - 180, ang >= 90);
    return at + dur / 2;
  }

  // Chromatic aberration: red/cyan split that rises and falls inside [at, at+dur] (hold:true keeps it). Sets filter: use on a wrapper.
  function chroma(el, t, o = {}) {
    const { at = 0, dur = 0.6, power = 14, angle = 0, hold = false, color1 = "rgba(255,0,60,.75)", color2 = "rgba(0,200,255,.75)" } = o;
    const s = (t - at) / dur;
    if (s < 0 || (s > 1 && !hold)) { if (el.dataset.chroma) { el.style.filter = ""; delete el.dataset.chroma; } return; }
    const d = power * (s > 1 ? 1 : Math.sin(Math.PI * clamp(s))), a = (angle * Math.PI) / 180;
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d;
    el.dataset.chroma = "1";
    el.style.filter = `drop-shadow(${-dx}px ${-dy}px 0 ${color1}) drop-shadow(${dx}px ${dy}px 0 ${color2})`;
  }

  // Directional motion blur (SVG filter). mode: in (starts blurred, settles), out (sharp then blurs), pulse. dir: x or y. Sets filter: use on a wrapper.
  let mbN = 0;
  function motionBlur(el, t, o = {}) {
    const { at = 0, dur = 0.5, dir = "x", power = 40, mode = "in", kind = "out" } = o;
    if (!el._mb) {
      const id = "fxmb" + mbN++;
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      s.setAttribute("width", "0"); s.setAttribute("height", "0"); s.style.position = "absolute";
      s.innerHTML = `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0 0"/></filter>`;
      document.body.appendChild(s);
      el._mb = { id, node: s.querySelector("feGaussianBlur") };
    }
    const e = p(t, at, dur, kind);
    const amt = mode === "out" ? power * e : mode === "pulse" ? power * Math.sin(Math.PI * e) : power * (1 - e);
    el._mb.node.setAttribute("stdDeviation", dir === "y" ? `0 ${amt / 2}` : `${amt / 2} 0`);
    el.style.filter = amt > 0.3 ? `url(#${el._mb.id})` : "";
  }

  // Text morph a -> b. style fade: blur cross-fade (any lengths). scramble: letters flicker then settle (use a monospace font).
  function morph(el, t, a, b, o = {}) {
    const { at = 0, dur = 0.9, style = "fade", stagger = 0.04, chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#%&@*" } = o;
    if (style === "scramble") {
      const A = Array.from(a), B = Array.from(b), n = Math.max(A.length, B.length), d = Math.max(0.2, dur - stagger * n);
      let out = "";
      for (let i = 0; i < n; i++) {
        const k = (t - at - i * stagger) / d;
        if (k <= 0) out += A[i] ?? "";
        else if (k >= 1) out += B[i] ?? "";
        else out += A[i] === " " && B[i] === " " ? " " : chars[Math.floor(rand(Math.floor(t * 30) * 31 + i) * chars.length)];
      }
      el.textContent = out;
      return;
    }
    const key = a + "\u0001" + b;
    if (el.dataset.morph !== key) {
      el.dataset.morph = key;
      el.style.display = "inline-grid"; el.style.justifyItems = "center";
      el.replaceChildren(...[a, b].map((s) => { const u = document.createElement("span"); u.textContent = s; u.style.gridArea = "1 / 1"; u.style.display = "inline-block"; return u; }));
    }
    const e = p(t, at, dur, "inOut"), [u, v] = el.children;
    u.style.opacity = 1 - e; u.style.filter = `blur(${e * 18}px)`; u.style.transform = `scale(${1 - 0.1 * e})`;
    v.style.opacity = e; v.style.filter = `blur(${(1 - e) * 18}px)`; v.style.transform = `scale(${0.9 + 0.1 * e})`;
  }

  Object.assign(window.FX, { lineChart, pie: pieChart, donut: donutChart, parallax, snow, fire, smoke, flip, chroma, motionBlur, morph });
})();
