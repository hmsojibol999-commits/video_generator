import React, { useMemo } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import type { PresetData, Word } from "./types";

type Page = { words: Word[]; startMs: number; endMs: number };

/** Group words into short pages; a sentence end always starts a new page. */
export function buildPages(words: Word[], perPage: number): Page[] {
  const groups: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= perPage || /[.!?]["')]?$/.test(w.text)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  return groups.map((ws, i) => {
    const lastEnd = ws[ws.length - 1].endMs;
    const next = groups[i + 1]?.[0].startMs;
    return { words: ws, startMs: ws[0].startMs, endMs: next !== undefined ? Math.min(next, lastEnd + 1200) : lastEnd + 700 };
  });
}

export const Captions: React.FC<{ words: Word[]; preset: PresetData; u: number; portrait: boolean }> = ({ words, preset, u, portrait }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const c = preset.captions;
  const pages = useMemo(() => buildPages(words, c.wordsPerPage), [words, c.wordsPerPage]);
  const ms = (frame / fps) * 1000;
  const page = pages.find((pg) => ms >= pg.startMs && ms < pg.endMs);
  if (!page) return null;
  const size = c.fontSize * u * (portrait ? 1.15 : 1);
  const boxed = c.background !== "transparent";
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: portrait ? "26%" : "7%" }}>
      <div
        style={{
          maxWidth: portrait ? "88%" : "78%", textAlign: "center", fontFamily: preset.fonts.body, fontWeight: c.weight,
          fontSize: size, lineHeight: 1.22, color: c.color, background: c.background,
          padding: boxed ? `${0.2 * size}px ${0.45 * size}px` : 0, borderRadius: 0.18 * size,
          textTransform: c.uppercase ? "uppercase" : "none",
          WebkitTextStroke: c.stroke !== "none" ? `${Math.max(2, size * 0.09)}px ${c.stroke}` : undefined,
          paintOrder: "stroke fill",
          textShadow: boxed ? undefined : "0 3px 12px rgba(0,0,0,0.5)",
        }}
      >
        {page.words.map((w, i) => (
          <span key={i} style={{ color: ms >= w.startMs && ms < w.endMs + 80 ? c.highlight : c.color }}>
            {w.text}
            {i < page.words.length - 1 ? " " : ""}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};
