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

  const sfx = (at, name, volume = 0.8) => { (window.SFX = window.SFX || []).push({ at, name, volume }); };

  window.FX = { clamp, lerp, ease, p, rand, show, canvas, background, countdown, confetti, camera, shake, typewriter, line, captions, sfx,
    scene, split, reveal, draw, counter, wipe, curtain, strike, mark, glow, finish };
})();
