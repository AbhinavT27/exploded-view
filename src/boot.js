// Starts the page. Without 3D it shows ready-made pictures instead.
const failed = (e) => {
  console.error(e);
  const t = document.getElementById('tip');
  t.textContent = `The page could not start. Try reloading it. (${String(e?.message ?? e).slice(0, 120)})`;
  t.hidden = false;
};
const can3d = !!document.createElement('canvas').getContext('webgl2');
import(can3d ? './main.js' : './flat.js').catch(failed);
