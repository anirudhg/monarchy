import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig, type Plugin } from 'vitest/config';
import { readBuildInfo } from './build/version.ts';
import { cspMetaTag } from './security/csp.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const buildInfo = readBuildInfo(pkg.version);

// GitHub Pages serves the site at https://<user>.github.io/<repo>/
const BASE = process.env['BASE_PATH'] ?? '/monarchy/';

/**
 * Injects the CSP <meta> tag into the built index.html. Build-only, because the
 * dev server relies on inline scripts (React Fast Refresh) that the CSP forbids.
 * The e2e suite runs against the production build, so the policy is tested.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'monarchy:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/(<meta charset="UTF-8" \/>)/, `$1\n    ${cspMetaTag()}`),
    },
  };
}

/** Emits version.json so a running app can describe a pending update. */
function versionFile(): Plugin {
  return {
    name: 'monarchy:version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(buildInfo, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  base: BASE,
  define: {
    __BUILD_INFO__: JSON.stringify(buildInfo),
  },
  build: {
    sourcemap: true,
  },
  plugins: [
    react(),
    contentSecurityPolicy(),
    versionFile(),
    VitePWA({
      // Never auto-activate a new version: the user taps "Update".
      // See docs/decisions/0004-tap-to-update.md.
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Monarchy',
        short_name: 'Monarchy',
        description: 'Private, on-device personal finance tracker.',
        display: 'standalone',
        background_color: '#0b0d10',
        theme_color: '#0b0d10',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,wasm}'],
        // version.json must always come from the network so updates can be described.
        globIgnores: ['version.json'],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'security/**/*.test.ts', 'build/**/*.test.ts'],
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    unstubGlobals: true,
  },
});
