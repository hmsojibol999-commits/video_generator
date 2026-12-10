# DocuVideo MCP — Pixabay + HTML Motion Graphics

DocuVideo supports two render paths: documentary videos from JSON specs using **Pixabay stock footage**, Kokoro narration, captions and Remotion overlays; and complete user-authored HTML/CSS/JavaScript motion-graphics videos with timed voiceover and optional music.

**Phone-only workflow:** Claude Mobile → Cloudflare Worker (`video-generator`) → GitHub Actions → GitHub Release (`video.mp4`; documentary jobs also include `credits.txt`). Cloudflare handles MCP requests and GitHub API commits; GitHub's temporary Ubuntu runner performs the render.

## Pixabay-only footage

- Pixabay is the only stock-video provider. Pexels code and the Pexels API-key requirement have been removed.
- Add the GitHub repository secret `PIXABAY_API_KEY`.
- Local configuration uses the same name in `.env`.
- Search responses are cached for 24 hours. This follows Pixabay's API documentation.
- Videos are chosen from Pixabay's available renditions, preferring `medium` to avoid unnecessarily large downloads.
- `credits.txt` records the contributor and Pixabay source page for each selected clip.

## Remote MCP tools

| Tool | Purpose |
|---|---|
| `list_presets` | Return supported presets, aspect ratios and voices. |
| `render_html(html, ...)` | Render a full HTML/CSS/JavaScript motion-graphics video, with optional timed voiceover, music and assets. |
| `make_video(spec)` | Validate the JSON spec and dispatch the GitHub Actions workflow. Returns a job ID. |
| `check_render(job_id)` | Check the matching GitHub Actions run and return Release download links when ready. |

Poll `check_render` approximately every 30–60 seconds. See [SETUP.md](SETUP.md) for deployment and testing.

## Main files

- `.github/workflows/render-video.yml` — remote render job.
- `cloudflare/worker.ts` — Streamable HTTP MCP gateway.
- `wrangler.jsonc` — Cloudflare Worker and GitHub repository settings.
- `src/footage.ts` — Pixabay search, response mapping, caching and downloads.
- `src/pipeline.ts` — narration, captions, footage, render, assembly and credits.
- `scripts/run-workflow-job.mjs` — documentary JSON render entry point.
- `src/html-job.ts` — HTML job validation.
- `scripts/render-html-job.mjs` and `scripts/render-html-audio.py` — HTML frame capture, voiceover and audio muxing.

## Privacy and costs

For a public repository, workflow logs, Releases, queued HTML source and generated videos are public. Use a private repository for private content, while accounting for the GitHub Actions quota. Do not place API keys or personal data in a video specification or HTML job. Standard GitHub runner availability and free usage are subject to GitHub's current limits.

## Render your own HTML motion graphics

The remote Worker also exposes **`render_html`**. This is for a complete text-led video authored as HTML/CSS/JavaScript, not the stock-footage documentary pipeline. A complete starter file is in `examples/html-motion-template.html`.

Required HTML contract:

- Set `window.DURATION` to the complete video duration in seconds.
- Implement `window.seek(t)` so it draws the exact frame for time `t` (seconds). It should set all animation state from `t`, rather than depending on wall-clock time.
- Keep images, fonts, audio and video files in the optional `assets` list and reference them with relative URLs such as `assets/logo.png`.

Example HTML skeleton:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style>
    html,body { margin:0; width:100%; height:100%; overflow:hidden; background:#101827; color:#fff; font-family:Arial,sans-serif; }
    #headline { position:absolute; left:8%; top:38%; font-size:72px; opacity:0; transform:translateY(40px); }
  </style>
</head>
<body>
  <h1 id="headline">A title animated in HTML</h1>
  <script>
    window.DURATION = 8;
    window.seek = function (t) {
      const p = Math.max(0, Math.min(1, t / 2));
      const title = document.getElementById('headline');
      title.style.opacity = String(p);
      title.style.transform = `translateY(${40 * (1 - p)}px)`;
    };
  </script>
</body>
</html>
```

`render_html` parameters:

| Field | Default | Notes |
|---|---:|---|
| `html` | required | Full HTML, maximum 500 KiB UTF-8. |
| `voiceover` | `[]` | Array of `{ "start": 0, "text": "..." }` items. `start` is seconds. |
| `sound_effects` | `[]` | Array of `{ "start": 1.2, "asset": "click.mp3", "volume": 0.8 }` items. The asset must also be present in `assets`. |
| `voice` | `en-US-AriaNeural` | English is the default. English choices: `en-US-AriaNeural`, `en-US-JennyNeural`, `en-US-GuyNeural`. Optional Bangla choices: `bn-BD-NabanitaNeural`, `bn-BD-PradeepNeural`. |
| `width`, `height` | `1920`, `1080` | Even dimensions, 256–1920 pixels. Use 1080 × 1920 for vertical video. |
| `fps` | `30` | Integer from 24 to 60. |
| `music` | `none` | `none`, `default`, or an HTTPS URL to an MP3/WAV/OGG/M4A file. `default` uses the first supported file in `music/`, if present. |
| `assets` | `[]` | Up to 8 HTTPS downloads. Supported types include images, audio, video, fonts, CSS, JS, JSON, TXT, CSV, XML, VTT and SRT. Use simple filenames and reference them as `assets/<name>`. |

The current renderer supports up to 600 seconds and 60,000 frames. It captures the HTML at each frame by calling `window.seek(t)`, encodes H.264 with FFmpeg, optionally generates timed voiceover with `edge-tts`, mixes timed sound effects and background music, and publishes `video.mp4` in a GitHub Release. Voiceover defaults to English (`en-US-AriaNeural`). Set `voice` to `en-US-JennyNeural` or `en-US-GuyNeural` for alternate English narration, or to `bn-BD-NabanitaNeural` / `bn-BD-PradeepNeural` for optional Bangla narration. It uses Microsoft's online TTS service through the unofficial `edge-tts` Python project, so it requires runner internet access and can occasionally fail if that service changes or is unavailable.

The HTML page itself is served locally during rendering. Chromium requests to the public internet, external scripts, external fonts and remote media are blocked. Download required assets through the `assets` field before rendering; use local relative paths in the HTML. Local CSS/JS/data assets are allowed, and page fetch requests are restricted to the local job server.

**Privacy:** the Worker commits `index.html` and `render.json` into `jobs/<job_id>/` on the configured GitHub branch before dispatching Actions. Asset URLs are stored in `render.json`. These commits remain in Git history, even after the video is rendered. Use a private repository for private HTML, scripts, narration, or asset URLs. Do not put API keys, passwords, signed private URLs, or personal data in HTML or asset URLs.

Use `check_render(job_id)` for both `make_video` and `render_html` jobs.
