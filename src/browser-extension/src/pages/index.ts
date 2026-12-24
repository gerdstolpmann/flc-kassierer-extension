/*
 * Startseite: Mandanten verwalten (öffnen, neu anlegen, löschen) und, wenn
 * ein Mandant geöffnet ist, die Funktionen auflisten.
 */
import {
  createTenant,
  currentTenant,
  deleteTenant,
  listTenants,
  openTenant,
  TENANT_COLORS,
  type Tenant,
} from '../shared/tenants';
import { el, byId } from '../ui/dom';
import { PAGES, renderLayout } from '../ui/layout';

const app = byId('app');

async function render(): Promise<void> {
  await renderLayout('index');
  const open = await currentTenant();
  const tenants = await listTenants();
  app.replaceChildren(el('h1', {}, 'Werkzeuge für den FLC-Kassierer'));

  if (open) {
    const list = el('ul');
    for (const page of PAGES.filter((p) => p.id !== 'index')) {
      list.append(el('li', {}, el('a', { href: chrome.runtime.getURL(page.path) }, page.title)));
    }
    app.append(el('p', {}, `Mandant „${open.tenant.name}“ ist geöffnet. Bitte eine Funktion auswählen:`), list);
  } else {
    app.append(el('p', {}, 'Bitte einen Mandanten öffnen oder neu anlegen.'));
  }

  app.append(el('h2', {}, 'Mandanten'));
  if (tenants.length === 0) {
    app.append(el('p', { class: 'muted' }, 'Es gibt noch keinen Mandanten.'));
  } else {
    const ul = el('ul', { class: 'tenant-list' });
    for (const t of tenants) ul.append(tenantRow(t, open?.tenant.id === t.id));
    app.append(ul);
  }
  app.append(newTenantForm());
}

function tenantRow(t: Tenant, isOpen: boolean): HTMLLIElement {
  const li = el('li', {}, el('span', { class: 'swatch', style: `background: ${t.color}` }), el('span', { class: 'name' }, t.name));
  const error = el('span', { class: 'error-text' });
  if (isOpen) {
    li.append(el('span', { class: 'current' }, '✓ geöffnet'));
  } else {
    const password = el('input', { type: 'password', placeholder: 'Passwort', autocomplete: 'current-password', 'aria-label': `Passwort für ${t.name}` });
    const openButton = el('button', { type: 'submit', class: 'primary' }, 'Öffnen');
    const form = el('form', {}, password, ' ', openButton);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      openButton.disabled = true;
      error.textContent = '';
      try {
        await openTenant(t.id, password.value);
        location.reload();
      } catch (err) {
        error.textContent = errorText(err);
        password.select();
      } finally {
        openButton.disabled = false;
      }
    });
    li.append(form);
  }
  const remove = el('button', { type: 'button', title: `Mandant „${t.name}“ löschen` }, 'Löschen');
  remove.addEventListener('click', async () => {
    if (!confirm(`Mandant „${t.name}“ mit allen Daten (Einstellungen, Buchungen, gespeicherte Transaktionen) löschen? Das lässt sich nicht rückgängig machen.`)) return;
    await deleteTenant(t.id);
    location.reload();
  });
  li.append(remove, error);
  return li;
}

function newTenantForm(): HTMLElement {
  const name = el('input', { type: 'text', id: 'tenant-name', required: true, autocomplete: 'off' });
  const password = el('input', { type: 'password', id: 'tenant-password', required: true, autocomplete: 'new-password' });
  const repeat = el('input', { type: 'password', id: 'tenant-password2', required: true, autocomplete: 'new-password' });
  const colors = el('div', { class: 'colors' });
  TENANT_COLORS.forEach((c, i) => {
    const radio = el('input', { type: 'radio', name: 'tenant-color', value: c.value, checked: i === 0 });
    colors.append(el('label', { style: `background: ${c.value}` }, radio, c.name));
  });
  const error = el('p', { class: 'notice error', hidden: true });
  const submit = el('button', { type: 'submit', class: 'primary' }, 'Mandant anlegen');
  const form = el(
    'form',
    {},
    el(
      'fieldset',
      {},
      el('legend', {}, 'Neuer Mandant'),
      el('div', { class: 'field' }, el('label', { for: name.id }, 'Name'), name),
      el('div', { class: 'field' }, el('label', { for: password.id }, 'Passwort'), password),
      el('div', { class: 'field' }, el('label', { for: repeat.id }, 'Passwort wiederholen'), repeat),
      el('div', { class: 'field' }, el('span', {}, 'Hintergrundfarbe'), colors),
      el(
        'p',
        { class: 'muted' },
        'Mit dem Passwort werden die Token und Passwörter des Mandanten verschlüsselt. Es lässt sich nicht wiederherstellen; ohne Passwort kann der Mandant nur gelöscht werden.',
      ),
      error,
    ),
    submit,
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    error.hidden = true;
    if (password.value !== repeat.value) {
      error.textContent = 'Die beiden Passwörter stimmen nicht überein.';
      error.hidden = false;
      return;
    }
    submit.disabled = true;
    try {
      const color = colors.querySelector<HTMLInputElement>('input:checked')?.value ?? TENANT_COLORS[0]!.value;
      await createTenant(name.value, password.value, color);
      location.reload();
    } catch (err) {
      error.textContent = errorText(err);
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void render();
