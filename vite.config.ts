import { defineConfig, type Plugin } from 'vite';

// Only the one thing this file reads from the environment; the project has no Node typings of its own.
declare const process: { env: Record<string, string | undefined> };

/** The commit the game is built from, shown on the title screen: the deploy knows it, a local build and the dev server do not. */
const BUILD = (process.env.GITHUB_SHA ?? '').slice(0, 7) || 'local';

/**
 * Browsers refuse module scripts and CORS-flagged assets on file:// URLs. Emitting a classic script
 * lets the built game run by simply opening dist/index.html, with no web server.
 */
function classicScript(): Plugin {
  return {
    name: 'classic-script',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html
          .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, '<script defer src="$1"></script>')
          .replace(/ crossorigin/g, '');
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [classicScript()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120000,
  },
});
