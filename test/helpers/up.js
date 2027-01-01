// Waits until a CYPHER-Risk that a test started answers. A busy build machine can need much longer than a desk
// computer; a server that stopped is reported at once, and one that never answers is not left running.
import assert from 'node:assert/strict';

export async function untilUp(base, proc, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return;
    if (proc.exitCode !== null || proc.signalCode !== null) assert.fail(`the server stopped while starting (${proc.exitCode ?? proc.signalCode})`);
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill('SIGKILL');
  assert.fail('server did not start');
}
