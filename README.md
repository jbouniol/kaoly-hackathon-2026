# Brévane Simply

**Team:** Brévane Simply Team

**[Live app](https://brevane-simply.vercel.app)** · **[Pitch deck](https://brevane-simply.vercel.app/pitch.html)** · **[Guided tour](https://brevane-simply.vercel.app/demo)** · **[Orchestration chart](docs/assets/orchestration.svg)** · **[AGENTS.md](AGENTS.md)** · **[Mermaid](docs/assets/orchestration.mmd)** · **[Graphviz DOT](docs/assets/orchestration.dot)**

**Should Dylan drive back to the school on Friday?** The Lyon schedule says an ice machine is waiting for a control board. A paper work order says it was already replaced. Simply puts both records in front of the technician and dispatcher before anyone sends another part.

## Client context (Brévane Froid & Cuisine SAS)

| Indicator | Verified fact | Source |
| --- | --- | --- |
| Active headcount | **150** staff (`117` Gennevilliers / `33` Vénissieux) | [Org chart](data/documents/organigramme.md) |
| Revenue | `€12.21m` (2024) → `€13.08m` (2025) → **`€14.15m`** (2026 forecast) | [Simplified accounts](data/documents/comptes_simplifies_2024-2026.md) |
| EBE (EBITDA) | `+€120k` (2024) → `+€50k` (2025) → **`−€50k`** (2026 forecast) | [Simplified accounts](data/documents/comptes_simplifies_2024-2026.md) |
| Net income | `−€180k` (2024) → `−€410k` (2025) → **`−€660k`** (2026 forecast) | [Simplified accounts](data/documents/comptes_simplifies_2024-2026.md) |
| Safeguard procedure | Opened **14 Oct 2026** (Me Claire Dorval) · plan deadline **30 Jun 2027** · target **`~+€1m/yr`** | [Safeguard memo](data/documents/procedure_sauvegarde_2026-10.md) |
| Strict constraints | **0** hiring · **0** layoffs · Capex **`≤ €10k`** without Me Dorval | [Safeguard memo](data/documents/procedure_sauvegarde_2026-10.md) |

## Try it in 60 seconds

Start with the interactive **[Brévi guided tour](https://brevane-simply.vercel.app/demo)** or open the **[live app](https://brevane-simply.vercel.app)** directly in the cloud — no local setup, application account, or microphone is required. Keep the same tab as you switch roles:

1. **Field** · Open Dylan’s visit to **Self Lycée Jean Moulin Sud 20**.
   - **Call companion**: bilingual **EN/FR** live voice helper with optional `1 fps` camera support (and a deterministic offline guide when live quotas are off).
   - **Instant text**: quick grounded reply for parked-vehicle questions *(driving safety notice: only read or type when safely parked)*.
   - **Dictate (`120 s`)**: click-to-start silent voice transcription (`en-US` / `fr-FR`) that auto-opens review, or choose **Type work order** and enter `Check the board before leaving`.
   - **Review & confirm**: **Review my note** runs optional grounded extraction to propose facts; **Enter details manually** bypasses AI completely. Check every field and select **Confirm work order**. Use **QR pairing** to link a companion device on the same session.
2. **Operations** · Browse the four prioritized queues, inspect the **Paper vs Simply** timeline comparing the paper work order with the schedule, then select **Hold** (or approve/reject) with a mandatory reason. Explore **Thresholds & replay** across three decisions, inspect the timestamped audit log, or select **Export log**.
3. **Management** · View the cash/profit **bridge waterfall**, the **ROI strip**, and **Print court brief** formatted for Me Dorval. Open **History** to inspect saved calls, text chats, context compression, and usage metrics, and generate **summaries & approval-gated email** briefings.

In **Observation · this device**, decisions stay in the browser. The role switcher changes views, not permissions. The app does not contact customers, issue invoices, or write to an ERP.

## What the records show

[Paris uses mobile reports; Lyon still rekeys paper](data/documents/deploiement_app_terrain_2025-10.md). The order in which work reaches the office matters:

| Evidence | What a dispatcher can conclude |
| --- | --- |
| [1–5 December 2026 schedule](data/interventions/interventions_planifiees.csv) | 190 jobs across both branches: 16 in progress, 131 scheduled, and 43 waiting for parts. [Dylan’s return](data/interventions/interventions_planifiees.csv#L158) is one of those 43. |
| [20 November diagnosis](data/interventions/interventions_lyon.csv#L12800) and [23 November repair](data/interventions/interventions_lyon.csv#L12818) | The repair was entered on 24 November, **five days before** the diagnosis was entered. The machine, symptom, and [part used](data/interventions/pieces_utilisees.csv#L8746) match. No explicit link proves this is the same incident. |
| [Warehouse stock](data/stock/stock_magasins.csv#L143) | The board has zero units in Lyon and three in Gennevilliers. Check the earlier repair before transferring stock. |

## Models, Compression & Telemetry

All AI components are optional, server-gated, and separated from deterministic 2026 pricing, coverage, warranty, F-Gas, repeat-visit, and governance rules. A technician’s note cannot set a price or authorize an action.

| Model / Engine | Role | Key safeguards |
| --- | --- | --- |
| `gemini-4-live` | Real-time bilingual voice + `1 fps` camera (**Call companion**) | `temperature: 0.2`, `proactiveAudio` only (no spurious video-triggered repeats), `contextWindowCompression`, tuned low-sensitivity VAD (`700 ms`), instant EN/FR switch + `setLocale`, proactive clarification, ephemeral tokens, database-backed quotas |
| `gemini-helium` | Grounded JSON fact extraction, **Instant text** reply, structured job & executive summaries | `thinking_level: minimal`, `temperature: 0.2`, proactive clarification over guessing, strict server-side citation verification, deterministic fallback |
| `gemini-transcribe-1` | Primary silent bilingual verbatim transcription for recorded WAV notes (`120 s`) | `≤ 4 MB` 16 kHz mono WAV, `20 s` timeout, empty text on silence; manual typing always available |
| **Kokoro 82M** (Apache 2.0) | Offline-rendered EN (`af_heart`) & FR (`ff_siwis`) MP3 clips for the deterministic guide fallback | Prepared offline via [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx); no model weights deployed; browser speech synthesis fallback |

- **Algorithmic token compression**: deterministic `prune + net-positive alias + tabular` packing, sliding-window turn digest (last 6 turns), and `16×12` luminance frame-diff gating on camera streams — trimming structured prompt size (~4–7% on single compact briefs, >20% on repeated lists) and skipping unchanged video frames.
- **Telemetry & audit logging**: every AI run records operation, latency, token counts, compression ratio, SHA-256 input digest, and estimated cost. Saved call/chat transcripts stay strictly in browser `sessionStorage` (cleared on **Reset workspace**); **no raw transcripts are persisted server-side**.
- **100% synthetic data**: all Brévane records are synthetic. Email dispatch is an **approval-gated preview** (RFC 2606 `.invalid` recipients plus copy / `mailto:`) and never emails external addresses.

## Build & Operations

![AI orchestration and runtime architecture for Brévane Simply: build-time agent engineering on top and live runtime workflow below.](docs/assets/orchestration.svg)

Source formats: [Mermaid (`orchestration.mmd`)](docs/assets/orchestration.mmd) · [Graphviz DOT (`orchestration.dot`)](docs/assets/orchestration.dot)

Python compiles a versioned snapshot from the 20 synthetic French exports (`pipeline/`). Next.js reads that snapshot on the server on Vercel (`cdg1`). Optional multimodal extraction proposes facts for review after algorithmic compression; manual entry works independently. TypeScript rules determine rates, coverage, warranties, F-Gas checks, and review requirements, while Supabase Postgres enforces RLS (11/11), RPC-only access, QR pairing, and session-scoped quotas.

## Service proposal

Brévane’s [safeguard plan](data/documents/procedure_sauvegarde_2026-10.md) requires better cash flow with the existing team. The [contract register](data/contrats/contrats_maintenance.csv) has **223** rows marked `échu non renouvelé`, totalling **€306,260** in annual fees (a review list, not recovered revenue; terminated contracts are excluded).

[Proposed terms](web/src/features/direction/offer.tsx), excl. VAT:

- **Setup:** **€9,500** *(below the €10,000 capex threshold requiring Me Dorval’s sign-off; 50% at launch, 50% at D+15)*
- **Monthly subscription:** **€3,900/month** for both branches *(€46,800/year — less than one refused fully loaded hire)*
- **Variable fee:** **5%** of additional net cash collected on eligible recovered invoices, renewals, and warranty claims, reconciled by finance and **capped at €40,000** *(faster payment alone earns no fee)*
- **Year one total:** **€56,300–€96,300** excl. VAT. No return is guaranteed; major spending remains subject to approval.

## Reproduce the checks

The app is deployed publicly at [brevane-simply.vercel.app](https://brevane-simply.vercel.app) with no local setup required. To verify the snapshot, tests, and production build from a fresh clone, use `uv` (Python 3.11+), Node.js 22.14+, and the `pnpm` version pinned in [web/package.json](web/package.json):

```sh
git clone https://github.com/jbouniol/kaoly-hackathon-2026.git
cd kaoly-hackathon-2026
uv sync --locked
uv run python -m pipeline.build --profile full
uv run pytest -q
pnpm --dir web install --frozen-lockfile
pnpm --dir web run data:derive
pnpm --dir web lint
pnpm --dir web typecheck
pnpm --dir web test
pnpm --dir web build
```

Vercel uses `web` as its project root (`cdg1`). Generate the snapshot before deployment; the `data:derive` pre-build step applies the TypeScript rules to that snapshot to produce billing aggregates, invoice price checks, and the vehicle kit plan. The manual workflow needs no provider keys; keep optional credentials strictly on the server.

The English and French Kokoro 82M recordings are already included. To refresh them after changing the guide, install FFmpeg with `libmp3lame`, download `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the [model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) outside the repository, then run `uv run --python 3.12 scripts/render_voice.py /path/to/weights` from the repository root.

### Repository map

| Start here | Purpose |
| --- | --- |
| [Data dictionary](data/SCHEMA.json) · [Pipeline](pipeline/) | French source formats, dates, amounts, reconciliation, and branch identifiers |
| [Migrations](supabase/migrations/) | Supabase Postgres schema, RLS policies, RPCs, and session-scoped quotas |
| [Schemas](web/src/contracts/) · [Rules](web/src/rules/) | Zod validation, pricing, coverage, warranties, F-Gas, and review policy |
| [Server & Gemini](web/src/server/) · [Routes](web/src/app/) | Ephemeral tokens, extraction, compression, API handlers, and [guided tour](web/src/app/demo/page.tsx) |
| [Views](web/src/features/) · [UI](web/src/ui/) | Field, Operations, Management, and Demo React components |
| [Data tests](tests/data/) · [Web tests](web/tests/) | Source checks, rules, and regression cases |
