# Brévane Simply

**[Live app](https://brevane-simply.vercel.app)** · **[Guided tour · 1 min 45 s](https://brevane-simply.vercel.app/demo)** · [Build & Operations](docs/assets/orchestration.svg) · [Mermaid source](docs/assets/orchestration.mmd)

**Should Dylan drive back to the school on Friday?** The Lyon schedule says an ice machine is waiting for a control board. A paper work order says it was already replaced. Simply puts both records in front of the technician and dispatcher before anyone sends another part.

## Try it in 60 seconds

[Open the work order](https://brevane-simply.vercel.app) and keep the same browser tab as you change roles. No application account or microphone is required.

1. **Field** · Open Dylan’s visit to **Self Lycée Jean Moulin Sud 20**. Select **Try without microphone** or, if dictation is unavailable, **Type work order**. Type `Check the board before leaving` or your own note. **Review my note** asks the optional extraction service to suggest facts. To skip it, select **Enter details manually**. If extraction is disabled, **Complete work order** opens manual entry directly. Check the facts and select **Confirm work order**.
2. **Operations** · In the **Field** queue, compare the work order and schedule. Select **Hold**, give a reason and confirm. Check the timestamped log or select **Export log**.
3. **Management** · Find that reason on the selected job. The original schedule is unchanged. A review is neither a cancelled trip nor a saving.

In **Observation · this device**, decisions stay in the browser. The role switcher changes views, not permissions. The demo does not contact customers, issue invoices or write to an ERP.

### Hands-free guidance

**Call companion** is separate from **Dictate work order**. Guided mode uses fixed rules to answer questions about the selected job in **English or French** — it detects the language of each turn and replies in kind, with an `EN / FR` toggle to switch the browser’s speech recognizer (`en-US` / `fr-FR`, since browser speech recognition listens in one language at a time). Tap a topic or type without a microphone. The microphone requires explicit consent; your browser may send audio to its speech service. You can interrupt a reply at any time.

The guide selects each answer from the current job at runtime. Matching English (`af_heart`) and French (`ff_siwis`) audio clips are prepared offline with [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0) and [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx). Only the selected MP3 is requested. No microphone recording or customer note is used to generate these clips. The device’s local speech synthesizer is a fallback if a clip cannot start.

Neither the work order nor the log includes a conversation transcript. Free-form conversation requires server-side quotas backed by a database and stays off without one.

## What the records show

[Paris uses mobile reports; Lyon still rekeys paper](data/documents/deploiement_app_terrain_2025-10.md). The order in which work reaches the office matters:

| Evidence | What a dispatcher can conclude |
| --- | --- |
| [1–5 December 2026 schedule](data/interventions/interventions_planifiees.csv) | 190 jobs across both branches: 16 in progress, 131 scheduled and 43 waiting for parts. [Dylan’s return](data/interventions/interventions_planifiees.csv#L158) is one of those 43. |
| [20 November diagnosis](data/interventions/interventions_lyon.csv#L12800) and [23 November repair](data/interventions/interventions_lyon.csv#L12818) | The repair was entered on 24 November, **five days before** the diagnosis was entered. The machine, symptom and [part used](data/interventions/pieces_utilisees.csv#L8746) match. No explicit link proves this is the same incident. |
| [Warehouse stock](data/stock/stock_magasins.csv#L143) | The board has zero units in Lyon and three in Gennevilliers. Check the earlier repair before transferring stock. |

## Service proposal

Brévane’s [safeguard plan](data/documents/procedure_sauvegarde_2026-10.md) calls for better cash flow with the existing team. The [contract register](data/contrats/contrats_maintenance.csv) has **223** rows marked `échu non renouvelé`, totalling **€306,260** in annual fees. This is a review list, not recovered revenue. Terminated contracts are excluded.

[Proposed terms](web/src/features/direction/offer.tsx), excl. VAT: **€9,500 setup + €3,900/month** for both branches. The variable fee is 5% of additional net cash collected on eligible recovered invoices, renewals and warranty claims, reconciled by finance and capped at €40,000. Faster payment alone earns no fee. **Year one: €56,300–€96,300.** No return is guaranteed; major spending remains subject to approval.

## Build & Operations

![Parallel data and policy analysis, shared schemas, three development tracks and release checks. At runtime, technicians confirm facts, operations reviews evidence and management sees the decision.](docs/assets/orchestration.svg)

Python prepares a versioned snapshot from the synthetic French exports. Next.js reads that snapshot on the server. Optional multimodal extraction proposes facts for review; manual entry works independently. TypeScript rules determine rates, coverage and review requirements. A technician’s note cannot set a price or authorize an action.

## Reproduce the checks

Use `uv` with Python 3.11+, Node.js 22.14+ and the pnpm version pinned in [web/package.json](web/package.json). Start from a fresh clone:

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

Vercel uses `web` as its project root. Generate the snapshot before deployment. The `data:derive` pre-build step applies the TypeScript rules to that snapshot to produce billing aggregates, invoice price checks and a vehicle kit plan. Run it before type checking; the production build repeats it. The manual browser workflow needs no provider keys. Keep optional credentials on the server.

The English and French recordings are already included. To refresh them after changing the guide, install FFmpeg with `libmp3lame`, download `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the [model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) outside the repository, then run `uv run --python 3.12 scripts/render_voice.py /path/to/weights` from the repository root. No model weights are deployed.

| Start here | Purpose |
| --- | --- |
| [Data dictionary](data/SCHEMA.json) · [Pipeline](pipeline/) | French source formats, dates, amounts and branch identifiers |
| [Schemas](web/src/contracts/) · [Rules](web/src/rules/) | Zod validation, pricing, duplicate checks and review policy |
| [Routes](web/src/app/) · [Views](web/src/features/) | Next.js and React screens, including the [guided walkthrough](web/src/app/demo/page.tsx) |
| [Data tests](tests/data/) · [Web tests](web/tests/) | Source checks, rules and regression cases |
