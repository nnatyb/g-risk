// A free port below those the system gives by itself (from 32768 on Linux, 49152 on Windows and Mac): a server of
// another test that listens on port 0 cannot take it before CYPHER-Risk starts. A request to such a server could wait
// for an answer that never comes.
import net from 'node:net';

const FIRST = 20_000;
const COUNT = 12_000;

const isFree = (port) =>
  new Promise((resolve) => {
    const s = net.createServer().once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });

export const freePort = async () => {
  for (let i = 0; i < 100; i++) {
    const port = FIRST + Math.floor(Math.random() * COUNT);
    if (await isFree(port)) return port;
  }
  throw new Error('no free port found');
};
