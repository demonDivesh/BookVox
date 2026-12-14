# BookVox AI

Read a PDF, **listen** to it with synchronized highlighting, and **learn** from it with AI explanations in
English or natural Hinglish, all grounded in the book's actual pages. Single-user and local-first.

```
 PDF ──► upload ─► extract (PyMuPDF) ─► chapters ─► chunks + SQLite FTS5 index
                                   │
   React app ◄── REST ──► FastAPI ─┼─► LLM provider  (explain / summarize / chat, retrieval-grounded)
   (reader, player,                └─► TTS provider  (optional neural voices; browser voices by default)
    AI panel, library)
```

## Features

| Area | What you get |
|---|---|
| **PDF engine** | Drag-and-drop upload with real progress; MIME/extension/magic-byte/size/encryption validation; page-by-page extraction with page numbers and paragraph boundaries; two-column reading order; running headers/footers and page numbers removed; hyphenation repaired; heading + chapter detection (PDF outline → heading patterns → page windows); scanned-PDF detection with **Tesseract OCR** fallback; SHA-256 de-duplication |
| **Reader** | Text view (sentence/word highlighting) and PDF.js page view with text layer; page navigation, zoom, in-book search, bookmarks, highlights, notes, progress; dark/light themes; responsive with collapsible panels |
| **Audiobook** | Paragraph → sentence narration pipeline (never one giant utterance); play/pause/resume, previous/next paragraph, ±sentence skip, page seek, 0.75×–2× speed, voice + language selection, chapter playback, auto-advance across pages, **resume from the exact sentence** after a restart; clear errors when no voice exists |
| **AI** | Provider-independent LLM layer; *Simple / Detailed / Deep* depth × *English / Hinglish*; explain selection / paragraph / page / chapter; simplify, examples, revision notes, summaries; explanations cached |
| **Book chat** | Retrieval over SQLite FTS5 (no vector DB); answers cite pages; understands "explain page 20"; says so when the book doesn't cover a question; bounded, clearable history |
| **Library** | Search/sort/filter, completion %, continue reading, processing status, delete |

## Quick start (local development)

Requirements: **Python 3.12+**, **Node 20+**, optionally **Tesseract** (`sudo apt install tesseract-ocr tesseract-ocr-eng`) for scanned PDFs.

```bash
# 1. install
make setup                      # backend venv + npm ci   (or run the steps below by hand)

# 2. (optional) enable AI explanations & chat
cp backend/.env.example backend/.env      # then edit BOOKVOX_LLM_API_KEY / BOOKVOX_LLM_MODEL

# 3. run (two terminals)
make backend                    # http://127.0.0.1:8000   (API docs: /api/docs)
make frontend                   # http://localhost:5173
```

Without the Makefile:

```bash
cd backend  && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
             uvicorn app.main:app_factory --factory --reload --port 8000
cd frontend && npm ci && npm run dev
```

The app **starts and works without any AI key**: reading, listening, search, bookmarks and OCR all function;
explanation/chat requests return a clear "AI not configured" message with setup instructions.

## Docker

```bash
docker compose up --build        # → http://localhost:8000  (one container: API + built frontend)
```
Uploads and the SQLite database live in the `bookvox-data` volume. Put AI keys in `backend/.env` (optional file).

## Configuration (environment variables, `BOOKVOX_` prefix)

| Variable | Default | Purpose |
|---|---|---|
| `DATA_DIR` | `data` | Uploads + SQLite database |
| `MAX_UPLOAD_MB` / `MAX_PAGES` | `100` / `3000` | Upload limits |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed origins |
| `FRONTEND_DIST` | *(unset)* | Directory of the built frontend to serve (set in Docker) |
| `LLM_PROVIDER` | `openai_compatible` | `openai_compatible` · `anthropic` · `none` |
| `LLM_API_KEY`, `LLM_MODEL` | *(unset)* | **Both required to enable AI** |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | Any OpenAI-compatible endpoint |
| `TTS_PROVIDER` | `none` | `none` · `openai_compatible` (server-side neural voices) |
| `TTS_API_KEY`, `TTS_MODEL`, `TTS_VOICES`, `TTS_LANGUAGES`, `TTS_BASE_URL` | *(unset)* | Neural TTS configuration |
| `OCR_DEFAULT_LANG` | `eng` | Default Tesseract language |
| `RATE_UPLOAD_PER_MIN` / `RATE_AI_PER_MIN` / `RATE_TTS_PER_MIN` | `10` / `30` / `120` | Per-client rate limits |

### Configure the AI provider

Create `backend/.env` (copy `backend/.env.example`; the file is read from `backend/` regardless of where you start the server), **restart the backend**, then verify:

```bash
cd backend && . .venv/bin/activate && python check_llm.py     # prints OK or the exact problem
```
…or open **Settings → Test connection** in the app. Typical problems it reports: missing key/model, wrong model id, no credits, rejected key.

```bash
# OpenRouter (https://openrouter.ai/settings/keys) — model ids look like "vendor/model"
BOOKVOX_LLM_API_KEY=sk-or-v1-...
BOOKVOX_LLM_MODEL=openai/gpt-4o-mini            # or openrouter/free for a no-cost smoke test
BOOKVOX_LLM_BASE_URL=https://openrouter.ai/api/v1
```

```bash
# OpenAI, OpenRouter, Groq, LM Studio… (any OpenAI-compatible API)
BOOKVOX_LLM_API_KEY=sk-...
BOOKVOX_LLM_MODEL=<model id from your provider>
BOOKVOX_LLM_BASE_URL=https://api.openai.com/v1        # or https://openrouter.ai/api/v1 …

# Local Ollama (no key needed by Ollama, but a placeholder value is required here)
BOOKVOX_LLM_API_KEY=ollama
BOOKVOX_LLM_MODEL=llama3.1
BOOKVOX_LLM_BASE_URL=http://localhost:11434/v1

# Anthropic
BOOKVOX_LLM_PROVIDER=anthropic
BOOKVOX_LLM_API_KEY=...
BOOKVOX_LLM_MODEL=<model id>
```
Keys stay on the server; the browser never sees them. Add a new provider by implementing `LLMProvider`
(`backend/app/services/llm.py`, one `complete()` method) and registering it in `build_llm`.

### Configure text-to-speech

* **Default: browser voices** (Web Speech API). Free, no setup. These are your operating system's voices, **not neural voices**.
  Which languages work depends on the voices installed on your device. The player tells you when no installed voice matches the book's language and lets you override the narration language.
* **Neural voices (optional):** set `BOOKVOX_TTS_PROVIDER=openai_compatible` with `TTS_API_KEY`, `TTS_MODEL`, `TTS_VOICES`
  (comma-separated) and, if you know them, `TTS_LANGUAGES`. The server calls `POST {base}/audio/speech`. Language support is
  **not assumed**: the UI reports only what you declare. Neural voices cannot report word boundaries, so highlighting is per sentence
  (browser voices add word-level highlighting where the browser supports it).
  Add another provider by implementing `TTSProvider` (`backend/app/services/tts.py`).

### OCR for scanned PDFs

Install Tesseract plus language data (`tesseract-ocr-hin`, …). Scanned books show **Needs OCR** → *Run OCR* in the app.

## How the AI stays grounded and cheap

* The **whole book is never sent** to the model. Each request carries a budgeted excerpt (selection / paragraph / page / chapter,
  condensed with a visible notice when long) or the top-ranked FTS5 chunks for chat (≈5.5k characters max).
* Prompts require two labelled parts: **From the book** vs **Additional explanation**, forbid invented facts/citations, and instruct the
  model to say when the excerpt is insufficient.
* Explanations are cached by (book, text hash, language, depth, action, model); chat history sent to the model is capped to 6 turns.
* Hinglish = conversational Hindi in Roman script with technical terms kept in English.

## API

Interactive docs at **`/api/docs`**. Errors are always `{"error": {"code", "message", "details"}}`.

| Method & path | Purpose |
|---|---|
| `POST /api/books/upload` · `GET /api/books` · `GET/DELETE /api/books/{id}` | Upload (202, or 200 `duplicate`), list (search/sort/filter/paginate), get, delete |
| `GET /api/books/{id}/pages?start&limit` · `/paragraphs/{idx}` · `/chapters` · `/search?q` · `/file` | Content, outline, search, original PDF |
| `POST /api/books/{id}/ocr` | Re-extract a scanned book with Tesseract |
| `GET/PUT /api/books/{id}/progress` | Reading page + audio position |
| `GET/POST/DELETE …/bookmarks`, `…/notes` (+`PUT`), `…/highlights` | Annotations |
| `POST …/explain` · `…/summarize` · `…/chat` · `GET/DELETE …/chat/history` | AI |
| `GET /api/config` · `GET /api/health` · `POST /api/tts/synthesize` | Capabilities, health, neural TTS |

## Project layout

```
backend/app/{api,core,models,schemas,services,repositories,utils}   FastAPI, SQLAlchemy, Alembic (alembic/), PyMuPDF
backend/tests/                                                      pytest suite
frontend/src/{pages,features,components,hooks,services,stores,utils,types}
  features/audio   engine.ts (narration pipeline) · providers/{browser,server}.ts · PlayerBar
  features/reader  TextView · PdfView · LeftPanel · selection actions
  features/ai      Explain + Chat panels
frontend/tests/{unit,integration}                                   Vitest
scripts/run-integration.sh                                          full-stack test harness
```

## Testing

```bash
make test           # backend pytest + frontend vitest
make lint           # ruff · tsc · eslint
make build          # production frontend build
make integration    # real backend + stub LLM + real frontend client/engine/pages over HTTP, with a backend restart
make check          # everything above
```

`make integration` starts the real FastAPI server and a stub OpenAI-compatible LLM, then runs the frontend's actual API client,
audio engine and React pages against them, restarts the backend mid-run, and verifies that progress, annotations, chat history, the FTS index
and the explanation cache all survive.

## Known limitations (read these)

* **Not verified in a real browser.** Everything is covered by jsdom component tests and live-server integration tests, but actual
  pixel rendering, CSS animations, real speech output and PDF.js canvas rendering were **not** exercised in Chrome/Firefox during development. Please do a visual pass.
* **Narration highlighting on the PDF page view is best-effort** (matching spoken text to PDF text-layer fragments); the Text view is exact.
* Highlights are stored as text + paragraph and rendered in the Text view, not as PDF rectangles.
* Web Speech API behaviour varies by browser/OS (voice list, word-boundary events, background-tab throttling). Pausing re-speaks the current sentence on resume.
* The real LLM/TTS providers are tested against mocked HTTP and a stub server, **not** live vendor APIs. Hinglish output quality depends on your model.
* Docker files were verified by replicating their build steps, **not** by running Docker.
* Developed and tested on **Python 3.12**; dependencies are version ranges that should install on newer Pythons but 3.14 was not tested.
* Single-user by design: no authentication (the architecture keeps routes/services/repositories separated so it can be added), and the rate limiter is per-process in memory.
