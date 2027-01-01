// Exits with 0 when the server of this container answers, over HTTPS (whatever its certificate) or HTTP.
import http from 'node:http';
import https from 'node:https';

const answers = (mod, scheme) =>
  new Promise((resolve) => {
    const req = mod.get(`${scheme}://127.0.0.1:4380/api/health`, { rejectUnauthorized: false, timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });

process.exit((await answers(https, 'https')) || (await answers(http, 'http')) ? 0 : 1);
