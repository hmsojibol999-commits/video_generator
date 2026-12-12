# HANDOFF

## Flow

Phone (Claude) -> Cloudflare Worker `video-generator` -> GitHub Actions -> GitHub Release.

## Branches

- `dev`: all work happens here. CI runs on every push.
- `main`: live, auto-deploys to Cloudflare. The tools refuse to write to it; only `ship` merges into it, after the CI job passes.
- `claude-state`: saved project progress.
- `backup/pre-docuvideo`: archive of the old Puppeteer engine (render.mjs, mux.mjs, tts.py, template.html). Do not delete.

The lock is in the tools, not in GitHub itself: the repository owner can still edit `main` on the GitHub website.

## Videos

- `render_html` (HTML animation, edge-tts). English voices by default, Bangla optional. Templates are in `examples/`.
- Token-saving (engine-v2): `render_html` accepts `html_path` (+ optional in-memory `edits`) so HTML is never resent; save edits with `repo_commit` edits. `wait_render(job_id)` waits server-side up to 55 s (default 55; use instead of polling `check_render`). `make_image` has `preview:false` (url only). Optional helpers `FX.stagger` and `FX.bars` in `scripts/toolbox.js`. Custom HTML is still always allowed; helpers are optional.
- `make_video` (stock footage from Pixabay, Kokoro voice, Remotion).
- Engine v3 (project `engine-fx-upgrade`): `FX.lineChart`, `FX.pie`, `FX.donut`, `FX.parallax`, `FX.snow`, `FX.fire`, `FX.smoke`, `FX.flip`, `FX.chroma`, `FX.motionBlur`, `FX.morph` in `scripts/toolbox.js`, documented in `cloudflare/toolbox-doc.ts`. Proof: Test Video 2 (see project log).

## Token budget (keep Claude's limit for thinking, not plumbing)

The tool definitions are sent to Claude in every chat, so they must stay small. `src/__tests__/budget.test.ts` fails CI when:

- the tool text (descriptions + input schemas in `cloudflare/*.ts`) grows past its budget,
- `INSTRUCTIONS` grows past its budget,
- a `z.enum` has more than 12 values or uses a named list,
- a sound name in `SFX_NAMES` is missing from `cloudflare/toolbox-doc.ts` (the list Claude reads via `list_toolbox`).

Sound names and voices are validated on the server (`cloudflare/htmlspec.ts`), not as schema enums. A new tool: keep its description short, put long guidance in `list_toolbox`, and only raise the budget on purpose.

Call-saving: `repo_commit` with `check:true` commits and runs typecheck+build+test in one call. Use `check` / `ship` / `project_checkpoint` as before.

Not done on purpose: a template/JSON video builder (it would make videos look alike) and cutting the quality rules in the toolbox/agent prompt.

## Secrets

- Cloudflare: `GH_TOKEN`, `MCP_API_KEY`
- GitHub Actions: `PIXABAY_API_KEY`

Setup details are in `SETUP.md`.
