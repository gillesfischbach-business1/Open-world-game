import { defineConfig } from 'vite';
// base './' → läuft unter jeder Adresse (Spiel-Zweig, Cloud-Server, Unterordner)
export default defineConfig({
  base: './',
  build: {
    target: 'es2022', chunkSizeWarningLimit: 9000, assetsInlineLimit: 0,
    // SINGLE=1: alles in eine Datei (z. B. für eine claude.ai-Seite)
    ...(process.env.SINGLE ? { rolldownOptions: { output: { codeSplitting: false } } } : {}),
  },
});
