# DocuVideo director tools

Claude directs; GitHub Actions renders. `make_video` is unchanged.

| Tool | Purpose |
|---|---|
| `list_toolbox` | Page contract, motion helpers, sound effect names |
| `make_image` | AI picture (Cloudflare Workers AI, FLUX schnell), kept 7 days |
| `render_html` | Render HTML with voice, effects, music. `preview: true` gives frames only |
| `check_render` | Status; shows the preview picture or the MP4 link |

Engine: `scripts/render_html.py`, `scripts/toolbox.js`, GSAP 3 (installed by the workflow).

Workflows: final renders (`preview` not set) run `render-html-sharded.yml` (plan -> voice shards -> timeline -> frame shards -> join and mix -> release; stages in `scripts/render_stages.py`, shared setup in `.github/actions/setup-render`). Previews and any sharded dispatch failure use the legacy single-runner `render-html.yml`. Quality settings are the same in both.
Example: `examples/lesson-jug.html` + `examples/lesson-jug.json`.

## Update steps

Push to `main`, wait for the Cloudflare build, then refresh the connector in Claude.
`wrangler.jsonc` now adds an AI binding and a Durable Object (`ImageStore`). No API key is needed.

## Notes

- Workers AI has a daily free allowance; `make_image` fails when it is used up.
- Anyone who has an image link can open it. Do not make private pictures.
- Voice uses `edge-tts`, an unofficial client of Microsoft's online voices. It can stop working.
- On a public repository the videos, previews and workflow runs can be seen by others.
