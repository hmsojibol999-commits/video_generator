# Setup guide (Windows and Mac)

Plan for about 20 minutes and roughly 2 GB of downloads (Node packages, a headless browser, the voice model and the caption model). Everything is free.

> **Remotion license:** Remotion (the video renderer) has its own license. It is free for individuals and small companies, but some companies need a paid license. Check https://www.remotion.dev/license for your situation before using this commercially.

---

## 1. Install Node.js (version 20 or 22)

**Windows:** open PowerShell and run:
```powershell
winget install OpenJS.NodeJS.LTS
```
(Or download the "LTS" installer from https://nodejs.org.) Close and reopen PowerShell, then check:
```powershell
node -v
```

**Mac:** install Homebrew first if you don't have it (https://brew.sh), then in Terminal:
```bash
brew install node
node -v
```

You should see `v20.x` or `v22.x` (18.18+ works, but 20/22 is recommended).

## 2. Install FFmpeg

**Windows:**
```powershell
winget install --id Gyan.FFmpeg -e
```
Close and reopen PowerShell, then check with `ffmpeg -version`.

**Mac:**
```bash
brew install ffmpeg
xcode-select --install
```
The second command installs Apple's build tools, which whisper.cpp needs (if it says they're already installed, that's fine).

## 3. Get a free Pexels API key

1. Go to https://www.pexels.com/api/ and click **Get Started** (create a free account).
2. Fill in the short form (for example: "Personal video project").
3. Copy the key shown on the page.

Optional: a free Pixabay key from https://pixabay.com/api/docs/ (log in; the key is shown on that page). It is used as a fallback when Pexels finds nothing.

## 4. Unzip and add your key

Unzip `docuvideo-mcp.zip` somewhere simple, for example `C:\docuvideo-mcp` (Windows) or your home folder (Mac).

**Windows (PowerShell):**
```powershell
cd C:\docuvideo-mcp
Copy-Item .env.example .env
notepad .env
```

**Mac (Terminal):**
```bash
cd ~/docuvideo-mcp
cp .env.example .env
open -e .env
```

Paste your key after `PEXELS_API_KEY=` (no spaces, no quotes) and save.

## 5. Install, download models, check

In the project folder, run:
```bash
npm install
npm run setup
npm run doctor
```

* `npm install` downloads the packages and builds the server.
* `npm run setup` downloads the voice model (~90 MB), builds or downloads whisper.cpp with its caption model (~150 MB), and downloads Remotion's headless browser. It is safe to run again.
* `npm run doctor` prints `OK` / `WARN` / `FIX` lines. Fix every `FIX` line. `WARN` lines are optional.

Optionally, run `npm test` to run the unit tests.

## 6. Add the server to Claude Desktop

Open Claude Desktop → **Settings → Developer → Edit Config**. This opens `claude_desktop_config.json`:

* Windows: `%APPDATA%\Claude\claude_desktop_config.json`
* Mac: `~/Library/Application Support/Claude/claude_desktop_config.json`

Add the server (keep any servers you already have inside `mcpServers`).

**Windows** (double backslashes are required):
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

**Mac** (replace `YOURNAME`; run `echo $HOME` to see the path):
```json
{
  "mcpServers": {
    "docuvideo": {
      "command": "node",
      "args": ["/Users/YOURNAME/docuvideo-mcp/dist/index.js"]
    }
  }
}
```

Quit Claude Desktop completely (Windows: right-click the tray icon → Quit; Mac: Claude menu → Quit) and open it again. The docuvideo tools should now appear in the tools menu.

On a Mac, if the server doesn't start, replace `"node"` with the full path printed by `which node` (for example `/opt/homebrew/bin/node`).

## 7. Add the server to Claude Code

**Mac:**
```bash
claude mcp add docuvideo -- node ~/docuvideo-mcp/dist/index.js
```

**Windows:**
```powershell
claude mcp add docuvideo -- node C:\docuvideo-mcp\dist\index.js
```

Add `--scope user` right after `add` to make it available in every project. Check it with `claude mcp list`, or with `/mcp` inside Claude Code.

## 8. Make the sample video

Without Claude, in the project folder:
```bash
npm run sample
```
The first run takes longer (it downloads footage and bundles the templates). When it finishes, it prints the paths:

* `output/the-journey-of-coffee-<id>/video.mp4`
* `output/the-journey-of-coffee-<id>/credits.txt`

Or ask Claude: *"Use docuvideo to render examples/sample-spec.json"* (paste the file's contents).

**Music:** Pixabay's free API has no music search, so music comes from your own `music/` folder. Put royalty-free tracks there (for example ones you downloaded from Pixabay Music or the YouTube Audio Library). `music.query` picks the file whose name matches best. Put a `<track>.txt` file next to a track to have its attribution copied into `credits.txt`. If the folder is empty, videos are made without music.

---

## Common errors and fixes

| Problem | Fix |
|---|---|
| `FFmpeg not found` in doctor (or only inside Claude) | Reopen the terminal after installing. If it only fails in Claude Desktop, set `FFMPEG_PATH` and `FFPROBE_PATH` in `.env` to the full paths (`where ffmpeg` on Windows, `which ffmpeg` on Mac). |
| Tools don't appear in Claude Desktop | Check the JSON for typos or missing commas, use double backslashes on Windows, run `npm install` so `dist/index.js` exists, and fully quit and reopen Claude. Logs: Settings → Developer. |
| `PEXELS_API_KEY ... rejected` | Copy the key again into `.env` with no spaces or quotes, then run `npm run doctor`. |
| whisper.cpp step fails in setup (Mac) | Run `xcode-select --install`, then `npm run setup` again. Videos still work without it; caption timing is estimated instead. |
| First render seems stuck | The first run downloads a browser and bundles the templates. Watch `jobs/<id>/log.txt`. A one-minute video usually takes a few minutes. |
| `Worker stopped unexpectedly` | Open the `log_path` file. This is usually low memory; close other apps or set `RENDER_CONCURRENCY=2` in `.env`. |
| Wrong or boring footage in one scene | Call `rerender_scenes` with a `patch` that sets a new `footage_query` or `footage_pick: 1`. |
| `npm install` fails on `onnxruntime-node` | Use Node 20 or 22 LTS (not an odd-numbered "Current" release), then delete `node_modules` and run `npm install` again. |

---

## How to prompt the agent

Copy and paste this, then replace the topic:

```
Make a 60-90 second documentary video about <TOPIC> with the docuvideo tools.

1. Write the spec JSON yourself: preset "documentary-dark", aspect "16:9",
   music {"query":"calm ambient","volume":0.15}, 5-7 scenes.
   Each scene: a short id, 1-3 sentences of English narration, a 2-4 word
   concrete footage_query (things a camera can film), and one overlay
   (start with a title, use a bar_chart or line_chart only for real numbers
   you are confident about, otherwise lower_third, bullet_list or none).
2. Call make_video once with the spec.
3. Call check_render every 60 seconds until status is done or error.
   If error, read error_summary, fix the spec, and try again.
4. Call preview once and look at the contact sheet.
5. Only if a scene looks wrong (bad footage, unreadable overlay), call
   rerender_scenes for just those scene ids with a small patch
   (e.g. a new footage_query or footage_pick). Don't remake the whole video.
6. Reply with the output_path and one line per change you made.
```
