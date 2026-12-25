import { work } from './mesh-work.js';
self.onmessage = async ({ data: { id, task } }) => {
  try {
    const result = await work(task, (step) => self.postMessage({ id, step }));
    const move = [];
    for (const m of result.meshes ?? [result.mesh]) if (m?.nor) move.push(m.pos.buffer, m.nor.buffer);
    self.postMessage({ id, result }, move);
  } catch (e) { self.postMessage({ id, error: String(e?.message ?? e) }); }
};
