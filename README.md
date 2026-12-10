# docuvideo-mcp

A free, local MCP server that turns a small JSON spec into a documentary-style MP4:
stock footage (Pexels, Pixabay fallback) + English voiceover (Kokoro) + word-timed burned-in captions (whisper.cpp) + title, lower-third, bullet and chart overlays, rendered with Remotion and FFmpeg.

The calling agent writes only a short JSON spec. All templates, animation and layout live in the server, and every tool reply is a few dozen tokens.

**Start here:** [SETUP.md](SETUP.md) (step by step for Windows and Mac). Build/test status: [REPORT.md](REPORT.md).

## Tools

| Tool | Returns |
|---|---|
| `make_video(spec)` | `{job_id, status}`; work runs in the background |
| `check_render(job_id)` | `{status, progress, output_path, error_summary}` (+ `log_path` on error) |
| `rerender_scenes(job_id, scene_ids, patch?)` | re-renders only those scenes, then re-joins |
| `preview(job_id)` | one small contact-sheet JPEG (12 frames) |
| `search_footage(query, n)` | up to 5 `{i, id, duration, thumb_url}` |
| `list_presets()` | preset names + one line each |
| `doctor()` | setup check with exact fixes |

## Spec

```json
{
  "title": "The Journey of Coffee",
  "preset": "documentary-dark",
  "aspect": "16:9",
  "music": { "query": "calm ambient", "volume": 0.15 },
  "scenes": [
    { "id": "intro", "narration": "Every morning...", "footage_query": "coffee plantation",
      "overlay": { "type": "title", "data": { "text": "The Journey of Coffee", "subtitle": "From farm to cup" } } }
  ]
}
```

Optional per scene: `min_seconds`, `footage_pick` (0-4, choose another search result). Optional top level: `voice` (Kokoro voice id, e.g. `am_michael`).

Overlay data: `title {text, subtitle?}`, `lower_third {name, role?}`, `bullet_list {title?, items[≤5]}`, `bar_chart / line_chart {title?, labels[], values[], unit?}`, `none`.

## How it works

Each scene: voice (cached by text) → word timing (cached) → footage search (cached 24 h) and download (cached) → clip trimmed/looped to the voice length (cached) → Remotion renders the scene (cached by content hash) → narration muxed in. Scenes are joined with FFmpeg, music is mixed under the voice, and `credits.txt` is written next to `video.mp4`. Jobs run one at a time in a separate worker process; job state lives in `jobs/<id>/job.json`, so a restart doesn't lose anything.

Presets are JSON files in `presets/`. Copy one, change the name and colors, and it is available immediately.

## Commands

`npm install` (also builds) · `npm run setup` · `npm run doctor` · `npm test` · `npm run sample` · `npm start` (the MCP server, normally started by Claude).
