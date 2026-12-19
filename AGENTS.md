# AGENTS.md — Brévane Simply Engineering & Orchestration Guide

This repository contains **Brévane Simply**, built during the **Kaoly Hackathon 2026** (19 December 2026, Paris) for **Brévane Froid & Cuisine SAS** (synthetic 150-staff commercial refrigeration & kitchen SME under *procédure de sauvegarde* until 30 June 2027).

Visual architecture: [orchestration.svg](docs/assets/orchestration.svg) · [orchestration.mmd](docs/assets/orchestration.mmd) · [orchestration.dot](docs/assets/orchestration.dot).

---

## 1. Non-Negotiable Guardrails

1. **Hosted cloud first (no local setup, no login wall):** Every feature runs on https://brevane-simply.vercel.app (`cdg1`) with a 1-click role switcher (`Field` · `Operations` · `Management` · `Guided tour`). Never hardcode `localhost` or `127.0.0.1` URLs.
2. **Real execution, zero fabricated data:** Every metric, queue item, timeline, and chart reads from the versioned snapshot built directly from `data/`. Distinguish *observed*, *inferred*, *declared*, and *scenario* values everywhere.
3. **100% synthetic data:** Never send emails, SMS, or calls to any address or phone number in `data/`. Email dispatch in `Summary & email` is an approval-gated preview using RFC 2606 `.invalid` recipients plus copy / `mailto:`.
4. **Deterministic authority boundary:** Models may transcribe, answer grounded questions, suggest structured facts, or draft summaries — **they never set a price, approve a spend, or mutate an ERP/schedule**. All tariffs, coverage checks, warranties, F-Gas rules, repeat-visit flags, and safeguard caps live in deterministic TypeScript under `web/src/rules/`.
5. **Safeguard constraints:** 0 hiring, 0 layoffs, no Capex above `€10,000` excl. VAT without administrator (Me Claire Dorval) approval. Setup (`€9,500`) sits below the threshold while explicitly noting major spend remains subject to approval.
6. **Paris + Lyon parity:** Always handle both Gennevilliers (Sellsy/Sage) and Vénissieux (EBP) exports cleanly.
7. **Secrets & privacy:** Never commit keys, cookies, or tokens. Server logs record only operation, status, latency, and a 12-char SHA-256 input digest — never raw customer notes or transcripts.

---

## 2. Build-Time Multi-Agent Orchestration

We structured development as a **Forward-Deployed Engineering** workflow using a single **Coordinator** and **strictly disjoint parallel tracks** (`Owned_i ∩ Owned_j = ∅`) so concurrent agents never edit the same file:

1. **Phase 0 — Parallel Discovery & Frozen Shared Contracts:**
   - Launch 4 read-only `research` scouts in parallel (*Product & CEO ROI*, *UI/UX design system*, *Perf, security & RLS*, *Architecture & DRY*) to map constraints before writing code.
   - Lock TypeScript schemas and shared helpers (Coordinator only) before any parallel writes: `web/src/contracts/{call,http,workbench,events,snapshot,policy}.ts`, `web/src/rules/compress.ts`, `web/src/rules/pricing.ts`, and additive SQL migrations under `supabase/migrations/`.
   - Publish exact prop signatures for every shared UI primitive imported across tracks.
2. **Phase 1 — Parallel Build Tracks (disjoint file scopes):**
   - **Track 1 · Backend, Gemini & Compression:** API routes (`/api/chat`, `/api/summarize`, `/api/ingest`, `/api/transcribe`, `/api/live/*`), session-scoped quotas, lock-free reads, token compression wiring, and usage telemetry.
   - **Track 2 · Design System & Shell:** Light editorial theme tokens, vector favicon (`web/src/app/icon.svg`), Radix primitives (`SearchPicker`, `Select`, `Slider`, `Switch`, `Disclosure`), zero-dependency QR encoder (`qr.tsx`), `FlowStepper`, `AiLogDrawer` (`History & activity`), `ProfileMenu`, `SummaryEmailModal`, and `Shell`.
   - **Track 3 · Field, Voice & Camera:** `gemini-4-live` full-duplex reliability fixes, pre-`await` camera acquisition, `16×12` luminance frame-diff compression, live EN/FR switching (`setLocale`), instant text chat with driving safety banner, `120 s` silent click-to-toggle dictation with auto-review, and work-order UI.
   - **Track 4 · Operations:** 4-queue memoization, `QueueBreakdownBar`, `Paper vs Simply` timeline, deep links (`?case=`, `?thresholds=1`), gas-less unit guard, and 3-decision `Threshold replay`.
   - **Track 5 · Management & Guided Tour:** 6 editorial SVG charts, printable 2-page Court Brief (`@media print`), ROI/payback formulas, and the **Brévi** interactive tour companion + floating progress bubble.
   - **Track 6 · Docs, Flowchart & Pipeline:** `pipeline/reconcile.py` parity fix, `README.md`, and synchronized `orchestration.{mmd,svg,dot}` diagrams.
3. **Phase 2 — Single-Owner Integration & Release Gate (Coordinator only):**
   - Only the coordinator runs `pnpm install`, `pipeline.build`, `pnpm build`, SQL migrations, `git`, and Vercel CLI deploys.
   - Resolve cross-track edges (e.g., deduplicating global `⌘K` listeners, aligning container gutters).
4. **Phase 3 — Independent Audit & Live QA:**
   - **Read-only Janitor / Reviewer subagent:** Audits the full diff for runtime races, hydration mismatches, security/quota gaps, and stray files before pushing.
   - **Browser QA subagent:** Verifies the live Vercel URL on desktop (`1440×900`) in light editorial mode (0 console errors, 0 horizontal overflow, 0 native `<select>`).
   - **Live API & WebSocket smoke test:** Verifies concurrent sessions, ephemeral token grants, `gemini-4-live` `setupComplete` + PCM audio output, `/api/transcribe` (FR/EN + silence), `/api/chat` (EN/FR switching + proactive clarification), `/api/ingest`, `/api/summarize`, and Postgres persistence.

---

## 3. Models, Algorithmic Compression & Tools

| Component | Model / Engine | Role & Reason |
| --- | --- | --- |
| Live bilingual voice & vision | `gemini-4-live` (`Sulafat`, `v1beta`) | Low-latency duplex audio + 1 fps camera via ephemeral tokens. Configured with `temperature: 0.2`, `proactiveAudio` only, `maxOutputTokens: 1024`, `START_SENSITIVITY_LOW` / `END_SENSITIVITY_LOW`, `TurnCoverage.TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO`, `contextWindowCompression` (`slidingWindow`), instant EN/FR switching (`setLocale`), and proactive clarification. |
| Fact extraction, instant text & summaries | `gemini-helium` (`thinking_level: minimal`, `temperature: 0.2`) | Fast structured JSON extraction (verified server-side against exact verbatim substrings with decimal-safe negation scoping), instant EN/FR text replies (`/api/chat`) with proactive clarification over guessing, and audience-tailored summaries (`/api/summarize`), each with a deterministic fallback. |
| Silent dictation (STT) | `gemini-transcribe-1` | Primary verbatim bilingual (`en-US`, `fr-FR`) transcription for 16 kHz mono WAV notes up to `120 s` (`3.84 MB`, safely under Vercel's `4.5 MB` serverless body limit). Never speaks aloud; returns empty text on silence. |
| Deterministic guide voice | Kokoro 82M (Apache 2.0, offline) | Pre-rendered EN (`af_heart`) and FR (`ff_siwis`) MP3 clips (lazy-loaded on demand) so the offline/no-quota fallback still speaks naturally without shipping model weights. |
| Token compression | `web/src/rules/compress.ts` + `web/src/client/camera.ts` | Deterministic `prune + net-positive alias + tabular` packing (only emits `@k` alias legends when repeated key savings exceed legend overhead), sliding-window turn digest, and `16×12` luminance MAD frame-diff gating on camera streams (`mad < 4` skipped until `5 s` heartbeat). |
| External live data | Open-Meteo Forecast API | Live branch temperature on `Field` & `Management` (cached, 5 s timeout, town-centre coordinates only — zero PII leaves the server). |

---

## 4. Runtime Trust Boundaries

- **Storage & RLS:** Supabase Postgres (`simply_private` schema, **11/11 tables** with Row Level Security enabled, zero direct table grants to `anon`/`authenticated`/`service_role`). All reads and mutations flow through a single `SECURITY DEFINER` RPC (`public.simply_rpc`) with fixed `search_path = ''`.
- **Quotas & polling:** Per-session hashed visitor quotas (`supabase/migrations/202612190002_quota.sql`) prevent shared venue Wi-Fi NAT from blocking concurrent users while enforcing global per-minute caps across `voice`, `transcribe`, `extract`, `chat`, and `summarize`. `read` polling is lock-free (`workspace()` caps returned `usage` to the latest `200` entries).
- **Audio barge-in discipline:** Local microphone spikes never set `discard = true` to drop an active server turn. A conservative soft-duck (`400 ms` onset grace, `>= 260 ms` sustained loud speech) temporarily lowers playback gain; only Gemini's neural VAD (`content.interrupted`) or an explicit user **Interrupt** click stops the turn (guarded by a `1500 ms` auto-clear timer).
- **Telemetry & auditability:** Every AI run logs `operation`, `model`, `latencyMs`, `inputTokens`, `outputTokens`, `cachedTokens`, `rawChars`, `compressedChars`, `savedPct`, `compressionMethod`, estimated `costUsd`, `status`, and a 12-char SHA-256 `inputHash`. Telemetry write failures use `recordUsageSafe` so a logging hiccup never discards a succeeded model response. Saved conversation transcripts stay strictly in browser `sessionStorage` (cleared on **Reset workspace**) and are never written to Postgres or server logs.

---

## 5. Data Quirks & 2026 Business Rules

- **Lyon exports** (`clients_lyon_ebp.csv`, `factures_lyon_ebp.csv`, `interventions_lyon.csv`): `;` delimiter, `utf-8-sig` BOM, French decimal commas (`1 140,00`, including `charge_kg` for Lyon rows in `parc_equipements.csv`), mixed dates (`dd/mm/yy` and `dd/mm/yyyy`), mixed durations (`1h16`, `0h34`, `45`), and 3-letter technician initials disambiguated via `site == "Vénissieux"`.
- **SIRET joins:** Strip all whitespace before deduplication or cross-branch matching.
- **Schedule window:** `2024-12-01` → `2026-11-30` history + `2026-12-01` → `2026-12-05` active schedule (`190` jobs).
- **Attachment stubs:** `messagerie/courriels.jsonl` stores filenames only (no binaries on disk).
- **Tariffs & cutoffs (2026, excl. VAT):** Out-of-contract travel `€79` IDF / `€69` Lyon; labour `€92/h` IDF / `€86/h` Lyon (started half-hour, 1 h minimum); leak test `€145` / `€135`. Return visits never bill travel. Unbilled reports expire after **6 weeks (42 days)**. Manufacturer warranties: **24 months** (Polarys, Glacéo, Vulcane) / **12 months** (Frigonord, Thermaline, Inoxa, Kalda), **60-day** claim window, credit = `buy_price_ht + €65` labour, consumables excluded.

---

## 6. Reproducible Toolchain & Verification

Always use `uv` (Python) and `pnpm` (Node/Next.js) — never bare `pip` or `python`.

```sh
# Python pipeline & data checks (repo root)
uv sync --locked
uv run --locked ruff check pipeline tests
uv run --locked ruff format --check pipeline tests
uv run --locked pytest -q
uv run --locked python -m pipeline.build --profile full --check

# Web checks & production build (web/)
pnpm --dir web install --frozen-lockfile
pnpm --dir web format:check
pnpm --dir web typecheck
pnpm --dir web lint
pnpm --dir web test
pnpm --dir web build

# Pre-submission check
uv run --no-project python scripts/check_submission.py --url https://brevane-simply.vercel.app
```
