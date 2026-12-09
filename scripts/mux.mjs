import { execSync } from 'child_process';
import fs from 'fs';

const { timeline } = JSON.parse(fs.readFileSync('out/timeline.json'));
if (!timeline || timeline.length === 0) {
  fs.copyFileSync('out/video-noaudio.mp4', 'out/reel.mp4');
  process.exit(0);
}

// Input 0 = video (no audio). Voice inputs start at index 1.
const inputs = timeline.map(t => `-i ${t.file}`).join(' ');
const filters = timeline.map((t, i) => {
  const ms = Math.round(t.start * 1000);
  const idx = i + 1; // +1 because input 0 is the video
  return `[${idx}:a]adelay=${ms}|${ms}[a${i}]`;
}).join(';');
const mixIn = timeline.map((_, i) => `[a${i}]`).join('');
const mix = `${mixIn}amix=inputs=${timeline.length}:normalize=0[aout]`;

execSync(
  `ffmpeg -y -i out/video-noaudio.mp4 ${inputs} -filter_complex "${filters};${mix}" ` +
  `-map 0:v -map "[aout]" -c:v copy -c:a aac -shortest out/reel.mp4`,
  { stdio: 'inherit' }
);
console.log('Final: out/reel.mp4');
