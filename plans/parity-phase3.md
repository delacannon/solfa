# Parity phase 3 — section players, divisi, ossia

The last unchecked Write-mode line in SPEC §3.2 (and the Setup line on section players).
Three slices, ascending risk; each lands green and commits alone.

## 1. Section players

- `Player.section?: boolean` — a section (Violins 1, whole choir soprano) rather than one person.
- Setup panel: "Section" toggle on the player row; section players show a small `§` badge.
- Gates divisi (slice 2); later feeds condensing labels and layouts.

## 2. Divisi

- `Track.divisi?: { id, fromBar, toBar }[]` on a section player's staff. Inside a range the staff's
  voice 0 is div. 1 and voice 1 is div. 2 (entry works today via `V`).
- Score engraving: `LayoutOptions.divisi` checkbox (like condensing). On, each section staff with
  ranges derives TWO staves for the whole flow — "Name div. 1 / div. 2" — via a derived project
  (same trick as condensing, ids preserved so selection and properties still hit the real music):
  - inside ranges: div. 1 staff gets voice-0 events, div. 2 staff voice-1 (renumbered to 0);
  - outside: both staves carry the unison (voice-0) music — marked `unis.`;
  - `div.` / `unis.` labels injected as technique items at range boundaries.
- Off (and in parts), one staff with both voices, `div.`/`unis.` labels drawn from the ranges.
- Commands: selection → "Divide section (divisi)" toggles a range over the selected bars;
  palette + Write panel tile. MusicXML: exported as the two voices on one staff (lossless enough);
  ranges kept in the project file only.

## 3. Ossia (lite)

- `Track.ossia?: { id, fromBar, toBar, events: NoteEvent[] }[]` — an alternative reading drawn on a
  reduced staff above the host for those bars.
- "Create ossia from selection" copies the selected events (positions kept) into a new ossia over
  those bars; "Remove ossia" deletes it. Content is a copy: edit by recreating (honest lite).
- Layout: computePlan reserves extra top room on systems whose staff carries an ossia (fixed ~55
  units); renderer draws 5 small lines over the bar span, a small clef, and the events grace-size
  (heads, stems, dots; no beams in v1), `ossia` label.
- Not exported (MusicXML has no ossia); kept in the project file.

## Slices → commits

1. Section flag + Setup UI 2. Divisi 3. Ossia. Branch `parity-phase3`, PR when 1–2 land.

## Unresolved questions

- Divisi derived staves: whole-flow 2 staves OK (vs per-system collapse)?
- Ossia content as copy (no in-place editing) OK for v1?
- div. 3 (3-way divisi) needed? (v1: 2-way)
