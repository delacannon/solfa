# Plan — architecture blockers

Four foundations the Dorico-class features need, plus how to build them. Order: **A → B → C → D**.
Each phase ships on its own: green tests, the app works, one commit (or a few) per step.

| Phase | Blocker | Unblocks |
|---|---|---|
| A | Exact time (fine tick grid) | 5/7/11 tuplets, nested tuplets, 64th/128th, rhythmic tools |
| B | Generic spanners | hairpins, ottava, pedal, gliss, trills, lines, endings |
| C | Item properties layer | Properties panel, stem/tie/slur overrides, engrave offsets, local/global scope |
| D | Own engraving renderer | collision avoidance, item offsets, curve shaping, frames, SVG/PNG export, drops VexFlow |

---

## Phase A — exact time

### Decision
Keep integer ticks but use a **fine LCM grid** instead of moving to `{num, den}` fractions.

- `TPQ = 110880` (= 2⁵·3²·5·7·11). Fits every value from whole to 128th, every tuplet with
  primes ≤ 11, and two levels of nesting (3-in-5, 5-in-3, 3-in-3, 7-in-5 …).
- In effect this is rational time with a fixed denominator. All arithmetic stays `number`, comparisons
  and sorting stay trivial, and there's no fraction normalisation in hot loops (layout, playback).
- Range: 2⁵³ / TPQ is about 8·10¹⁰ quarters. No overflow risk.
- Anything the grid can't hold (13-tuplets, 3-in-3-in-3) is rejected at the popover and approximated on
  import, with the existing import report.
- Escape hatch: if a real need for arbitrary ratios shows up later, every tick value already goes through
  the helpers below, so swapping in a `Rational` type is a local change.

### Steps
1. **Time constants module** `src/model/time.ts` (or `ticks.ts`): `TPQ`, `WHOLE`, `noteValue(n)`
   (1 = whole … 128), `dotted(v, dots)`, `GRID` (still the smallest entry value = 128th),
   `toSeconds`, `ticksToMidi(division)`, `ticksToDivisions(gcd)`. No literal tick numbers anywhere else.
2. **Purge literals.** Replace every hard-coded `96 / 384 / 192 / 48 / 24 / 12 / 144 / 288 / 576` tick value
   with derived constants. Files with hits: `factory.ts`, `notate.ts`, `layout.ts`, `store.ts`, `player.ts`,
   `smf.ts`, `midi.ts`, `mscx.ts`, `musicxml.ts` (both), `build.ts`, `harmony.ts`, `generate.ts`, `accompany.ts`,
   `transpose.ts`, `ScoreView.tsx`, `Setup.tsx`, `Progression.tsx`, `Popover.tsx`, `panels.tsx`, `bits.tsx`, `Play.tsx`.
   Add a test that greps `src/` for bare tick literals next to `pos|dur|span|pickup` (cheap lint guard).
3. **Notation engine** (`notate.ts`):
   - `BASES` derived from `WHOLE / 2ⁿ`, down to the 128th. Dots: 0–2 (double dots).
   - `VEX_DUR` gains `64`, `128` (needed until D).
   - Tuplets generalised: any `actual:normal` with an explicit written unit; **nesting** via an optional
     `parent` id on `Tuplet`. `notateTuplet` recurses: an inner tuplet is notated inside the scaled bar of
     its parent.
   - Rounding goes away: with the fine grid, scaled positions are exact. Assert `Number.isInteger`.
4. **Model + migration.** `Project.version: 2`. `migrateV1toV2(project)` multiplies every `pos`, `dur`, `span`,
   `pickup` and harmony `pos` by `TPQ_NEW / 96` (1155). Used by `files.ts` (open), the persist `migrate` hook
   (`version: 2`, project plus `past` / `future` snapshots), and the import builders (which emit v2 directly).
   Store state `dur` gets migrated too.
5. **I/O.**
   - MusicXML export: `<divisions>` = smallest divisor that keeps every duration in the part integral
     (gcd over all values ÷ TPQ). Import: scale by `TPQ / divisions` exactly. Drop the tuplet rounding and
     emit real `<time-modification>` plus nested `<tuplet number="n">`.
   - MuseScore import: keep the real tuplet ratio, nesting included.
   - SMF: write at division 960 with rounding (MIDI can't be exact anyway). Import quantise grid becomes a
     setting (16th default, triplets optional).
6. **Input / UI.**
   - Durations: `2` = 64th, `1` = 128th (Dorico keys). `..` double dot.
   - Tuplet popover on `;`: `3`, `3:2`, `5:4`, `7:8e`, `6:4x` (unit suffix); it nests when the caret is
     already inside a tuplet. Live validation against the grid.
   - Caret grid inside a tuplet = armed value × normal / actual.
7. **Playback.** `player.ts` uses `toSeconds`; there are no tick-based timers left.

### Tests
- Notation: quintuplet 16ths in 4/4, septuplet over a half, 3-in-5 nested, 64th runs, double dots,
  ties across a barline inside a tuplet.
- Round trip: MusicXML fixtures with 5:4 and nested tuplets (export → import gives an identical project).
- Migration: a v1 demo project → v2 → same notation tokens (positions × 1155) and the same playback seconds.

### Done when
The demo and all fixtures render identically to before, quintuplets and nested tuplets enter and play,
and old saved projects open.

**Later in A (not blocking):** free-time / senza-misura bars (a bar with no meter, length from content)
and irregular meters (2+3/8, 3/4+6/8). `BarInfo.meter` becomes optional + `groups: number[]`.

---

## Phase B — generic spanners

### Model
```ts
type SpanKind = 'slur' | 'hairpin' | 'ottava' | 'pedal' | 'gliss' | 'trill' | 'line' | 'bracket' | 'tremolo2';
interface Spanner {
  id: string;
  kind: SpanKind;
  /** flow positions in ticks; `to` is exclusive (end of the last note / chosen position) */
  from: number;
  to: number;
  voice?: number;                     // note-attached kinds (slur, gliss, tremolo2)
  data?: SpanData[SpanKind];          // typed per kind: hairpin {cresc, niente}, ottava {shift: 8|15|-8|-15}, pedal {style}, line {text, dash} …
}
Track.spanners: Spanner[];            // staff-attached
Flow.spanners?: Spanner[];            // system-attached: endings (1st/2nd), later rehearsal brackets
```
- **Position based.** Editing notes never orphans a spanner. Note-attached kinds resolve their endpoints
  each time: the first and last event of `voice` inside `[from, to)`.
- Migration (v2 → v3, or folded into the v2 migration): `slurs[] → spanners{kind:'slur'}` using the event
  positions. Remove `Track.slurs`.
- Dynamics stay point items (`Dynamic`). A hairpin can hold `startDyn` / `endDyn` ids so the pair moves as
  one group.

### Engine
- `engine/spanners.ts`: `resolve(flow, track, layoutPlan) → SpanSegment[]`. Splits each spanner at
  system and page breaks, giving `{ spannerId, kind, segment: 'whole'|'start'|'mid'|'end', x0, x1, staffKey, page }`.
  Purely geometric, from `BarGeo` / `xAt`, so it works with the VexFlow renderer now and with D later.
- `engine/spanDraw.ts`: one draw fn per kind (SVG paths/glyphs: hairpin wedge with continuation opening,
  `8va` + dashed line + hook, `Ped.` + `*` / bracket style, wavy trill line, gliss line + text, generic line
  with caps). Each emits `data-span=id` for hit-testing.
- Slur drawing moves here: own bezier from resolved endpoints (drops VexFlow `Curve`).
- Ottava: notation shifts written pitch by its octave inside the range (`toWritten` takes the active
  ottava); sound unchanged.
- `Geometry.spans: SpanGeo[]` (bbox per segment) → `hitSpan`.

### Edit (store commands, shared by keys / menu / palette)
- Create over the selection or from the caret: hairpin `<` / `>` (Dorico: Shift+D popover accepts `<`, `>`,
  `p<f`), ottava via a popover (`8va`, `15mb`), pedal (`Shift+P` → `ped`), gliss, trill (`tr` in the
  ornaments popover), line.
- Select (click a segment), delete, `Alt+←/→` / `Shift+Alt+←/→` move or extend the end by grid, note
  input continuation (a hairpin started at the caret follows input until `Shift+D` again or `?`).
- Copy/paste carries the spanners inside the range.

### Playback
- Hairpin: velocity/expression ramps between the surrounding dynamics (`dynamics.ts` gets
  `levelAt(pos)`).
- Pedal: sustain (sampler holds note-offs; CC64 in MIDI export).
- Trill: alternation at a fixed rate (upper diatonic note). Gliss: pitch slide (synth) / chromatic run
  (sampler).
- Ottava: none (already concert).

### I/O
MusicXML: `wedge`, `octave-shift`, `pedal`, `slide/glissando`, `wavy-line`+`trill-mark`, `bracket`,
`dashes`, `ending` — both ways. MuseScore import: HairPin, Ottava, Pedal, Trill, Glissando, TextLine,
Volta.

### Tests
Resolve splits across systems; slur migration keeps endpoints; hairpin velocity ramp; MusicXML round trip
for each kind; ottava written-pitch shift.

### Done when
Slurs, hairpins, ottava and pedal are drawn, editable, played and round-trip MusicXML. The other kinds can
then be added one by one, each a single draw fn plus a single IO mapping.

---

## Phase C — item properties layer

### Model
```ts
/** sparse overrides; only set keys differ from the engine default */
interface Props { stem?: 'up'|'down'; beam?: 'start'|'continue'|'end'|'none'; tie?: 'up'|'down';
  curve?: 'up'|'down'; dx?: number; dy?: number; hidden?: boolean; size?: 'cue'|'normal';
  [k: string]: unknown }   // kind-specific keys typed through PropSchema
Project.props?: {
  global: Record<ItemId, Props>;                 // all layouts
  local:  Record<LayoutId, Record<ItemId, Props>>; // one layout
}
```
- **ItemId**: stable, model-derived. Event `ev.id`, notehead `${ev.id}#${pitchIdx}`, rest-at
  `${staffKey}/${voice}@${pos}`, dynamic / spanner / harmony / tempo ids, bar `${flowId}/bar${i}`.
  Make tempo, meter and key changes carry ids (they're keyed by bar today).
- Resolve: `propsOf(id, layoutId) = { ...global[id], ...local[layoutId]?.[id] }`, memoised per render.
- Cleanup: deleting an item drops its props (`gcProps` run in the history commit).

### Schema + UI
- `model/props.ts`: `PropSchema[kind] = [{ key, label, type: 'enum'|'number'|'bool'|'text', options, mode: 'write'|'engrave' }]`.
  One table drives the panel, the palette commands ("Stem up", "Flip"), reset, and validation.
- **Properties panel** (bottom, collapsible, `Ctrl+8`): shows the common props of the selection's item
  kinds, with mixed values greyed out. A Local/Global switch: Write mode defaults to global, Engrave mode to
  local (Dorico rule).
- `F` = flip (stem / tie / slur / tuplet bracket / articulation side depending on the selection).
- Engrave mode: arrow keys nudge `dx/dy` (Ctrl = coarse). Handles come with D.

### Engine consumers (wired now, VexFlow renderer)
Stem direction, beam start/break, tie direction, slur direction, dynamic / text / spanner `dx/dy`,
hidden, cue size. After D, the new renderer reads the same props, so there's no UI change.

### I/O
Project JSON only. MusicXML exports what has a mapping (`stem`, `placement`, `default-x/y`, `print-object`).

### Tests
Merge order (local beats global), gc on delete, undo of a prop change, stem override reaching the engine.

---

## Phase D — own engraving renderer

### Strategy
Build it **beside** VexFlow behind a switch (`?engine=solfa`, then a dev toggle), keeping the **geometry
contract** (`Plan`, `Geometry`, `BarGeo`, `TokenGeo`, `xAt`, `hit*`). The UI never changes. Swap the
default at parity, then delete VexFlow.

### Pipeline
`notate → measure → space → cast off → place (vertical + skylines) → display list → SVG`

| Module | Job |
|---|---|
| `engine/smufl.ts` | Codepoints + metrics: vendored subset of `bravura_metadata.json` (OFL): bboxes, stem anchors, `engravingDefaults` (staff line, stem, beam, ledger thickness). Vendor the `Bravura.woff2` + Academico files (today they come through `import 'vexflow'`). |
| `engine/chord.ts` | Noteheads (seconds → flipped heads), ledger lines, accidental stacking (column/zig-zag), dots (space-avoiding), stem direction (middle line, voice, props), stem length (3.5 sp, reaching the middle line). |
| `engine/spacing.ts` | Rhythmic **columns shared across the whole system** (replaces `Formatter`). Ideal width ∝ duration^k, minimum width from glyph extents (accidentals, dots, flags, graces, lyrics), justification. Replaces `naturalWidth` guesses with real measurements. |
| `engine/beam.ts` | Beam grouping (moves `groupsFor` + meter rules, honours props), slant (quantised, Ross/Gould rules), stem lengths, secondary and broken beams, tuplet-aware. Cross-staff later. |
| `engine/skyline.ts` | Above/below skylines per staff per system. Collision avoidance for articulations, dynamics, text, tuplet brackets, spanners, lyrics (placed in order, each pushed clear). **Vertical spacing from skylines** (replaces fixed `staffGap`) → real casting-off to pages. |
| `engine/curves.ts` | Ties and slurs: bezier height from the skyline between endpoints, `curve` props, Engrave-mode handle offsets. |
| `engine/display.ts` | Display list: `{ kind: 'glyph'\|'line'\|'path'\|'text', id, … }` with item ids. One SVG emitter (screen + print), later PNG (canvas), SVG export. Hit-testing reads the display-list bboxes, so the geometry is exact. |
| `engine/draw.ts` | Staves, barlines (all types, repeats), clefs, keys, meters, braces/brackets, names, bar numbers, tempo, harmony; then spanners from B. |

### Steps (tracer bullets, each visible in the app behind the switch)
1. SMuFL metrics + display list + staff/barline/clef/key/meter drawing. Notes drawn as plain noteheads
   positioned with the current spacing.
2. Chords, accidentals, dots, stems, flags, rests, ledger lines. Geometry contract filled → selection,
   caret and playhead work on the new engine.
3. Beams + tuplet brackets (the nested ones from A).
4. Shared-column spacing + justification; casting-off uses measured widths.
5. Ties, slurs (from B), articulations, graces, lyrics, dynamics, harmony, multi-voice.
6. Skylines + collision avoidance + vertical spacing.
7. Props from C fully honoured; Engrave-mode drag handles (`dx/dy`, curve points, note-spacing
   offsets as layout-local props).
8. Parity pass → default switch → remove `vexflow` from deps, `VEX_DUR`, `vexKey`.

### Parity / tests
- Fixture set: demo, lullaby, imported MusicXML samples, a tuplet/voice/grace stress score.
- Vitest (jsdom): a display-list snapshot per fixture page (stable, text diff) plus geometry invariants
  (every token has a box, no overlapping glyph boxes in skyline-managed layers).
- Visual: screenshot both engines per fixture and review side by side before switching the default.
- Perf budget: re-layout of a 100-bar, 10-staff flow under ~50 ms (memoise notate + measure per bar,
  re-layout only the affected systems).

### Done when
The new engine is the default, VexFlow is gone, all fixtures are at or above parity, and collisions are
handled for the listed layers.

---

## Cross-cutting
- **Versioning:** a single `migrate(project)` chain (`v1 → v2` ticks, `v2 → v3` spanners + props) used by
  open, persist and import. Persist key stays the same, `version` bumps.
- **Commands:** every new action is a store command → keys, context menu and palette for free.
- **SPEC.md:** update the status per phase; the roadmap order changes to A–D.
- **Risk:** Phase D is the largest by far (estimate: more code than the current engine). A–C don't
  depend on it, and B/C are designed to survive the renderer swap.

## Unresolved questions
- TPQ 110880 fixed grid OK vs true fractions?
- Drop saved undo history on migration, or migrate it too?
- Spanner + props migration in the same version bump as ticks?
- D: SVG only, or canvas for big scores too?
- Visual-diff tooling (playwright) OK as dev dep?
- Hairpin/dynamic popover syntax to match Dorico (`p<f`)?
