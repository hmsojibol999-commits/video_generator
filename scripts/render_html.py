"""Render a render_html request (env HTML_PAYLOAD) to out/video.mp4."""
import asyncio
import base64
import json
import mimetypes
import os
import pathlib
import re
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


async def tts(text, voice, rate, path):
    """Save speech to path and return word timings in seconds."""
    import edge_tts
    for attempt in range(3):
        try:
            speaker = edge_tts.Communicate(text, voice, rate=f"{rate:+d}%", boundary="WordBoundary")
            words = []
            with open(path, "wb") as out:
                async for chunk in speaker.stream():
                    if chunk["type"] == "audio":
                        out.write(chunk["data"])
                    elif chunk["type"] == "WordBoundary":
                        start = chunk["offset"] / 1e7
                        words.append({"text": chunk["text"], "start": start, "end": start + chunk["duration"] / 1e7})
            return words
        except Exception:
            if attempt == 2:
                raise
            await asyncio.sleep(3)


def make_voice(lines, voice, rate):
    """Return clips [(path, start, tempo)], timings for the page and the time the last line ends.

    A line without "start" begins "pause" seconds after the previous one. Lines never overlap.
    """
    clips, timings, end = [], [], 0.0
    for i, line in enumerate(lines):
        path = OUT / f"voice{i:03d}.mp3"
        line_rate = line.get("rate")
        words = asyncio.run(tts(line["text"], line.get("voice") or voice,
                                int(rate if line_rate is None else line_rate), path))
        length = probe(path)
        pause = line.get("pause", 0.35)
        start = line.get("start")
        start = end + pause if start is None else max(start, end)
        tempo = 1.0
        following = lines[i + 1].get("start") if i + 1 < len(lines) else None
        if following is not None and following - start - 0.1 > 0:
            tempo = min(1.35, max(1.0, length / (following - start - 0.1)))  # speed up a little to fit
        spoken = (words[-1]["end"] if words else length) / tempo  # ignore trailing silence
        end = start + spoken
        timings.append({
            "start": round(start, 3), "end": round(end, 3), "text": line["text"],
            "words": [{"text": w["text"], "start": round(start + w["start"] / tempo, 3),
                       "end": round(start + w["end"] / tempo, 3)} for w in words],
        })
        clips.append((path, start, tempo))
    return clips, timings, end


def write_wav(path, samples):
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(SR)
        out.writeframes((np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes())


def effect(name):
    """Synthesize one sound effect."""
    def sine(freq, length, decay):
        t = np.arange(int(length * SR)) / SR
        return np.sin(2 * np.pi * freq * t) * np.exp(-decay * t) * np.minimum(1, t / 0.004)

    def noise(length, low, high):
        n = int(length * SR)
        raw = np.random.default_rng(7).standard_normal(n + 400)
        out = np.zeros(n)
        value = 0.0
        smooth = np.linspace(low, high, n)
        for i in range(n):  # one-pole low-pass with a moving cutoff
            value += smooth[i] * (raw[i] - value)
            out[i] = value
        return out * np.sin(np.pi * np.arange(n) / n) ** 2

    def sweep(f0, f1, length, decay):
        t = np.arange(int(length * SR)) / SR
        phase = 2 * np.pi * np.cumsum(np.linspace(f0, f1, len(t))) / SR
        return np.sin(phase) * np.exp(-decay * t) * np.minimum(1, t / 0.005)

    def join(parts, gap):
        out = np.zeros(int(gap * SR) * (len(parts) - 1) + max(len(x) for x in parts))
        for i, part in enumerate(parts):
            at = int(gap * SR) * i
            out[at:at + len(part)] += part
        return out

    if name == "whoosh":
        return noise(0.5, 0.02, 0.45) * 1.4
    if name == "swish":
        return noise(0.25, 0.35, 0.06) * 1.4
    if name == "pop":
        return sweep(300, 900, 0.12, 25) * 0.7
    if name == "click":
        return sine(1800, 0.04, 90) * 0.5
    if name == "tick":
        return sine(1200, 0.07, 60) * 0.6
    if name == "ding":
        return (sine(1318, 1.1, 4) + 0.5 * sine(2637, 1.1, 6)) * 0.45
    if name == "correct":
        return join([sine(f, 0.6, 6) * 0.45 for f in (659, 831, 988)], 0.09)
    if name == "wrong":
        return join([sine(f, 0.3, 7) * 0.7 for f in (233, 175)], 0.16)
    if name == "riser":
        return sweep(200, 1400, 1.0, 0.3) * np.linspace(0, 0.35, SR)
    return None


def sfx_track(cues, seconds, path):
    mix = np.zeros(int(seconds * SR) + 1)
    cache, used = {}, 0
    for cue in cues[:300]:
        try:
            at, name, volume = float(cue["at"]), str(cue["name"]), float(cue.get("volume", 0.8))
        except (KeyError, TypeError, ValueError):
            continue
        if not 0 <= at < seconds:
            continue
        sound = cache.setdefault(name, effect(name))
        if sound is None:
            continue
        i = int(at * SR)
        seg = sound[: len(mix) - i]
        mix[i:i + len(seg)] += seg * min(1.0, max(0.0, volume))
        used += 1
    if used:
        write_wav(path, mix)
    return used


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
    write_wav(path, mix[: int(seconds * SR)])


def mux(silent, final, total, clips, music, music_volume, effects):
    if not clips and not music and not effects:
        silent.replace(final)
        return
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(silent)]
    graph, mix, index = [], [], 1
    voices = []
    for n, (path, start, tempo) in enumerate(clips):
        cmd += ["-i", str(path)]
        graph.append(f"[{index}:a]atempo={tempo:.3f},adelay={int(start * 1000)}:all=1,aresample={SR}[v{n}]")
        voices.append(f"[v{n}]")
        index += 1
    if voices:
        graph.append(f"{''.join(voices)}amix=inputs={len(voices)}:duration=longest:normalize=0,apad,"
                     f"atrim=0:{total:.3f}[vo]")
    if music:
        path, fmt = music
        cmd += ["-protocol_whitelist", "file", "-stream_loop", "-1", "-f", fmt, "-i", str(path)]
        graph.append(f"[{index}:a]aresample={SR},atrim=0:{total:.3f},volume={music_volume},"
                     f"afade=t=out:st={max(0, total - 1):.3f}:d=1[m]")
        index += 1
        if voices:  # lower the music while someone is speaking
            graph.append("[vo]asplit[vo][key]")
            graph.append("[m][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[m]")
        mix.append("[m]")
    if voices:
        mix.append("[vo]")
    if effects:
        cmd += ["-i", str(effects)]
        mix.append(f"[{index}:a]")
    graph.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=longest:normalize=0,"
                 f"loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,apad[a]")
    cmd += ["-filter_complex", ";".join(graph), "-map", "0:v", "-map", "[a]", "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.3f}", str(final)]
    subprocess.run(cmd, check=True)


def inject(html, timings):
    """Put VOICE, SFX, the toolbox and GSAP in front of the page's own scripts."""
    data = json.dumps(timings, ensure_ascii=False).replace("<", "\\u003c")
    tags = (f'<meta charset="utf-8"><script>window.VOICE={data};window.SFX=[];</script>'
            f'<script src="{ORIGIN}lib/toolbox.js"></script>')
    if os.environ.get("GSAP_JS"):
        tags += f'<script src="{ORIGIN}lib/gsap.js"></script>'
    for pattern in (r"<head[^>]*>", r"<html[^>]*>", r"<!doctype[^>]*>"):
        found = re.search(pattern, html, re.IGNORECASE)
        if found:
            return html[:found.end()] + tags + html[found.end():]
    return tags + html


def preview_times(spec, timings, duration, total):
    times = spec.get("preview_times") or []
    if not times:
        times = [v["start"] + min(0.9, (v["end"] - v["start"]) * 0.85) for v in timings]
        if len(times) < 6:
            times += [duration * (i + 0.5) / 6 for i in range(6 - len(times))]
        times.sort()
        if len(times) > 9:
            times = [times[round(i * (len(times) - 1) / 8)] for i in range(9)]
    return [min(max(0, t), total - 0.001) for t in times[:9]]


def contact_sheet(count, width, height):
    portrait = height > width
    cols = min(count, 5 if portrait else 3)
    rows = (count + cols - 1) // cols
    thumb = 260 if portrait else 420
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "1", "-i", str(OUT / "p%02d.jpg"),
                    "-vf", f"scale={thumb}:-2,tile={cols}x{rows}:padding=6:color=white",
                    "-frames:v", "1", "-q:v", "5", str(OUT / "preview.jpg")], check=True)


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
    libs = {"lib/toolbox.js": pathlib.Path(__file__).with_name("toolbox.js")}
    if os.environ.get("GSAP_JS"):
        libs["lib/gsap.js"] = pathlib.Path(os.environ["GSAP_JS"])

    # Voice first: the page lays out its animation from these timings.
    # It must also run before Playwright, whose event loop would clash with asyncio.run().
    clips, timings, voice_end = make_voice(spec["voiceover"], spec["voice"], spec.get("rate", 0))
    html = inject(spec["html"], timings)
    blocked = []

    def route(r):
        url = r.request.url.split("?")[0].split("#")[0]
        if url == ORIGIN:
            return r.fulfill(body=html, content_type="text/html; charset=utf-8")
        path = url[len(ORIGIN):] if url.startswith(ORIGIN) else ""
        if path in libs:
            return r.fulfill(path=str(libs[path]), content_type="text/javascript; charset=utf-8")
        if path.startswith("assets/") and path[7:] in allowed:
            kind = mimetypes.guess_type(path)[0] or "application/octet-stream"
            return r.fulfill(path=str(assets / path[7:]), content_type=kind)
        blocked.append(url[:120])
        return r.abort()

    fps = spec["fps"]
    preview = bool(spec.get("preview"))
    silent = OUT / "silent.mp4"
    errors = []
    with sync_playwright() as p:
        # The dead proxy blocks any network traffic that request routing does not catch.
        browser = p.chromium.launch(args=["--proxy-server=http://127.0.0.1:9",
                                          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"])
        context = browser.new_context(viewport={"width": spec["width"], "height": spec["height"]},
                                      service_workers="block")
        context.route("**/*", route)
        context.route_web_socket("**/*", lambda ws: ws.close())
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)[:200]))
        page.goto(ORIGIN, wait_until="load")
        page.add_style_tag(content="[data-render-hide]{display:none!important}")
        page.evaluate("() => document.fonts.ready.then(() => true)")
        info = page.evaluate("""() => ({
            duration: typeof DURATION === 'number' ? DURATION : null,
            seek: typeof seek === 'function' })""")
        if not info["seek"] or not info["duration"] or not 0 < info["duration"] <= MAX_SECONDS:
            sys.exit(f"HTML must define DURATION (0-{MAX_SECONDS}) and seek(t). Page errors: {errors[:3]}")
        duration = info["duration"]
        cues = spec.get("sfx", []) + page.evaluate("() => Array.isArray(window.SFX) ? window.SFX : []")

        total = max(duration, voice_end + 0.3)  # hold the last frame while the voice finishes
        if total > MAX_SECONDS:
            sys.exit("Voice-over makes the video longer than the limit")

        def frame(at):
            page.evaluate("t => seek(t)", min(at, duration - 0.001))
            return page.screenshot(type="jpeg", quality=92)

        if preview:
            times = preview_times(spec, timings, duration, total)
            for n, at in enumerate(times):
                try:
                    shot = frame(at)
                except Exception as error:  # report it, still show the frame
                    errors.append(f"seek({at:.2f}): {str(error)[:200]}")
                    shot = page.screenshot(type="jpeg", quality=92)
                (OUT / f"p{n:02d}.jpg").write_bytes(shot)
            browser.close()
            contact_sheet(len(times), spec["width"], spec["height"])
        else:
            ffmpeg = subprocess.Popen(
                ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", str(fps), "-i", "-",
                 "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-pix_fmt", "yuv420p", str(silent)],
                stdin=subprocess.PIPE)
            frames = round(total * fps)
            total = frames / fps
            for n in range(frames):
                ffmpeg.stdin.write(frame(n / fps))
                if n % (fps * 5) == 0:
                    print(f"Frame {n}/{frames}", flush=True)
            ffmpeg.stdin.close()
            if ffmpeg.wait():
                sys.exit("FFmpeg failed while encoding frames")
            browser.close()

    report = [f"duration={total:.2f}s"]
    report += [f"voice[{i}] {v['start']:.2f}-{v['end']:.2f}s words={len(v['words'])}" for i, v in enumerate(timings)]
    if preview:
        report.append("frames at: " + ", ".join(f"{t:.2f}" for t in times))
    report += [f"page error: {e}" for e in errors[:5]] + [f"blocked: {u}" for u in blocked[:5]]
    (OUT / "report.txt").write_text("\n".join(report)[:3000], encoding="utf-8")
    print("\n".join(report))
    if preview:
        return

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

    effects = OUT / "sfx.wav" if sfx_track(cues, total, OUT / "sfx.wav") else None
    mux(silent, OUT / "video.mp4", total, clips, music, spec["music_volume"], effects)
    print(f"Done: out/video.mp4 ({total:.2f}s)")


if __name__ == "__main__":
    main()
