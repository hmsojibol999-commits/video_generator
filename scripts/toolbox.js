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

  window.FX = { clamp, lerp, ease, p, rand, show, canvas, background, countdown, confetti, camera, shake, typewriter, line, captions, sfx };
})();
