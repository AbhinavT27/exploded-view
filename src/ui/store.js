// What stays in this browser: the last few objects made here, each with its
// parts list and a small copy of its photo.
const read = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
const write = (s, k, v) => { try { if (v === null) s.removeItem(k); else s.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const remembered = () => { const l = read(localStorage, 'ev-objects'); return Array.isArray(l) ? l.map((o) => ({ ...o, photo: true })) : []; };
export function remember({ id, name, spec, thumb }) {
  const o = { id, name, spec, thumb };
  let list = [o, ...remembered().filter((x) => x.id !== id).map(({ photo, ...x }) => x)].slice(0, 6);
  while (list.length && !write(localStorage, 'ev-objects', list)) list = list.slice(0, -1); // storage full: forget the oldest
  return o;
}
