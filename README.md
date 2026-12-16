# Pinyin Ear & Voice

A cheap, offline-first PWA for learning **spoken Mainland Mandarin** — listening, speaking and pinyin/tones only (no characters shown). Built for talking with a partner's family.

## Features

- **Pinyin bootcamp** – tone ID drills, tone pairs, initials/finals, typing pinyin, tone sandhi (3-3, 不, 一).
- **Practice** – 450 items in 9 family-oriented topics. Three skills per item: listen → meaning, listen → type pinyin, speak. FSRS scheduling, 5 new items/day, ~10 min daily goal.
- **Speaking feedback** – on-device speech recognition (sherpa-onnx WASM, Zipformer-CTC Chinese) or browser Web Speech as a fallback, plus a pitch tracker (YIN) that scores your tone contours against the reference audio.
- **Tone mirror** – pitch-only tone practice; no model download needed.
- **Family chat** – role-play with AI personas (āyí, shūshu, partner) in scenes like dinner or Spring Festival. Replies in pinyin with TTS, one gentle correction per turn.
- **My phrases** – ask the AI for a phrase, paste characters or type pinyin; saved into your review queue.
- **Sync** – automatic sync to the Docker volume when self-hosted; GitHub Gist sync otherwise.
- Tone colours, two voices (female/male) with slow versions.

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # vitest (npx vitest run)
npm run lint
npm run build      # tsc + vite → dist/
```

## Content & audio

Content lives in `src/data/content/*.json`. Audio is pre-generated with [edge-tts](https://github.com/rany2/edge-tts) and committed under `public/audio` (no runtime TTS cost):

```sh
pip install edge-tts
node scripts/validate-content.mjs
python scripts/gen_audio.py              # resumable; skips existing files
```

## Runtime settings (in-app → Settings)

| Feature | What you need | Cost |
|---|---|---|
| Local speech recognition | One-time ~380 MB download (cached in the browser) from the k2-fsa Hugging Face space | Free |
| Cloud speech recognition | Chrome/Edge Web Speech API | Free (audio goes to the browser vendor) |
| AI chat, tips, phrase help | Any OpenAI-compatible endpoint + key (e.g. a cheap small model) | Pay per token; daily token cap in Settings |
| Sync | Docker volume (automatic), or a GitHub token with `gist` scope on static hosts | Free |

Keys stay in the browser (IndexedDB) and are stripped from synced data.

> Note: the plan called for a Paraformer model; the app uses the Zipformer-CTC Chinese model because it has a CORS-friendly public host.

## Deploy (Docker / Dockge, behind your VPN)

The app ships as one nginx image, `ghcr.io/capttwigg/chineselearning`. GitHub Actions (`.github/workflows/docker.yml`) builds and publishes it on every push to `main`.

1. **Log in to GHCR once on the host**, because the repo and image are private.
   - Use a classic PAT with the `read:packages` scope.
   - Run `docker login ghcr.io -u CaptTwigg`.
2. **Create a folder for progress**, e.g. the TrueNAS dataset `/mnt/Storage1/chinese`. Set that path in the `volumes:` line of `compose.yaml`.
3. **Add the stack in Dockge:** click **+ Compose**, paste `compose.yaml` and click **Deploy**. The app listens on port `8088`.
4. **HTTPS is required.** Browsers only allow the microphone and the service worker (offline mode and install) on `https://` or `localhost`, so `http://<nas-ip>:8088` will load but speaking practice won't work. Pick one way to get HTTPS:
   - **Tailscale:** on the host, run `tailscale serve --bg 8088`. Then open `https://<host>.<tailnet>.ts.net` (a real certificate, nothing to install on your phone).
   - **Other VPNs (WireGuard etc.):** put a reverse proxy with a certificate in front, e.g. Caddy or Nginx Proxy Manager using a DNS-challenge Let's Encrypt cert for a domain that points to the NAS's VPN IP.

**Progress sync:** every device that opens the app syncs automatically with `/data/state.json` on the volume. It syncs on open, 5 s after a change, when the tab is hidden, and every minute. A copy is also written to `backup-YYYY-MM-DD.json` once per day; delete old backups whenever you like. API keys are never uploaded. There is no login, so anyone who can reach port 8088 can read and overwrite progress. Keep it behind the VPN.

**Updating the app:** push to `main` and wait for the workflow. Then click **Update** in Dockge. Open clients pick up the new version through the service worker.

Audio is cached on the device after first play. The ASR model is downloaded from Hugging Face, not from your server.

## Deploy (Cloudflare Pages, alternative)

```sh
npm run build
npx wrangler login
npx wrangler pages deploy dist --project-name pinyin-app
```

Any static host works (HTTPS is required for the microphone and the service worker).
