// Starts the page, and says so plainly if it cannot start.
import('./main.js').catch((e) => {
  console.error(e);
  const t = document.getElementById('tip');
  t.textContent = /webgl/i.test(e?.message ?? '') ? 'This browser cannot draw in 3D here. The page needs WebGL 2, which most phones and computers have switched on.' : `The page could not start. Try reloading it. (${String(e?.message ?? e).slice(0, 120)})`;
  t.hidden = false;
});
