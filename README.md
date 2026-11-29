# Solfa

**Live app: [https://delacannon.github.io/solfa/](https://delacannon.github.io/solfa/)**

![Solfa screenshot](public/og-image.png)

Open-source music notation in the browser. Semantic score model, five modes
(Setup · Write · Engrave · Play · Print), keyboard-first note entry, automatic engraving,
built-in playback, PDF / MusicXML / MIDI export, MusicXML + MuseScore import. No server, no account.

```sh
pnpm install
pnpm dev        # http://localhost:5183
pnpm test       # notation engine tests
pnpm build
```

Quick start: `Shift+N` starts note input · `3`–`8` pick a value · `A`–`G` enter pitches ·
`Space` plays · `Ctrl/⌘+K` lists every command.

See [SPEC.md](SPEC.md) for scope, architecture and roadmap.

MIT. Own engraving engine; music glyphs from the [Bravura](https://github.com/steinbergmedia/bravura) SMuFL font, score text in Academico (both SIL OFL, vendored in `src/assets/fonts`).
Samples (`public/samples`, CC BY 3.0): piano — Salamander Grand Piano by Alexander Holm; all other instruments — [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) by Nicholaus P. Brosowsky (sources listed in that repository).
