# Pinyin Ear & Voice

A cheap, offline-first PWA for learning **spoken Mainland Mandarin** — listening, speaking and pinyin/tones only (no characters shown). Built for talking with a partner's family.

## Features

- **Pinyin bootcamp** – tone ID drills, tone pairs, initials/finals, typing pinyin, tone sandhi (3-3, 不, 一).
- **Practice** – 450 items in 9 family-oriented topics. Three skills per item: listen → meaning, listen → type pinyin, speak. FSRS scheduling, 5 new items/day, ~10 min daily goal.
- **Speaking feedback** – on-device speech recognition (sherpa-onnx WASM, Zipformer-CTC Chinese) or browser Web Speech as a fallback, plus a pitch tracker (YIN) that scores your tone contours against the reference audio.
- **Tone mirror** – pitch-only tone practice; no model download needed.
- **Family chat** – role-play with AI personas (āyí, shūshu, partner) in scenes like dinner or Spring Festival. Replies in pinyin with TTS, one gentle correction per turn.
- **My phrases** – ask the AI for a phrase, paste characters or type pinyin; saved into your review queue.
- **Sync** – optional private GitHub Gist sync between devices.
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
| Sync | GitHub token with `gist` scope | Free |

Keys stay in the browser (IndexedDB) and are stripped from synced data.

> Note: the plan called for a Paraformer model; the app uses the Zipformer-CTC Chinese model because it has a CORS-friendly public host.

## Deploy (Docker / Dockge + Cloudflare Tunnel + Access)

The app ships as one nginx image, `ghcr.io/capttwigg/chineselearning`. GitHub Actions (`.github/workflows/docker.yml`) builds and publishes it on every push to `main`.

`compose.yaml` runs two containers: the app, and `cloudflared`, which opens an outbound tunnel. You don't need to open any ports. Cloudflare provides HTTPS, which the microphone and service worker need, and Cloudflare Access handles login.

1. **Create the tunnel:** in Cloudflare Zero Trust, go to **Networks → Tunnels → Create tunnel** and choose type *Cloudflared*.
   - Copy the token.
   - Add a public hostname such as `pinyin.example.com` with service **HTTP** and URL **`web:80`**.
2. **Protect it:** go to **Access → Applications → Add → Self-hosted** and enter the same hostname.
   - Add a policy, e.g. *Allow* with emails *you@…, partner@…*.
   - Choose a login method; the One-time PIN email is easiest.
   - A long session duration (e.g. 1 month) means the installed PWA rarely asks you to log in again.
3. **Log in to GHCR once on the host**, because the repo and image are private.
   - Use a classic PAT with the `read:packages` scope.
   - Run `docker login ghcr.io -u CaptTwigg`.
   - Alternatively, make the package public under GitHub → Packages and skip this step.
4. **Add the stack in Dockge:** click **+ Compose**, name it `pinyin`, and paste `compose.yaml`.
   - In the **.env** box, enter `TUNNEL_TOKEN=<token>` (see `.env.example`).
   - Click **Deploy**.

   On TrueNAS without Dockge, use **Apps → Install via YAML** with the same file, and put the token directly in place of `${TUNNEL_TOKEN…}`.

**Updating the app:** push to `main` and wait for the workflow. Then click **Update** in Dockge, or run `docker compose pull && docker compose up -d`. Open clients pick up the new version through the service worker.

**Building on the host instead:** clone the repo into the stack folder and replace `image:` with `build: .`.

The manifest is requested with credentials (`useCredentials` in `vite.config.ts`), so the Access cookie also applies when you install the PWA. Audio is cached on the device after first play. The ASR model is downloaded from Hugging Face, not from your server.

## Deploy (Cloudflare Pages, alternative)

```sh
npm run build
npx wrangler login
npx wrangler pages deploy dist --project-name pinyin-app
```

Any static host works (HTTPS is required for the microphone and the service worker).
