# Caddy

Describe an object, get real CAD you can resize, animate, build and print. Static site plus one small API function.

    npm install
    cp .env.example .env      # add ANTHROPIC_API_KEY
    node tools/dev-api.mjs    # terminal 1
    npm run dev               # terminal 2, open the address it prints

**Deploy (Vercel):** import the repo, add `ANTHROPIC_API_KEY`, deploy. The AI stays off on a live site until the Upstash variables from `.env.example` are set, because spending limits only hold when all servers share one counter. Also set a monthly spend limit with your AI provider.

## Before you launch

1. Run `node tools/eval.mjs` with a real key. It sends 12 briefs through the real thing and reports how many worked and what each cost. Nothing here proves the AI is good enough until you have done this.
2. Print the starters and put them together. The checks are maths, not a printer.
3. Turn on the person check (`TURNSTILE_SECRET` and `src/config.js`).
4. Try it on a real iPhone and a cheap Android phone.

## How it stays safe

- AI-written design code runs in a worker with no network, no storage and frozen built-ins. `vercel.json` makes the browser enforce the network part.
- The API key stays on the server. The server ignores any prompt a visitor sends and picks the model itself.
- Limits per visitor (messages and dollars) and per day. If the counter is down, the AI pauses instead of spending.
- Opened project files are treated as untrusted. Text from them is never put on the page as HTML.

| Where | What |
|---|---|
| `index.html`, `src/landing.*`, `src/hero/` | Scroll landing page |
| `studio.html`, `src/studio.*`, `src/stage.js` | The app and its 3D view |
| `src/kernel/` | CAD engine (OpenCascade in a web worker), print checks, motion |
| `src/render*.js` | The 3D picture: lighting, materials, shadows, glass panels |
| `src/sim/` | Physics (Rapier) and the stress solver |
| `src/learn/`, `src/ui/wiring.js`, `src/ui/drawing.js` | Lessons, circuit diagrams, drawing sheets |
| `src/agent/`, `shared/`, `api/agent.js` | The agent: prompt, repair loop, memory, server |
| `shared/models.js` | Which model does which job, and prices. Swap providers here or with env variables |
| `src/designs/` | Starter designs |
| `src/face.js` | Caddy's character: shape, colours, moods |
| `src/shops.js` | Shop links. Put your Amazon tag here |

Tests: `npm test`. The stress checks take a few minutes: `node tools/test-stress.mjs`.
After changing the rover: `node tools/hero.mjs --stills`, then `python3 tools/shot-landing.py bake`.

Built with [replicad](https://replicad.xyz) (MIT), [OpenCascade](https://dev.opencascade.org) (LGPL 2.1), [visi](https://github.com/joshkim456/visi) (MIT), [Rapier](https://rapier.rs) (Apache 2.0), fflate (MIT) and Archivo (OFL). Scroll structure adapted from [cinematic-scroll](https://github.com/Motionsites-AI/cinematic-scroll) (MIT).
