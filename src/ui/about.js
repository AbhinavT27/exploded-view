// The "How it works" window, with the photo credits.
import { OBJECTS } from '../objects/index.js';

const link = (href, text) => { const a = document.createElement('a'); a.href = href; a.rel = 'noopener'; a.textContent = text; return a; };

export function about() {
  const $ = (id) => document.getElementById(id);
  $('about-open').onclick = () => $('about').showModal();
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (ev) => { if (ev.target === d || ev.target.closest('[data-close]')) d.close(); });
  $('credits').append('Example photos, all dedicated to the public domain (CC0) on Wikimedia Commons: ', ...OBJECTS.filter((o) => o.photo).flatMap((o, i, all) => [link(o.photo.page, `${o.name.toLowerCase()} by ${o.photo.author}`), o.photo.note ? ` (${o.photo.note})` : '', i < all.length - 1 ? ', ' : '.']));
}
