# Knowra Design System (`design/MASTER.md`)

> Synthesized from `ui-ux-pro-max` (`--variance 4 --motion 3 --density 8`), `impeccable` craft floor, and the Knowra product constraints.

---

## 1. Visual Direction & Mode

* **Aesthetic Direction:** **Evidence Workbench** — an authoritative legal/research review instrument paired with a disciplined developer console.
* **Surfaces:** Calm, dense, typographic. Flat tonal neutral-graphite elevation separated by crisp `1px` hairline borders. Zero glass blur on content panels, zero glow spheres, zero gradient text, zero floating animations.
* **Theme Support:** First-class **Dark** and **Light** modes following `prefers-color-scheme` on initial load with a persistent user theme toggle (`localStorage: knowra_theme`).

---

## 2. Color Tokens (`oklch`)

* **Neutral Graphite Palette (Zero blue/purple cast)**
* **Primary Accent:** **Warm Copper / Ochre (`hue 38–45`)** — purposefully distinct from cyan, blue, purple, and semantic green/amber/red.

| Token | Light Theme (`:root`) | Dark Theme (`.dark`) | Role |
| --- | --- | --- | --- |
| `--bg` | `oklch(0.985 0.002 90)` | `oklch(0.14 0 0)` | Application canvas |
| `--bg-elevated` | `oklch(1 0 0)` | `oklch(0.18 0 0)` | Cards, sidebar rail, modals, drawers |
| `--bg-sunken` | `oklch(0.955 0.002 90)` | `oklch(0.115 0 0)` | Inputs, code blocks, table headers |
| `--bg-hover` | `oklch(0.925 0.002 90)` | `oklch(0.22 0 0)` | Hover states for rows and ghost controls |
| `--fg` | `oklch(0.16 0 0)` | `oklch(0.95 0 0)` | Primary text & headings (>= 12:1 contrast) |
| `--fg-muted` | `oklch(0.42 0 0)` | `oklch(0.71 0 0)` | Secondary descriptions (>= 5.5:1 contrast) |
| `--fg-subtle` | `oklch(0.50 0 0)` | `oklch(0.58 0 0)` | Captions, table column headers (>= 4.5:1 contrast) |
| `--border` | `oklch(0.88 0.002 90)` | `oklch(0.26 0 0)` | Hairline 1px structural dividers |
| `--border-strong` | `oklch(0.77 0.002 90)` | `oklch(0.36 0 0)` | Active control outlines, focused containers |
| `--accent` | `oklch(0.50 0.15 38)` | `oklch(0.72 0.14 45)` | Primary CTA, active nav indicator, focus accent |
| `--accent-fg` | `oklch(0.99 0 0)` | `oklch(0.14 0 0)` | Text/icons atop solid `--accent` buttons |
| `--accent-subtle` | `oklch(0.50 0.15 38 / 0.10)` | `oklch(0.72 0.14 45 / 0.14)` | Selected row / active nav subtle fill |
| `--grounded` | `oklch(0.45 0.14 152)` | `oklch(0.74 0.15 152)` | Verified citations, READY status, high grounding |
| `--grounded-bg` | `oklch(0.45 0.14 152 / 0.10)` | `oklch(0.74 0.15 152 / 0.13)` | Grounded badge tint |
| `--caution` | `oklch(0.52 0.14 72)` | `oklch(0.79 0.15 78)` | Partial verification, PROCESSING, RESTRICTED |
| `--caution-bg` | `oklch(0.52 0.14 72 / 0.10)` | `oklch(0.79 0.15 78 / 0.13)` | Caution badge tint |
| `--blocked` | `oklch(0.49 0.19 24)` | `oklch(0.68 0.19 24)` | Injection blocks, ERROR jobs, destructive actions |
| `--blocked-bg` | `oklch(0.49 0.19 24 / 0.10)` | `oklch(0.68 0.19 24 / 0.14)` | Blocked / error badge tint |

---

## 3. Typography (Self-Hosted via `@fontsource`)

| Role | Font Family | Package | Usage |
| --- | --- | --- | --- |
| **Display** | `'Source Serif 4', Georgia, serif` | `@fontsource/source-serif-4` (600, 700) | Page titles (`h1`) and landing hero headline only. Tracking `-0.02em`. |
| **UI Sans** | `'Public Sans', system-ui, sans-serif` | `@fontsource/public-sans` (400, 500, 600, 700) | All navigation, controls, body prose, forms, and answers (`max-w-[72ch]`). |
| **Monospace** | `'JetBrains Mono', monospace` | `@fontsource/jetbrains-mono` (400, 500, 600) | Document/chunk UUIDs, SQL predicates, RRF formulas, scores, extension tags. |

* **Tabular Numerals:** `font-variant-numeric: tabular-nums` applied globally to metrics, percentages, page numbers, ranks, and timestamps.
* **Mobile Input Size:** Form inputs default to `16px` (`text-base sm:text-sm`) to prevent mobile viewport auto-zoom.

---

## 4. Layout, Radii & Motion

* **Grid & Density:** 8px base rhythm (`gap-2`, `gap-4`, `gap-6`, `p-4`, `p-6`). Maximum content container width `1200px` (`max-w-[1200px]`). Answer text width capped at `72ch` (`max-w-[72ch]`).
* **Radii:** Cards/containers `8px` (`--radius-lg: 8px`), inputs/buttons `6px` (`--radius-md: 6px`), small badges/tags `9999px` (pills reserved for compact tags/status chips only).
* **Motion:** `150ms`–`200ms` (`ease-out`) on `transform` and `opacity` only. `prefers-reduced-motion: reduce` disables transitions and animations. No infinite loops other than the streaming caret (`cursorBlink`).

---

## 5. Responsive Breakpoints & Navigation Shell

| Viewport Width | Shell Navigation Behavior | Content Layout Rules |
| --- | --- | --- |
| **>= 1024px (`lg`)** | Slim **220px left navigation rail** with icon + plain labels (`Ask`, `Documents`, `Security`, `Evaluation`) + sticky `56px` top bar (tenant badge, theme toggle, account dropdown). | Multi-column workbenches (`1200px` max container), side-panel evidence drawer (`460px`), tables. |
| **768px – 1023px (`md`)** | Collapsed **64px icon-only left rail** with Radix Tooltips on every nav item + sticky `56px` top bar. | Responsive grids/tables, drawer overlays cleanly. |
| **< 768px (`base` / `320px–767px`)** | Sticky `56px` top bar (brand mark, tenant indicator, account menu + theme toggle) + **fixed safe-area bottom tab bar** (`Ask`, `Documents`, `Security`, `Evaluation`) with `44px` minimum touch targets. | Zero horizontal scroll down to `320px`; history/evidence/auth open as full-width sheets; stacked mobile rows replace tables. |
| **Logged Out (Landing)** | Sticky header with custom SVG brand mark, 2 anchor links (`Architecture`, `Security`), `Sign in`, `Create workspace`; collapses into a mobile menu sheet below `768px`. | Single-column stack on mobile, asymmetric split hero & pipeline SVG diagram on desktop. |

---

## 6. Anti-Patterns Strictly Prohibited

* No `Sparkles`, decorative `Zap`, or `Bot` avatars.
* No gradient text, neon glows (`box-shadow: 0 0 ...`), blurred background spheres, or `backdrop-filter: blur` glassmorphism on content panels.
* No "Enterprise OS", "Neural", "Quantum", or "Intelligence" marketing copy.
* No inline `style={{}}` blocks (except strictly dynamic CSS custom properties like progress transform or bar segment percentage variables).
* No dead template files (`App.css`, `hero.png`, `react.svg`, `vite.svg`).
