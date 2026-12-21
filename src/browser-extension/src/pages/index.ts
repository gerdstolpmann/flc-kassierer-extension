import { el, byId } from '../ui/dom';
import { PAGES, renderLayout } from '../ui/layout';

renderLayout('index');

const list = el('ul');
for (const page of PAGES.filter((p) => p.id !== 'index')) {
  list.append(el('li', {}, el('a', { href: chrome.runtime.getURL(page.path) }, page.title)));
}
byId('app').append(
  el('h1', {}, 'Werkzeuge für den FLC-Kassierer'),
  el('p', {}, 'Bitte eine Funktion auswählen:'),
  list,
);
