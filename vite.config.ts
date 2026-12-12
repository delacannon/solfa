import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { version } from './package.json';

/**
 * Development only: hands the MT-32 ROMs of this machine to the app (MT32_ROM_DIR, or the MT-32 Juce
 * folder), so the MT-32 switch works without picking files. Nothing of it reaches a build.
 */
const localRoms = (): Plugin => ({
  name: 'local-mt32-roms',
  apply: 'serve',
  configureServer(server) {
    const dir = process.env.MT32_ROM_DIR ?? join(homedir(), '.config/MT32Juce/roms');
    server.middlewares.use((req, res, next) => {
      const name = /^\/roms\/(MT32_(?:CONTROL|PCM)\.ROM)$/.exec(req.url ?? '')?.[1];
      const file = name && join(dir, name);
      if (!file || !existsSync(file)) return next();
      res.setHeader('Content-Type', 'application/octet-stream');
      createReadStream(file).pipe(res);
    });
  },
});

export default defineConfig({
  plugins: [react(), localRoms()],
  server: { port: 5183 },
  define: { __APP_VERSION__: JSON.stringify(version) },
});
