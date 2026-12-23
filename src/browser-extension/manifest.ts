/**
 * Erzeugt manifest.json für das jeweilige Ziel (Chrome bzw. Firefox).
 * Beide verwenden Manifest V3; Unterschiede gibt es v.a. beim Background-Teil:
 *  - Chrome: Service-Worker (`background.service_worker`)
 *  - Firefox: Event-Page (`background.scripts`) + `browser_specific_settings`
 */
import pkg from './package.json' with { type: 'json' };
import { HOST_PERMISSIONS, OPTIONAL_HOST_PERMISSIONS } from './src/shared/hosts.ts';

export type Target = 'chrome' | 'firefox';

/** Icons aus src/public/icons (erzeugt aus icons/icon.svg, siehe scripts/render-icons.cjs). */
const ICONS = Object.fromEntries([16, 32, 48, 128].map((size) => [String(size), `icons/icon-${size}.png`]));

export function buildManifest(target: Target): Record<string, unknown> {
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: 'FLC-Kassierer',
    version: pkg.version,
    description: pkg.description,
    icons: ICONS,
    action: { default_title: 'FLC-Kassierer öffnen', default_icon: ICONS },
    options_ui: { page: 'pages/settings/index.html', open_in_tab: true },
    permissions: ['storage'],
    host_permissions: HOST_PERMISSIONS,
    optional_host_permissions: OPTIONAL_HOST_PERMISSIONS,
  };

  if (target === 'chrome') {
    manifest.background = { service_worker: 'background.js', type: 'module' };
    // Uint8Array.fromBase64/toBase64 gibt es ab Chrome 140 (Firefox ab 133).
    manifest.minimum_chrome_version = '140';
  } else {
    manifest.background = { scripts: ['background.js'], type: 'module' };
    manifest.browser_specific_settings = {
      gecko: {
        // Feste Add-on-ID; darf nach der ersten Signierung nicht mehr geändert werden.
        id: 'kassierer_extension_1@flc-frankfurt.de',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    };
  }
  return manifest;
}
