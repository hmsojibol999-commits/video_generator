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

