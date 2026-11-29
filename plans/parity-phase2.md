# Parity phase 2 — remaining Write-mode items

The last unchecked Write-mode line in SPEC §3.2: chord symbols as items, figured bass, playing
techniques, cues, ornaments beyond trills, lock-duration re-pitching, percussion kits, ossia, divisi.
Order below = ascending risk; each slice lands green (tests, typecheck, build) and commits alone.

## 1. Ornaments beyond trills

- `NoteEvent.ornament?: 'mordent' | 'invMordent' | 'turn' | 'invTurn' | 'trill' | 'tr1' | 'tr2' | 'tr3'`
  (tr# = single-note tremolo strokes; trill here = per-note tr sign, distinct from the trill *spanner*).
- Glyphs: `ornamentMordent` U+E56D, `ornamentShortTrill` U+E56C (inv), `ornamentTurn` U+E567,
  `ornamentTurnInverted` U+E568, `ornamentTrill` U+E566, `tremolo1/2/3` U+E220–E222 (on the stem).
- Entry: ornaments popover `Shift+O` taken → reuse **lines popover** words (`mord`, `turn`, `tr`,
  `trem1..3`, inverted via `inv…`), applied to selection; palette commands; remove by retyping.
- Render: sign centred above the note (skyline-aware like artics); tremolo beats across the stem.
- Playback: mordent = main–upper–main (lower when inverted) in the first ⅛ of dur; turn = 4-note figure
  at the end; tremolo = repeated attacks at 8th/16th/32nd; per-note trill reuses trill alternation.
- MusicXML `<ornaments>` + `<tremolo>`, both directions; MuseScore import maps `Ornament` subtypes.

## 2. Lock-duration re-pitching

- `State.repitch` flag; `L` in note-input mode toggles (pill shows PITCH).
- While on: letter/MIDI pitch replaces pitches of the next event at/after caret in the armed voice,
  keeps its `dur`, moves caret to the event after it. Rests are skipped. Accidental/octave logic as
  in normal input. Chord mode `Q` adds to the event's chord instead of replacing.
- Off on `stopInput` / toggling again. No model change, pure store command.

## 3. Chord symbols as items

- Today `flow.harmony` is written only by the progression helper. Make them first-class:
  popover `Shift+Q` at caret/selection parses a chord name (`C`, `Dm7`, `G7/B`, `F#ø`, `Bbmaj7`,
  `Eadd6`, `{A7}`) → upsert `Harmony` at that pos (empty text deletes). Roman field stays optional
  (helper fills it; hand-entered chords leave it blank → draw name row only when some `name`, roman
  row only when some `roman`).
- Selectable: click chord label selects it (geometry entry), `←/→` walk, delete removes, Engrave
  nudge via props (ids already live in gcProps).
- MusicXML: export `<harmony>` (root/kind/bass, map ø ° + maj7 6 9 sus add6), import it back.

## 4. Playing techniques

- `Technique { id, pos, text }`, `Track.techniques?`. Popover `Shift+P`: free text with
  completions (pizz., arco, con sord., senza sord., sul pont., sul tasto, mute, open, a2, solo, tutti).
- Render: italic text above the staff at pos (skyline shelf shared with dynamics row? no — above
  staff like ottava floor, via `aboveAt`). Selectable + props (dx/dy/hidden) like dynamics.
- Playback: pizz./mute → shorter, softer envelope until arco/open; others ignored.
- MusicXML `<direction><words>`, import matches known words into techniques (others stay ignored).

## 5. Figured bass

- `Figure { id, pos, text }`, `Track.figures?` on the bottom staff track. Popover `Shift+G`:
  `6`, `64`, `65`, `#`, `b7`, `4-3` (comma = stack: `6,4`), `_` continuation line later.
- Render: stacked Academico numerals + SMuFL figbass accidentals below the bass staff (own shelf
  under dynamics). MusicXML `<figured-bass>` export/import.

## 6. Cues

- `Cue { id, pos, dur, from: { playerId, staff }, label }`, `Track.cues?`. Popover `Shift+U`:
  instrument name completion over the other players.
- Render: the source track's events in [pos, pos+dur) drawn grace-size on the host staff when the
  host voice is resting there, label (`Fl.`) at the start, whole-bar rests kept visible.
  Hidden in the full score layout (parts only) unless layout option says otherwise.
- Playback: none (cues are visual).
- MusicXML: exported as cue-size notes in a spare voice; import skips (lossy, accepted).

## 7. Percussion kits

- `Instrument.kit?: { name, perc, line, head? }[]` — several unpitched instruments on one 5-line
  perc staff (line 0–8 bottom-up, head normal/x/diamond).
- Kit presets: drum set (BD 36, SD 38, HH closed 42 line 8 x-head, ride 51, toms 45/47/48, crash 49).
- Entry: on a kit staff, `↑/↓` before confirming moves between kit lines; letters map to nearest.
  Each pitch stores `{ step, octave }` encoding the kit line (reuse staff-position encoding used
  for perc entry; `alter` unused).
- Render: head per kit item; MIDI: each note → its kit item's GM key, channel 9.
- MusicXML: `<score-instrument>` per kit item + `<unpitched>` notes.

## 8. Ossia + divisi (last, biggest)

- Ossia: `Track.ossia?: { id, fromBar, toBar, events }` drawn as reduced staff above the host for
  those systems. Entry via selection → "Create ossia" palette command, edit by clicking into it.
- Divisi: section player flag; `div` spans split the section track into 2 voices rendered as
  2 staves when `divisi` layout option on; `unis.` restores. Condensing logic reused in reverse.
- These two may slip to phase 3 if the rest fills the budget.

## Slices → commits

1. Ornaments (model+render+play+XML) 2. Repitch 3. Chord symbols as items 4. Techniques
5. Figured bass 6. Cues 7. Kits 8. Ossia/divisi (stretch). Branch `parity-phase2`, PR after slice 1.

## Unresolved questions

- Ornament popover: reuse lines popover (`Shift+O`) words or new key? (assume reuse)
- Cues in full score: hidden by default OK?
- Kit entry keys: letters→nearest-line OK, or number row?
- Divisi this phase or defer?
