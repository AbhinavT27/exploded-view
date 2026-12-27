// Starts the page. Without 3D it shows ready-made pictures instead.
document.getElementById('slow').remove(); // only for when this file cannot run
try { localStorage.removeItem('ev-key'); } catch { /* storage is switched off */ } // an early version kept a key here; it is not used any more

const failed = (e) => {
  console.error(e);
  const t = document.getElementById('tip');
  t.textContent = `The page could not start. Try reloading it. (${String(e?.message ?? e).slice(0, 120)})`;
  t.hidden = false;
};
const can3d = !!document.createElement('canvas').getContext('webgl2');
import(can3d ? './main.js' : './flat.js').catch(failed);
