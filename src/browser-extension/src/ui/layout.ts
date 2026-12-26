/**
 * Gemeinsamer Seitenrahmen: Kopfzeile mit Navigation zwischen den Unterseiten.
 * Jede Seite enthält `<header id="app-header"></header>` und ruft `renderLayout()` auf.
 */
import './common.css';
import { closeTenant, currentTenant, onOpenTenantChanged, removeLegacyData } from '../shared/tenants';
import { el } from './dom';

export interface PageLink {
  id: string;
  title: string;
  /** Pfad relativ zur Erweiterungswurzel. */
  path: string;
}

/** Alle Unterseiten. Neue Seiten hier und in vite.config.ts eintragen. */
export const PAGES: readonly PageLink[] = [
  { id: 'index', title: 'Start', path: 'pages/index.html' },
  { id: 'bookings', title: 'Buchungen', path: 'pages/bookings/index.html' },
  { id: 'email-invoices', title: 'E-Mail-Rechnungen hochladen', path: 'pages/email-invoices/index.html' },
  { id: 'file-upload', title: 'Dateien hochladen', path: 'pages/file-upload/index.html' },
  { id: 'self-receipt', title: 'Freier Eigenbeleg', path: 'pages/self-receipt/index.html' },
  { id: 'mollie-invoices', title: 'Mollie-Rechnungen holen', path: 'pages/mollie-invoices/index.html' },
  { id: 'mollie-settlements', title: 'Mollie-Auszahlungsberichte holen', path: 'pages/mollie-settlements/index.html' },
  { id: 'pretix-tickets', title: 'Tickets holen', path: 'pages/pretix-tickets/index.html' },
  { id: 'mollie-reconcile', title: 'Abgleich Mollie', path: 'pages/mollie-reconcile/index.html' },
  { id: 'sumup-sales', title: 'SumUp-Umsätze', path: 'pages/sumup-sales/index.html' },
  { id: 'evaluation', title: 'Auswertung', path: 'pages/evaluation/index.html' },
  { id: 'settings', title: 'Einstellungen', path: 'pages/settings/index.html' },
];

export const START_PAGE = 'pages/index.html';

/**
 * Baut die Kopfzeile und färbt den Hintergrund mit der Farbe des geöffneten
 * Mandanten. Die Unterseiten gibt es nur mit geöffnetem Mandanten: Ist
 * keiner geöffnet, geht es zur Startseite, und das Ergebnis wird nie
 * erfüllt. Die Seiten starten daher mit `renderLayout(...).then(main)`.
 */
export async function renderLayout(activePageId: string): Promise<void> {
  await removeLegacyData();
  const open = await currentTenant();
  if (!open && activePageId !== 'index') {
    location.replace(chrome.runtime.getURL(START_PAGE));
    return new Promise<never>(() => {});
  }
  // Es ist immer nur ein Mandant geöffnet: Wechselt eine andere Seite ihn, wird diese neu geladen.
  onOpenTenantChanged((id) => {
    if (id !== open?.tenant.id) location.reload();
  });
  if (open) document.documentElement.style.setProperty('--bg', open.tenant.color);
  const current = PAGES.find((p) => p.id === activePageId);
  if (current) document.title = `${current.title} – FLC-Kassierer`;
  const header = document.getElementById('app-header');
  if (!header) return;
  if (!open) {
    header.replaceChildren(el('span', { class: 'brand' }, 'FLC-Kassierer'));
    return;
  }
  const nav = el('nav');
  for (const page of PAGES) {
    nav.append(
      el(
        'a',
        { href: chrome.runtime.getURL(page.path), class: page.id === activePageId ? 'active' : '' },
        page.title,
      ),
    );
  }
  const close = el('button', { type: 'button', class: 'close-tenant', title: 'Mandant schließen' }, 'Schließen');
  close.addEventListener('click', async () => {
    await closeTenant();
    location.replace(chrome.runtime.getURL(START_PAGE));
  });
  header.replaceChildren(
    el('span', { class: 'brand' }, 'FLC-Kassierer'),
    el('span', { class: 'tenant', style: `background: ${open.tenant.color}`, title: 'Geöffneter Mandant' }, open.tenant.name),
    nav,
    close,
  );
}
