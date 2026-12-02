# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Knowledge workers, compliance officers, engineers, and tenant administrators inside regulated organizations using laptops, desktops, and mobile phones to search internal documentation, manage access permissions, test prompt safety, and audit retrieval quality.

> Note: Product record synthesized from the repository implementation (`frontend/src/`, `backend/src/`) and the explicit user design brief.

## Product Purpose

Knowra is a multi-tenant enterprise Retrieval-Augmented Generation (RAG) workbench built for verifiable answers. Rather than surfacing unverified LLM completions, every answer is paired with exact source citations, parent-document context, numerical claim checks, role-based document access control, and prompt-injection/PII guardrails.

## Positioning

Evidence-grounded retrieval with deterministic citation verification and hard tenant/RBAC boundaries—making source provenance, grounding scores, ingestion telemetry, and adversarial defense directly inspectable rather than hiding behind decorative "AI" chrome.

## Operating Context

- **Ask (`NeuralChatView` -> Ask):** Multi-turn grounded Q&A with SSE token streaming, document-scope filtering, numbered citation chips, and pass/warn grounding scores.
- **Documents (`KnowledgeVaultView` -> Documents):** Uploading (PDF, DOCX, CSV, MD, TXT), SHA-256 deduplication, ingestion pipeline tracking (`progressPercent` stages: Parse, Chunk, Embed, Index), error diagnostics, and per-document RBAC permissions.
- **Security (`SecurityConsoleView` -> Security):** Testing English/Hindi/Hinglish prompt-injection heuristics and global/Indian PII redaction (Aadhaar, PAN, phone, credit card, API secrets) with corporate contact preservation.
- **Evaluation (`TelemetryView` -> Evaluation):** Inspecting snapshot evaluation benchmarks (Recall@1, MRR, cross-tenant leakage, RBAC leakage, abstention rate), latency breakdown, and Reciprocal Rank Fusion (`k=60`) candidate resolution.
- **Public Product Overview (`LandingPageView` -> Landing):** Explaining the RAG mechanism to prospective evaluators/recruiters and letting them explore an interactive scenario simulator or sign in / create a tenant workspace.

## Capabilities and Constraints

- Existing Redux Toolkit store (`src/store/**`), existing API contracts in `src/services/api.ts`, and all `/backend/**` code stay intact (additive read-only helpers in `api.ts` such as single-document job polling are permitted).
- Authentication relies on tenant slug, email, password, JWT storage in `localStorage`, and 1-click RBAC preset fill (`SuperAdmin`, `Engineer`, `HR Lead`).
- Telemetry evaluation numbers (`100% Recall@1`, `1.00 MRR`, `5 of 5 golden test queries`) are snapshot benchmarks from `backend/src/tests/rag-evaluation.test.ts` and `db-integration-rbac.test.ts`—never mislabeled as live streaming production metrics.
- Single-document backend endpoint (`GET /api/v1/documents/:id`) returns `ingestionJobs` with `progressPercent` (10, 30, 50, 70, 85, 100) updated by `backend/src/services/ingestion/worker.ts`.

## Brand Commitments

- Name: **Knowra** (replace legacy marketing labels like "Enterprise OS", "Neural", "Quantum", and "Intelligence" with concrete product terminology).
- Plain-language workspace navigation: **Ask**, **Documents**, **Security**, **Evaluation**.
- Aesthetic direction pinned by user brief: an evidence workbench (legal/research tool meets developer console), calm, dense, typographic, hairline 1px borders, neutral graphite surfaces, non-cyan/blue/purple accent, dark and light themes with toggle.

## Evidence on Hand

- `backend/src/tests/rag-evaluation.test.ts` & `backend/src/tests/db-integration-rbac.test.ts` (snapshot evaluation benchmark metrics).
- `backend/src/services/ingestion/worker.ts` (real `progressPercent` milestones).
- `backend/src/services/security/guardrails.ts` (real English/Hinglish injection signatures & Indian PII redaction patterns).
- `frontend/src/components/LandingPageView.tsx` interactive scenario simulator data (3 preset scenarios: HR policy, Kubernetes/ArgoCD, Hinglish/Aadhaar guardrail).

## Product Principles

1. Evidence and provenance lead; never decorate answers with generic AI tropes.
2. Honest labeling: distinguish static benchmark snapshots from live database state.
3. Full parity across viewports (320px phone to 1920px desktop) and keyboard/screen-reader accessibility.
4. Expose real backend telemetry (like ingestion `progressPercent` stages) rather than opaque status badges.

## Accessibility & Inclusion

- WCAG AA contrast in both dark and light themes.
- 44px minimum touch targets, 16px form inputs on mobile to prevent iOS auto-zoom, `100dvh` with `env(safe-area-inset-*)`, visible keyboard focus rings, `aria-live="polite"` for streaming output, and `prefers-reduced-motion` support.
