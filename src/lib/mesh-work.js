// The jobs a mesh worker can do. Imports must stay relative: import maps do
// not reach into workers.
import { meshPart } from '../photo/solid.js';
import { repair, tidy } from '../photo/repair.js';

export async function work(task, onStep = () => {}) {
  if (task.kind === 'part') { // one part on its own, for the live sketch
    const [part] = tidy({ parts: [task.raw] }).parts;
    return part ? { part, mesh: meshPart(part, [], { detail: task.detail ?? 0.6 }) } : { part: null, mesh: { pos: new Float32Array(0) } };
  }
  if (task.kind === 'object') {
    const r = repair(task.spec, { onStep });
    onStep('Building the parts');
    const meshes = r.parts.map((p) => meshPart(p, r.pockets.get(p.id), { detail: task.detail ?? 1, split: true }));
    return { meshes, parts: r.parts, issues: r.issues, fixes: r.fixes, size: r.size, stuck: r.stuck, axis: r.axis, centre: r.centre };
  }
  throw new Error(`unknown job ${task.kind}`);
}
