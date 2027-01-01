// The assistant panel and its agents: what each person is offered, what a model may read, that nothing is saved by
// an agent, and both protocols with their failures.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app.js';
import { startAi } from './helpers/ai.js';
import { aiPlace } from '../src/server/ai.js';
import { pageOf } from '../src/core/agents.js';

let app;
let ai;
let reg;
let other;
let risks;
const say = (text) => () => ({ text });
const call = (name, args) => () => ({ calls: [{ name, args }] });
const settings = (x = {}) => app.admin('PUT', '/api/settings/ai', { provider: 'openai-compatible', baseUrl: `${ai.url}/v1`, model: 'small', scope: 'page', agentsOff: [], ...x });
const toolAnswer = (i) => JSON.parse(ai.got[i].body.messages.at(-1).content);
const registerPath = () => `/registers/${reg}`;
const riskPath = (n = 0) => `/registers/${reg}/risks/${risks[n].id}`;

before(async () => {
  app = await startApp();
  ai = await startAi();
  reg = (await app.admin('POST', '/api/registers/demo', { company: 'shop' })).data.id;
  other = (await app.admin('POST', '/api/registers/demo', { company: 'bank' })).data.id;
  risks = (await app.admin('GET', `/api/registers/${reg}`)).data.risks;
});
after(async () => {
  await app?.stop();
  await ai?.stop();
});

test('without AI the panel still shows the checks, and a question is refused', async () => {
  const r = (await app.admin('GET', `/api/assist?path=${registerPath()}`)).data;
  assert.equal(r.ai.on, false);
  assert.ok(r.checks.length > 0);
  assert.deepEqual(r.agents, ['scout', 'watch', 'writer']);
  const asked = await app.admin('POST', '/api/assist', { path: registerPath(), messages: [{ role: 'user', text: 'Hello' }] });
  assert.equal(asked.status, 502);
  assert.match(asked.data.error, /AI is disabled/);
});

test('pages and places are recognized', () => {
  assert.deepEqual(pageOf('/registers/a-1/risks/b-2'), { kind: 'risk', registerId: 'a-1', riskId: 'b-2' });
  assert.equal(pageOf('/registers/a-1/risks/new').kind, 'register');
  assert.equal(pageOf('/').kind, 'home');
  assert.equal(pageOf('/admin/ai').kind, 'other');
  const at = (baseUrl) => aiPlace({ provider: 'openai-compatible', baseUrl }).local;
  assert.deepEqual(['http://localhost:11434/v1', 'http://192.168.1.4/v1', 'http://[::1]:1/v1', 'http://ai-server:1234/v1', 'https://ai.corp.internal'].map(at), [true, true, true, true, true]);
  assert.deepEqual(['https://api.openai.com/v1', 'https://localhost.example.com', 'http://11.0.0.1', 'https://fd-ai.com', 'http://[2001:db8::1]/'].map(at), [false, false, false, false, false]);
  assert.equal(aiPlace({ provider: 'anthropic' }).local, false);
});

test('an agent looks things up, prepares proposals, and saves nothing', async () => {
  await settings();
  ai.play(call('find_scenarios', {}), (b) => {
    const [s] = JSON.parse(b.messages.at(-1).content);
    return { calls: [{ name: 'propose_risks', args: { risks: [{ title: s.title, scenario: s.id, why: 'Missing' }, { title: risks[0].title, why: 'Again' }] } }] };
  }, say('One proposal.'));
  const r = await app.admin('POST', '/api/assist', { path: registerPath(), agent: 'scout' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.text, 'One proposal.');
  assert.equal(r.data.proposals.length, 1);
  const [p] = r.data.proposals;
  assert.equal(p.items.length, 1);
  assert.ok(p.items[0].meta.scenario);
  assert.match(toolAnswer(2).refused[0], new RegExp(risks[0].ref)); // a risk that exists is not offered twice
  assert.equal((await app.admin('GET', `/api/registers/${reg}`)).data.risks.length, risks.length);
  const log = (await app.admin('GET', '/api/ai/log')).data[0];
  assert.equal(log.purpose, 'agent: scout');
  assert.ok(log.request.includes('find_scenarios') && log.request.includes('propose_risks'), 'the log holds everything that was sent');
});

test('actions and texts are prepared for the open risk, without what it already has', async () => {
  const risk = (await app.admin('GET', `/api/risks/${risks[0].id}`)).data;
  const had = risk.treatment.actions.find((a) => a.control)?.control;
  ai.play(call('find_controls', {}), (b) => ({ calls: [{ name: 'propose_actions', args: { actions: [{ title: 'Do it', control: JSON.parse(b.messages.at(-1).content)[0].id, why: 'Cause', due_in_days: 30 }, ...(had ? [{ title: 'Twice', control: had, why: 'x' }] : []), { title: 'By hand', control: 'no-such', why: 'y', due_in_days: -4 }] } }] }), say('Done'));
  const { proposals } = (await app.admin('POST', '/api/assist', { path: riskPath(), agent: 'planner' })).data;
  assert.deepEqual(proposals[0].items.map((x) => x.action.title), ['Do it', 'By hand']);
  assert.match(proposals[0].items[0].action.due, /^\d{4}-\d\d-\d\d$/);
  assert.equal(proposals[0].items[1].action.due, '');
  // What the panel sends when the person applies it.
  const saved = await app.admin('PUT', `/api/risks/${risk.id}`, { version: risk.version, treatment: { ...risk.treatment, actions: [...risk.treatment.actions, ...proposals[0].items.map((x) => x.action)] } });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.treatment.actions.length, risk.treatment.actions.length + 2);

  ai.play(call('propose_text', { title: 'A better title', fields: { nothing: 'x' }, why: 'Clear' }), say('Done'));
  const text = (await app.admin('POST', '/api/assist', { path: riskPath(), agent: 'reviewer' })).data.proposals[0];
  assert.deepEqual(text.items.map((x) => [x.field, x.after]), [['title', 'A better title']]);
});

test('by default only the open page can be read; an administrator can widen it', async () => {
  const names = () => ai.got[0].body.tools.map((x) => x.function.name);
  const question = { path: registerPath(), messages: [{ role: 'user', text: 'Compare' }] };
  ai.play(call('read_register', { register: 'x' }), say('ok'));
  await app.admin('POST', '/api/assist', question);
  assert.ok(!names().includes('read_register') && !names().includes('list_suppliers'));
  assert.match(ai.got[1].body.messages.at(-1).content, /There is no tool/);
  assert.ok(!JSON.stringify(ai.got[1].body).includes('Ada'), 'names of people are not sent');

  await settings({ scope: 'all' });
  const bank = (await app.admin('GET', `/api/registers/${other}`)).data.name;
  ai.play(call('read_register', { register: bank }), say('ok'));
  await app.admin('POST', '/api/assist', question);
  assert.equal(toolAnswer(1).name, bank);

  // Someone with one register reaches that one only, whatever the model asks for.
  const bob = await app.person('bob');
  await app.admin('PUT', `/api/registers/${reg}/members`, { type: 'user', id: bob.id, role: 'viewer' });
  ai.play(call('list_registers', {}), call('read_register', { register: bank }), say('ok'));
  const r = await bob('POST', '/api/assist', question);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(toolAnswer(1).length, 1);
  assert.match(ai.got[2].body.messages.at(-1).content, /No such register/);
  assert.ok(!names().some((x) => x.startsWith('propose_')), 'a viewer gets no proposals');
  assert.deepEqual((await bob('GET', `/api/assist?path=${registerPath()}`)).data.agents, ['watch']);
  assert.equal((await bob('POST', '/api/assist', { path: registerPath(), agent: 'scout' })).status, 403);
  assert.equal((await bob('GET', `/api/assist?path=/registers/${other}`)).status, 404);
  assert.equal((await bob('POST', '/api/assist', { ...question, path: `/registers/${other}` })).status, 404);
  await settings();
});

test('an agent an administrator turned off is gone', async () => {
  await settings({ agentsOff: ['scout', 'nonsense'] });
  assert.deepEqual((await app.admin('GET', '/api/settings/ai')).data.settings.agentsOff, ['scout']);
  assert.ok(!(await app.admin('GET', `/api/assist?path=${registerPath()}`)).data.agents.includes('scout'));
  assert.equal((await app.admin('POST', '/api/assist', { path: registerPath(), agent: 'scout' })).status, 403);
  await settings();
});

test('a model without tools still answers from the page', async () => {
  ai.play(() => ({ status: 400, raw: { error: { message: 'small does not support tools' } } }), say('From the page'));
  const r = (await app.admin('POST', '/api/assist', { path: registerPath(), agent: 'watch' })).data;
  assert.deepEqual([r.text, r.tools], ['From the page', false]);
  assert.equal(ai.got[1].body.tools, undefined);
});

test('a model that never stops asking is made to answer', async () => {
  ai.play((b) => (b.tool_choice === 'none' ? { text: 'Enough' } : { text: '', calls: [{ name: 'due_items', args: {} }] }));
  const r = (await app.admin('POST', '/api/assist', { path: '/', agent: 'watch' })).data;
  assert.equal(r.text, 'Enough');
  assert.equal(ai.got.length, 8);
});

test('the Anthropic protocol: calls, results and turns go back as they came', async () => {
  await settings({ provider: 'anthropic', baseUrl: ai.url, apiKey: 'k-1' });
  const thought = { type: 'thinking', thinking: '', signature: 's' };
  ai.play(() => ({ before: [thought], calls: [{ name: 'due_items', args: { days: 5 } }, { name: 'nope', args: {} }] }), say('**Fine**'));
  const r = (await app.admin('POST', '/api/assist', { path: '/', messages: [{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }, { role: 'user', text: 'What now?' }] })).data;
  assert.equal(r.text, '**Fine**');
  const { messages, tools } = ai.got[1].body;
  assert.ok(tools.every((x) => x.input_schema && x.name));
  assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
  assert.deepEqual(messages[3].content[0], thought);
  assert.deepEqual(messages[4].content.map((x) => [x.type, x.tool_use_id, Boolean(x.is_error)]), [['tool_result', 't1_0', false], ['tool_result', 't1_1', true]]);
  assert.ok(!(await app.admin('GET', '/api/ai/log')).data[0].request.includes('k-1'), 'the key is masked in the log');

  // Another model took over: what the first one thought and called before that is not sent back.
  const swap = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } };
  ai.play(() => ({ raw: { stop_reason: 'tool_use', content: [thought, { type: 'text', text: 'So' }, { type: 'tool_use', id: 'old', name: 'due_items', input: {} }, swap, { type: 'tool_use', id: 'new', name: 'due_items', input: {} }] } }), say('ok'));
  await app.admin('POST', '/api/assist', { path: '/', agent: 'watch' });
  assert.deepEqual(ai.got[1].body.messages[1].content.map((x) => x.id ?? x.type), ['text', 'fallback', 'new']);
  assert.equal(ai.got[1].body.messages[2].content.length, 1);

  ai.play(() => ({ raw: { stop_reason: 'refusal', content: [] } }));
  assert.match((await app.admin('POST', '/api/assist', { path: '/', agent: 'watch' })).data.error, /declined/);
  await settings();
});

test('one request at a time, and it can be stopped', async () => {
  let asked;
  const arrived = new Promise((r) => (asked = r));
  ai.play(() => {
    asked();
    return new Promise(() => {});
  });
  const first = app.admin('POST', '/api/assist', { path: '/', agent: 'watch' });
  await arrived;
  assert.equal((await app.admin('POST', '/api/assist', { path: '/', agent: 'watch' })).status, 409);
  await app.admin('POST', '/api/assist/stop');
  const r = await first;
  assert.deepEqual([r.status, r.data.error], [502, 'Stopped']);
  ai.play(say('Again'));
  assert.equal((await app.admin('POST', '/api/assist', { path: '/', agent: 'watch' })).data.text, 'Again');
});

test('the preview shows the request without sending it', async () => {
  ai.play(say('never'));
  const r = (await app.admin('POST', '/api/assist/preview', { path: registerPath(), messages: [{ role: 'user', text: 'Why?' }] })).data;
  assert.match(r.body.messages.at(-1).content, /Why\?$/);
  assert.equal(ai.got.length, 0);
  assert.equal((await app.admin('POST', '/api/assist', { path: '/', messages: [] })).status, 400);
});
