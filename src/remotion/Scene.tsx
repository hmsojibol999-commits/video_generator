import React from "react";
import { AbsoluteFill, OffthreadVideo, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { Captions } from "./Captions";
import { Overlay } from "./Overlays";
import type { SceneProps } from "./types";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const Scene: React.FC<SceneProps> = (p) => {
  const frame = useCurrentFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  const u = Math.min(width, height) / 1080; // 1 unit = 1px at 1080p
  const portrait = height > width;
  const { preset } = p;
  const zoom = interpolate(frame, [0, durationInFrames], [1, preset.grade.zoom], clamp);
  const tf = Math.max(1, preset.transition.frames);
  const isCut = preset.transition.type === "cut";
  const inO = p.isFirst || !isCut ? interpolate(frame, [0, tf], [1, 0], clamp) : 0;
  const outO = p.isLast || !isCut ? interpolate(frame, [durationInFrames - tf - 1, durationInFrames - 1], [0, 1], clamp) : 0;
  const cover = Math.max(inO, outO);
  const coverColor = preset.transition.type === "dip" ? preset.colors.background : "#000000";

  return (
    <AbsoluteFill style={{ backgroundColor: preset.colors.background, overflow: "hidden" }}>
      {p.videoUrl ? (
        <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
          <OffthreadVideo src={p.videoUrl} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </AbsoluteFill>
      ) : (
        <AbsoluteFill style={{ background: `radial-gradient(circle at 30% 30%, ${preset.colors.accent}40, ${preset.colors.background} 70%)` }} />
      )}
      <AbsoluteFill style={{ backgroundColor: `rgba(0,0,0,${preset.grade.darken})` }} />
      {preset.grade.vignette ? (
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)" }} />
      ) : null}
      <Overlay overlay={p.overlay} preset={preset} u={u} portrait={portrait} />
      <Captions words={p.words} preset={preset} u={u} portrait={portrait} />
      {cover > 0 ? <AbsoluteFill style={{ backgroundColor: coverColor, opacity: cover }} /> : null}
    </AbsoluteFill>
  );
};
