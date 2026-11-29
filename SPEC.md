# Solfa — specification

Open-source (MIT), browser-based professional music notation. Same *class* of tool as the desktop scoring
programs (semantic score model, five-mode workflow, keyboard-first entry, automatic engraving), with its own
name, identity and interface. No proprietary code, assets, file formats or trade dress are used.

Status legend: **[x]** implemented in v0.1 · **[~]** partial · **[ ]** roadmap.

---

## 1. Product principles

1. **Music is semantic, notation is derived.** A note is `position + duration + pitches`. Barlines, ties across
   barlines, rest filling, beaming, accidentals and stem directions are computed, never stored. Changing a time
   signature re-notates everything after it.
2. **Keyboard first, mouse complete.** Every action has a key; every action is also reachable from a panel,
   and from the command palette (`Ctrl/⌘+K`).
3. **One project, many views.** Players → Flows → Layouts. A full score and each part are different layouts of
   the same music; edits appear everywhere.
4. **Five modes, one canvas.** Setup, Write, Engrave, Play, Print. Mode switch never loses selection or scroll.
5. **Local first.** No account, no server. Autosave to browser storage; projects are plain JSON files.
6. **Calm UI.** The page is the brightest thing on screen. Chrome is dark, quiet, and gets out of the way.

## 2. Domain model

| Concept | Definition |
|---|---|
| Project | Title, subtitle, composer, players, flows, layouts. |
| Player | A musician holding one instrument (1..n staves). Mixer state (volume, mute, solo). |
| Instrument | Name, abbreviation, family, staves + clefs, playback sound. |
| Flow | Independent span of music (movement, song, cue). Own bars, meters, keys, tempos, tracks. |
| Track | Music of one staff in one flow: note events, dynamics, slurs. |
| Note event | `id, pos, dur` in ticks (110880/quarter — exact for 128ths and 3/5/7/11-tuplets), `pitches[]` (step/alter/octave), articulations, lyric. |
| Layout | Named view: set of players + engraving options (page, staff size, spacing, casting-off). |

Derived (never persisted): bar map, notated tokens (split + tied durations, rests), beams, accidentals,
system/page casting-off, playback schedule.

## 3. Modes

### 3.1 Setup
- [x] Players: add (instrument picker with search + families), rename, reorder, remove.
- [x] Flows: add, rename, duplicate, remove, select.
- [x] Layouts: automatic full score + one part per player; custom layouts; player ↔ layout assignment.
- [x] Project info: title, subtitle, composer.
- [ ] Section players / divisi, doubling (multi-instrument players), ensembles & templates.
- [ ] Player ↔ flow assignment (tacet), per-layout flow selection.
- [ ] Transposing instruments display (model has the hook; concert pitch only now).

### 3.2 Write
- [x] Caret note input (`Shift+N` / `Enter` / double-click), duration-before-pitch.
- [x] Pitch by letter `A–G`, octave chosen nearest to previous pitch; `Ctrl+Alt+↑/↓` shifts octave.
- [x] Durations `3`–`8` (32nd … whole, `6` = quarter), dot `.`, rest `,`, chord mode `Q`.
- [x] Accidentals `0` natural, `-` flat, `=` sharp (pending for next note or applied to selection).
- [x] Overwrite semantics: a new note trims/replaces what it overlaps. Notes freely cross barlines.
- [x] Automatic rhythmic notation: splitting at barlines and beat groups, ties, rest consolidation, beaming.
- [x] Selection: click, `Shift/Ctrl+click`, `←/→` navigate, `Ctrl+A`; `Alt+↑/↓` diatonic, `Shift+Alt+↑/↓` chromatic.
- [x] Edit: change duration of selection, delete, tie `T` (merge with next), copy/paste `Ctrl+C/V`.
- [x] Articulations: staccato `]`, accent `[`, tenuto `'`, marcato `\`, fermata (panel).
- [x] Popovers (type, `Enter`): dynamics `Shift+D`, meter `Shift+M`, key `Shift+K`, tempo `Shift+T`,
      bars `Shift+B`, lyrics `Shift+L`.
- [x] Slurs `S` over a selected range.
- [x] Undo/redo (unlimited, structural sharing).
- [~] Multiple staves per instrument (grand staff) — yes; multiple voices per staff — roadmap.
- [x] Hairpins, octave lines (8va/8vb/15ma/15mb), pedal lines, trills, glissandos, text lines as
      position-based spanners (`Shift+O` popover; `<`/`>`/`p<f` in the dynamics popover); drawn with
      system-break continuation, played (ramps, sustain, trills), MusicXML both ways.
- [x] Item properties: per-item overrides (stem, beam, tie/curve side, offsets, hidden), global or
      per layout; Properties panel, `F` flips, arrows nudge in Engrave mode.
- [x] Ornaments beyond trills: mordents, turns, single-note tremolos (lines popover `mord` `turn`
      `trem1-3`), played and exchanged through MusicXML/MuseScore.
- [x] Lock-duration re-pitching (`L` in note input: letters / MIDI change pitches, rhythm stays).
- [x] Chord symbols as items (`Shift+Q`: `Dm7`, `G7/B`, `F♯ø`…), MusicXML harmony both ways.
- [x] Playing techniques (`Shift+P`: pizz., arco, con sord.…), skyline-placed, coloured playback,
      MusicXML direction words both ways.
- [x] Figured bass (`Shift+G`: `6,4` `#6`…) under the bass staff, MusicXML figured-bass both ways.
- [x] Cues (`Shift+U`, visual): another player's bar grace-size while the staff rests.
- [x] Percussion kits: drum set on one 5-line staff (positions + x heads, letters snap to the
      nearest kit line, GM drum keys in playback/MIDI, MusicXML unpitched both ways).
- [ ] Ossia, divisi, section players.
- [x] Page view: single column or two-page spreads (status bar toggle / palette), zoom auto-fits.
- [ ] Galley (continuous) view.

### 3.3 Engrave
- [x] Per-layout options: page size + orientation, staff size (mm), margins, staff and system gaps,
      note spacing, fixed bars per system, bar numbers.
- [x] System breaks on any bar (toggle); margin/frame guides.
- [x] Automatic horizontal spacing + full justification; automatic vertical casting-off to pages.
- [ ] Frames (music/text/graphic), master pages, manual note-spacing handles, per-item properties
      (stem flips, tie/slur shapes), staff spacing handles, condensing, font styles, engraving rules dialog.

### 3.4 Play
- [x] Sampled instruments (CC BY 3.0, vendored, lazy-loaded per set): piano, flute, clarinet, bassoon, saxophone,
      horn, trumpet, trombone, tuba, organ, harp, guitar, xylophone, violin, viola, cello, contrabass.
- [x] WebAudio synth fallback for the rest (oboe, voices, mallets, harpsichord); small reverb; mixer.
- [x] Tempo map from tempo changes; dynamics drive velocity; articulations shape length/attack.
- [x] Piano-roll overview per staff, click to audition; moving playhead in every mode; start from selection.
- [ ] Editable piano roll, automation lanes, sampled instruments (SFZ/SF2), WebMIDI out, repeats playback,
      swing, expression maps, audio export.

### 3.5 Print
- [x] Page preview of any layout; print / save as PDF through the browser (vector, exact page size).
- [x] Export MusicXML 4 (partwise), Standard MIDI File (type 1), project JSON; open project JSON.
- [~] Import (Open `Ctrl+O` or drag a file onto the window): MusicXML `.musicxml` `.xml` `.mxl`, MuseScore 3/4 `.mscz` `.mscx`. Notes, chords, ties, keys, meters, tempos, dynamics, slurs, articulations, lyrics, pickup bars, transposing parts → concert pitch. Simplified with a report: irregular tuplets (5, 7 …) rounded, voices beyond four per staff, percussion / repeats / mid-piece clef changes skipped. MuseScore 1–2 files: re-save or export MusicXML.
- [x] MIDI file import (`.mid`): tracks → players, grand staff detected, played timing quantised to 16ths.
- [x] MIDI keyboard (Web MIDI): step input at the caret (keys held together = chord), live recording with metronome and one-bar count-in (`Shift+R`), hands split at middle C on grand staves.
- [x] Mouse entry: in note input a click on the staff writes the note under a ghost notehead; right-click menu on notes / bars (add note by value, accidentals, articulations, notations, play / record / write from here, copy / paste / delete).
- [x] Voices: up to four per staff (`V` cycles; with a selection moves it). Stems split up / down, rests shift, extra voices show only in bars where they have music.
- [x] Tuplets (`;` at the caret opens a popover: `3`, `5:4`, `7:4`, `2:3` … any ratio the grid holds, nested two levels deep). The tick grid (TPQ 110880 = 2⁵·3²·5·7·11) holds every ratio built from 3, 5, 7 and 11 exactly.
- [x] Grace notes (`/` in note input: pitches lean on the note at the caret or the next one entered); played just before the beat.
- [x] Import / export keep voices, triplets and grace notes (MusicXML both ways, MuseScore in).
- [x] Transposing instruments: clarinet, bass clarinet, horn, trumpet, saxes written at transposed pitch with their own key signature when the layout is set to *Transposed pitch* (parts by default; score at concert pitch). Octave instruments (piccolo, contrabass, guitar, glockenspiel, xylophone) always written at their octave. Typing and mouse entry follow what is written.
- [x] Clefs: change from any bar (right-click → clef row, or palette); octave treble clef (tenor voice). Imported and exported in MusicXML, imported from MuseScore.
- [x] Loop playback: Shift + click bars to mark a range, Space repeats it; chip in the transport clears it.
- [x] Dynamics explain themselves: selecting one shows its name and meaning and plays the note at that loudness; the dynamics popover describes each marking.
- [x] Drag a note up or down to re-pitch it (whole selection moves with it, stays in the key, ghost notehead shows the target, one undo step).
- [x] Chord progression helper (Write panel): type functions as roman numerals — `I | [iiø/vi V/vi] → vi | [{ii/IV} V/IV] → IV iii | [ii V] →` — and see / hear each chord in the key at the caret; secondary functions `X/Y`, `[ ]` cadence brackets, `{ }` optional, `→` resolution, qualities `ø ° + 7 maj7 6 9 sus`, `b`/`#` degrees, major / minor, optional 7ths. *Write* puts chord names above the system, numerals below, and block chords in the left hand (or the staff) at 1 bar / ½ bar / 1 beat each. *Generate*: random progression by recipe — 8 / 12 / 16 chords walking the key by function, 1+ cadence (authentic, half, plagal or deceptive; extra half cadence mid-way from 12 chords), 1 or 2 secondary dominants written `[V/x] → x`; major or minor. Inversions: figured bass `I6` (3rd in the bass) `I64` (5th) `V65 V43 V42`, or by bass tone `I^3 I^5`; chord names show the slash bass (`C/E`); added sixth is `add6`. *Voicing* for untyped chords: root / 1st / 2nd inversion / smooth (inversion nearest the previous chord). *Melody*: none / period (a b a′ b′, closing on the root) / sentence (a a′ fragments cadence) — generated over the chords into the right hand: chord tones on strong beats and chord changes, steps in the key between, chord accidentals respected. *Left hand* pattern: block / broken (root, fifth, tenth held) / arpeggio (eighths up and back). Example: lullaby chord study (3/4, slash + borrowed chords, key change, repeat; right hand empty).
- [x] Delete / Backspace with bars marked (Shift + click range, or one clicked bar) empties them.
- [x] Note input state shown as a pill over the score and an outline; Esc always leaves it.
- [x] Pickup bar (anacrusis): a short first bar, set per flow in Setup (*Pickup*, in quarter notes); not counted in bar numbers; beamed as the tail of a full bar. MusicXML both ways (`implicit`), MuseScore in.
- [x] Repeat barlines: start / end per bar (right-click a bar, or palette); drawn, played twice, MusicXML both ways, MuseScore in.
- [x] 1st / 2nd endings (voltas) over marked bars (palette); drawn as brackets, playback skips the first ending on the repeat, MusicXML both ways, MuseScore (Volta) in.
- [x] Rehearsal marks (`Shift+A`, next free letter suggested); boxed above the system, MusicXML both ways, MuseScore in.
- [x] Multi-bar rests in parts: runs of silent bars collapse to one bar with the H-bar and count (automatic, score layouts keep every bar).
- [x] Segno / Coda / Fine / To Coda signs and D.C. / D.S. al Fine / al Coda instructions (palette, per bar); drawn above the top staff, playback follows the jump, MusicXML both ways.
- [x] Insert mode (`I` in note input): new notes and rests push the voice's later music right instead of overwriting.
- [x] Cross-staff beaming (`N` / `M` on a selection): notes of a grand-staff instrument drawn on the neighbouring staff, beamed with their own voice; mixed groups take a flat beam between the staves.
- [x] Note-spacing handles (Engrave: `Alt ←/→` on the clicked bar, layout-local).
- [x] Running header / footer with tokens and free text frames per layout (Engrave inspector).
- [x] Condensing: a layout option joins pairs of identical single-staff instruments onto one staff ("Flute 1.2", upper / lower voice), engraved from the parts.
- [x] Unpitched percussion: snare, bass drum, crash, triangle, woodblock on a percussion-clef staff, written on the middle line; drum-channel MIDI export, thunk synth playback.
- [ ] PNG/SVG per page, batch part export, booklet/spreads.

## 4. Engraving engine

Pipeline: `project → bar map → notate (tokens per bar per staff) → horizontal spacing → casting-off
(systems) → vertical layout (pages) → draw (SMuFL glyphs, SVG) → geometry map (hit-testing, caret, playhead)`.

- Rhythm notation rules: split at barlines; simple meters keep the half-bar visible in 4/4; compound meters
  split at dotted-beat groups; syncopations only when they are an exact single value; rests align to their own
  size; empty bar = centred bar rest.
- Spacing: per-bar rhythmic columns, width ∝ duration^0.55, padding for clef/key/meter; systems justified.
- Own renderer: SMuFL glyphs from the vendored Bravura font (OFL) straight to SVG. Text in Academico (OFL).
- Geometry map gives every notated token and bar a box in page units; UI overlays never touch engraving.

## 5. UX specification

- **Shell**: top bar = wordmark · project title (inline rename) · centred mode switcher · transport
  (play/stop, position, tempo) · undo/redo · layout selector. Left = tool rail (mode dependent).
  Right = inspector (mode dependent). Bottom = status line: context hint, selection read-out, zoom.
- **Mode switcher**: `Ctrl/⌘+1…5`. Animated marker, serif labels with mono indices.
- **Caret**: vermilion line across the staff + chip showing the armed duration. Grid = armed duration.
- **Popovers**: appear above the caret/selection; one text field, live validation, example syntax shown,
  `Esc` cancels, `Enter` commits; never modal.
- **Command palette** `Ctrl/⌘+K`: fuzzy search over every command, shows shortcut.
- **Feedback**: entered/selected notes sound; invalid input shakes the popover; toasts for file operations.
- **Empty states** teach the next key to press. Status line always shows the most useful next shortcut.
- **Accessibility**: all controls are real buttons with labels/tooltips, focus rings, `prefers-reduced-motion`.
- **Visual identity**: "engraver's desk at night" — warm near-black chrome, cream paper, vermilion (edit) and
  brass (playback) inks; Instrument Serif / Instrument Sans / IBM Plex Mono; music glyphs for tool icons.

## 6. Architecture

```
src/
  model/      types, pitch maths, instruments catalogue, bar map, project factory        (pure)
  engine/     notate.ts (rhythm → tokens)  ·  layout.ts (casting-off + drawing + geometry)
  audio/      WebAudio synth + scheduler
  io/         MusicXML writer, MIDI writer, zip reader, file helpers; import/ (MusicXML + MuseScore parsers → shared builder)
  store.ts    zustand + immer: project, history, UI state, every command
  ui/         shell, score view, mode panels, popover, palette, keyboard map
```

- Stack: TypeScript (strict), React 19, Vite, zustand + immer, pnpm. No backend, no engraving library.
- Commands are plain functions on the store → shared by keys, panels and palette.
- Persistence: zustand `persist` middleware → `localStorage` key `solfa.state.v1` (debounced; project, last 40 undo / redo steps, layout, flow, mode, zoom, spread). Falls back to less history when storage is full. Project file stays versioned JSON (`format: "solfa", version: 1`).
- Tests: Vitest on the pure layers (notation splitting, pitch, bar map).

## 7. Roadmap (order)

1. Voices per staff, tuplets, grace notes, hairpins, chord symbols.
2. Triplet detection in recording, irregular tuplets; galley view; transposed layouts.
3. Own engraving renderer — **the only engine** (SMuFL glyphs straight to SVG: staves, clefs, keys
   with cancellation, meters, chords, accidentals + courtesy, ledger lines, beams with conventional
   wide groups and secondaries, nested tuplet brackets, ties, graces, articulations, lyrics under the
   ink, braces, repeats, spanners, multi-voice; vertical spacing follows the ink; skylines place
   lyrics, dynamics and lines clear of the music; accidental widths measured from the font feed
   casting-off; cross-staff beaming with `N`/`M`). VexFlow removed; Bravura/Academico vendored.
   Next: frames and master pages, note-spacing handles, condensing.
4. Sampled playback (SFZ), editable piano roll, WebMIDI in/out.
5. Collaboration (CRDT over the event model), PWA/offline install.
