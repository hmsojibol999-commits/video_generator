// Kept separate from the Node code: Remotion bundles this folder for the browser.
export type Word = { text: string; startMs: number; endMs: number };

type Series = { title?: string; labels: string[]; values: number[]; unit?: string };
export type OverlaySpec =
  | { type: "none"; data?: Record<string, unknown> }
  | { type: "title"; data: { text: string; subtitle?: string } }
  | { type: "lower_third"; data: { name: string; role?: string } }
  | { type: "bullet_list"; data: { title?: string; items: string[] } }
  | { type: "bar_chart"; data: Series }
  | { type: "line_chart"; data: Series };

export type PresetData = {
  name: string;
  description: string;
  colors: { background: string; text: string; accent: string; muted: string; panel: string; panelText: string };
  fonts: { heading: string; body: string };
  captions: { fontSize: number; color: string; highlight: string; stroke: string; background: string; wordsPerPage: number; uppercase: boolean; weight: number };
  transition: { type: "fade" | "dip" | "cut"; frames: number };
  grade: { darken: number; vignette: boolean; zoom: number };
};

export type SceneProps = {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  videoUrl: string | null;
  words: Word[];
  overlay: OverlaySpec;
  preset: PresetData;
  isFirst: boolean;
  isLast: boolean;
};

export const defaultSceneProps: SceneProps = {
  width: 1920, height: 1080, fps: 30, durationInFrames: 120, videoUrl: null,
  words: [{ text: "Preview", startMs: 300, endMs: 1200 }],
  overlay: { type: "title", data: { text: "Documentary", subtitle: "Preview" } },
  preset: {
    name: "documentary-dark", description: "",
    colors: { background: "#0b0d10", text: "#f2efe9", accent: "#e0a43a", muted: "#9aa3ad", panel: "rgba(10,12,16,0.72)", panelText: "#f2efe9" },
    fonts: { heading: "Georgia, serif", body: "Arial, sans-serif" },
    captions: { fontSize: 60, color: "#ffffff", highlight: "#e0a43a", stroke: "#000000", background: "transparent", wordsPerPage: 4, uppercase: false, weight: 700 },
    transition: { type: "fade", frames: 12 },
    grade: { darken: 0.35, vignette: true, zoom: 1.08 },
  },
  isFirst: true, isLast: true,
};
