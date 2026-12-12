import { useEffect } from 'react';
import { cmd, useStore, type PopKind } from '../store';
import type { Artic, Mode } from '../model/types';
import { file } from './actions';
import { DURS } from './bits';

const MODES: Mode[] = ['setup', 'write', 'engrave', 'play', 'print'];
const DUR_KEYS: Record<string, number> = Object.fromEntries(DURS.map((d) => [d.key, d.base]));
const POP_KEYS: Record<string, PopKind> = { D: 'dynamics', M: 'meter', K: 'key', T: 'tempo', B: 'bars', L: 'lyrics', O: 'lines', A: 'rehearsal', Q: 'chord', P: 'technique', G: 'figure', U: 'cue' };
const ARTIC_KEYS: Record<string, Artic> = { ']': 'staccato', '[': 'accent', "'": 'tenuto', '\\': 'marcato' };
const STEP: Record<string, number> = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };

function onKey(e: KeyboardEvent) {
  const s = useStore.getState();
  const el = e.target as HTMLElement;
  const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  const done = () => e.preventDefault();

  if (mod && k.toLowerCase() === 'k') return done(), cmd.togglePalette();
  // Esc always leaves note input, even with focus parked on a button or field
  if (k === 'Escape' && s.study && !s.palette) {
    e.preventDefault();
    return cmd.toggleStudy();
  }
  if (k === 'Escape' && s.caret && !s.palette && !s.popover && !s.recording) {
    if (typing) (el as HTMLElement).blur();
    return cmd.stopInput();
  }
  if (typing || s.palette) return;
  // study view: step through the piece chord by chord
  if (s.study && !mod && (k === 'ArrowRight' || k === 'ArrowLeft')) return done(), void cmd.studyStep(k === 'ArrowRight' ? 1 : -1);

  if (mod) {
    if (/^[1-5]$/.test(k) && !e.altKey) return done(), cmd.setMode(MODES[+k - 1]);
    switch (k.toLowerCase()) {
      case 'z':
        return done(), e.shiftKey ? cmd.redo() : cmd.undo();
      case 'y':
        return done(), cmd.redo();
      case 'c':
        return cmd.copy();
      case 'v':
        return done(), cmd.paste();
      case 'a':
        return done(), cmd.selectAll();
      case 's':
        return done(), file.save();
      case 'o':
        return done(), void file.open();
      case 'p':
        return done(), file.print();
      case '=':
      case '+':
        return done(), cmd.setZoom(s.zoom * 1.15);
      case '-':
        return done(), cmd.setZoom(s.zoom / 1.15);
      case '0':
        return done(), cmd.setZoom(1);
    }
    if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) return done(), cmd.transpose('octave', k === 'ArrowUp' ? 1 : -1);
    if (s.caret && (k === 'ArrowLeft' || k === 'ArrowRight')) return done(), cmd.moveCaret(k === 'ArrowRight' ? 1 : -1, true);
    return;
  }

  if (k === ' ') return done(), cmd.togglePlay(e.shiftKey);
  if (k === 'Escape') {
    if (s.recording) return cmd.stop();
    if (s.popover) return cmd.openPopover(null);
    if (s.caret) return cmd.stopInput();
    if (s.playing) return cmd.stop();
    return cmd.clearSelection();
  }
  if (s.mode === 'engrave' && e.shiftKey && k === 'S') return done(), cmd.toggleBreak();
  // Engrave mode: Alt+arrows widen / narrow the marked bar (note spacing)
  if (s.mode === 'engrave' && e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight') && !s.sel.length && !s.selDyn && !s.selSpan)
    return done(), cmd.barWidth(k === 'ArrowRight' ? 1 : -1, e.shiftKey);
  // Engrave mode: arrows push the selected item around (Ctrl is taken; Shift moves by a staff space)
  if (s.mode === 'engrave' && /^Arrow/.test(k) && (s.sel.length || s.selDyn || s.selSpan)) {
    const d = e.shiftKey ? 10 : 2.5;
    const [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[k as 'ArrowLeft']!;
    return done(), cmd.nudge(dx, dy);
  }
  if ((s.mode === 'write' || s.mode === 'engrave') && !e.shiftKey && k.toLowerCase() === 'f' && !s.caret) {
    if (s.sel.length || s.selSpan) return done(), cmd.flip();
  }
  if (s.mode !== 'write') return;

  // a selected line: Alt+←/→ moves it, Shift+Alt+←/→ lengthens or shortens it
  if (s.selSpan && e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) return done(), cmd.moveSpan(k === 'ArrowRight' ? 1 : -1, e.shiftKey);
  if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) return done(), cmd.transpose(e.shiftKey ? 'semi' : 'step', k === 'ArrowUp' ? 1 : -1);
  if (e.altKey) return;

  if (e.shiftKey && k === 'N') return done(), cmd.toggleInput();
  if (e.shiftKey && k === 'R') return done(), void cmd.toggleRecord();
  if (e.shiftKey && POP_KEYS[k]) return done(), cmd.openPopover(POP_KEYS[k]);
  if (k === 'Enter') return done(), cmd.toggleInput();

  switch (k) {
    case 'ArrowLeft':
    case 'ArrowRight': {
      const dir = k === 'ArrowRight' ? 1 : -1;
      return done(), s.caret ? cmd.moveCaret(dir) : cmd.selectStep(dir, e.shiftKey);
    }
    case 'ArrowUp':
    case 'ArrowDown':
      return done(), cmd.selectStaff(k === 'ArrowDown' ? 1 : -1);
    case 'Delete':
      return done(), cmd.del();
    case 'Backspace':
      return done(), cmd.backspace();
    case '.':
      return cmd.toggleDot();
    case ',':
      return s.caret ? cmd.inputRest() : undefined;
    case ';':
      return done(), s.caret ? cmd.openPopover('tuplet') : cmd.triplet();
    case '/':
      return done(), cmd.toggleGrace();
    case '0':
      return cmd.setAcc(0);
    case '-':
      return cmd.setAcc(-1);
    case '=':
      return cmd.setAcc(1);
  }
  if (DUR_KEYS[k]) return cmd.setDur(DUR_KEYS[k]);
  if (ARTIC_KEYS[k]) return done(), cmd.toggleArtic(ARTIC_KEYS[k]);
  const lower = k.toLowerCase();
  if (e.shiftKey) return;
  if (lower === 'i' && s.caret) return done(), cmd.toggleInsert();
  if (lower === 'l' && s.caret) return done(), cmd.toggleRepitch();
  if (lower in STEP && s.caret) return done(), cmd.inputPitch(STEP[lower]);
  if (!s.caret && s.sel.length && (lower === 'n' || lower === 'm')) return done(), cmd.crossStaff(lower === 'n' ? 'up' : 'down');
  if (lower === 'q') return cmd.toggleChord();
  if (lower === 'v') return cmd.setVoice(s.voice + 1);
  if (lower === 't') return cmd.tie();
  if (lower === 's') return cmd.slur();
}

export function useKeyboard() {
  useEffect(() => {
    // dropping a score file anywhere on the window opens / imports it
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      e.preventDefault();
      void file.load(f);
    };
    // the app has its own right-click menu on the score; the browser's stays only in text fields
    const noMenu = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) e.preventDefault();
    };
    window.addEventListener('contextmenu', noMenu);
    window.addEventListener('keydown', onKey);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
}
