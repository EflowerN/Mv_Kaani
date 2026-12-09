# MV Kaani — Cyclone Kaani Status & Maldives Newswire

Mobile-first frontend for the **Cyclone Newswire API** (`https://toxiq.xyz/app/holhi-roalhi/api/docs`), built with Vite, React, TypeScript, Tailwind CSS, IBM Plex Sans (tabular numerals), and self-hosted **Faruma** for Dhivehi.

Production URL: `https://mvdevsunion.github.io/Mv_Kaani/`

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. Both `npm run dev` and `npm run preview` automatically proxy `/api/*` to `https://toxiq.xyz/app/holhi-roalhi/api/*`.

## Live camera streams

The cameras on the Weather tab come from [`src/data/streams.json`](src/data/streams.json). To add a camera, add an entry and push to `main`. Cameras for the island picked in the Weather tab are listed first: an exact `name` match comes first, then the same `atoll`.

```jsonc
{
  "id": "unique-slug",          // required, unique
  "name": "Fuvahmulah",         // required, English island name
  "name_dv": "ފުވައްމުލައް",       // optional, shown in Dhivehi mode
  "label": "Genmiskih Magu",    // optional, e.g. the road or harbour
  "label_dv": "…",              // optional, label shown in Dhivehi mode
  "atoll": "Gn",                // optional, atoll code; shown as "Gn. Fuvahmulah"
  "atoll_dv": "ޏ",              // optional, Dhivehi atoll code for Dhivehi mode
  "kind": "youtube",            // "youtube" | "hls" | "twitch" | "embed" | "link"
  "youtube_id": "dJ3lcom_xk8",  // kind=youtube: the video ID from the live URL
  "hls_url": "https://…/index.m3u8",   // kind=hls: live playlist (native HLS browsers, or any browser via hls.js if hls_cors)
  "hls_cors": true,             // kind=hls: host sends CORS headers, so the video also plays in Firefox/desktop Chrome
  "twitch_channel": "name",     // kind=twitch: channel from twitch.tv/<name>
  "embed_url": "https://rtsp.me/embed/…/", // kind=embed: a player page that allows being shown in a frame
  "low_data": true,             // show a photo every 5s in low data mode (snapshot_url, or YouTube's / Twitch's live thumbnail)
  "snapshot_url": "https://…/x.jpg",   // kind=hls: still image, refreshed every 10s where live HLS can't play
  "source": { "name": "Credit shown on the tile", "name_dv": "…", "url": "https://optional-link" } // name required; name_dv and url optional
}
```

`source.name` is always shown as the credit. It's only a link when `source.url` is set. Use `"kind": "link"` for a camera that can't be embedded; the tile links to `source.url`, which is then required. Invalid entries are skipped, with a warning in the dev console.

## Deploying to GitHub Pages

This project is pre-configured for GitHub Pages (both project subpaths like `https://<user>.github.io/<repo>/` and custom domains):

- `vite.config.ts` uses `base: './'` for relative asset paths.
- Faruma `.woff2` fonts are bundled via `src/assets/fonts/` so font URLs stay relative under subpaths.
- Hash navigation (`#overview`, `#weather`, `#news`, `#hotlines`) works without server-side rewrites.
- `public/.nojekyll` prevents Jekyll from skipping assets.
- `.github/workflows/deploy.yml` builds and publishes `./dist` automatically on push to `main`.

### Enable Pages

1. Push this repo to GitHub (`main` branch).
2. In your repository go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.

### Important Note on Upstream CORS

`https://toxiq.xyz/app/holhi-roalhi/api` currently does not return `Access-Control-Allow-Origin` headers for third-party origins such as `*.github.io`. To fetch live data from GitHub Pages, either:

1. **Enable CORS on the upstream API** (`Access-Control-Allow-Origin: *` for `GET` requests), **or**
2. **Point `VITE_API_BASE_URL` to a lightweight CORS proxy** (for example a Cloudflare Worker) by setting a repository variable in **Settings → Secrets and variables → Actions → Variables → `VITE_API_BASE_URL`**.

Example Cloudflare Worker proxy:

```js
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const upstream = `https://toxiq.xyz/app/holhi-roalhi/api${url.pathname}${url.search}`;
    const res = await fetch(upstream, { headers: { Accept: 'application/json' } });
    const headers = new Headers(res.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cache-Control', 'public, max-age=30');
    return new Response(res.body, { status: res.status, headers });
  },
};
```
