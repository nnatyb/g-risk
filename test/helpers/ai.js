// A stand-in for an AI provider: answers what the test prepared, in the form of either protocol, and keeps what it got.
import http from 'node:http';

/** script: [(body) => ({ text?, calls?: [{ name, args }], status?, raw? })], one per request, the last one repeated. */
export async function startAi(script = []) {
  const got = [];
  let n = 0;
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    got.push({ url: req.url, headers: req.headers, body });
    const r = await ai.script[Math.min(n++, ai.script.length - 1)](body);
    res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
    if (r.raw) return res.end(typeof r.raw === 'string' ? r.raw : JSON.stringify(r.raw));
    if (req.url.endsWith('/messages')) {
      return res.end(JSON.stringify({ stop_reason: r.calls ? 'tool_use' : 'end_turn', content: [...(r.before ?? []), ...(r.text ? [{ type: 'text', text: r.text }] : []), ...(r.calls ?? []).map((c, i) => ({ type: 'tool_use', id: `t${n}_${i}`, name: c.name, input: c.args }))] }));
    }
    res.end(JSON.stringify({ choices: [{ finish_reason: r.calls ? 'tool_calls' : 'stop', message: { role: 'assistant', content: r.text ?? null, ...(r.calls ? { tool_calls: r.calls.map((c, i) => ({ id: `c${n}_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}) } }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ai = {
    script,
    got,
    url: `http://127.0.0.1:${server.address().port}`,
    play(...steps) {
      ai.script = steps;
      n = 0;
      got.length = 0;
    },
    stop: () => new Promise((r) => {
      server.closeAllConnections();
      server.close(r);
    }),
  };
  return ai;
}
