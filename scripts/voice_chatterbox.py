"""English narration with Chatterbox Multilingual (MIT, runs on CPU).

Each line is split into sentences, spoken with an emotion preset picked from the line's role,
checked with faster-whisper (bad takes are redone) and returned with word timings.
Heavy libraries are imported lazily so the pure helpers work without them.
"""
import difflib
import hashlib
import json
import os
import pathlib
import re
import shutil
import time
import subprocess
import wave

import numpy as np

WHISPER_MODEL = "small.en"
TAKES = 3  # a retake is only for a real problem (missing, wrong or middle-extra word); edge extras are cut instead
GOOD_SCORE = 0.98  # about 2 letters of difference at most: a missing or extra word fails
NUMS = {str(i): w for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())}
SENTENCE_GAP = 0.7
PACE = 0.84  # slows the model's natural ~165 wpm to about 135 wpm

# role: (exaggeration, cfg_weight)
PRESETS = {
    "hook": (0.85, 0.30),
    "teach": (0.75, 0.35),
    "example": (0.70, 0.40),
    "calm": (0.55, 0.50),
    "cta": (0.80, 0.35),
}


def pick_role(text, index, count):
    """Guess how a line should be spoken. The user never has to set this."""
    low = text.strip().lower()
    if index == 0:
        return "hook"
    if index == count - 1:
        return "cta"
    if re.match(r"(remember|recap|quick recap|let'?s recap|to sum|tip\b|note\b|be careful|careful|don'?t|do not)", low):
        return "calm"
    if re.search(r"\b(instead of|means|we say|you can say|the word|pronounce)\b", low):
        return "teach"
    return "example"


def split_sentences(text, short=12, limit=240):
    """Sentences of a comfortable size: the model is unstable on very short or very long input."""
    parts = []
    for sentence in re.split(r"(?<=[.!?…])\s+", " ".join(text.split())):
        while len(sentence) > limit:
            cut = sentence.rfind(", ", 0, limit)
            cut = cut + 1 if cut > 0 else sentence.rfind(" ", 0, limit)
            if cut <= 0:
                cut = limit
            parts.append(sentence[:cut].strip())
            sentence = sentence[cut:].strip()
        if sentence:
            parts.append(sentence)
    merged = []
    for part in parts:
        if merged and len(merged[-1]) < short and len(merged[-1]) + len(part) < limit:
            merged[-1] += " " + part
        else:
            merged.append(part)
    return merged


def norm(word):
    return re.sub(r"[^a-z0-9]", "", word.lower())


def script_words(text):
    words = (w.strip(".,!?;:\"'()[]…“”‘’—-") for w in text.split())
    return [w for w in words if norm(w)]


def score(text, heard):
    a = "".join(norm(w) for w in script_words(text))
    b = "".join(norm(w["text"]) for w in heard)
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def matched_heard(text, heard):
    """Indexes of heard words that match script letters. Words before the first or after the last are extras."""
    want = "".join(norm(w) for w in script_words(text))
    got, owner = "", []
    for k, h in enumerate(heard):
        letters = norm(h["text"])
        got += letters
        owner += [k] * len(letters)
    keep = set()
    for a, b, size in difflib.SequenceMatcher(None, want, got, autojunk=False).get_matching_blocks():
        keep.update(owner[b:b + size])
    return sorted(keep)


def trimmed_score(text, heard):
    """Score after cutting spoken extras at the start and end (they are removed later anyway). A missing,
    wrong or middle-extra word still lowers it, so only real problems cause a retake."""
    keep = matched_heard(text, heard)
    if not keep:
        return score(text, heard)
    return score(text, heard[keep[0]: keep[-1] + 1])


def align(text, heard, duration):
    """Give every script word a start and end, using the words the recognizer heard."""
    words = script_words(text)
    # Compare letter by letter, so "ten-hour" still matches "ten" + "hour".
    want = [(c, i) for i, w in enumerate(words) for c in norm(w)]
    got = []
    for h in heard:
        letters = norm(h["text"])
        step = (h["end"] - h["start"]) / max(1, len(letters))
        got += [(c, h["start"] + k * step, h["start"] + (k + 1) * step) for k, c in enumerate(letters)]
    spans = [None] * len(words)
    matcher = difflib.SequenceMatcher(None, [c for c, _ in want], [g[0] for g in got], autojunk=False)
    for a, b, size in matcher.get_matching_blocks():
        for k in range(size):
            i = want[a + k][1]
            start, end = got[b + k][1], got[b + k][2]
            spans[i] = (start, end) if spans[i] is None else (min(spans[i][0], start), max(spans[i][1], end))
    i = 0
    while i < len(words):  # fill words the recognizer missed from the gap around them
        if spans[i] is not None:
            i += 1
            continue
        j = i
        while j < len(words) and spans[j] is None:
            j += 1
        left = spans[i - 1][1] if i else 0.0
        right = spans[j][0] if j < len(words) else duration
        sizes = [len(norm(w)) for w in words[i:j]]
        at = left
        for k, size in enumerate(sizes):
            length = max(0.0, right - left) * size / sum(sizes)
            spans[i + k] = (at, at + length)
            at += length
        i = j
    out, last = [], 0.0
    for word, (start, end) in zip(words, spans):
        start = min(max(start, last), duration)
        end = min(max(end, start), duration)
        out.append({"text": word, "start": round(start, 3), "end": round(end, 3)})
        last = start
    return out


def trim(samples, rate, pad=0.05):
    if not len(samples):
        return samples
    loud = np.where(np.abs(samples) > np.max(np.abs(samples)) * 0.006)[0]
    if not len(loud):
        return samples
    margin = int(pad * rate)
    return samples[max(0, loud[0] - margin): loud[-1] + margin]


def save_wav(path, samples, rate):
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes((np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes())


def _synthesize_uncached(jobs, log=print):
    """jobs: [(text, role, rate_percent, wav_path)]. Writes each wav and returns (words per job, notes)."""
    import torch
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    from faster_whisper import WhisperModel

    model = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    ear = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")

    def listen(path):
        # Hand over samples: faster-whisper's own file reader breaks with newer PyAV releases.
        pcm = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "1",
                              "-ar", "16000", "-"], check=True, capture_output=True).stdout
        segments, _ = ear.transcribe(np.frombuffer(pcm, np.float32), language="en", word_timestamps=True, beam_size=5,
                                     condition_on_previous_text=False)
        return [{"text": NUMS.get(w.word.strip(), w.word.strip()), "start": float(w.start), "end": float(w.end)}
                for s in segments for w in (s.words or [])]

    results, notes = [], []
    spent = {"gen": 0.0, "listen": 0.0, "takes": 0, "sentences": 0}
    for n, (text, role, rate, path) in enumerate(jobs):
        exaggeration, cfg = PRESETS[role]
        pieces, words, offset = [], [], 0.0
        for m, sentence in enumerate(split_sentences(text)):
            best = None
            spent["sentences"] += 1
            for take in range(TAKES):
                torch.manual_seed(1234 + n * 101 + m * 11 + take)
                began = time.time()
                wav = model.generate(sentence, language_id="en", exaggeration=exaggeration, cfg_weight=cfg)
                spent["gen"] += time.time() - began
                spent["takes"] += 1
                samples = trim(wav.squeeze().detach().cpu().numpy().astype(np.float32), model.sr)
                raw = f"{path}.take.wav"
                save_wav(raw, samples, model.sr)
                tempo = min(1.5, max(0.5, PACE * (1 + rate / 100)))
                if abs(tempo - 1) > 0.01:
                    paced = f"{path}.paced.wav"
                    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw,
                                    "-af", f"atempo={tempo:.3f}", paced], check=True)
                    with wave.open(paced, "rb") as handle:
                        samples = np.frombuffer(handle.readframes(handle.getnframes()), np.int16) / 32767.0
                    raw = paced
                began = time.time()
                heard = listen(raw)
                spent["listen"] += time.time() - began
                value = trimmed_score(sentence, heard)
                if best is None or value > best[0]:
                    best = (value, samples, heard)
                if value >= GOOD_SCORE:
                    break
            value, samples, heard = best
            length = len(samples) / model.sr
            keep = matched_heard(sentence, heard)
            if keep and (keep[0] > 0 or keep[-1] < len(heard) - 1):  # cut spoken extras at the start or end
                core = heard[keep[0]: keep[-1] + 1]
                t0 = max(0.0, core[0]["start"] - 0.12)
                t1 = min(length, core[-1]["end"] + 0.25)
                samples = samples[int(t0 * model.sr): int(t1 * model.sr)]
                heard = [{**h, "start": h["start"] - t0, "end": h["end"] - t0} for h in core]
                length = len(samples) / model.sr
            if heard and length - heard[-1]["end"] > 0.8:  # cut noises after the last spoken word
                samples = samples[: int((heard[-1]["end"] + 0.25) * model.sr)]
                length = len(samples) / model.sr
            if value < GOOD_SCORE:
                notes.append(f"check line {n}: heard only {value:.0%} of '{sentence[:60]}'")
            for word in align(sentence, heard, length):
                words.append({"text": word["text"], "start": word["start"] + offset, "end": word["end"] + offset})
            fade = min(int(0.012 * model.sr), len(samples) // 2)
            samples = np.array(samples, dtype=np.float32)
            if fade:
                ramp = np.linspace(0, 1, fade, dtype=np.float32)
                samples[:fade] *= ramp
                samples[-fade:] *= ramp[::-1]
            gap = np.zeros(int(SENTENCE_GAP * model.sr), dtype=np.float32)
            pieces += [samples, gap]
            offset += length + SENTENCE_GAP
        save_wav(path, np.concatenate(pieces[:-1]), model.sr)
        results.append(words)
        log(f"Voice line {n + 1}/{len(jobs)} ({role}) done")
    notes.insert(0, f"voice time: generate {spent['gen']:.0f}s, listen {spent['listen']:.0f}s, "
                    f"{spent['takes']} takes for {spent['sentences']} sentences")
    return results, notes


CACHE_VERSION = "v2"


def _cache_dir():
    folder = pathlib.Path(os.environ.get("VOICE_CACHE") or pathlib.Path.home() / ".cache" / "docuvideo" / "voice")
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _cache_key(text, role, rate):
    blob = json.dumps([CACHE_VERSION, WHISPER_MODEL, TAKES, GOOD_SCORE, PACE, SENTENCE_GAP, PRESETS[role], role, rate, text],
                      sort_keys=True)
    return hashlib.sha256(blob.encode()).hexdigest()[:32]


def synthesize(jobs, log=print):
    """Same contract as before, but a line already spoken with the same text, role, rate and settings
    is copied from the cache. The models load only when at least one line is missing."""
    cache = _cache_dir()
    results, notes, missing = [None] * len(jobs), [], []
    for i, (text, role, rate, path) in enumerate(jobs):
        key = _cache_key(text, role, rate)
        wav, meta = cache / f"{key}.wav", cache / f"{key}.json"
        if wav.exists() and meta.exists():
            try:
                results[i] = json.loads(meta.read_text(encoding="utf-8"))["words"]
                shutil.copyfile(wav, path)
                log(f"Voice line {i + 1}/{len(jobs)} from cache")
                continue
            except Exception:
                results[i] = None
        missing.append(i)
    if missing:
        got, more = _synthesize_uncached([jobs[i] for i in missing], log)
        notes += more
        weak = {int(m.group(1)) for m in (re.match(r"check line (\d+)", x) for x in more) if m}
        for j, (i, words) in enumerate(zip(missing, got)):
            results[i] = words
            if j in weak:  # a line that failed the check is retried next time, not cached
                continue
            text, role, rate, path = jobs[i]
            key = _cache_key(text, role, rate)
            shutil.copyfile(path, cache / f"{key}.wav")
            (cache / f"{key}.json").write_text(json.dumps({"words": words}), encoding="utf-8")
    return results, notes
