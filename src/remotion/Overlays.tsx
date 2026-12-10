import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { OverlaySpec, PresetData } from "./types";

type P = { preset: PresetData; u: number; portrait: boolean };
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

function useEnter(delay: number) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping: 200 } });
}

const fmt = (v: number, ref: number) => {
  const decimals = Number.isInteger(ref) ? 0 : Math.min(2, (String(ref).split(".")[1] ?? "").length);
  return v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};

const panelStyle = (preset: PresetData, u: number): React.CSSProperties => ({
  background: preset.colors.panel, color: preset.colors.panelText, borderRadius: 18 * u, padding: 36 * u,
  boxShadow: "0 10px 40px rgba(0,0,0,0.35)", fontFamily: preset.fonts.body,
});

const Title: React.FC<P & { text: string; subtitle?: string }> = ({ preset, u, portrait, text, subtitle }) => {
  const e = useEnter(6);
  const s = useEnter(18);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: `0 ${portrait ? 8 : 12}%`, paddingBottom: portrait ? "18%" : "6%" }}>
      <div style={{ opacity: e, transform: `translateY(${(1 - e) * 30 * u}px)`, textAlign: "center" }}>
        <div style={{ fontFamily: preset.fonts.heading, fontSize: (portrait ? 96 : 112) * u, fontWeight: 700, color: preset.colors.text, lineHeight: 1.08, textShadow: "0 4px 24px rgba(0,0,0,0.55)" }}>{text}</div>
        <div style={{ width: 160 * u * e, height: 6 * u, background: preset.colors.accent, margin: `${28 * u}px auto` }} />
        {subtitle ? (
          <div style={{ opacity: s, fontFamily: preset.fonts.body, fontSize: 44 * u, color: preset.colors.text, textShadow: "0 2px 12px rgba(0,0,0,0.6)" }}>{subtitle}</div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

const LowerThird: React.FC<P & { name: string; role?: string }> = ({ preset, u, portrait, name, role }) => {
  const e = useEnter(10);
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: "6%", bottom: portrait ? "40%" : "24%", display: "flex", opacity: e, transform: `translateX(${(e - 1) * 60 * u}px)` }}>
        <div style={{ width: 10 * u, background: preset.colors.accent }} />
        <div style={{ ...panelStyle(preset, u), borderRadius: 0, padding: `${18 * u}px ${30 * u}px` }}>
          <div style={{ fontSize: 52 * u, fontWeight: 700 }}>{name}</div>
          {role ? <div style={{ fontSize: 34 * u, opacity: 0.85, marginTop: 4 * u }}>{role}</div> : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Bullets: React.FC<P & { title?: string; items: string[] }> = ({ preset, u, portrait, title, items }) => {
  const e = useEnter(6);
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      <div style={{ ...panelStyle(preset, u), position: "absolute", left: "6%", top: portrait ? "10%" : "10%", width: portrait ? "88%" : "48%", opacity: e, boxSizing: "border-box" }}>
        {title ? <div style={{ fontFamily: preset.fonts.heading, fontSize: 50 * u, fontWeight: 700, color: preset.colors.accent, marginBottom: 20 * u }}>{title}</div> : null}
        {items.map((it, i) => {
          const a = interpolate(frame, [14 + i * 14, 26 + i * 14], [0, 1], clamp);
          return (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 18 * u, fontSize: 40 * u, lineHeight: 1.3, margin: `${12 * u}px 0`, opacity: a, transform: `translateX(${(1 - a) * 24 * u}px)` }}>
              <div style={{ width: 14 * u, height: 14 * u, marginTop: 18 * u, background: preset.colors.accent, flexShrink: 0 }} />
              <div>{it}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const ChartFrame: React.FC<P & { title?: string; children: React.ReactNode }> = ({ preset, u, portrait, title, children }) => {
  const e = useEnter(4);
  return (
    <AbsoluteFill>
      <div style={{ ...panelStyle(preset, u), position: "absolute", left: portrait ? "6%" : "19%", width: portrait ? "88%" : "62%", top: portrait ? "9%" : "7%", boxSizing: "border-box", opacity: e }}>
        {title ? <div style={{ fontFamily: preset.fonts.heading, fontSize: 44 * u, fontWeight: 700, marginBottom: 12 * u }}>{title}</div> : null}
        {children}
      </div>
    </AbsoluteFill>
  );
};

const BarChart: React.FC<P & { title?: string; labels: string[]; values: number[]; unit?: string }> = (p) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const W = 1000, H = p.portrait ? 760 : 520, top = 50, bottom = 70;
  const max = Math.max(...p.values.map((v) => Math.abs(v)), 1);
  const slot = W / p.values.length;
  const bw = slot * 0.62;
  return (
    <ChartFrame {...p}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }}>
        <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} stroke={p.preset.colors.panelText} strokeOpacity={0.3} strokeWidth={2} />
        {p.values.map((v, i) => {
          const g = spring({ frame: frame - 10 - i * 6, fps, config: { damping: 200 } });
          const h = (Math.abs(v) / max) * (H - top - bottom) * g;
          const x = i * slot + (slot - bw) / 2;
          return (
            <g key={i}>
              <rect x={x} y={H - bottom - h} width={bw} height={h} rx={6} fill={p.preset.colors.accent} />
              <text x={x + bw / 2} y={H - bottom - h - 12} textAnchor="middle" fontSize={30} fontWeight={700} fill={p.preset.colors.panelText} fontFamily={p.preset.fonts.body} opacity={g}>
                {fmt(v * g, v)}{p.unit ?? ""}
              </text>
              <text x={x + bw / 2} y={H - bottom + 42} textAnchor="middle" fontSize={p.values.length > 6 ? 22 : 28} fill={p.preset.colors.panelText} fontFamily={p.preset.fonts.body}>
                {p.labels[i]}
              </text>
            </g>
          );
        })}
      </svg>
    </ChartFrame>
  );
};

const LineChart: React.FC<P & { title?: string; labels: string[]; values: number[]; unit?: string }> = (p) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const W = 1000, H = p.portrait ? 700 : 500, L = 90, R = 30, T = 40, B = 70;
  const lo = Math.min(...p.values), hi = Math.max(...p.values);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1;
  const y0 = lo - pad, y1 = hi + pad;
  const pts = p.values.map((v, i) => [L + (i / (p.values.length - 1)) * (W - L - R), T + (1 - (v - y0) / (y1 - y0)) * (H - T - B)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const prog = interpolate(frame, [10, 10 + fps * 1.8], [0, 1], clamp);
  const step = Math.ceil(p.labels.length / 6);
  const txt = { fill: p.preset.colors.panelText, fontFamily: p.preset.fonts.body };
  return (
    <ChartFrame {...p}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }}>
        {[hi, lo].map((v, i) => {
          const y = T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y} y2={y} stroke={p.preset.colors.panelText} strokeOpacity={0.2} strokeDasharray="6 8" />
              <text x={L - 12} y={y + 9} textAnchor="end" fontSize={24} {...txt}>{fmt(v, v)}{p.unit ?? ""}</text>
            </g>
          );
        })}
        <path d={d} fill="none" stroke={p.preset.colors.accent} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - prog} />
        {pts.map(([x, y], i) => {
          const shown = prog >= i / Math.max(1, pts.length - 1) - 0.001;
          return (
            <g key={i}>
              {shown ? <circle cx={x} cy={y} r={9} fill={p.preset.colors.accent} /> : null}
              {i % step === 0 || i === pts.length - 1 ? <text x={x} y={H - B + 44} textAnchor="middle" fontSize={24} {...txt}>{p.labels[i]}</text> : null}
            </g>
          );
        })}
      </svg>
    </ChartFrame>
  );
};

export const Overlay: React.FC<P & { overlay: OverlaySpec }> = ({ overlay, ...p }) => {
  switch (overlay.type) {
    case "title": return <Title {...p} {...overlay.data} />;
    case "lower_third": return <LowerThird {...p} {...overlay.data} />;
    case "bullet_list": return <Bullets {...p} {...overlay.data} />;
    case "bar_chart": return <BarChart {...p} {...overlay.data} />;
    case "line_chart": return <LineChart {...p} {...overlay.data} />;
    default: return null;
  }
};
