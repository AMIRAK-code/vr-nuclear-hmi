# Monday Demo — Build Prompts

Deliverable: component library (base atoms) + 3 populated screens (SCR-02, SCR-07, SCR-11) + OL/OD/AS role switcher. Run the prompts in order; each is self-contained.

Shared context (true for every prompt):
- Repo: `C:\Users\faraz\Desktop\hmi`. Two consumers share one source: the monolith Vite app (`index.html` + `src/`) AND the MFE remotes (`packages/shell` + `packages/mfe-*`) both import core logic from the **shared package** `packages/shared` via the alias **`@shared`** (configured in `vite.config.js`). Barrel: `packages/shared/index.js`. Package name `@sentinel/shared`.
  - Import paths: `@shared/src/<module>.js` for core modules, `@shared/utils.js` for utils, or named exports from the barrel `@shared` / `@shared/index.js`.
  - **All cross-cutting data and logic goes in `packages/shared/src/` and is re-exported from `packages/shared/index.js`** so both `src/` and the MFEs get it. UI rendering for the demo lives in the monolith `src/`. Do NOT rebuild the MFE remotes (`packages/shell`, `packages/mfe-*`) for the demo — only consume `@shared`.
- Authoritative spec lives in `_ref_mappatura_v5/` (HTML export of the Excel "Mappatura"): `Mappatura componenti.html` (93 components CMP-01…CMP-93), `Schermate.html` (14 screens SCR-01…SCR-14), `Ruoli.html` (3 roles OL/OD/AS), `Standard visualizzazione.html` (visual standards `*_STD_*`).
- Roles: **OL** Operatore locale, **OD** Operatore di diagnostica, **AS** Amministratore di sistema. Per screen/component access codes: `R` read, `U` read+modify, `X` no access, `-` n/a.
- Provenance/visual standard colors (mandatory): real/measured = solid green, estimated = dashed blue, predicted = dotted purple, stale = grey, degraded = orange, warning = yellow, critical = red.
- Existing reusable code (all in shared): `@shared/src/rbac-factory.js` (`RBACContext`, `bindGuardedButton` — working RBAC), `DESIGN_TOKENS`, provenance/degraded badges. The 3D twin renderer is `src/three-twin.js` (consumes `@shared`). `@shared/src/component-registry.js` is the OLD off-spec data (25 cmp, wrong numbering, exported through the barrel as `COMPONENT_REGISTRY`) — supersede it with the new model, don't extend it.

---

## PROMPT 1 — Canonical data model (`packages/shared/src/mappatura.js`)

Build the single source of truth for the demo. Parse the spec export in `_ref_mappatura_v5/` and write `packages/shared/src/mappatura.js` (plain ES module, no framework), then re-export its public symbols from the barrel `packages/shared/index.js` so both `src/` and the MFEs can import via `@shared`. The module exports:

- `ROLES` — array of `{ id, name, description }` for OL, OD, AS (from `Ruoli.html`).
- `SCREENS` — array of 14 `{ id, name, module, dataDomain, access:{OL,OD,AS}, operativita:{OL,OD,AS}, note }` (from `Schermate.html`).
- `COMPONENTS` — array of all 93 `{ id, screen, label, tipologia_ui, standard_viz, fonte_dati, frequenza, access:{OL,OD,AS}, fallback }` (from `Mappatura componenti.html`). Use the EXACT CMP ids and screen ids from the sheet.
- `STANDARDS` — array of `{ id, name, visualMapping, interazioni, regoleVisuali }` (from `Standard visualizzazione.html`).
- Helper `componentsForScreen(screenId)` and `canAccess(accessCode)` → `'hidden' | 'readonly' | 'interactive'`.

Acceptance:
- `COMPONENTS.length === 93` and `SCREENS.length === 14`; per-screen counts match: SCR-02=14, SCR-03=9, SCR-04/07/10=7, SCR-05/06/08/09/13/14=6, SCR-12=5, SCR-11=4, SCR-01=3.
- No invented ids; every component's `screen` is one of SCR-01…SCR-14.
- Symbols re-exported from `packages/shared/index.js`; `import { COMPONENTS } from '@shared'` works from `src/`.
- Print a one-line summary to console on import in dev. Do NOT build UI in this prompt.

---

## PROMPT 2 — Atom renderer registry + Component Library page

Using the data model from `@shared` (`COMPONENTS`, etc.), derive the set of distinct `tipologia_ui` values (the base component "atoms", ~20–25). Create `src/atoms.js` mapping each `tipologia_ui` → a render function `(el, {component, data, mode}) => void`, where `mode` is `'interactive' | 'readonly'`.

- Reuse existing renderers where they exist (TrendChart, HUDValue, AlarmBanner, SensorTable, ThreeJSTwin via `three-twin.js`, ActuatorControl, etc.). For any `tipologia_ui` without a renderer yet, render a clean labelled placeholder card (component label + tipologia_ui + standard_viz) so nothing is blank.
- Feed atoms with stub data (reuse the existing 16-sensor LFR demo dataset; invent plausible stub values where needed).
- Build a **Component Library** view (route `#/library` or `library.html`): one card per atom showing (a) the live rendered component, (b) its `ID_STANDARD` / `standard_viz`, (c) a legend of the provenance colors it can show.

Acceptance: every distinct `tipologia_ui` in the spec resolves to a card; provenance colors visible; page renders with no console errors.

---

## PROMPT 3 — Global OL/OD/AS role switcher + RBAC wiring

Add a persistent role switcher (OL / OD / AS) in the top bar, default OL. On change it re-evaluates the currently visible screen/library through `@shared/src/rbac-factory.js` (`RBACContext`):
- `X` → component hidden entirely.
- `R` → component visible but read-only/dimmed (controls disabled).
- `U` → fully interactive.
Add a small access tag on each component showing the current role's code (e.g. "OD: R"). Persist selection in `localStorage`.

Acceptance: toggling the role on any screen visibly hides/locks/enables components per the `access` matrix in `mappatura.js`; reload preserves the selected role. On SCR-08 (cybersecurity) OL and OD see nothing (X), AS sees content — use this as the verification case.

---

## PROMPT 4 — Build SCR-02 and SCR-07

Compose two full screens from atoms via `componentsForScreen()`:
- **SCR-02 Dashboard operativa principale** — all 14 components laid out in a readable grid.
- **SCR-07 Gestione allarmi** — alarm banner + thresholds + acknowledge; make the role differences obvious (OL acknowledges, OD configures thresholds, AS administers).

Each screen reads ONLY from the `@shared` data model (exact CMP ids, via `componentsForScreen()`) and is fully role-aware via Prompt 3's switcher. Add a screen navigation menu listing all 14 screens; built ones open, not-yet-built ones show a "coming soon" stub.

Acceptance: both screens render the exact CMP ids from the sheet; switching role changes what's visible/editable on each; navigating between screens keeps the selected role.

---

## PROMPT 5 — SCR-11 Digital Twin + demo polish

- Build **SCR-11 Digital Twin** (4 components) reusing `src/three-twin.js`.
- Apply a neutral, light, spec-faithful skin (reuse design tokens, lighten the dark CORE-SENTINEL theme) so the client comments on substance, not chrome.
- Show spec ids on-screen as small labels (CMP-xx / SCR-xx / STD-xx) to make the demo a precise comment surface.
- Add a coverage footer: "Showing N base components · 3 of 14 screens — full set on roadmap."
- Ensure at least a few components visibly demonstrate provenance/degraded states.

Acceptance: SCR-11 renders the 3D twin and is role-aware; all 3 screens + library share the neutral skin, the role switcher, and the spec-id labels; no console errors.
