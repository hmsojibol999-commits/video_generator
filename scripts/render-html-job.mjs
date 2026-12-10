import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jobId = process.argv[2] ?? process.env.DOCUVIDEO_JOB_ID ?? "";
if (!/^[a-f0-9]{32}$/.test(jobId)) {
  console.error("ERROR: Pass a valid 32-character lowercase hexadecimal job ID.");
  process.exit(2);
}

const jobDir = path.join(root, "jobs", jobId);
const htmlPath = path.join(jobDir, "index.html");
const configPath = path.join(jobDir, "render.json");
if (!fs.existsSync(htmlPath) || !fs.existsSync(configPath)) {
  console.error(`ERROR: HTML job files are missing from ${jobDir}.`);
  process.exit(2);
}

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
if (config.version !== 1) throw new Error("Unsupported HTML job format version.");
const htmlBytes = fs.statSync(htmlPath).size;
if (htmlBytes < 1 || htmlBytes > 500 * 1024) throw new Error("index.html must be between 1 byte and 500 KiB.");

const width = Number(config.width ?? 1920);
const height = Number(config.height ?? 1080);
const fps = Number(config.fps ?? 30);
if (!Number.isInteger(width) || width < 256 || width > 1920 || width % 2 !== 0) throw new Error("Invalid even output width.");
if (!Number.isInteger(height) || height < 256 || height > 1920 || height % 2 !== 0) throw new Error("Invalid even output height.");
if (!Number.isInteger(fps) || fps < 24 || fps > 60) throw new Error("FPS must be an integer from 24 to 60.");

function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const p = address.split(".").map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
      (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
  }
  if (family === 6) {
    const value = address.toLowerCase();
    return value === "::" || value === "::1" || value.startsWith("fc") || value.startsWith("fd") ||
      value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") ||
      value.startsWith("feb") || value.startsWith("ff") || value.startsWith("::ffff:");
  }
  return true;
}

async function assertPublicHttpsUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("Asset URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname || net.isIP(url.hostname)) {
    throw new Error("Only public HTTPS asset URLs without embedded credentials or IP literals are allowed.");
  }
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("Local network asset URLs are not allowed.");
  }
  const addresses = await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error(`Asset host ${host} resolves to a private or reserved address.`);
  }
  return url;
}

async function readResponseLimited(response, maxBytes, label) {
  if (!response.ok) throw new Error(`${label} download failed with HTTP ${response.status}.`);
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type === "text/html" || type === "application/xhtml+xml" || type === "application/x-msdownload" || type === "application/x-executable") {
    throw new Error(`${label} download returned an unsafe content type: ${type}.`);
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new Error(`${label} exceeds the ${maxBytes} byte download limit.`);
  const chunks = [];
  let total = 0;
  if (!response.body) throw new Error(`${label} returned an empty response body.`);
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`${label} exceeds the ${maxBytes} byte download limit.`);
    }
    chunks.push(Buffer.from(value));
  }
  if (total === 0) throw new Error(`${label} returned an empty response body.`);
  return Buffer.concat(chunks, total);
}

async function downloadToFile(rawUrl, destination, maxBytes, label) {
  const url = await assertPublicHttpsUrl(rawUrl);
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(45_000) });
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`${label} redirects are not followed. Use the final HTTPS asset URL.`);
  }
  const bytes = await readResponseLimited(response, maxBytes, label);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes, { mode: 0o600 });
  return bytes.length;
}

const assetsDir = path.join(jobDir, "assets");
fs.mkdirSync(assetsDir, { recursive: true });
let downloadedBytes = 0;
const assets = Array.isArray(config.assets) ? config.assets : [];
if (assets.length > 8) throw new Error("A maximum of 8 assets is supported.");
for (const asset of assets) {
  if (!asset || typeof asset.name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(png|jpe?g|webp|gif|svg|mp3|wav|ogg|m4a|mp4|webm|woff2?|ttf|otf|css|js|json|txt|csv|xml|vtt|srt)$/i.test(asset.name) || asset.name.includes("..")) {
    throw new Error("An asset has an unsafe or unsupported filename.");
  }
  const target = path.resolve(assetsDir, asset.name);
  if (!target.startsWith(`${assetsDir}${path.sep}`)) throw new Error("Asset path escaped the job directory.");
  const count = await downloadToFile(asset.url, target, 8 * 1024 * 1024, `Asset ${asset.name}`);
  downloadedBytes += count;
  if (downloadedBytes > 25 * 1024 * 1024) throw new Error("Combined assets exceed 25 MiB.");
  console.log(`Downloaded asset ${asset.name} (${count} bytes)`);
}

const outputDir = path.join(root, "output", jobId);
fs.mkdirSync(outputDir, { recursive: true });
const silentVideoPath = path.join(outputDir, "video-noaudio.mp4");
const finalVideoPath = path.join(outputDir, "video.mp4");

function startStaticServer() {
  const mime = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
    ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
    ".mp4": "video/mp4", ".webm": "video/webm", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
    ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".xml": "application/xml; charset=utf-8",
    ".vtt": "text/vtt; charset=utf-8", ".srt": "text/plain; charset=utf-8",
  };
  const server = http.createServer((request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname); }
    catch { response.writeHead(400).end(); return; }
    const relative = pathname.replace(/^\/+/, "") || "index.html";
    const target = path.resolve(jobDir, relative);
    if (target !== jobDir && !target.startsWith(`${jobDir}${path.sep}`)) {
      response.writeHead(403).end();
      return;
    }
    let stat;
    try { stat = fs.statSync(target); } catch { response.writeHead(404).end(); return; }
    if (!stat.isFile()) { response.writeHead(404).end(); return; }
    const headers = {
      "Content-Type": mime[path.extname(target).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": stat.size,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    };
    if (path.basename(target) === "index.html") {
      headers["Content-Security-Policy"] = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' data:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
    }
    response.writeHead(200, headers);
    if (request.method === "HEAD") response.end();
    else fs.createReadStream(target).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("Could not bind local HTML server."));
      resolve({ server, url: `http://127.0.0.1:${address.port}/index.html` });
    });
  });
}

const { server, url: pageUrl } = await startStaticServer();
const localOrigin = new URL(pageUrl).origin;
let browser;
let ffmpeg;
let ffmpegError = "";
let duration = 0;
let frameCount = 0;
try {
  browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-first-run", "--no-default-browser-check"],
  });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.setDefaultNavigationTimeout(30_000);
  page.setDefaultTimeout(30_000);
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const target = request.url();
    if (target.startsWith(`${localOrigin}/`) || target.startsWith("data:") || target.startsWith("blob:") || target === "about:blank") {
      void request.continue();
    } else {
      void request.abort("blockedbyclient");
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") console.error(`[html console] ${message.text().slice(0, 300)}`);
  });
  page.on("pageerror", (error) => console.error(`[html page error] ${error.message.slice(0, 300)}`));
  await page.goto(pageUrl, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => typeof window.seek === "function" && Number.isFinite(Number(window.DURATION)), { timeout: 30_000 });
  duration = await page.evaluate(() => Number(window.DURATION));
  if (!Number.isFinite(duration) || duration <= 0 || duration > 600) throw new Error("window.DURATION must be greater than 0 and no more than 600 seconds.");
  frameCount = Math.ceil(duration * fps);
  if (frameCount > 60_000) throw new Error("This render would exceed the 60,000-frame safety limit.");

  ffmpeg = spawn("ffmpeg", [
    "-y", "-f", "image2pipe", "-vcodec", "png", "-framerate", String(fps), "-i", "-",
    "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18", "-movflags", "+faststart", silentVideoPath,
  ], { stdio: ["pipe", "inherit", "pipe"] });
  ffmpeg.stderr.setEncoding("utf8");
  ffmpeg.stderr.on("data", (chunk) => { ffmpegError = (ffmpegError + chunk).slice(-4000); });
  const ffmpegClosed = new Promise((resolve, reject) => {
    ffmpeg.once("error", reject);
    ffmpeg.once("close", (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg exited with ${code}: ${ffmpegError}`)));
  });

  console.log(`Rendering ${frameCount} frames at ${width}x${height}, ${fps} fps (${duration.toFixed(2)} seconds).`);
  for (let frame = 0; frame < frameCount; frame++) {
    const time = Math.min(frame / fps, duration);
    await page.evaluate(async (t) => {
      await window.seek(t);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, time);
    const screenshot = await page.screenshot({ type: "png", captureBeyondViewport: false });
    if (!ffmpeg.stdin.write(screenshot)) await new Promise((resolve, reject) => {
      ffmpeg.stdin.once("drain", resolve);
      ffmpeg.stdin.once("error", reject);
    });
    if (frame % fps === 0) console.log(`Rendered ${frame}/${frameCount} frames (${Math.round(frame / frameCount * 100)}%).`);
  }
  ffmpeg.stdin.end();
  await ffmpegClosed;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  server.close();
}

let musicPath = "";
if (typeof config.music === "string" && config.music.startsWith("https://")) {
  const extension = path.extname(new URL(config.music).pathname).toLowerCase();
  if (![".mp3", ".wav", ".ogg", ".m4a"].includes(extension)) throw new Error("Music URL must point to an MP3, WAV, OGG or M4A file.");
  musicPath = path.join(outputDir, `background${extension}`);
  await downloadToFile(config.music, musicPath, 15 * 1024 * 1024, "Background music");
} else if (config.music === "default") {
  const candidates = fs.readdirSync(path.join(root, "music"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(mp3|wav|ogg|m4a)$/i.test(entry.name))
    .map((entry) => path.join(root, "music", entry.name));
  musicPath = candidates[0] ?? "";
  if (!musicPath) console.log("No default music file is present in music/; continuing without background music.");
}

const audioScript = path.join(root, "scripts", "render-html-audio.py");
const python = process.env.PYTHON ?? "python";
const audioArgs = [audioScript, jobDir, configPath, silentVideoPath, finalVideoPath, musicPath, duration.toFixed(3)];
const audio = spawn(python, audioArgs, { stdio: "inherit" });
const audioExit = await new Promise((resolve, reject) => {
  audio.once("error", reject);
  audio.once("close", resolve);
});
if (audioExit !== 0) throw new Error(`HTML audio/mux step failed with exit code ${audioExit}.`);
if (!fs.existsSync(finalVideoPath) || fs.statSync(finalVideoPath).size < 1024) throw new Error("HTML render completed without a valid video.mp4.");

const videoBytes = fs.statSync(finalVideoPath).size;
const githubOutput = process.env.GITHUB_OUTPUT;
if (githubOutput) {
  fs.appendFileSync(githubOutput, [
    `video_path=${finalVideoPath}`,
    "credits_path=",
    `duration_seconds=${duration.toFixed(2)}`,
    `video_bytes=${videoBytes}`,
    "",
  ].join("\n"));
}
console.log("HTML_RENDER_RESULT=SUCCESS");
console.log(`VIDEO_PATH=${finalVideoPath}`);
console.log(`VIDEO_DURATION_SECONDS=${duration.toFixed(2)}`);
console.log(`VIDEO_BYTES=${videoBytes}`);
