import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { legacyCss } from './scripts/legacy-css.js';

// The Samsung TV app (tizen/): the same dashboard, built for the TV's web engine, Chromium 76
// (Tizen 6, 2020–21 models), as one classic script with relative paths so it runs from the
// installed package. The frame's build (vite.config.js) is unchanged.
const root = fileURLToPath(new URL('./src/platform/tv/', import.meta.url));

// Module scripts from a packaged app's file:// origin are refused by older engines, so the bundle is a
// classic deferred script at the end of <body>, after frame-config.js and boot.js.
function classicScript() {
  return {
    name: 'tv-classic-script',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      const tags = [];
      html = html.replace(/\s*<script type="module" crossorigin src="([^"]+)"><\/script>/g, (_, src) => { tags.push('<script defer src="' + src + '"></script>'); return ''; });
      html = html.replace(/<link rel="stylesheet" crossorigin /g, '<link rel="stylesheet" ');
      return html.replace('</body>', '  ' + tags.join('\n  ') + '\n</body>');
    },
  };
}

export default defineConfig({
  root,
  base: './',
  plugins: [svelte(), legacyCss(), classicScript()],
  build: {
    outDir: fileURLToPath(new URL('./dist-tv/', import.meta.url)),
    emptyOutDir: true,
    target: 'chrome76',
    cssTarget: 'chrome76',
    modulePreload: false,
    assetsInlineLimit: 0,
    cssCodeSplit: false, // one stylesheet file, so legacyCss() can rewrite it
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true, entryFileNames: 'assets/app-[hash].js' } },
  },
  server: { host: true, allowedHosts: ['.getbb.app'] },
});
