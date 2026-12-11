# render_html — render your own HTML animation

Claude -> Cloudflare Worker (`render_html`) -> GitHub Actions (`render-html.yml`) -> GitHub Release `video.mp4`.
Check progress with the same `check_render(job_id)`. `make_video` is unchanged.

## HTML contract

- Define a global `DURATION` (seconds, max 600) and `function seek(t)` that draws the frame at time `t`.
- The page must be self-contained. It has no internet access during rendering; use `assets` for files.
- Add `data-render-hide` to buttons or controls that must not appear in the video.

See `examples/html-video.html` and `examples/html-voiceover.json`.

## Update steps

1. Copy the new and changed files into the repository, commit and push to `main`:
   `.github/workflows/render-html.yml`, `scripts/render_html.py`, `cloudflare/htmlspec.ts`,
   `cloudflare/worker.ts`, `examples/html-*`, `HTML_RENDER.md`.
2. Wait for the Cloudflare build to finish.
3. Refresh (or remove and add) the connector in Claude so `render_html` appears.

No new secrets or token permissions are needed.

## Notes

- Default voice is English (`en-US-AriaNeural`). For Bangla set `voice` to `bn-BD-NabanitaNeural` or `bn-BD-PradeepNeural`.
- Voice uses `edge-tts`, an unofficial client of Microsoft's online voices. It can stop working.
- On a public repository the video, and the request shown in the workflow run, can be seen by others.
- Do not send secrets or private data.
