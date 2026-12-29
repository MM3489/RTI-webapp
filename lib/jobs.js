/** Runs one job of jobs.worker.js: runJob('build', args, (fraction, message) => …, signal) */
export function runJob(job, args, progress = () => {}, signal) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./jobs.worker.js', import.meta.url), { type: 'module' });
    const done = (f, v) => { w.terminate(); f(v); };
    signal?.addEventListener('abort', () => done(reject, new DOMException('Cancelled', 'AbortError')), { once: true });
    w.onmessage = ({ data }) => {
      if ('progress' in data) progress(data.progress, data.msg);
      else if ('error' in data) done(reject, new Error(data.error));
      else done(resolve, data.result);
    };
    w.onerror = (e) => { e.preventDefault?.(); done(reject, new Error(e.message || "This browser can't run the calculations (module workers are missing). Update it and try again.")); };
    w.postMessage({ job, args });
  });
}

/** Photos of a project for a job, optionally only some of them */
export async function framesOf(project, indices = project.meta.frames.map((_, i) => i)) {
  const out = [];
  for (const i of indices) out.push({ name: project.meta.frames[i], blob: await project.frame(i) });
  return out;
}
