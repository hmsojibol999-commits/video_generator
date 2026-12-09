import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const FPS = Number(process.env.FPS || 30);
const tl = JSON.parse(fs.readFileSync('out/timeline.json'));
const content = JSON.parse(fs.readFileSync('content/script.json'));

const absHtml = 'file://' + path.resolve(process.env.HTML_FILE || 'engine/template.html');
const ff = spawn('ffmpeg', [
  '-y','-f','image2pipe','-framerate',String(FPS),'-i','-',
  '-c:v','libx264','-pix_fmt','yuv420p','-preset','medium','-crf','18',
  'out/video-noaudio.mp4'
], { stdio: ['pipe','inherit','inherit'] });

const browser = await puppeteer.launch({
  args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--font-render-hinting=none']
});
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
await page.goto(absHtml, { waitUntil: 'networkidle0' });
await page.evaluate(({content, tl}) => {
  window.__CONTENT__ = content;
  window.__TIMELINE__ = tl;
}, { content, tl });
await page.waitForFunction('window.renderAt !== undefined');

const frames = Math.ceil(tl.total * FPS);
console.log(`Rendering ${frames} frames at ${FPS}fps...`);
for (let f = 0; f < frames; f++) {
  await page.evaluate(t => window.renderAt(t), f / FPS);
  const buf = await page.screenshot({ type: 'png' });
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if (f % FPS === 0) console.log(`${f}/${frames}`);
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await browser.close();
console.log('Done: out/video-noaudio.mp4');
