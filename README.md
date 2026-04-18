# News Validator

Chrome side-panel extension that extracts the active tab's article (Readability + JSON-LD + OpenGraph), asks Claude for search keywords, and queries [newsapi.ai](https://eventregistry.org) for related coverage. All extraction runs in the page; API calls go from the side panel directly to Claude and newsapi.ai — no backend.

## Setup

1. Copy the config template:
   ```
   cp config.example.js config.local.js
   ```
2. Add your keys to `config.local.js`:
   - `CLAUDE_API_KEY` — [Anthropic Console → API Keys](https://console.anthropic.com/settings/keys)
   - `NEWSAPI_AI_KEY` — [eventregistry.org → My API keys](https://eventregistry.org/me)
3. Load the extension: `chrome://extensions` → **Developer mode** → **Load unpacked** → select this directory.
4. Pin the action icon and click it on any news page.

`config.local.js` is gitignored; the keys never get committed. The keys are visible to anyone who opens the side panel's DevTools, so this setup is meant for local development only.

## Test it

Open the side panel on:
- A New York Times article (rich JSON-LD).
- A BBC News article (OpenGraph-heavy).
- A Substack post (SPA + retry path).
- A Hungarian outlet (e.g. `telex.hu`, `index.hu`) — keywords and related articles should come back in Hungarian.

Switching tabs while the panel is open re-runs extraction on the new tab and cancels any in-flight API calls from the previous tab.

## What each section shows

- **Title / meta / hero image / excerpt** — the extracted article header.
- **Summary** — 2–3 sentence neutral rewrite (Claude Sonnet 4.6).
- **Emotional language** — tone (neutral / measured / charged / harsh / inflammatory), a 0–10 harshness bar, short reasoning, and 2–4 verbatim example phrases from the article.
- **Trust score** — 0–100 composite, informed by a live Anthropic web search on the publisher's reputation plus an assessment of the article's internal sourcing. Shows source-credibility and factual-basis chips, bottom-line reasoning, and expandable details.
- **Images** — body images resolved from `srcset`, `data-src`, `<picture>`, etc.
- **Keywords** — entity chips produced by Claude. Used as the query to newsapi.ai.
- **Related articles** — newsapi.ai hits from a whitelisted set of Hungarian outlets, sorted newest first.

### Cost per article

Each view triggers four Claude calls (keywords + summary/emotion + trust with web search) and one newsapi.ai call — roughly **$0.02–0.04 per article** depending on length. Prompt caching on repeated views of the same article cuts this substantially.

## Troubleshooting

- **"Add CLAUDE_API_KEY to config.local.js…"** — you skipped step 2, or `config.local.js` wasn't loaded. Reload the extension.
- **"Claude API: …"** — bad key, rate limit, or network. Message is the Anthropic error text.
- **"newsapi.ai: …"** — bad key or rate limit. Free tier allows ~2000 requests/month.
- **"Couldn't extract article content"** — Readability decided the page isn't an article (thin content, paywall, unusual markup). Status line includes the URL and a paragraph count for debugging.
- **"This page isn't supported"** — `chrome://`, Web Store, or a PDF URL. Not a bug.

## Scope

Out of scope for this iteration: backend proxy for keys, options UI, persistent history, re-searching from a clicked keyword, paywall handling, translating keywords across languages.
