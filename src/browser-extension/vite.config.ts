import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { buildManifest, type Target } from './manifest.ts';

const root = resolve(import.meta.dirname, 'src');

/** Schreibt die passende manifest.json in das Ausgabeverzeichnis. */
function manifestPlugin(target: Target): Plugin {
  return {
    name: 'flc-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: JSON.stringify(buildManifest(target), null, 2),
      });
    },
  };
}

/**
 * pdfmake bringt ein fertiges Bundle mit, das `globalThis` hilfsweise über
 * `Function("return this")()` ermittelt. Das wird nie ausgeführt (es gibt
 * globalThis), gilt aber bei der Prüfung durch Mozilla als eval. Daher
 * durch `globalThis` ersetzen.
 */
function noFunctionConstructor(): Plugin {
  const pattern = /(?:new\s+)?Function\((["'`])return this\1\)\(\)/g;
  return {
    name: 'flc-no-function-constructor',
    transform(code, id) {
      if (!id.includes('/node_modules/pdfmake/')) return null;
      const replaced = code.replace(pattern, 'globalThis');
      return replaced === code ? null : { code: replaced, map: null };
    },
  };
}

export default defineConfig(({ mode }) => {
  if (mode !== 'chrome' && mode !== 'firefox') {
    throw new Error('Bitte mit --mode chrome oder --mode firefox bauen.');
  }
  const target: Target = mode;
  return {
    root,
    base: './',
    plugins: [manifestPlugin(target), noFunctionConstructor()],
    build: {
      outDir: resolve(import.meta.dirname, 'dist', target),
      emptyOutDir: true,
      // Erweiterungsseiten dürfen keinen Inline-Code enthalten (CSP).
      modulePreload: false,
      assetsInlineLimit: 0,
      sourcemap: true,
      // pdfmake samt Schriften und pdf-lib bilden ein Paket von gut 2 MB;
      // es wird nur auf den Seiten mit Belegerzeugung geladen.
      chunkSizeWarningLimit: 2500,
      target: 'es2022',
      rolldownOptions: {
        input: {
          // Unterseiten – neue Seiten hier und in src/ui/layout.ts eintragen.
          index: resolve(root, 'pages/index.html'),
          settings: resolve(root, 'pages/settings/index.html'),
          'email-invoices': resolve(root, 'pages/email-invoices/index.html'),
          'file-upload': resolve(root, 'pages/file-upload/index.html'),
          'self-receipt': resolve(root, 'pages/self-receipt/index.html'),
          'pdf-preview': resolve(root, 'pages/pdf-preview/index.html'),
          evaluation: resolve(root, 'pages/evaluation/index.html'),
          'sumup-sales': resolve(root, 'pages/sumup-sales/index.html'),
          bookings: resolve(root, 'pages/bookings/index.html'),
          'mollie-invoices': resolve(root, 'pages/mollie-invoices/index.html'),
          'mollie-settlements': resolve(root, 'pages/mollie-settlements/index.html'),
          'pretix-tickets': resolve(root, 'pages/pretix-tickets/index.html'),
          'mollie-reconcile': resolve(root, 'pages/mollie-reconcile/index.html'),
          background: resolve(root, 'background/worker.ts'),
        },
        output: {
          entryFileNames: (chunk) =>
            chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
        },
      },
    },
  };
});
