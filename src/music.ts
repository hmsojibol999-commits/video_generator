import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const EXT = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;

/**
 * Music comes from your local MUSIC_DIR. Pixabay's public API has no music endpoint,
 * so tracks are matched by words in their file names. Returns null if the folder is empty.
 */
export function findMusic(query: string): { file: string; credit: string } | null {
  if (!fs.existsSync(config.musicDir)) return null;
  const files = fs.readdirSync(config.musicDir).filter((f) => EXT.test(f)).sort();
  if (!files.length) return null;
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const score = (f: string) => words.filter((w) => f.toLowerCase().includes(w)).length;
  const best = [...files].sort((a, b) => score(b) - score(a))[0];
  const file = path.join(config.musicDir, best);
  const side = file.replace(EXT, ".txt");
  const credit = fs.existsSync(side) ? fs.readFileSync(side, "utf8").trim().slice(0, 500) : `${best} (local file; check its license)`;
  return { file, credit };
}
