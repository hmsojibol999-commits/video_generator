import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";

const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".jpg": "image/jpeg", ".png": "image/png" };

/** Tiny localhost file server so Remotion's headless browser can load cached media. Supports Range. */
export async function startFileServer(roots: string[]) {
  const absRoots = roots.map((r) => path.resolve(r));
  const server = http.createServer((req, res) => {
    const m = (req.url ?? "").split("?")[0].match(/^\/r(\d+)\/(.+)$/);
    const root = m ? absRoots[Number(m[1])] : undefined;
    if (!m || !root) { res.writeHead(404).end(); return; }
    const file = path.resolve(root, decodeURIComponent(m[2]));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    let size: number;
    try { size = fs.statSync(file).size; } catch { res.writeHead(404).end(); return; }
    const headers: Record<string, string | number> = {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*",
    };
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) { res.writeHead(416, { "Content-Range": `bytes */${size}` }).end(); return; }
      res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
      if (req.method === "HEAD") { res.end(); return; }
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, "Content-Length": size });
    if (req.method === "HEAD") { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    urlFor(file: string): string {
      const abs = path.resolve(file);
      const i = absRoots.findIndex((r) => abs.startsWith(r + path.sep));
      if (i < 0) throw new Error(`file outside served folders: ${abs}`);
      const rel = path.relative(absRoots[i], abs).split(path.sep).map(encodeURIComponent).join("/");
      return `http://127.0.0.1:${port}/r${i}/${rel}`;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
