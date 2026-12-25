// Runs the slow geometry work in a worker when there is one, and in place
// when there is not (Node, or a browser that blocks workers).
let worker = null, seq = 0;
const waiting = new Map();

function start() {
  if (worker !== null) return worker;
  worker = false;
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return worker;
  try {
    const w = new Worker(new URL('./mesh-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      const job = waiting.get(data.id);
      if (!job) return;
      if (data.step) { job.onStep?.(data.step); return; }
      waiting.delete(data.id);
      if (data.error) job.reject(new Error(data.error)); else job.resolve(data.result);
    };
    w.onerror = () => { worker = false; for (const [id, job] of waiting) { waiting.delete(id); direct(job.task).then(job.resolve, job.reject); } };
    worker = w;
  } catch { worker = false; }
  return worker;
}

async function direct(task, onStep) {
  const { work } = await import('./mesh-work.js');
  return work(task, onStep);
}

export function run(task, onStep) {
  const w = start();
  if (!w) return direct(task, onStep);
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject, task, onStep });
    w.postMessage({ id, task });
  });
}
