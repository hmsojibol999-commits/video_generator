import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { config } from "./config.js";
import { cache, hashOf } from "./cache.js";

export type FootageHit = {
  provider: "pixabay";
  id: string;
  duration: number;
  width: number;
  height: number;
  thumb: string;
  pageUrl: string;
  author: string;
  authorUrl?: string;
  fileUrl: string;
};
type Orientation = "landscape" | "portrait";
const DAY = 24 * 3600 * 1000;

type PixabayRendition = { url?: string; width?: number; height?: number; thumbnail?: string };
type PixabayVideo = {
  id?: number | string;
  duration?: number;
  pageURL?: string;
  user?: string;
  user_id?: number | string;
  videos?: Record<string, PixabayRendition | undefined>;
};

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (res.status === 401 || res.status === 403 || res.status === 400) {
    throw new Error(`Pixabay API rejected the key or request (${res.status})`);
  }
  if (res.status === 429) throw new Error("Pixabay API rate limit reached; retry after the limit resets");
  if (!res.ok) throw new Error(`Pixabay API error ${res.status}`);
  return res.json() as Promise<{ hits?: PixabayVideo[] }>;
}

/** Convert Pixabay's video response into the single provider format used by the renderer. */
export function mapPixabayVideos(data: unknown, n: number, orientation: Orientation): FootageHit[] {
  const hits = data && typeof data === "object" && Array.isArray((data as { hits?: unknown }).hits)
    ? (data as { hits: PixabayVideo[] }).hits
    : [];
  const mapped = hits.map((hit): FootageHit | null => {
    if (!hit || typeof hit !== "object") return null;
    const renditions = hit.videos ?? {};
    // Pixabay's medium rendition is normally suitable for 1080p output. Prefer
    // smaller renditions before large to avoid downloading unnecessarily huge files.
    const file = [renditions.medium, renditions.small, renditions.large, renditions.tiny]
      .find((item) => !!item?.url && Number(item.width) > 0 && Number(item.height) > 0);
    if (!file?.url || hit.id === undefined || hit.id === null) return null;
    const user = typeof hit.user === "string" && hit.user.trim() ? hit.user : "Unknown";
    return {
      provider: "pixabay",
      id: String(hit.id),
      duration: Number.isFinite(hit.duration) ? Number(hit.duration) : 0,
      width: Number(file.width),
      height: Number(file.height),
      thumb: renditions.medium?.thumbnail ?? renditions.small?.thumbnail ?? renditions.tiny?.thumbnail ?? "",
      pageUrl: typeof hit.pageURL === "string" ? hit.pageURL : "",
      author: user,
      authorUrl: hit.user_id !== undefined ? `https://pixabay.com/users/${encodeURIComponent(user)}-${hit.user_id}/` : undefined,
      fileUrl: file.url,
    };
  }).filter((hit): hit is FootageHit => hit !== null);

  const wantPortrait = orientation === "portrait";
  mapped.sort((a, b) =>
    Number((b.height > b.width) === wantPortrait) - Number((a.height > a.width) === wantPortrait));
  return mapped.slice(0, Math.max(1, Math.min(5, n)));
}

/** Search Pixabay only. Search responses are cached for 24 hours as requested by Pixabay. */
export async function searchFootage(query: string, n: number, orientation: Orientation): Promise<FootageHit[]> {
  if (!config.pixabayKey) {
    throw new Error("Missing PIXABAY_API_KEY. Add it to the GitHub Actions repository secret or local .env file.");
  }
  n = Math.max(1, Math.min(5, n));
  const normalizedQuery = query.trim().slice(0, 100);
  if (!normalizedQuery) throw new Error("Footage query is empty");

  const file = cache.path("search", hashOf("pixabay", normalizedQuery.toLowerCase(), n, orientation), ".json");
  return cache.json(file, async () => {
    const url = new URL("https://pixabay.com/api/videos/");
    url.searchParams.set("key", config.pixabayKey);
    url.searchParams.set("q", normalizedQuery);
    url.searchParams.set("per_page", String(Math.max(3, n * 2)));
    url.searchParams.set("safesearch", "true");
    url.searchParams.set("video_type", "film");
    const data = await getJson(url.toString());
    return mapPixabayVideos(data, n, orientation);
  }, DAY);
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
