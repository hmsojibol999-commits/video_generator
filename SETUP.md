# DocuVideo setup (mobile + GitHub Actions)

This project now has two modes:

- **Remote mode (recommended for phone-only use):** Claude Mobile calls a Cloudflare Worker MCP endpoint. The Worker only validates requests and starts/checks GitHub Actions. GitHub's temporary Linux runner performs the render and uploads the MP4 to a GitHub Release.
- **Local mode:** the original stdio MCP server remains available for a computer with Node.js, FFmpeg, and a compatible headless browser.

No video rendering happens inside the Cloudflare Worker. This project does not use Cloudflare Workers Paid, Workers Containers, R2, or Hugging Face Spaces. Kokoro still downloads its public ONNX model files from the Hugging Face Hub; that is a model-file download, not a hosted Space or Gradio/Docker runtime, and it remains subject to the model host's availability and terms.

## What you need

1. A GitHub repository containing this project. **Public is recommended** because standard GitHub-hosted runner usage is free of charge for public repositories and public MP4 downloads are simple (subject to GitHub usage limits and policies). The source code, workflow logs, generated Release assets, and any video released there are public. Do not put private scripts, personal data, or secrets in a public render request.
2. A free Cloudflare account with Workers Builds / Git integration available.
3. A free Pexels API key: <https://www.pexels.com/api/>. Pixabay is optional.
4. A GitHub fine-grained personal access token for the Worker to dispatch and read workflow runs.
5. A random MCP request key shared only between Cloudflare Worker secrets and Claude's connector request header.

**Private repository note:** GitHub Free includes a monthly Actions compute quota for private repositories; usage beyond the included quota can be billed or blocked depending on billing settings. The number of videos is not fixed: runtime depends on duration, scene count, model cold downloads, footage, and render complexity. The final Release download requires the viewer to be signed in to GitHub with repository access.

## Part A — Push the ZIP from Termux

The ZIP has the project files at its archive root. Extract it directly into the existing repository folder (the folder containing `.git/`), not into a nested `docuvideo-mcp/` subfolder.

Example, assuming your existing clone is `~/projects/video_generator` and the downloaded ZIP is in Android Downloads:

```bash
termux-setup-storage
cd ~/projects/video_generator
unzip -o ~/storage/downloads/docuvideo-mcp-mobile-github.zip -d .
git status --short
git add -A
git commit -m "Add mobile GitHub Actions video rendering"
git push origin main
```

If this is a fresh Termux setup and the repository has not been cloned yet, clone it first:

```bash
mkdir -p ~/projects
git clone https://github.com/hmsojibol999-commits/video_generator.git ~/projects/video_generator
cd ~/projects/video_generator
unzip -o ~/storage/downloads/docuvideo-mcp-mobile-github.zip -d .
git status --short
git add -A
git commit -m "Add mobile GitHub Actions video rendering"
git push origin main
```

Check the `git status --short` output before committing. Do not run `git push --force` unless you intentionally want to overwrite remote history.

After pushing to the repository's default branch (the included config expects `main`), confirm that these paths exist in GitHub:

- `.github/workflows/render-video.yml`
- `cloudflare/worker.ts`
- `wrangler.jsonc`
- `package.json`

The workflow must be present on the repository's default branch before the Worker can dispatch it.

## Part B — Add GitHub repository secrets

Open the repository on GitHub:

1. **Settings → Secrets and variables → Actions → New repository secret**.
2. Add `PEXELS_API_KEY` with your Pexels key. This is required for stock footage.
3. Optionally add `PIXABAY_API_KEY` as a fallback footage provider.

Do not put either value in `wrangler.jsonc`, workflow YAML, or source code.

### Create the Worker-to-GitHub token

Create a fine-grained token in GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens:

- Resource owner: the account that owns the repository.
- Repository access: **Only select repositories** → select this repository.
- Repository permissions:
  - **Actions: Read and write** (required to dispatch workflow runs and read run status).
  - **Contents: Read-only** (required to read the completed Release and its asset links).
- Generate and copy the token. Do not paste it into this repository or into Claude.

Keep this token for Part C. It is stored as a Cloudflare Worker secret named `GH_TOKEN`.

## Part C — Deploy the Cloudflare Worker using the dashboard

This route avoids requiring Wrangler to run on Android/Termux.

1. Sign in at <https://dash.cloudflare.com/>.
2. Open **Workers & Pages → Create application → Connect to Git** (the wording may vary slightly).
3. Connect GitHub and select the repository containing this ZIP.
4. Set the Worker name to **`docuvideo-mcp`**. This must match `name` in `wrangler.jsonc`.
5. Set the root directory to `/` (repository root).
6. Build command: `npm install --include=dev --no-audit --no-fund`.
7. Deploy command: `npx wrangler deploy`.
8. Choose `main` as the production branch and deploy.

Cloudflare Workers Builds will install the npm packages and deploy the Worker from `wrangler.jsonc`. The configured worker entry point is `cloudflare/worker.ts`. The endpoint path is `/mcp`; the optional health check is `/healthz`.

The included `wrangler.jsonc` currently targets:

- GitHub owner: `hmsojibol999-commits`
- GitHub repository: `video_generator`
- Workflow file: `render-video.yml`
- Branch: `main`

If you push to a different owner, repository, workflow filename, or default branch, update `GH_OWNER`, `GH_REPO`, `GH_WORKFLOW_FILE`, or `GH_REF` in `wrangler.jsonc` and push again.

### Add Cloudflare Worker secrets

In the Worker dashboard, open **Settings → Variables and Secrets** (or **Bindings → Variables and Secrets**, depending on dashboard layout). Add these as **Secrets**, not plain text variables:

- `GH_TOKEN` — the fine-grained GitHub token created in Part B.
- `MCP_API_KEY` — a new random secret used only to authenticate Claude's connector.

You can create a random value in Termux with:

```bash
openssl rand -hex 32
```

Copy the output and store the same value as `MCP_API_KEY` in Cloudflare and as the connector header in Part D. Do not add it to GitHub or this ZIP.

The Worker also needs these non-secret variables. They are already in `wrangler.jsonc` and should match your repository:

- `GH_OWNER`
- `GH_REPO`
- `GH_WORKFLOW_FILE`
- `GH_REF`

After adding both secrets, redeploy the Worker if the dashboard prompts you to do so. Check `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/healthz`; it should return `{"ok":true,...}`. The health endpoint does not prove GitHub credentials work; the first MCP render test checks that.

## Part D — Connect Claude Free to the remote MCP Worker

Current Claude Help Center documentation says remote custom connectors are available on Free plans and Free users can add one custom connector. Setup labels may change over time.

1. Open Claude in a browser or the mobile app.
2. Go to **Settings → Customize → Connectors**.
3. Choose **Add custom connector**.
4. Name it `DocuVideo`.
5. MCP URL: `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/mcp`.
6. Choose no OAuth sign-in / custom request-header authentication as offered by the UI.
7. Add this fixed request header:
   - Header name: `X-DocuVideo-Key`
   - Header value: the exact `MCP_API_KEY` stored in Cloudflare.
8. Save and connect the connector.

Do not use the `/healthz` URL as the connector URL. Use `/mcp`.

## Part E — Make a video

Ask Claude to use the DocuVideo connector and create a video. The Worker exposes these remote tools:

- `list_presets`
- `make_video(spec)`
- `check_render(job_id)`

The request flow is:

1. `make_video` validates the spec and triggers the GitHub Actions workflow. It immediately returns a 32-character `job_id`.
2. GitHub Actions checks and installs dependencies, installs FFmpeg, prepares Kokoro, Whisper.cpp and the Remotion browser, then renders the MP4 on an Ubuntu runner.
3. The workflow creates a Release tagged `docuvideo-<job_id>` and uploads `video.mp4` and `credits.txt`.
4. `check_render(job_id)` checks the workflow run. When the Release is ready, it returns `video_url`, `credits_url`, and the workflow link.

Poll `check_render` about every 30–60 seconds, not every few seconds. The Worker does not wait for rendering inside one HTTP request. A long render will not occupy a Cloudflare Worker invocation.

### Example prompt for Claude

```text
Use DocuVideo to create a 60-second vertical (9:16) documentary about the history of tea in Bangladesh. Use the documentary-dark preset, 5 scenes, concise English narration, accurate facts, relevant stock footage, and readable captions. Start the render, then check its status every 60 seconds until you return the final MP4 download link and credits link. Do not invent facts or statistics.
```

## Limits and security

- Standard GitHub-hosted runner usage is free for public repositories. Private repositories use the monthly included Actions quota for the account plan. GitHub can still apply usage, concurrency, and abuse-prevention limits; do not assume unlimited parallel renders.
- A 10–20 minute render is only an estimate, not a guarantee. Large models and browser downloads can make the first render slower.
- The Worker uses the Free Workers request/CPU limits (including 10 ms CPU time per request). It only performs short validation and GitHub API calls; it never runs FFmpeg or Remotion. This still needs a real deployed MCP handshake test to confirm it stays within the CPU limit.
- The input spec limit is 32 KB. Do not include private credentials in a video spec.
- Public repository releases are public. Anyone with the link can download the generated MP4. Use a private repository for private videos, remembering the private Actions quota and authenticated-download requirement.
- The GitHub token has repository-scoped Actions read/write and Contents read permissions. Do not grant broader access.
- The Worker checks a custom `X-DocuVideo-Key` request header. Keep that key secret and rotate it in Cloudflare and Claude together if exposed.
- GitHub Actions logs may contain your video topic, workflow input metadata, errors, and file paths. Do not submit sensitive content to public repositories.
- This project does not persist jobs in Cloudflare. GitHub Actions run history and GitHub Releases are the source of truth.
- `rerender_scenes`, `preview`, and local `search_footage` remain available only on the original local stdio server. The remote Worker currently exposes `list_presets`, `make_video`, and `check_render`; it does not yet persist render caches between separate GitHub Actions runs.

## Local stdio mode (optional)

The original local MCP server is still present. On a compatible Windows/macOS/Linux computer:

1. Install Node.js 22 and FFmpeg.
2. Copy `.env.example` to `.env` and set `PEXELS_API_KEY`.
3. Run:

```bash
npm install
npm run setup
npm run doctor
npm test
npm run sample
```

4. Configure Claude Desktop/Claude Code to launch `node dist/index.js`, as described in the original local instructions below.

The local mode requires a compatible computer and is not required for phone-only remote rendering.

### Claude Desktop (stdio)

Windows config file: `%APPDATA%\Claude\claude_desktop_config.json`

Mac config file: `~/Library/Application Support/Claude/claude_desktop_config.json`

Example (Windows path shown; replace it with the real project path):

```json
{
  "mcpServers": {
    "docuvideo": {
      "command": "node",
      "args": ["C:\\docuvideo-mcp\\dist\\index.js"]
    }
  }
}
```

### Claude Code (stdio)

```bash
claude mcp add docuvideo -- node /path/to/docuvideo-mcp/dist/index.js
```

## Common issues

| Issue | What to check |
|---|---|
| `make_video` says 404 / workflow not found | Confirm `.github/workflows/render-video.yml` exists on the default branch and `GH_WORKFLOW_FILE` is `render-video.yml`. |
| GitHub API returns 401 or 403 | Recreate the fine-grained token with Actions read/write and Contents read-only for the correct repository. Update Cloudflare secret `GH_TOKEN`. |
| Worker returns `GitHub integration is not configured` | Check `GH_OWNER`, `GH_REPO`, and the `GH_TOKEN` secret in the Worker environment. |
| Claude gets 401 | Confirm connector header name is `X-DocuVideo-Key` and its value exactly matches Cloudflare secret `MCP_API_KEY`. |
| Workflow fails at Pexels key check | Add repository secret `PEXELS_API_KEY`; do not add it to Worker. |
| Workflow fails during npm install/typecheck | Open the failed GitHub Actions run and inspect the first actual error. Do not assume a successful Worker deployment proves renderer setup. |
| Voice model or Remotion browser fails | Inspect the Actions log. The first run must download model/browser assets; the local machine is not involved. |
| Video release exists but download link does not open | Public releases are public. For a private repository, sign in to the same GitHub account that has access to the repository. |

