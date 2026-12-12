import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';
import { cmd, useStore } from './store';
import { file } from './ui/actions';
import { setupInstall } from './ui/install';

setupInstall((f) => void file.load(f));

// dev builds expose the store for automated checks
if (import.meta.env.DEV) Object.assign(window, { solfa: { cmd, useStore } });

// Engraving metrics depend on the music font being present before the first layout.
const fonts = Promise.all([document.fonts.load('40px Bravura'), document.fonts.load('16px Academico'), document.fonts.load('bold 16px Academico')]);
const timeout = new Promise((r) => setTimeout(r, 2500));

void Promise.race([fonts, timeout]).then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
