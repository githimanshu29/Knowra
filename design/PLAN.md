# Knowra UI Overhaul — Phase 0 Audit & Implementation Plan

> Audited all 17 source files in `frontend/src/` (5,418 total lines across TypeScript/TSX/CSS) and `backend/src/controllers/document.controller.ts` + `backend/src/services/ingestion/worker.ts`.

---

## 1. Root Cause Audit Summary

| Audit Metric | Verified Value in Codebase |
| --- | --- |
| Total inline `style={{}}` occurrences in `frontend/src/` | **542** across 10 JSX/TSX files (`LandingPageView` 188, `TelemetryView` 76, `KnowledgeVaultView` 57, `NeuralChatView` 57, `AuthModal` 40, `PermissionsModal` 34, `SecurityConsoleView` 34, `EvidenceDrawer` 28, `CommandNavbar` 26, `App` 2) |
| Responsive `@media` rules in `frontend/src/index.css` | **0** |
| Hardcoded grid/viewport locks | `gridTemplateColumns: '280px 1fr'` and `height: 'calc(100vh - 120px)'` in `NeuralChatView.tsx:291-293` |
| Uncollapsable top bar | Single non-wrapping flex row in `CommandNavbar.tsx` (`Brand`, 4-tab capsule, tenant chip, user chip, sign-out button) |
| Overused decorative icons | `Sparkles` (CommandNavbar, AuthModal, LandingPageView, NeuralChatView, SecurityConsoleView), `Bot` (NeuralChatView, LandingPageView), `Zap` (NeuralChatView, LandingPageView, TelemetryView); `EyeOff` absent; non-semantic icons for PII |
| Dead files & unused Vite boilerplate | `frontend/src/App.css` (184 lines, unimported), `frontend/src/assets/hero.png`, `frontend/src/assets/react.svg`, `frontend/src/assets/vite.svg` (zero imports in `src/` or `index.html`) |
| Misleading / missing backend wiring | `TelemetryView.tsx:167` claims *"Verified metrics from live Neon PostgreSQL 18.6"* over hardcoded literals; `KnowledgeVaultView.tsx` ignores `ingestionJobs[].progressPercent` returned by `GET /api/v1/documents/:id` (`document.controller.ts:235`) |

---

## 2. Screen Inventory & Target Architecture

| Existing File | Target Route / View Name | Mode | Current Behavior Preserved | Key Architectural Redesign |
| --- | --- | --- | --- | --- |
| `App.tsx` + `CommandNavbar.tsx` | **App Shell** (`AppShell.tsx`) | Operate / Shell | Redux `activeView` switching (`intelligence`, `vault`, `security`, `telemetry`, `landing`), auth-gated landing view, logout, auth modal trigger | Responsive shell: 1024px+ labelled left rail + slim top bar (tenant + account dropdown + theme switch); 768–1023px icon-only rail with Radix Tooltips; <768px compact top bar + 44px safe-area bottom tab bar; logged-out top nav with mobile menu drawer. Tabs renamed to **Ask**, **Documents**, **Security**, **Evaluation**. Lazy-loaded views via `React.lazy` + `Suspense`. |
| `NeuralChatView.tsx` | **Ask** (`AskView.tsx`) | Operate | Conversation list load/select/delete, document scope filter, SSE streaming + JSON sync fallback, `[Evidence N]` clickable badges, grounding score & citations | Responsive `100dvh` layout: 280px collapsible history rail on `>=1024px`, Radix Dialog/Sheet drawer on `<1024px`. Sticky safe-area composer with 16px input, streaming toggle in Radix Popover/Switch, doc-scope select. `72ch` answer measure, numbered superscript citation chips, compact grounding meter, smart bottom auto-scroll, `aria-live="polite"`. Plain list rows for 3 starter prompts. |
| `KnowledgeVaultView.tsx` | **Documents** (`DocumentsView.tsx`) | Operate | Drag-and-drop & disk upload with progress, filter search, refresh, auto-polling on `QUEUED`/`PROCESSING`, error modal, RBAC permissions trigger, delete confirm | Table view at `>=768px` (name, type + extension tag, status/progress, access, updated, actions) and stacked cards below `768px`. Compact keyboard-accessible dropzone. Polls `GET /api/v1/documents/:id` for active `QUEUED`/`PROCESSING` docs to render 4-step pipeline stepper (**Parse -> Chunk -> Embed -> Index**) driven by `progressPercent`. Failed jobs show inline/modal diagnostics + **Retry/Re-upload** action. Skeleton loading & clean empty state. |
| `SecurityConsoleView.tsx` | **Security** (`SecurityConsoleView.tsx`) | Operate | Live client-side regex sandbox for English/Hinglish injections + Indian/global PII redaction, 4 quick test presets | Split workbench (`lg:grid-cols-2`): prompt input + presets on left, verdict + inline redaction bars (`[PAN]`, `[AADHAAR]`, etc.) on right. Coverage & guardrail capabilities displayed as structured rule tables rather than icon cards. |
| `TelemetryView.tsx` | **Evaluation** (`TelemetryView.tsx`) | Read / Operate | 5 benchmark metric cards, 6-stage latency breakdown, 4 RRF candidate rows with live `1/(60+r_d) + 1/(60+r_s)` inspection | Single honest **Evaluation Snapshot** banner (`Snapshot from rag-evaluation.test.ts, run on 2026-11-21`). Responsive grid without orphan cards (1/2/3/5 columns). One stacked horizontal latency bar + legend. Interactive RRF candidates table with tabular numerals (`tabular-nums`). |
| `LandingPageView.tsx` | **Landing** (`LandingPageView.tsx`) | Persuade | Hero CTAs (`Create workspace`, `Sign in`), interactive 3-scenario RAG simulator (`answer`, `retrieval`, `guardrails`), comparison matrix, 3 role login preset triggers | Purpose-built evidence workbench showcase: concise 1-sentence thesis + asymmetric hero embedding the live simulator frame, one scroll-triggered SVG retrieval pipeline diagram (`Parse -> Chunk -> Embed -> Hybrid Search + RRF -> Rerank -> Cite & Verify`) using GSAP (`prefers-reduced-motion` aware), honest benchmark snapshot, security & RBAC model summary, and anchored CTA footer. Removes gradient text, floating shapes, glow spheres, and fake `Row-Level Security` copy (accurately states application-layer tenant isolation + RBAC ACLs). |
| `AuthModal.tsx` | **AuthDialog** (`AuthDialog.tsx`) | Operate | Login + Register Tenant tabs, tenant slug normalization, error/success banners, 3 quick RBAC presets | Radix `Dialog` (centered modal on desktop, full-height bottom/fullscreen sheet on mobile). Associated `<label htmlFor>`, `autocomplete` attributes, inline validation, `Eye`/`EyeOff` password reveal toggle, loading submit state. |
| `EvidenceDrawer.tsx` | **EvidenceDrawer** (`EvidenceDrawer.tsx`) | Operate / Read | Shows `documentTitle`, `documentId`, `pageNumber`, `chunkId`, `headingPath`, `sourceSnippet`, copy button, parent-context explainer | Radix `Dialog` positioned as right side-panel at `>=1024px` and bottom sheet below `1024px`. Highlights cited snippet context cleanly, tabular metadata, accessible copy feedback. |
| `PermissionsModal.tsx` | **PermissionsDialog** (`PermissionsDialog.tsx`) | Operate | Public/Restricted toggle (`updateAccessLevel`), grant permission by Role/User UUID & level (`read`/`write`/`admin`), revoke permission | Radix `Dialog` + Radix `Switch` for tenant visibility toggle + table layout with semantic role/level chips. |

---

## 3. Component & Inline-Style Migration Map

### Target Folder Structure (`frontend/src/`)
```text
src/
├── assets/
│   └── brand/
│       └── KnowraMark.tsx        # Custom geometric SVG monogram (16px / 24px / 32px)
├── components/
│   ├── ui/                       # Radix wrappers & primitives (Tailwind v4 + oklch tokens)
│   │   ├── icons.ts              # Single semantic Lucide icon map (strokeWidth=1.5, currentColor)
│   │   ├── Badge.tsx
│   │   ├── Button.tsx
│   │   ├── Dialog.tsx            # Radix Dialog (desktop modal + mobile sheet variants)
│   │   ├── DropdownMenu.tsx      # Radix DropdownMenu
│   │   ├── Progress.tsx          # Radix Progress
│   │   ├── ScrollArea.tsx        # Radix ScrollArea
│   │   ├── Skeleton.tsx
│   │   ├── Switch.tsx            # Radix Switch
│   │   ├── Tabs.tsx              # Radix Tabs
│   │   └── Tooltip.tsx           # Radix Tooltip
│   ├── layout/
│   │   └── AppShell.tsx          # Authenticated rail/bottom-bar + Logged-out top nav + ThemeToggle
│   ├── AuthModal.tsx             # Refactored with Radix Dialog + accessible inputs + password toggle
│   ├── EvidenceDrawer.tsx        # Refactored as responsive right panel / mobile bottom sheet
│   ├── PermissionsModal.tsx      # Refactored with Radix Dialog + Switch + permissions table
│   ├── NeuralChatView.tsx        # Lazy-loaded Ask workbench
│   ├── KnowledgeVaultView.tsx    # Lazy-loaded Documents table & ingestion stepper
│   ├── SecurityConsoleView.tsx   # Lazy-loaded Security test workbench
│   ├── TelemetryView.tsx         # Lazy-loaded Evaluation snapshot dashboard
│   └── LandingPageView.tsx       # Lazy-loaded Public product showcase & simulator
├── services/
│   └── api.ts                    # Existing contracts untouched + typed DocumentDetailsResponse for ingestionJobs
├── store/                        # Untouched Redux logic (except optional theme preference in uiSlice if needed, or CSS/localStorage hook)
├── index.css                     # @import "tailwindcss", @fontsource imports, @theme tokens in oklch, light/dark variables
├── App.tsx                       # React.lazy + Suspense + AppShell
└── main.tsx                      # Store provider + TooltipProvider + theme initialization
```

### Mapping Existing Inline `style={{}}` Patterns to Design System Primitives

| Legacy Pattern (542 instances) | Replacement Class / Component |
| --- | --- |
| `className="glass-panel"` + `style={{ background: 'rgba(12, 17, 30, 0.85)', border: '...', padding: '...' }}` | `<div className="rounded-lg border border-border bg-surface p-5">` (flat tonal surface, 1px hairline border) |
| `className="btn-primary"` + custom gradient/shadow inline overrides | `<Button variant="primary" size="md\|sm\|lg">` using `--color-accent` |
| `className="btn-ghost"` + inline border/color tweaks | `<Button variant="secondary\|ghost\|danger">` |
| `className="glass-input"` + `style={{ paddingLeft: '40px' }}` | `<input className="w-full rounded-md border border-border bg-surface-sunken px-3 py-2 text-base sm:text-sm text-fg placeholder:text-fg-muted focus-visible:outline-2 focus-visible:outline-accent" />` |
| `className="glass-pill"` / `.badge-*` with box-shadow glows | `<Badge variant="neutral\|grounded\|caution\|blocked\|accent">` |
| Fixed `280px 1fr` + `calc(100vh - 120px)` in `NeuralChatView` | `h-[calc(100dvh-var(--topbar-h))] lg:grid lg:grid-cols-[280px_1fr]` with collapsible rail & mobile sheet |
| `style={{ position: 'fixed', inset: 0, backdropFilter: 'blur(16px)' }}` in Modals/Drawer | `@radix-ui/react-dialog` wrapped in `ui/Dialog.tsx` with focus trapping, `Esc` close, and `backdrop-bg` |
| Dynamic progress bar width `style={{ width: `${progress}%` }}` | Radix `Progress` (`style={{ '--progress': `${progress}%` } as React.CSSProperties}`) or Tailwind + Radix `transform: translateX(...)` |

---

## 4. Identified Risks & Mitigations

1. **Redux State Continuity (`uiSlice.ts` NavigationTab values):**
   - *Risk:* Changing `NavigationTab` union (`'landing' | 'intelligence' | 'vault' | 'security' | 'telemetry'`) in `uiSlice.ts` or renaming internal action types violates *"Do not change behavior in `src/store/**`"*.
   - *Mitigation:* Keep `src/store/**` 100% untouched. Map display labels cleanly in the UI (`intelligence` -> **Ask**, `vault` -> **Documents**, `security` -> **Security**, `telemetry` -> **Evaluation**).
2. **Backend Contract Compatibility (`api.ts`):**
   - *Risk:* Breaking existing `knowraApi` signatures would break chat streaming, uploads, or auth flows.
   - *Mitigation:* Keep all existing functions and signatures intact. Add clean TypeScript interfaces (`IngestionJobItem`, `DocumentDetailsResponse`) matching `backend/src/controllers/document.controller.ts:225-254` where `getDocument(id)` returns `{ document: { ..., ingestionJobs: [...] } }`.
3. **Font Self-Hosting & Tailwind v4 Compatibility:**
   - *Risk:* Loading external Google Fonts fails offline or clashes with self-hosted requirement; Vite 8 + Tailwind v4 requires `@tailwindcss/vite` plugin cleanly configured alongside TypeScript 7 (`tsc -b`).
   - *Mitigation:* Install `@tailwindcss/vite`, `tailwindcss`, `@fontsource/source-serif-4`, `@fontsource/public-sans`, `@fontsource/jetbrains-mono` and verify `npm run lint` + `npm run build` after Phase 1 and every subsequent phase.
4. **Telemetry & Copy Honesty:**
   - *Risk:* `TelemetryView.tsx` and `LandingPageView.tsx` currently say `"PostgreSQL 18.6"` (actual Postgres version is 16 on Neon), `"Row-Level Security (RLS)"` (actual isolation is application-layer compound SQL `WHERE tenant_id = ...`), `"BM25"` (actual PostgreSQL full-text ranking is `ts_rank_cd`), and `"Gemini 1.5 Flash"` (retired and removed from backend).
   - *Mitigation:* Correct all technical copy across `LandingPageView` and `TelemetryView` to match the real codebase verified in Phase 0 (`PostgreSQL 16`, application-layer compound tenant filters + ACLs, `ts_rank_cd` cover-density ranking, `Gemini 2.0 Flash -> Flash Lite -> OpenAI gpt-4o-mini`, and snapshot benchmark labels from `rag-evaluation.test.ts`).
5. **Dual-Theme Contrast & Zero Inline Styles:**
   - *Risk:* Leaving leftover dark-only `#fff` or `#f8fafc` text breaks light mode; leaving inline styles fails the zero-inline-style constraint.
   - *Mitigation:* Audit all CSS classes in `oklch` for WCAG AA >= 4.5:1 contrast in both `.dark` and `:root` light theme, and verify zero `style={{` remains except CSS variable bindings where strictly dynamic.
