# Sheet-review remediation — build prompts (Phases 1–5)

Closes the 39 `COMMENTS FOR US` review notes in
*OR3_WP3.6_Mappatura schermate-ruoli HMI.xlsx* plus the 21 defects found while
auditing what was already delivered (see `HMI-mappatura-audit-2026-09-08.pdf`).

Run the prompts in order; each is self-contained. **Phase ordering differs from
the original proposal** — the changes and why are listed in
"Deviations from the proposed plan" at the bottom.

---

## Shared context (true for every prompt)

**Repo.** `C:\Users\Inrebus\Desktop\nuclearTwinVercel`, branch `main2`. Two
consumers share one source: the monolith Vite app (`index.html` + `src/`) and the
MFE remotes (`packages/shell` + `packages/mfe-*`) both import core logic from
`packages/shared` via the alias `@shared` (see `vite.config.js`). Barrel:
`packages/shared/index.js`. Cross-cutting data/logic goes in
`packages/shared/src/`; screen rendering lives in `src/spec/`.

**Where things live.**
| Concern | File |
|---|---|
| Client spec, auto-generated — **never hand-edit** | `packages/shared/src/mappatura.js` |
| Components not in Mappatura v5 (`CMP-NN.MM`) | `src/spec/extensions.js` (`EXTENSION_COMPONENTS`) |
| Per-CMP data providers | `src/spec/live-data.js` (`PROVIDERS` map at `:2934`) |
| Screen composition, RBAC gates, order/pair/hide overrides | `src/spec/spec-views.js` |
| Standard renderers (`*_STD_01`) | `src/spec/atoms.js` |
| Plant synoptic | `src/spec/synoptic.js` |
| Component Library page | `src/spec/library.js` |
| Re-render scheduling | `packages/shared/src/reducer.js:364` (`scheduleRender`) |

**Roles.** `OL` Operatore locale · `OD` Operatore di diagnostica ·
`AS` Amministratore di sistema. Access codes: `R` read, `R/U` read+update,
`C/R/U/D` full, `X` none. Per-component gates in `spec-views.js`:
`HIDDEN_CMPS:545`, `ORDER_OVERRIDES:562`, `PAIRED_CMPS:572`,
`READONLY_ROLES:619`, `HIDDEN_ROLES:631`, `cardMode():648`.
A gate may only ever **remove** access, never grant it.

**Provenance colours are semantic, not decorative.** real/measured = solid
green · estimated = dashed blue · predicted = dotted purple · stale = grey ·
degraded = orange · warning = yellow · critical = red. A style must follow the
**data source**, never a loop index or a UI position.

**Standing rules for every prompt.**
1. Additions the client spec does not contain go in `src/spec/extensions.js`, so
   `mappatura.js` stays the untouched record of the client spec.
2. **One named regression test per defect fixed**, in `tests/` following the
   existing convention (`tests/<topic>.test.js`, kebab-case). The 275 currently
   passing tests are the baseline and must stay green.
3. Verify every touched screen under **all three roles**, and in these states:
   fresh page load (buffer empty), buffer filled, degraded/STALE channel active,
   empty selection, after a reload, pagination past page 1, and export.
4. If an item in the task list **cannot be reproduced**, do not "fix" it. Record
   it in the phase report as *not-a-defect, with the evidence*. Silent
   speculative edits are worse than an open item.
5. Do not invent data to fill a gap. If a backend does not exist yet, the card
   says so — the way `CMP-44` and `CMP-32` already do.

---

## PROMPT 1 — Phase 1: one requirements baseline (half a day, non-blocking)

Establish a single source of truth and a measured starting point. **This phase
must not gate Phases 2–4.** Four of its items are client decisions; send them
and keep building.

### 1a. Refresh the spec snapshot
The committed copies are stale — 5 review comments against 39 in the live sheet:
`sheet_export.xlsx`, `_xlsx_dump/`, `_ref_mappatura_v5/`. Re-export all six tabs
from
`https://docs.google.com/spreadsheets/d/1iAwTg18J_rQKQgygtzbkEboZIoOtUjaW`
and regenerate whatever `mappatura.js` is generated from. Note that only
**Mappatura componenti** (33 comments, column `AE`) and
**Standard visualizzazione** (6 comments, column `I`) carry a `COMMENTS FOR US`
column — Ruoli, Schermate, Notifiche and Validazione have none.

### 1b. Build the tracker
One row per review comment and per audited defect, in `docs/review-tracker.md`:

| id | CMP / standard | screen | source (sheet cell or `file:line`) | ask | owner | acceptance criterion | status |

`status ∈ {open, partial, implemented, awaiting-client, backend-dependent, not-a-defect}`.
Seed it from the audit PDF's §1 (7 open) and §3 (19 defects), plus the two
defects confirmed after it was issued (`CMP-42`, `CMP-05` — see Phase 2).
**Every row needs a `file:line` or a sheet cell.** A row with neither is not yet
a work item; mark it `open` with owner "needs triage" and do not schedule it.

### 1c. Send the client questions (one email, today)
These four block nothing in Phase 2 and only `CMP-66–69` in Phase 3:
1. **`ALARM_STD_01` "active = green"** — confirm. Today `atoms.js:537` makes ACK
   green and ACTIVE yellow. Green for an *unhandled* alarm is unusual for
   ISA-101; ask whether they mean the ACK/closed state, or a genuine inversion.
2. **`CMP-48` "Acknowledge allarme"** — it is suppressed for every role via
   `HIDDEN_CMPS` (`spec-views.js:545`) citing a "Remove" note that is **not in
   the current sheet**; the only "Remove" is on `CMP-17`. Was it removed, or
   consolidated into `CMP-46`'s per-row Acknowledge?
3. **`CMP-55` "Move beside CMP-55"** — reads as a typo for `CMP-54`. Confirm.
4. **S10 asset mapping** — `PLANT_COMPONENTS` (`live-data.js:2551`) has
   `asset: null` on `REATTORE`, `CONDENS`, `RETE`, and maps both `IHX` and
   `GEN_VAPORE` to `SG-01`, while `CMP-68`/`CMP-69` still use a separate
   vocabulary (`PUMP-A`, `EDGE-03`, `TURB-01`, `VS-04`). Ask for the intended
   component → diagnostic-asset mapping. Propose one so the question is
   answerable with "yes".

Also record: `CMP-27` is `awaiting-client` (the sheet itself says "Done (need to
review)"), and `MAP_STD_01` tooltips are done in the Libreria atom
(`atoms.js:766`) but S05 `CMP-34` renders the synoptic instead — confirm which
they meant.

### 1d. Repair lint, then record the baseline
`npm run lint` currently reports 29 errors / 292 warnings. **Do not run
`eslint --fix` across the tree.** Nearly all errors are `eqeqeq`, and
`v != null` → `v !== null` *changes behaviour* for `undefined`; this codebase
uses loose null checks deliberately in places. Go case by case with tests
running. ESLint itself only offers to fix 1 of the 29.

Then commit a `docs/baseline.md` recording, with command output: lint result,
`npx vitest run` result (expect 275/275), `npm run build:app` result, and the
console-error count on a clean load of each of SCR-01…SCR-14 under each role.

**Acceptance.** `docs/review-tracker.md` has one row per review comment with a
source reference and an acceptance criterion; the four client questions are
sent; `npm run lint` exits 0 with no behavioural change (tests still 275/275);
`docs/baseline.md` records real command output, not claims.

---

## PROMPT 2 — Phase 2: stop the screens from lying (highest impact)

Every item here is a card that currently states something false to an operator.
Fix in this order — it is the observed severity order, and it differs from the
proposed plan.

### 2a. `CMP-42` heatmap: false CRITICO and `-Infinity` on screen — **do this first**
On a nominal plant, S06 renders literally:
`CRITICO · Anomalia più forte: T-CORE-01 · z = -Infinity · T-8m`.
Three stacked defects in `src/spec/live-data.js`:

1. **The max-finding loop never runs** (`:2150-2153`). `worst` is seeded
   `{ z: -Infinity }` and compared with
   `if (Math.abs(z) > Math.abs(worst.z))` — `Math.abs(-Infinity)` is
   `+Infinity`, so the test is never true. `worst` stays the first variable,
   first bucket, forever.
2. **Severity is therefore always critical** (`:2155`):
   `Math.abs(-Infinity) >= 3` → `true`. The follow-up action is always enabled
   and always points at the first variable.
3. **Scale mismatch** (`:2135`). `heatmapSeverity()` returns
   `Math.min(Math.abs(v - mean) / (sigma * 2.5), 1)` — a ratio clamped to
   `[0,1]`, not a z-score. Fixing 1 and 2 alone flips the bug: nothing can ever
   reach the `>= 2` / `>= 3` thresholds, so severity becomes permanently `ok`
   and the action permanently disabled. Pick one scale and make the whole card
   agree: either return a true unclamped z-score (and keep 2σ/3σ thresholds), or
   keep the normalised ratio and set thresholds on that scale. The `meta`
   caption must stop calling a normalised ratio a "z-score".

Seed the search with `null`/the first cell, guard non-finite values, and make
`enabled` and the `hint` follow the same computed severity the badge shows.

### 2b. `CMP-56` renders a different component entirely
`cmp56()` (`live-data.js:2271`) returns `{ status, actions }` — the
`ACTION_STD_01` shape — but the sheet assigns `CMP-56` to `ALARM_STD_01`, whose
atom (`atoms.js:508`) ignores those keys and falls through to its hard-coded
demo stub. On the **cybersecurity** screen, "Acknowledge / Mitigazione"
therefore lists three *process* alarms (TC-04 temperature, PT-02 pressure,
VS-07 virtual sensor) with three dead Acknowledge buttons, and the real actions
— Blocca IP, Acknowledge, Escala a SOC — never render.

Render the intended actions, bind them to the threat currently selected in
`CMP-54` (`getSelection('threat')`, the same selection `cmp55()` reads at
`:2255`), and label demo-only actions as demo. Then make the fall-through
impossible in general: `ALARM_STD_01` must not silently render placeholder
alarms when handed a payload it does not understand — surface a visible
"provider/standard mismatch" state instead, so the next occurrence is caught in
review rather than in a demo.

### 2c. S10: the diagnostic cards contradict each other
The `CMP-66` fix landed but the cards below it did not follow.
1. **`cmp67()` is hardcoded** (`:2365`) — only the asset label varies. SHI 0.81,
   RUL 1 240 h, P(failure) 4 % and failure mode "Erosione girante" are identical
   for every asset, including `SG-01`, a heat exchanger, for which *impeller
   erosion* is meaningless. Derive every figure per asset, as `cmp23()` now does
   per sensor.
2. **`cmp68()` ignores the selection** (`:2415`) — it takes no asset argument, so
   after selecting *Scambiatore IHX 03-A* it still lists `PUMP-A` and `EDGE-03`.
   Scope it to the selected asset, with an explicit "no interventions recorded"
   state rather than an unfiltered list.
3. **Selection dead-ends** — `REATTORE`, `CONDENS` and `RETE` have `asset: null`
   (`:2551`), so selecting them leaves `CMP-67`/`CMP-69` pinned to the previous
   asset: the detail card reads **REATTORE LFR-4G** while `CMP-67` reads
   **ASSET SG-01**. Clear the dependent cards to an explicit "nessun asset
   diagnostico associato" state instead of showing another asset's numbers.
4. **Duplicate mapping** — `IHX` and `GEN_VAPORE` both map to `SG-01`, so
   `CMP-66` prints identical Rischio / RUL 3200 / P 1.2 % for two distinct
   components. Resolve per the Phase 1 client answer; until it arrives, make the
   duplication visible in the caption rather than implicit.
5. **`CMP-69` speaks the old vocabulary** (`:2448`) —
   `['PUMP-A','EDGE-03','TURB-01','SG-01','VS-04']`. `PUMP-A` and `EDGE-03` are
   not plant components at all. Align it with whatever `CMP-66` and the detail
   card use, and preselect the current selection.

### 2d. `CMP-05`: provenance styles follow click order, not the data
`criticalVarLayers()` (`live-data.js:256-262`) assigns
`kind: VAR_KIND[i % VAR_KIND.length]` where
`VAR_KIND = ['real','estimated','predicted','stale','warning','degraded']`
(`:252`). Pick three measured sensors on S02 and the second is drawn dashed-blue
**estimated**, the third dotted-purple **predicted** — the chart claims real
plant sensors are model output. This is the same defect `d91129c` fixed for
`CMP-41`; apply the same remedy: one provenance for all measured channels
(solid), separated by categorical colour, with a legend naming each variable.
Consumer is `renderCriticalVars()` at `spec-views.js:655`.

### 2e. `CMP-40`: duplicate variables produce a nonsense analysis
`cmp40()` (`:2019`) has no validation. Selecting the same variable in all three
slots yields a `CMP-43` matrix of all `1.00` announcing *"coppia più correlata:
F-NEUT-01↔F-NEUT-01 (r 1.00)"*, three identical `CMP-42` heatmap rows and three
overlapping `CMP-41` traces. `FORM_STD_01` already supports a `validate` hook
(`atoms.js:651`, used by `cmp60()`); use it to reject duplicates with a
per-field error and keep Save disabled while invalid.

**Acceptance.** Named regression tests, each failing before its fix:
- `tests/heatmap-severity.test.js` — a nominal series yields `severity === 'ok'`,
  a finite `worst.z`, `enabled === false`; an injected 3σ excursion yields
  `critical` **and** selects that variable/bucket, not the first.
- `tests/cmp56-provider.test.js` — the S08 mitigation card exposes the three
  intended actions bound to the selected threat; `ALARM_STD_01` given an
  unknown payload does not emit the placeholder alarm rows.
- `tests/scr10-coherence.test.js` — for every entry in `PLANT_COMPONENTS`,
  selecting it leaves `CMP-67`, `CMP-68` and `CMP-69` referring to that same
  component or to an explicit empty state; never to a different asset.
- `tests/provenance-kind.test.js` — `criticalVarLayers()` never assigns a
  non-`real` kind to a measured channel, for any selection length or order.
- `tests/cmp40-validate.test.js` — duplicate selections are rejected.

Manual: on a clean load with a nominal plant, no screen shows a critical badge,
and the string `Infinity` appears nowhere in the DOM under any role.

---

## PROMPT 3 — Phase 3: make a selection mean the same thing everywhere

Consistency work. Lower blast radius than Phase 2, but this is where the demo
stops feeling brittle.

### 3a. Forms apply and retain what was submitted
`CMP-21`, `CMP-28`, `CMP-49`, `CMP-51`: confirm each one persists its submitted
values and reports success **only after** the save actually succeeded. **Locate
and cite `file:line` for each before changing anything** — these were not
reproduced in the audit. If a form already persists correctly, record it as
`not-a-defect` in the tracker with evidence.

### 3b. Scope form drafts to the selected record
`FORM_DRAFTS` in `atoms.js` is keyed by CMP id only (`draftsFor(cmpId)`,
`atoms.js:618`). On the row-scoped S03 forms (`CMP-20`/`CMP-21`) and on
`CMP-69`, an unsaved edit therefore survives a change of selected
sensor/asset and reappears attached to a **different record**. Key drafts by
`cmpId + selection`.

### 3c. Maintenance records
`PLANNED_INTERVENTIONS` (`live-data.js:2381`) is a module-level array: plans
vanish on reload. Persist them; show overdue separately from completed (today
`PHASE_BADGE.past` labels an overdue plan "ESEGUITO" at `:2389`, and
`cmp68()` gives it `esito: 'DA CHIUDERE'` — two cards disagreeing about the same
row); require an explicit completion action; and derive `CMP-70`'s KPIs from the
records rather than from constants.

### 3d. Analytics and exports describe the same data
- `CMP-41`/`CMP-43`/`CMP-45`: implement the time-window selection the standard
  promises (`Interazioni: "Zoom; hover valori; toggle layer; selezione
  intervallo"`), and make the CSV/JSON export match the displayed dataset —
  same variables, same window, same aggregation.
- `CMP-60` (`:929`): typing `45` into "Intervallo (min)" passes validation, Save
  stays enabled, then `Math.max(1, Math.min(10, …))` silently rewrites it to
  `10`. Either accept the value or reject it in `validate` with the real limit
  named. Silent truncation on an analysis screen is the exact failure mode the
  date-range work set out to avoid.
- `CMP-63` (`:1097-1098`): `expected` is derived from `scr09.intervalMin`, not
  from the actual requested window or the buffer depth, so a cold start reports
  "Completezza 12 % · Durata buffer 75 s / 600 s" and reads as a severe
  integrity fault. Compute completeness against the requested window, and
  distinguish "buffer still filling" from "samples genuinely missing" — `cmp61()`
  already handles that state gracefully.
- `CMP-63` freshness (`:1104`): `lastAgeMs < 2_000` marks any explicit historical
  window **STALE**. Distinguish *historical age* (expected, benign) from *live
  staleness* (a fault). `scr09Window()` (`:873`) freezes `to` at submit time —
  make that state explicit in the card.
- `scr09Signature()` (`:1305`) omits the date window and `scr09.anomPage`. It
  only appears to work because S09 repaints on the 1 s tick; remove the tick and
  `CMP-60`/`CMP-63.01` stop responding. Fold both in, as the alarm screens
  already do via `alarmViewSignature()`.

### 3e. Logs say what they are
- `CMP-33` (`live-data.js:1549`, rendered by `renderModelLog()` at
  `spec-views.js:423`): the "Log eventi modello" top row is
  `07:38:02 UTC · — · Navigated to: panel-spec-SCR-04 · OL · OK`. Generic
  session-audit entries get `—` in the Sensore column, are unclassifiable by the
  per-sensor filter, and ride into the CSV. Filter to model events.
- `CMP-25` (`:1995`): on a fresh S03, `CMP-20`/`21`/`22`/`23` all say "Nessun
  sensore selezionato" while `CMP-25` shows a `CORE_TEMP` log anyway —
  `getSelection('sensor') || scr03.selectedKey`. Show the same empty state.

### 3f. Remaining Phase-3 items from the proposal — triage first
Data-quality timestamp/stale preservation, notification interval parsing and
role/channel routing, "normal buffer startup treated as data loss", and
unconditional healthy / twin-synchronised system-status labels. Each needs a
`file:line` and a reproduction before it becomes a work item. Relevant starting
points: `packages/shared/src/notification-engine.js`,
`packages/shared/src/telemetry-buffer.js`, `packages/shared/src/data-service.js`.
Report anything not reproducible as `not-a-defect`.

**Acceptance.** A selection has one meaning across every card on its screen;
a saved value survives a reload; every chart and its export describe the same
variables, window and aggregation; no card reports a cold start as a fault.
Regression tests: `tests/form-draft-scope.test.js`,
`tests/maintenance-records.test.js`, `tests/scr09-window.test.js`,
`tests/export-parity.test.js`.

---

## PROMPT 4 — Phase 4: finish the visible sheet requests

Small, mostly cosmetic, all client-facing. Do these only after the Phase 1
answers arrive — three of them depend on a decision.

1. **`CMP-55` beside `CMP-54`** (S08) — once the typo is confirmed, add
   `'SCR-08': [['CMP-54','CMP-55']]` to `PAIRED_CMPS` (`spec-views.js:572`). The
   mechanism already works on S07; verify as AS, and verify it still stacks
   below 1100 px.
2. **Alarm-state colours** — apply the agreed `ALARM_STD_01` semantics
   (`atoms.js:537`) consistently across `CMP-46`, `CMP-50`, `CMP-54`, `CMP-06`
   and the Libreria card. One rule, one place.
3. **`CMP-48`** — implement the agreed treatment: restore it (drop the id from
   `HIDDEN_CMPS`, `spec-views.js:545`) or record the consolidation into
   `CMP-46`'s per-row Acknowledge in the tracker and in the code comment, which
   currently cites a sheet note that does not exist.
4. **Libreria completeness** — the sheet's notes sit on the *standard* rows, so
   the Libreria card is what they refer to:
   - `EVIDENCE_STD_01` (`atoms.js:1075`) — the mock preview exists only in the
     data-bound branch (`:1098`), so S12 has it and the Libreria stub does not.
   - `CATALOG_STD_01` (`atoms.js:1141`) — the progress variant renders on S13;
     the Libreria card still shows the six-up selection grid.
   - `TREND_STD_01` (`atoms.js:448`) — text removed and values drawn, but the
     Libreria trend still has no unit and no series legend, so its three
     provenance layers are unlabelled.
5. **The Libreria's own promise** — `library.js:4` says each card shows
   "interactions + which CMP instances use it". Neither is rendered, and
   `usedBy` is computed only to pick `usedBy[0]`. Render both, or delete the
   claim.
6. **`TR` role** — `index.html:414` still offers a fourth role
   (`data-role="TR"`). The spec has only OL/OD/AS; `ROADMAP.md:30` already flags
   this. Reconcile: training is accessible *to* OL/OD/AS, not a separate role.
7. **`CMP-44` label** — the card chip shows `TWIN_COMPARE_STD_01` (the spec
   value) while the body renders `TWIN_3D_STD_01` (`spec-views.js:178`). The
   substitution is deliberate; make the on-screen label tell the truth about
   what is rendered and why.
8. **Sensor technical fields and raw-data statistics** — the proposal lists
   these as incomplete. Triage against `sensorTech()` (`live-data.js:272`) and
   the `CMP-22` raw monitor, cite `file:line`, then complete or close.

**Acceptance.** Every one of the 39 review comments is `implemented`,
`awaiting-client`, `backend-dependent` or `not-a-defect` in the tracker — none
`open`. The Libreria renders every standard with data, a unit where one applies,
and no unlabelled provenance layers. Screenshots of each changed card under each
role attached to the phase report.

---

## PROMPT 5 — Phase 5: provider interfaces, not "wait for the partners"

**Reframed from the proposal.** As written, Phase 5 was six partner integrations
with no dependency order and no interface contract — which cannot be scheduled
and reduces to "wait for FOS". The schedulable work is ours: define each
provider interface behind the existing data-abstraction layer and ship it against
the stub, so that when a partner delivers, the swap is a config change. That is
already `ROADMAP.md:11` principle 1; this phase makes it true.

**This is a separate document and a separate timeline.** Phases 1–4 are one to
two weeks. This is months, and most of it is not ours to finish.

For each partner surface below, deliver: (a) the provider interface in
`packages/shared/src/data-service.js` / `dao-api/`, (b) a stub implementation
that is explicitly labelled as a stub in the UI, (c) a contract test the
partner's real implementation must also pass, (d) the config switch, and (e) the
degraded/unavailable path — the card must say the backend is missing, never
invent a value.

| Surface | Partner | Screens | Interface deliverable |
|---|---|---|---|
| Auth, email OTP, users/roles, durable audit, backup/restore | FOS | SCR-01, SCR-14 | token/session provider; audit sink |
| Real IoT + security feeds, alarm config/escalation | FOS | SCR-05, SCR-07, SCR-08 | live feed provider; alarm config write path |
| Historian: day/week/month/year queries, timestamps, gaps, full exports | — | SCR-09 | range-query provider replacing `TelemetryBuffer` reads |
| Model config/execution, calibration records, validated predictions, maintenance data | AI / diagnostics | SCR-03, SCR-04, SCR-10 | model-run + calibration providers |
| Synchronised twin output, camera streams, capture, visual-anomaly results | Twin / inspection | SCR-11, SCR-12 | twin state provider; stream + capture provider |
| Course management, assignments, progress, results, simulation links | InRebus | SCR-13 | LRS provider |

Also in this phase, moved out of the proposal's Phase 2 because it is the only
backend item in a phase of local fixes: **`CMP-06`/`CMP-46` acknowledgement
against the real API** — connect it, handle failure without a silently reverted
optimistic update, and preserve state across a refresh. Expect the auth
problems visible in commits `849201b` and `21b5bd7`; sequence it after the FOS
token provider above, not before.

Finally: email delivery and scheduled reminders, and exposing SCR-11–14 only
once their agreed functionality is real.

**Acceptance.** Every screen reads through a provider interface; no screen talks
to a data source directly; each provider has a contract test and a stub that
declares itself; switching any provider from stub to live is a config change
with no screen edits. No card renders a fabricated value in place of a missing
backend.

---

## Deviations from the proposed plan

| Change | Why |
|---|---|
| `CMP-42` added and placed first | Found after the audit PDF was issued. On a nominal plant it renders `CRITICO` and `z = -Infinity` — a false critical on a nuclear HMI outranks everything else. |
| `CMP-05` added to Phase 2 | Provenance style assigned by click order (`VAR_KIND[i % …]`) — the same defect `d91129c` fixed for `CMP-41`, still live on the main dashboard. |
| `CMP-67`, `CMP-68`, S10 mapping, `CMP-40` moved Phase 3 → Phase 2 | Demo-visible incoherence (detail card says REATTORE while `CMP-67` says SG-01) outranks form-draft scoping. |
| `CMP-06`/`46` ack-to-API moved Phase 2 → Phase 5 | Only backend item in a phase of local fixes; depends on the FOS token provider and will stall on the auth issues in `849201b` / `21b5bd7`. |
| Phase 1 made explicitly non-blocking | Four of its five items are client decisions. Only the asset-mapping answer blocks anything, and only in Phase 3. |
| Phase 5 rewritten as provider interfaces + split into its own document | As proposed it had no dependency order or interface contract, and mixed a two-week effort with a multi-month one in a single numbered list. |
| Acceptance criteria made testable; one named test per defect | "No stale reading presented as fresh" is a good sentence, not a test. A `heatmap-severity` test would have caught 2a at birth. |
| Added rule 4: unreproducible items are reported, not fixed | Roughly half of the proposal's Phase 2/3 items had no `file:line`. Both that I spot-checked were real, so they are credible — but without a reference you cannot tell "fixed" from "was never broken". |
| Added: closure loop back to the sheet | The sheet has items the client marked "(DONE)" and items closed in code still marked "(TO DO)". That drift is why this audit was needed; without a reporting loop it recurs. |
| Added: do not bulk `eslint --fix` | `v != null` → `v !== null` changes behaviour for `undefined`. ESLint offers to fix only 1 of the 29 errors. |
