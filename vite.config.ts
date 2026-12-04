import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'standalone-race',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: html => html.replace(/<script type="module" crossorigin src=/g, '<script defer src=').replace(/ crossorigin/g, ''),
    },
  }],
  build: { target: 'es2022', rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } } },
  test: { environment: 'node' },
});
