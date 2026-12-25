// What stays in this browser: the visitor's key (only if they ask), and the
// last few objects they made. And links that carry a parts list.
const read = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
const write = (s, k, v) => { try { if (v === null) s.removeItem(k); else s.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const keys = {
  get() { const kept = read(localStorage, 'ev-key'); return kept ? { key: kept, kept: true } : { key: read(sessionStorage, 'ev-key'), kept: false }; },
  set(key, keep) { write(localStorage, 'ev-key', keep ? key : null); write(sessionStorage, 'ev-key', keep ? null : key); },
};

export const remembered = () => { const l = read(localStorage, 'ev-objects'); return Array.isArray(l) ? l.map((o) => ({ ...o, photo: true })) : []; };
export function remember({ id, name, spec, thumb }) {
  const o = { id, name, spec, thumb };
  let list = [o, ...remembered().filter((x) => x.id !== id).map(({ photo, ...x }) => x)].slice(0, 6);
  while (list.length && !write(localStorage, 'ev-objects', list)) list = list.slice(0, -1); // storage full: forget the oldest
  return o;
}

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export async function pack(spec) {
  const b = await through(new TextEncoder().encode(JSON.stringify(spec)), new CompressionStream('deflate-raw'));
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function unpack(text) {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  if (s.length > 4e5) throw new Error('too long');
  const b = await through(Uint8Array.from(s, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  if (b.length > 4e6) throw new Error('too long');
  return JSON.parse(new TextDecoder().decode(b));
}
