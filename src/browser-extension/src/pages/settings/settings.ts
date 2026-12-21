import { HOST_PERMISSIONS, API_HOSTS } from '../../shared/hosts';
import {
  clearSetting,
  loadSettings,
  saveSettings,
  TOKEN_LABELS,
  type ImapSettings,
  type Settings,
  type TokenKey,
} from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';

renderLayout('settings');

const app = byId('app');

async function render(): Promise<void> {
  const settings = await loadSettings();
  app.replaceChildren(
    el('h1', {}, 'Einstellungen'),
    renderTokens(settings),
    renderImap(settings.imap),
    await renderPermissions(),
  );
}

function statusLabel(present: boolean): HTMLElement {
  return el('span', { class: present ? 'status present' : 'status' }, present ? '✓ gespeichert' : 'nicht gesetzt');
}

/** Token werden nie angezeigt; ein leeres Feld lässt den gespeicherten Wert unverändert. */
function renderTokens(settings: Settings): HTMLElement {
  const form = el('form');
  const fieldset = el('fieldset', {}, el('legend', {}, 'API-Token'));
  const inputs = new Map<TokenKey, HTMLInputElement>();

  for (const [key, label] of Object.entries(TOKEN_LABELS) as [TokenKey, string][]) {
    const present = !!settings[key];
    const input = el('input', {
      type: 'password',
      id: key,
      autocomplete: 'off',
      placeholder: present ? '•••••••• (zum Überschreiben neu eingeben)' : 'Token eingeben',
    });
    inputs.set(key, input);
    const remove = el('button', { type: 'button', hidden: !present }, 'Löschen');
    remove.addEventListener('click', async () => {
      await clearSetting(key);
      await render();
    });
    fieldset.append(
      el('div', { class: 'field' }, el('label', { for: key }, label), input, el('span', {}, statusLabel(present), ' ', remove)),
    );
  }

  form.append(fieldset, el('button', { type: 'submit', class: 'primary' }, 'Token speichern'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const patch: Partial<Settings> = {};
    for (const [key, input] of inputs) {
      const value = input.value.trim();
      if (value) patch[key] = value;
    }
    await saveSettings(patch);
    await render();
  });
  return form;
}

function renderImap(imap: ImapSettings | undefined): HTMLElement {
  const host = el('input', { type: 'text', id: 'imap-host', value: imap?.host ?? '', placeholder: 'imap.example.org' });
  const port = el('input', { type: 'number', id: 'imap-port', value: String(imap?.port ?? 993), min: '1', max: '65535' });
  const tls = el('input', { type: 'checkbox', id: 'imap-tls', checked: imap?.tls ?? true });
  const user = el('input', { type: 'text', id: 'imap-user', value: imap?.user ?? '', autocomplete: 'off' });
  const password = el('input', {
    type: 'password',
    id: 'imap-password',
    autocomplete: 'off',
    placeholder: imap?.password ? '•••••••• (zum Überschreiben neu eingeben)' : 'Passwort eingeben',
  });

  const row = (label: string, input: HTMLElement, extra: Node | string = '') =>
    el('div', { class: 'field' }, el('label', { for: input.id }, label), input, el('span', {}, extra));

  const form = el(
    'form',
    {},
    el(
      'fieldset',
      {},
      el('legend', {}, 'E-Mail-Postfach (IMAP)'),
      row('Server', host),
      row('Port', port),
      row('TLS (IMAPS)', tls),
      row('Benutzername', user),
      row('Passwort', password, statusLabel(!!imap?.password)),
    ),
    el('button', { type: 'submit', class: 'primary' }, 'Postfach speichern'),
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await saveSettings({
      imap: {
        host: host.value.trim(),
        port: Number(port.value),
        tls: tls.checked,
        user: user.value.trim(),
        password: password.value || imap?.password || '',
      },
    });
    await render();
  });
  return form;
}

/**
 * Firefox gewährt Host-Berechtigungen unter Manifest V3 nicht in jedem Fall
 * automatisch. Hier kann man sie prüfen und anfordern.
 */
async function renderPermissions(): Promise<HTMLElement> {
  const granted = await chrome.permissions.contains({ origins: HOST_PERMISSIONS });
  const section = el(
    'fieldset',
    {},
    el('legend', {}, 'Zugriffsrechte auf Web-Dienste'),
    el('p', {}, 'Die Erweiterung greift auf folgende Dienste zu:'),
    el('ul', {}, ...API_HOSTS.map((h) => el('li', {}, `${h.name}: ${h.pattern}`))),
  );
  if (granted) {
    section.append(el('p', { class: 'status present' }, '✓ Alle Zugriffsrechte sind erteilt.'));
  } else {
    const button = el('button', { type: 'button', class: 'primary' }, 'Zugriffsrechte erteilen');
    button.addEventListener('click', async () => {
      await chrome.permissions.request({ origins: HOST_PERMISSIONS });
      await render();
    });
    section.append(el('p', { class: 'notice error' }, 'Nicht alle Zugriffsrechte sind erteilt.'), button);
  }
  return section;
}

void render();
