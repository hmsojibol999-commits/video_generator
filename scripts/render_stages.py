"""Stages of the sharded render: python scripts/render_stages.py plan | voice K | timeline | frames K N | final

The sharded workflow (.github/workflows/render-html-sharded.yml) spreads the slow work over many runners:
Chatterbox voice lines and 10 s video chunks. Every stage reads the same HTML_PAYLOAD as render_html.py and
uses its functions, so models, settings, frames and encoder are the same as in a single-runner render.
"""
import asyncio
import json
import math
import mimetypes
import os
import pathlib
import shutil
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import render_html as rh  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = rh.OUT
SENTENCES_PER_SHARD = 6  # about 3-4 minutes of Chatterbox on one runner
MAX_VOICE_SHARDS = 8
MAX_FRAME_SHARDS = 8


def set_output(name, value):
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(f"{name}={value}\n")
    print(f"{name}={value}", flush=True)


def is_chatterbox(spec, line):
    return spec.get("engine", "chatterbox") == "chatterbox" and (line.get("voice") or spec["voice"]).startswith("en-")


def load():
    spec = rh.load_spec()
    OUT.mkdir(exist_ok=True)
    return spec


def make_route(html, libs, assets, allowed):
    def route(r):
        url = r.request.url.split("?")[0].split("#")[0]
        if url == rh.ORIGIN:
            return r.fulfill(body=html, content_type="text/html; charset=utf-8")
        rel = url[len(rh.ORIGIN):] if url.startswith(rh.ORIGIN) else ""
        if rel in libs:
            return r.fulfill(path=libs[rel], content_type="text/javascript; charset=utf-8")
        if rel.startswith("assets/") and rel[7:] in allowed:
            kind = mimetypes.guess_type(rel)[0] or "application/octet-stream"
            return r.fulfill(path=str(assets / rel[7:]), content_type=kind)
        return r.abort()
    return route


def page_libs():
    libs = {"lib/toolbox.js": str(pathlib.Path(rh.__file__).with_name("toolbox.js"))}
    if os.environ.get("GSAP_JS"):
        libs["lib/gsap.js"] = os.environ["GSAP_JS"]
    return libs


def stage_plan():
    spec = load()
    if spec.get("preview"):
        sys.exit("Preview runs use render-html.yml, not the sharded workflow")
    import voice_chatterbox as cb
    lines = spec["voiceover"]
    weights = [len(cb.split_sentences(l["text"])) if is_chatterbox(spec, l) else 0.3 for l in lines]
    count = max(1, min(MAX_VOICE_SHARDS, math.ceil(sum(weights) / SENTENCES_PER_SHARD)))
    shards, load_by_shard = [[] for _ in range(count)], [0.0] * count
    for i in sorted(range(len(lines)), key=lambda n: -weights[n]):  # longest first onto the lightest shard
        k = load_by_shard.index(min(load_by_shard))
        shards[k].append(i)
        load_by_shard[k] += weights[i]
    (OUT / "plan.json").write_text(json.dumps({"shards": shards}), encoding="utf-8")
    set_output("voice_shards", json.dumps(list(range(count))))
    set_output("chatterbox", "true" if any(is_chatterbox(spec, l) for l in lines) else "false")


def stage_voice(k):
    spec = load()
    lines = spec["voiceover"]
    rate = spec.get("rate", 0)
    mine = json.loads((OUT / "plan.json").read_text(encoding="utf-8"))["shards"][k]
    folder = OUT / "shard"
    (folder / "voice").mkdir(parents=True, exist_ok=True)
    began, meta, notes = time.time(), {}, []
    cb_lines = [i for i in mine if is_chatterbox(spec, lines[i])]
    if cb_lines:
        import voice_chatterbox as cb
        cache = cb._cache_dir()
        before = {p.name for p in cache.iterdir()}
        jobs = []
        for i in cb_lines:
            line = lines[i]
            role = line.get("style") or cb.pick_role(line["text"], i, len(lines))
            line_rate = line.get("rate")
            jobs.append((line["text"], role, int(rate if line_rate is None else line_rate),
                         folder / "voice" / f"voice{i:03d}.wav"))
        words, notes = cb.synthesize(jobs, log=lambda m: print(m, flush=True))
        for i, job, w in zip(cb_lines, jobs, words):
            meta[str(i)] = {"kind": "cb", "path": f"voice/voice{i:03d}.wav", "words": w}
        fresh = folder / "vcache_new"  # lines made in this run, merged into the shared cache by the timeline job
        fresh.mkdir(exist_ok=True)
        for p in cache.iterdir():
            if p.name not in before:
                shutil.copy(p, fresh / p.name)
    for i in mine:
        if str(i) in meta:
            continue
        line = lines[i]
        line_rate = line.get("rate")
        path = folder / "voice" / f"voice{i:03d}.mp3"
        w = asyncio.run(rh.tts(line["text"], line.get("voice") or spec["voice"],
                               int(rate if line_rate is None else line_rate), path))
        meta[str(i)] = {"kind": "edge", "path": f"voice/voice{i:03d}.mp3", "words": w}
    (folder / "shard.json").write_text(json.dumps({"lines": meta, "notes": notes, "seconds": round(time.time() - began)}),
                                      encoding="utf-8")
    print(f"Voice shard {k}: {len(mine)} lines in {time.time() - began:.0f}s", flush=True)


def stage_timeline():
    spec = load()
    lines = spec["voiceover"]
    assets = OUT / "assets"
    assets.mkdir(exist_ok=True)
    for asset in spec["assets"]:
        name = asset["name"]
        if pathlib.Path(name).name != name or name.startswith("."):
            sys.exit("Invalid asset name")
        rh.download(asset["url"], assets / name)
        if asset.get("cutout"):
            rh.cut_out(assets / name)
    allowed = {asset["name"] for asset in spec["assets"]}

    cache = pathlib.Path(os.environ.get("VOICE_CACHE") or pathlib.Path.home() / ".cache" / "docuvideo" / "voice")
    cache.mkdir(parents=True, exist_ok=True)
    prepared, notes, seconds = {}, [], []
    parts_root = OUT / "parts"
    part_dirs = sorted(parts_root.glob("voice-*"))
    if not part_dirs and (parts_root / "shard.json").exists():  # a single artifact may be unpacked straight into parts/
        part_dirs = [parts_root]
    for part in part_dirs:
        info = json.loads((part / "shard.json").read_text(encoding="utf-8"))
        for i, m in info["lines"].items():
            prepared[int(i)] = (str(part / m["path"]), m["words"], m["kind"])
        notes += info["notes"]
        seconds.append(info["seconds"])
        fresh = part / "vcache_new"
        if fresh.is_dir():
            for f in fresh.iterdir():
                shutil.copy(f, cache / f.name)
    missing = [i for i in range(len(lines)) if i not in prepared]
    if missing:
        sys.exit(f"Voice lines missing from the shards: {missing}")
    clips, timings, voice_end = rh.make_voice(lines, spec["voice"], spec.get("rate", 0),
                                              spec.get("engine", "chatterbox"), prepared=prepared)
    html = rh.inject(spec["html"], timings)

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--proxy-server=http://127.0.0.1:9",
                                          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"])
        context = browser.new_context(viewport={"width": spec["width"], "height": spec["height"]},
                                      device_scale_factor=1, service_workers="block")
        context.route("**/*", make_route(html, page_libs(), assets, allowed))
        context.route_web_socket("**/*", lambda ws: ws.close())
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)[:200]))
        page.goto(rh.ORIGIN, wait_until="load")
        page.evaluate("() => document.fonts.ready.then(() => true)")
        info = page.evaluate("""() => ({
            duration: typeof DURATION === 'number' ? DURATION : null,
            seek: typeof seek === 'function' })""")
        if not info["seek"] or not info["duration"] or not 0 < info["duration"] <= rh.MAX_SECONDS:
            sys.exit(f"HTML must define DURATION (0-{rh.MAX_SECONDS}) and seek(t). Page errors: {errors[:3]}")
        duration = info["duration"]
        cues = spec.get("sfx", []) + page.evaluate("() => Array.isArray(window.SFX) ? window.SFX : []")
        browser.close()

    draft = bool(spec.get("draft"))
    fps = min(spec["fps"], 30) if draft else spec["fps"]
    total = max(duration, voice_end + 0.3)
    if total > rh.MAX_SECONDS:
        sys.exit("Voice-over makes the video longer than the limit")
    frames = round(total * fps)
    total = frames / fps
    chunks = math.ceil(frames / (fps * 10))
    shards = max(1, min(MAX_FRAME_SHARDS, chunks))

    report = [f"duration={total:.2f}s"]
    report += [f"voice[{i}] {v['start']:.2f}-{v['end']:.2f}s words={len(v['words'])}" for i, v in enumerate(timings)]
    if seconds:
        report.append(f"voice engine: sharded over {len(seconds)} runners, slowest {max(seconds)}s")
    report += notes[:8]
    report += [f"page error: {e}" for e in errors[:5]]
    (OUT / "page.html").write_text(html, encoding="utf-8")
    (OUT / "timeline.json").write_text(json.dumps({
        "clips": [[str(c[0]), c[1], c[2]] for c in clips], "timings": timings, "voice_end": voice_end,
        "duration": duration, "total": total, "frames": frames, "fps": fps, "draft": draft,
        "cues": cues, "chunks": chunks, "report": report}), encoding="utf-8")
    print("\n".join(report), flush=True)
    set_output("frame_shards", json.dumps(list(range(shards))))


def read_timeline():
    timeline = json.loads((OUT / "timeline.json").read_text(encoding="utf-8"))
    html = (OUT / "page.html").read_text(encoding="utf-8")
    return timeline, html


def stage_frames(k, count):
    spec = load()
    tl, html = read_timeline()
    allowed = {asset["name"] for asset in spec["assets"]}
    rh.render_frames(html, page_libs(), OUT / "assets", allowed, spec, tl["frames"], tl["fps"], tl["duration"],
                     OUT / "silent.mp4", tl["draft"], part=(k, count))


def sync_report(cues):
    """Which sound starts when, and how long after its start the loudest part lands (lag vs the motion start)."""
    import numpy as np
    lags, lines = {}, []
    for cue in sorted(cues, key=lambda c: float(c.get("at", 0)))[:300]:
        name = str(cue.get("name"))
        if name not in lags:
            sound = rh.effect(name)
            if sound is None:
                lags[name] = None
                continue
            win = max(1, int(0.02 * rh.SR))
            env = np.convolve(np.abs(sound), np.ones(win) / win, mode="same")
            lags[name] = float(np.argmax(env)) / rh.SR
        if lags[name] is not None and len(lines) < 40:
            at = float(cue["at"])
            lines.append(f"sfx {name:<9} start {at:6.2f}s  loudest {at + lags[name]:6.2f}s  lag {lags[name]:.2f}s")
    if not lines:
        return ""
    worst = max(l for l in lags.values() if l is not None)
    return "\n--- sound sync ---\n" + "\n".join(lines) + f"\nworst lag {worst:.2f}s (under 0.15s is in step)"


def stage_final():
    spec = load()
    tl, html = read_timeline()
    got = len(list((OUT / "chunks").glob("*_[0-9][0-9][0-9][0-9].mp4")))
    if got < tl["chunks"]:
        sys.exit(f"Only {got} of {tl['chunks']} video chunks arrived")
    allowed = {asset["name"] for asset in spec["assets"]}
    silent = OUT / "silent.mp4"
    # Every chunk exists, so this only joins them (no re-encode).
    rh.render_frames(html, page_libs(), OUT / "assets", allowed, spec, tl["frames"], tl["fps"], tl["duration"],
                     silent, tl["draft"])
    total = tl["total"]
    music = None
    if spec["music"] == "default":
        rh.default_music(total, OUT / "music.wav")
        music = (OUT / "music.wav", "wav")
    elif spec["music"] != "none":
        suffix = pathlib.Path(spec["music"].split("?")[0]).suffix.lower()
        if suffix not in rh.AUDIO_FORMATS:
            sys.exit("Music URL must end in .mp3, .wav, .ogg or .m4a")
        path = OUT / f"music{suffix}"
        rh.download(spec["music"], path)
        music = (path, rh.AUDIO_FORMATS[suffix])
    effects = OUT / "sfx.wav" if rh.sfx_track(tl["cues"], total, OUT / "sfx.wav") else None
    clips = [(pathlib.Path(p), s, t) for p, s, t in tl["clips"]]
    rh.mux(silent, OUT / "video.mp4", total, clips, music, spec["music_volume"], effects)
    print(f"Done: out/video.mp4 ({total:.2f}s)", flush=True)
    report = "\n".join(tl["report"])[:3000]
    report += sync_report(tl["cues"])
    summary = rh.audio_report(OUT / "video.mp4")
    (OUT / "report.txt").write_text(report + ("\n" + summary if summary else ""), encoding="utf-8")
    if summary:
        print(summary)


if __name__ == "__main__":
    stage = sys.argv[1] if len(sys.argv) > 1 else ""
    if stage == "plan":
        stage_plan()
    elif stage == "voice":
        stage_voice(int(sys.argv[2]))
    elif stage == "timeline":
        stage_timeline()
    elif stage == "frames":
        stage_frames(int(sys.argv[2]), int(sys.argv[3]))
    elif stage == "final":
        stage_final()
    else:
        sys.exit("usage: render_stages.py plan | voice K | timeline | frames K N | final")
