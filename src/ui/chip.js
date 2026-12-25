// One object in the picker.
const icon = '<svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="13" cy="13" r="7.6"/><path d="M13 8.6V13l2.8 1.8M10 5.8 10.6 2h4.8l.6 3.8M10 20.2l.6 3.8h4.8l.6-3.8"/></svg>';

export function chip(o, current) {
  const b = document.createElement('button'), s = document.createElement('span');
  b.type = 'button'; b.className = 'pick'; b.setAttribute('role', 'listitem');
  if (current) b.setAttribute('aria-current', 'true');
  let i;
  if (o.photo) { i = new Image(); i.src = o.mine ? o.thumb : `examples/${o.id}.jpg`; i.alt = ''; i.loading = 'lazy'; } else { i = document.createElement('i'); i.style.setProperty('--tint', o.tint); i.innerHTML = icon; }
  s.textContent = o.name;
  b.append(i, s);
  return b;
}
