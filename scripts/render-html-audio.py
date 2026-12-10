#!/usr/bin/env python3
"""Generate optional Edge TTS voiceover and mix it with the rendered HTML video."""
import asyncio
import json
import subprocess
import sys
from pathlib import Path

import edge_tts


def run(command):
    subprocess.run(command, check=True)


def media_duration(path: Path) -> float:
    result = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)
    ], text=True)
    return float(result.strip())


async def make_voiceover(lines, voice: str, output_dir: Path):
    voice_dir = output_dir / "voice"
    voice_dir.mkdir(parents=True, exist_ok=True)
    generated = []
    for index, line in enumerate(sorted(lines, key=lambda item: item["start"])):
        destination = voice_dir / f"line-{index:03d}.mp3"
        print(f"TTS {index + 1}/{len(lines)} using {voice}: {line['text'][:60]}")
        last_error = None
        for attempt in range(3):
            try:
                await edge_tts.Communicate(line["text"], voice).save(str(destination))
                last_error = None
                break
            except Exception as error:  # network service can temporarily fail
                last_error = error
                if attempt < 2:
                    await asyncio.sleep(2 * (attempt + 1))
        if last_error:
            raise RuntimeError(f"Edge TTS failed for voiceover line {index + 1}: {last_error}")
        generated.append({"path": destination, "start": float(line["start"])})
    return generated


async def main():
    if len(sys.argv) != 7:
        raise SystemExit("Usage: render-html-audio.py JOB_DIR CONFIG_JSON SILENT_MP4 FINAL_MP4 MUSIC_PATH DURATION")

    job_dir = Path(sys.argv[1]).resolve()
    config_path = Path(sys.argv[2]).resolve()
    silent_video = Path(sys.argv[3]).resolve()
    final_video = Path(sys.argv[4]).resolve()
    music_path = Path(sys.argv[5]).resolve() if sys.argv[5] else None
    duration = float(sys.argv[6])

    config = json.loads(config_path.read_text(encoding="utf-8"))
    voiceover = config.get("voiceover") or []
    sound_effects = config.get("sound_effects") or []
    voice = config.get("voice") or "en-US-AriaNeural"
    output_dir = final_video.parent
    output_dir.mkdir(parents=True, exist_ok=True)

    lines = await make_voiceover(voiceover, voice, output_dir) if voiceover else []
    audio_sources = []
    for item in lines:
        audio_sources.append({"path": item["path"], "start": item["start"], "volume": 1.0, "label": "voice"})

    assets_dir = (job_dir / "assets").resolve()
    for effect in sound_effects:
        asset_name = effect.get("asset", "")
        if not isinstance(asset_name, str) or Path(asset_name).name != asset_name or ".." in asset_name:
            raise RuntimeError("Sound effect has an unsafe asset filename.")
        asset_path = (assets_dir / asset_name).resolve()
        if not asset_path.is_relative_to(assets_dir) or not asset_path.is_file():
            raise RuntimeError(f"Sound effect asset is missing: {asset_name}")
        if asset_path.suffix.lower() not in {".mp3", ".wav", ".ogg", ".m4a"}:
            raise RuntimeError(f"Unsupported sound effect format: {asset_path.suffix}")
        audio_sources.append({
            "path": asset_path,
            "start": float(effect.get("start", 0)),
            "volume": float(effect.get("volume", 0.8)),
            "label": "sfx",
        })

    if not audio_sources and not music_path:
        final_video.write_bytes(silent_video.read_bytes())
        print("No voiceover, sound effects or music requested; keeping the rendered video silent.")
        return

    inputs = ["-y", "-i", str(silent_video)]
    filters = []
    source_labels = []
    for index, item in enumerate(audio_sources):
        input_index = index + 1
        inputs.extend(["-i", str(item["path"])])
        delay = round(item["start"] * 1000)
        volume = max(0.0, min(2.0, item["volume"]))
        label = f"source{index}"
        filters.append(f"[{input_index}:a]adelay={delay}|{delay},volume={volume:.3f}[{label}]")
        source_labels.append(f"[{label}]")

    next_index = len(audio_sources) + 1
    music_label = None
    if music_path and music_path.exists():
        inputs.extend(["-stream_loop", "-1", "-i", str(music_path)])
        music_label = "music"
        fade_start = max(0.0, duration - 2.0)
        filters.append(
            f"[{next_index}:a]volume=0.18,atrim=0:{duration:.3f},"
            f"afade=t=out:st={fade_start:.3f}:d=2.0[{music_label}]"
        )

    has_sources = bool(source_labels)
    if has_sources:
        joined = "".join(source_labels)
        filters.append(f"{joined}amix=inputs={len(source_labels)}:duration=longest:normalize=0[source_mix]")
    if has_sources and music_label:
        filters.append("[source_mix][music]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0[aout]")
    elif has_sources:
        filters.append("[source_mix]anull[aout]")
    elif music_label:
        filters.append("[music]anull[aout]")

    command = ["ffmpeg", *inputs, "-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[aout]",
               "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", f"{duration:.3f}", "-movflags", "+faststart",
               str(final_video)]
    run(command)
    print(f"Final video with audio: {final_video} ({media_duration(final_video):.2f}s)")

if __name__ == "__main__":
    asyncio.run(main())
