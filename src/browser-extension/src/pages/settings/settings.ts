import { HOST_PERMISSIONS, API_HOSTS } from '../../shared/hosts';
import {
  clearSetting,
  DEFAULT_DONE_KEYWORD,
  DEFAULT_MAIL_BRIDGE_URL,
  isValidKeyword,
  isValidMerchantCode,
  loadSettings,
  saveSettings,
  mailBridgeOrigin,
  TOKEN_LABELS,
  type MailBridgeSettings,
  type Settings,
  type TokenKey,
} from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';

const layout = renderLayout('settings');

/**
 * Eingabefelder für Token und Passwörter. Kein type="password", damit der
 * Passwort-Manager des Browsers sie nicht zum Speichern oder Ausfüllen
 * anbietet (Firefox ignoriert dort autocomplete="off"); die Zeichen werden
 * per CSS (-webkit-text-security, Chrome und Firefox ab 114) verdeckt.
 */
const SECRET_INPUT = { type: 'text', class: 'secret', autocomplete: 'off', spellcheck: 'false' } as const;

const app = byId('app');

async function render(): Promise<void> {
  const settings = await loadSettings();
  app.replaceChildren(
    el('h1', {}, 'Einstellungen'),
    renderTokens(settings),
    renderSumUp(settings.sumupMerchantCode),
    renderMailBridge(settings.mailBridge),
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
      ...SECRET_INPUT,
      id: key,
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

/** Merchant-Code des SumUp-Kontos (kein Geheimnis, wird angezeigt). */
function renderSumUp(merchantCode: string | undefined): HTMLElement {
  const input = el('input', { type: 'text', id: 'sumup-merchant', value: merchantCode ?? '', placeholder: 'z.B. MH4H92C7', autocomplete: 'off' });
  const error = el('p', { class: 'notice error', hidden: true });
  const form = el(
    'form',
    {},
    el(
      'fieldset',
      {},
      el('legend', {}, 'SumUp'),
      el('div', { class: 'field' }, el('label', { for: input.id }, 'Merchant-Code'), input, el('span', {}, statusLabel(!!merchantCode))),
      el('p', { class: 'muted' }, 'Der Merchant-Code steht im SumUp-Dashboard unter dem Profil bzw. in den Kontodaten.'),
      error,
    ),
    el('button', { type: 'submit', class: 'primary' }, 'SumUp speichern'),
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const value = input.value.trim().toUpperCase();
    if (value && !isValidMerchantCode(value)) {
      error.textContent = 'Der Merchant-Code besteht nur aus Buchstaben und Ziffern.';
      error.hidden = false;
      return;
    }
    if (value) await saveSettings({ sumupMerchantCode: value });
    else await clearSetting('sumupMerchantCode');
    await render();
  });
  return form;
}

/**
 * Zugang zum Postfach über den Mail-Dienst (mail-bridge): Adresse des Dienstes
 * und die persönlichen IMAP-Zugangsdaten. Für eine andere Adresse als die
 * voreingestellte wird beim Speichern die Host-Berechtigung angefordert.
 */
function renderMailBridge(bridge: MailBridgeSettings | undefined): HTMLElement {
  const url = el('input', { type: 'text', id: 'bridge-url', value: bridge?.url ?? DEFAULT_MAIL_BRIDGE_URL, placeholder: DEFAULT_MAIL_BRIDGE_URL });
  const user = el('input', { type: 'text', id: 'bridge-user', value: bridge?.user ?? '', placeholder: 'name@flc-frankfurt.de', autocomplete: 'off' });
  const password = el('input', {
    ...SECRET_INPUT,
    id: 'bridge-password',
    placeholder: bridge?.password ? '•••••••• (zum Überschreiben neu eingeben)' : 'Passwort eingeben',
  });
  const keyword = el('input', {
    type: 'text',
    id: 'bridge-keyword',
    value: bridge?.keyword ?? DEFAULT_DONE_KEYWORD,
    placeholder: 'leer: kein Schlagwort setzen',
    autocomplete: 'off',
  });
  const error = el('p', { class: 'notice error', hidden: true });

  const row = (label: string, input: HTMLElement, extra: Node | string = '') =>
    el('div', { class: 'field' }, el('label', { for: input.id }, label), input, el('span', {}, extra));

  const form = el(
    'form',
    {},
    el(
      'fieldset',
      {},
      el('legend', {}, 'E-Mail-Postfach'),
      el('p', { class: 'muted' }, 'Persönliche Zugangsdaten zum E-Mail-Postfach. Der Zugriff erfolgt über den Mail-Dienst; der E-Mail-Server ist dort eingerichtet.'),
      row('Benutzername', user),
      row('Passwort', password, statusLabel(!!bridge?.password)),
      row('Mail-Dienst', url),
      row('Schlagwort „erledigt“', keyword),
      el(
        'p',
        { class: 'muted' },
        'Dieses Schlagwort wird nach dem Hochladen an der E-Mail gesetzt; so markierte E-Mails werden in der Liste ausgeblendet. ' +
          'Einzutragen ist der Schlüssel, unter dem Thunderbird das Schlagwort speichert, meist der Name in Kleinbuchstaben (ERLEDIGT → erledigt). ' +
          'Nachsehen lässt er sich in Thunderbird unter Einstellungen → Allgemein → Konfiguration bearbeiten, Suche nach „mailnews.tags.“.',
      ),
      error,
    ),
    el('button', { type: 'submit', class: 'primary' }, 'Postfach speichern'),
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    error.hidden = true;
    try {
      const value = url.value.trim();
      const origin = mailBridgeOrigin(value);
      const kw = keyword.value.trim();
      if (kw && !isValidKeyword(kw)) {
        throw new Error('Das Schlagwort darf keine Leerzeichen, Umlaute oder die Zeichen ( ) { % * " \\ ] enthalten.');
      }
      // permissions.request muss direkt aus der Benutzeraktion heraus aufgerufen werden.
      const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
      if (!granted) throw new Error(`Der Zugriff auf ${origin} wurde nicht erlaubt.`);
      await saveSettings({
        mailBridge: {
          url: value,
          user: user.value.trim(),
          password: password.value || bridge?.password || '',
          keyword: kw,
        },
      });
      await render();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      error.hidden = false;
    }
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

void layout.then(render);
