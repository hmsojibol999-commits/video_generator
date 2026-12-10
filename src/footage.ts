import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { config } from "./config.js";
import { cache, hashOf } from "./cache.js";

export type FootageHit = {
  provider: "pexels" | "pixabay"; id: string; duration: number; width: number; height: number;
  thumb: string; pageUrl: string; author: string; authorUrl?: string; fileUrl: string;
};
type Orientation = "landscape" | "portrait";
const DAY = 24 * 3600 * 1000;

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (res.status === 401 || res.status === 403) throw new Error(`footage API key rejected (${res.status})`);
  if (res.status === 429) throw new Error("footage API rate limit reached, try again later");
  if (!res.ok) throw new Error(`footage API error ${res.status}`);
  return res.json();
}

// Pexels Videos API: GET https://api.pexels.com/videos/search  (header Authorization: <key>)
async function pexels(query: string, n: number, orientation: Orientation): Promise<FootageHit[]> {
  const u = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${n}&orientation=${orientation}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any = await getJson(u, { Authorization: config.pexelsKey });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data.videos ?? []).map((v: any): FootageHit | null => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const files = (v.video_files ?? []).filter((f: any) => f.file_type === "video/mp4" && f.link && f.width && f.height);
    if (!files.length) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const short = (f: any) => Math.min(f.width, f.height);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const good = files.filter((f: any) => short(f) >= 1080).sort((a: any, b: any) => short(a) - short(b));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const file = good[0] ?? files.sort((a: any, b: any) => short(b) - short(a))[0];
    return {
      provider: "pexels", id: String(v.id), duration: v.duration ?? 0, width: file.width, height: file.height,
      thumb: v.image ?? "", pageUrl: v.url ?? "", author: v.user?.name ?? "Unknown", authorUrl: v.user?.url, fileUrl: file.link,
    };
  }).filter(Boolean) as FootageHit[];
}

// Pixabay Videos API: GET https://pixabay.com/api/videos/?key=...&q=...
async function pixabay(query: string, n: number, orientation: Orientation): Promise<FootageHit[]> {
  const u = `https://pixabay.com/api/videos/?key=${encodeURIComponent(config.pixabayKey)}&q=${encodeURIComponent(query.slice(0, 100))}&per_page=${Math.max(3, n * 2)}&safesearch=true`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any = await getJson(u);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hits = (data.hits ?? []).map((h: any): FootageHit | null => {
    const f = h.videos?.large?.url ? h.videos.large : h.videos?.medium;
    if (!f?.url) return null;
    return {
      provider: "pixabay", id: String(h.id), duration: h.duration ?? 0, width: f.width, height: f.height,
      thumb: h.videos?.medium?.thumbnail ?? h.videos?.tiny?.thumbnail ?? "", pageUrl: h.pageURL ?? "",
      author: h.user ?? "Unknown", authorUrl: h.user_id ? `https://pixabay.com/users/${h.user}-${h.user_id}/` : undefined, fileUrl: f.url,
    };
  }).filter(Boolean) as FootageHit[];
  const wantPortrait = orientation === "portrait";
  hits.sort((a: FootageHit, b: FootageHit) => Number((b.height > b.width) === wantPortrait) - Number((a.height > a.width) === wantPortrait));
  return hits.slice(0, n);
}

/** Search Pexels, fall back to Pixabay. Results cached 24h (Pixabay's terms ask for caching). */
export async function searchFootage(query: string, n: number, orientation: Orientation): Promise<FootageHit[]> {
  n = Math.max(1, Math.min(5, n));
  const errors: string[] = [];
  const sources: [string, (q: string, n: number, o: Orientation) => Promise<FootageHit[]>][] = [];
  if (config.pexelsKey) sources.push(["pexels", pexels]);
  if (config.pixabayKey) sources.push(["pixabay", pixabay]);
  if (!sources.length) throw new Error("No footage API key. Set PEXELS_API_KEY in .env");
  for (const [name, fn] of sources) {
    try {
      const file = cache.path("search", hashOf(name, query.toLowerCase().trim(), n, orientation), ".json");
      const hits = await cache.json(file, () => fn(query, n, orientation), DAY);
      if (hits.length) return hits;
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  }
  if (errors.length) throw new Error(errors.join("; "));
  return [];
}

/** Download once; cached by provider + id + file URL. */
export async function downloadFootage(hit: FootageHit): Promise<string> {
  const target = cache.path("footage", hashOf(hit.provider, hit.id, hit.fileUrl), ".mp4");
  const r = await cache.file(target, async (tmp) => {
    const res = await fetch(hit.fileUrl, { signal: AbortSignal.timeout(300000) });
    if (!res.ok || !res.body) throw new Error(`download failed (${res.status}) for ${hit.provider} ${hit.id}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(tmp));
  });
  return r.path;
}
