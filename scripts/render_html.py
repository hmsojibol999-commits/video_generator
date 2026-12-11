"""Render a render_html request (env HTML_PAYLOAD) to out/video.mp4."""
import asyncio
import base64
import json
import mimetypes
import os
import pathlib
import subprocess
import sys
import urllib.request
import wave
import zlib

import numpy as np
from playwright.sync_api import sync_playwright

ORIGIN = "http://render.local/"
OUT = pathlib.Path("out")
SR = 44100
MAX_SECONDS = 600
MAX_DOWNLOAD = 25 * 1024 * 1024
AUDIO_FORMATS = {".mp3": "mp3", ".wav": "wav", ".ogg": "ogg", ".m4a": "mov"}


def load_spec():
    raw = base64.b64decode(os.environ["HTML_PAYLOAD"], validate=True)
    inflater = zlib.decompressobj(31)  # gzip
    data = inflater.decompress(raw, 4_000_000)
    if inflater.unconsumed_tail or not inflater.eof:
        sys.exit("Payload is too large or damaged")
    return json.loads(data)


def download(url, path):
    if not url.startswith("https://"):
        sys.exit("Only https downloads are allowed")
    request = urllib.request.Request(url, headers={"User-Agent": "docuvideo"})
    with urllib.request.urlopen(request, timeout=60) as response:
        if not response.geturl().startswith("https://"):
            sys.exit("Download redirected away from https")
        data = response.read(MAX_DOWNLOAD + 1)
    if len(data) > MAX_DOWNLOAD:
        sys.exit(f"File is larger than {MAX_DOWNLOAD} bytes: {path.name}")
    path.write_bytes(data)


def probe(path):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]))


async def tts(text, voice, path):
    import edge_tts
    for attempt in range(3):
        try:
            await edge_tts.Communicate(text, voice).save(str(path))
            return
        except Exception:
            if attempt == 2:
                raise
            await asyncio.sleep(3)


def make_voice(lines, voice):
    """Return [(path, start, tempo)] and the time the last line ends. Lines never overlap."""
    lines = sorted(lines, key=lambda line: line["start"])
    clips, end = [], 0.0
    for i, line in enumerate(lines):
        path = OUT / f"voice{i:03d}.mp3"
        asyncio.run(tts(line["text"], voice, path))
        length = probe(path)
        start = max(line["start"], end)
        tempo = 1.0
        if i + 1 < len(lines):
            room = lines[i + 1]["start"] - start - 0.1
            if room > 0:
                tempo = min(1.35, max(1.0, length / room))  # speed up a little to fit
        end = start + length / tempo + 0.1
        clips.append((path, start, tempo))
    return clips, end


def default_music(seconds, path):
    mix = np.zeros(int(seconds * SR) + SR)

    def tone(freq, at, length, volume):
        t = np.arange(int(length * SR)) / SR
        env = np.minimum(1, t / 0.04) * np.exp(-3 * t / length) * np.minimum(1, (length - t) / 0.05)
        i = int(at * SR)
        seg = (np.sin(2 * np.pi * freq * t) * env * volume)[: max(0, len(mix) - i)]
        mix[i : i + len(seg)] += seg

    chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]]
    for bar in range(int(seconds // 5) + 1):
        chord = chords[bar % 4]
        for freq in chord:
            tone(freq, bar * 5, 5, 0.18)
        for n in range(10):
            tone(chord[n % 3] * 2, bar * 5 + n * 0.5, 0.35, 0.14)
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(SR)
        out.writeframes((np.clip(mix[: int(seconds * SR)], -1, 1) * 32767).astype(np.int16).tobytes())


def mux(silent, final, total, clips, music, music_volume):
    if not clips and not music:
        silent.replace(final)
        return
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(silent)]
    graph, labels, index = [], "", 1
    if music:
        path, fmt = music
        cmd += ["-protocol_whitelist", "file", "-stream_loop", "-1", "-f", fmt, "-i", str(path)]
        graph.append(f"[{index}:a]volume={music_volume},afade=t=out:st={max(0, total - 1):.3f}:d=1[m]")
        labels += "[m]"
        index += 1
    for n, (path, start, tempo) in enumerate(clips):
        cmd += ["-i", str(path)]
        graph.append(f"[{index}:a]atempo={tempo:.3f},adelay={int(start * 1000)}:all=1[v{n}]")
        labels += f"[v{n}]"
        index += 1
    count = len(clips) + (1 if music else 0)
    graph.append(f"{labels}amix=inputs={count}:duration=longest:normalize=0,apad[a]")
    cmd += ["-filter_complex", ";".join(graph), "-map", "0:v", "-map", "[a]", "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.3f}", str(final)]
    subprocess.run(cmd, check=True)


def main():
    spec = load_spec()
    OUT.mkdir(exist_ok=True)
    assets = OUT / "assets"
    assets.mkdir(exist_ok=True)
    for asset in spec["assets"]:
        name = asset["name"]
        if pathlib.Path(name).name != name or name.startswith("."):
            sys.exit("Invalid asset name")
        download(asset["url"], assets / name)
    allowed = {asset["name"] for asset in spec["assets"]}

    def route(r):
        url = r.request.url.split("?")[0].split("#")[0]
        if url == ORIGIN:
            return r.fulfill(body=spec["html"], content_type="text/html; charset=utf-8")
        name = url[len(ORIGIN + "assets/"):] if url.startswith(ORIGIN + "assets/") else None
        if name in allowed:
            kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
            return r.fulfill(path=str(assets / name), content_type=kind)
        print(f"Blocked request: {url[:120]}")
        return r.abort()

    fps = spec["fps"]
    silent = OUT / "silent.mp4"
    # Before Playwright starts: its event loop would clash with asyncio.run().
    clips, voice_end = make_voice(spec["voiceover"], spec["voice"])
    with sync_playwright() as p:
        # The dead proxy blocks any network traffic that request routing does not catch.
        browser = p.chromium.launch(args=["--proxy-server=http://127.0.0.1:9",
                                          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"])
        context = browser.new_context(viewport={"width": spec["width"], "height": spec["height"]},
                                      service_workers="block")
        context.route("**/*", route)
        context.route_web_socket("**/*", lambda ws: ws.close())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(ORIGIN, wait_until="load")
        page.add_style_tag(content="[data-render-hide]{display:none!important}")
        page.evaluate("() => document.fonts.ready.then(() => true)")
        info = page.evaluate("""() => ({
            duration: typeof DURATION === 'number' ? DURATION : null,
            seek: typeof seek === 'function' })""")
        if not info["seek"] or not info["duration"] or not 0 < info["duration"] <= MAX_SECONDS:
            sys.exit(f"HTML must define DURATION (0-{MAX_SECONDS}) and seek(t). Page errors: {errors[:3]}")
        duration = info["duration"]

        total = max(duration, voice_end + 0.2)  # hold the last frame while the voice finishes
        if total > MAX_SECONDS:
            sys.exit("Voice-over makes the video longer than the limit")

        ffmpeg = subprocess.Popen(
            ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(fps), "-i", "-",
             "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-pix_fmt", "yuv420p", str(silent)],
            stdin=subprocess.PIPE)
        frames = round(total * fps)
        total = frames / fps
        for n in range(frames):
            page.evaluate("t => seek(t)", min(n / fps, duration - 0.001))
            ffmpeg.stdin.write(page.screenshot(type="jpeg", quality=92))
            if n % (fps * 5) == 0:
                print(f"Frame {n}/{frames}", flush=True)
        ffmpeg.stdin.close()
        if ffmpeg.wait():
            sys.exit("FFmpeg failed while encoding frames")
        browser.close()
        if errors:
            print(f"Page errors: {errors[:5]}")

    music = None
    if spec["music"] == "default":
        default_music(total, OUT / "music.wav")
        music = (OUT / "music.wav", "wav")
    elif spec["music"] != "none":
        suffix = pathlib.Path(spec["music"].split("?")[0]).suffix.lower()
        if suffix not in AUDIO_FORMATS:
            sys.exit("Music URL must end in .mp3, .wav, .ogg or .m4a")
        path = OUT / f"music{suffix}"
        download(spec["music"], path)
        music = (path, AUDIO_FORMATS[suffix])

    mux(silent, OUT / "video.mp4", total, clips, music, spec["music_volume"])
    print(f"Done: out/video.mp4 ({total:.2f}s)")


if __name__ == "__main__":
    main()
