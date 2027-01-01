// Notices when CYPHER-Risk still runs but no longer answers, and ends it, so that the service starts it again.
// A second thread counts how often it looks without the main thread having moved. It counts looks, not time: a
// computer that slept for a night has missed nothing.
import { Worker } from 'node:worker_threads';

const CODE = `
const { workerData } = require('node:worker_threads');
const fs = require('node:fs');
const beat = new Int32Array(workerData.shared);
let last = -1, still = 0;
setInterval(() => {
  const now = Atomics.load(beat, 0);
  still = now === last ? still + 1 : 0;
  last = now;
  if (still < workerData.looks) return;
  const text = new Date().toISOString() + '   ! CYPHER-Risk did not answer any more: it is ended, and the service starts it again.\\n';
  try { if (workerData.log) fs.appendFileSync(workerData.log, text); else fs.writeSync(2, text); } catch {}
  process.kill(process.pid, 'SIGKILL');
}, workerData.every);
`;

/** every: milliseconds between two looks; looks: how many without any movement before it is ended (five minutes). */
export function startWatchdog({ every = 10_000, looks = 30, log = null } = {}) {
  const shared = new SharedArrayBuffer(4);
  const beat = new Int32Array(shared);
  setInterval(() => Atomics.add(beat, 0, 1), every / 2).unref();
  const worker = new Worker(CODE, { eval: true, execArgv: [], workerData: { shared, every, looks, log } });
  worker.on('error', (e) => console.warn(`  ! The watchdog stopped: ${e.message}`));
  worker.unref();
  return worker;
}
