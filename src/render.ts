import fs from "node:fs";
import path from "node:path";
import { ROOT, config } from "./config.js";
import { hashOf } from "./cache.js";

const REMOTION_SRC = path.join(ROOT, "src", "remotion");

/** Bundle the Remotion project once per source version (cached on disk). */
async function getServeUrl(log: (m: string) => void): Promise<string> {
  const files = fs.readdirSync(REMOTION_SRC).filter((f) => /\.(tsx?|json)$/.test(f)).sort();
  const srcHash = hashOf("bundle-v1", files.map((f) => fs.readFileSync(path.join(REMOTION_SRC, f), "utf8")));
  const outDir = path.join(config.cacheDir, "bundle", srcHash);
  if (fs.existsSync(path.join(outDir, "index.html"))) return outDir;
  log("Bundling Remotion compositions (first run only)...");
  const { bundle } = await import("@remotion/bundler");
  fs.rmSync(outDir, { recursive: true, force: true });
  return bundle({ entryPoint: path.join(REMOTION_SRC, "index.ts"), outDir });
}

export async function renderScene(
  props: Record<string, unknown>, outFile: string, onProgress: (p: number) => void, log: (m: string) => void,
): Promise<void> {
  const serveUrl = await getServeUrl(log);
  const { selectComposition, renderMedia } = await import("@remotion/renderer");
  const composition = await selectComposition({ serveUrl, id: "Scene", inputProps: props, logLevel: "error" });
  await renderMedia({
    composition, serveUrl, codec: "h264", outputLocation: outFile, inputProps: props, muted: true,
    concurrency: config.renderConcurrency ?? undefined, logLevel: "error",
    onProgress: ({ progress }: { progress: number }) => onProgress(progress),
  });
}
