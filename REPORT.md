# Report — Pixabay-only footage provider

## Changed

- The footage provider now queries Pixabay's video API only.
- Removed the Pexels API function and configuration key.
- Removed the Pexels-required workflow validation step and Pexels environment values.
- Made `PIXABAY_API_KEY` the required GitHub Actions secret and local `.env` setting.
- Updated the setup script, doctor checks, setup documentation and generated footage credits.
- Changed the Wrangler Worker name to `video-generator` to match the Cloudflare application shown in the deployment logs.
- Added tests for Pixabay response conversion, rendition selection, portrait ordering and attribution.

## Pixabay API behavior

- Endpoint: `https://pixabay.com/api/videos/`
- Uses `key`, `q`, `per_page`, `safesearch=true`, and `video_type=film`.
- Caches search result JSON for 24 hours.
- Prefers the `medium` rendition to reduce unnecessary download size.
- Keeps the source page and contributor details in the generated credits.

## Test status

Tests and a live render have not yet been run in this environment. After applying in Termux, run:

```bash
npm install
npm run typecheck
npm run worker:check
npm test
```

Then push to `main` and run a 2-scene test through the Claude MCP connector. The actual Pixabay key and GitHub Actions secret can only be verified by the live workflow; do not share either secret in chat.
