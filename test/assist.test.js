// The assistant panel and its agents: what each person is offered, what a model may read, that nothing is saved by
// an agent, and both protocols with their failures.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app.js';
import { startAi } from './helpers/ai.js';
import { aiPlace, connectedAis } from '../src/server/ai.js';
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
  assert.deepEqual(r.agents, ['interviewer', 'scout', 'triage', 'learner', 'watch', 'writer']);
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

test('an interview asks one question at a time, then prepares the scope and the risks', async () => {
  const empty = (await app.admin('POST', '/api/registers', { name: 'Bakery', methodologyId: 'iso-31000' })).data.id;
  const path = `/registers/${empty}`;
  ai.play(say('What do you sell?'));
  const first = (await app.admin('POST', '/api/assist', { path, agent: 'interviewer', messages: [] })).data;
  assert.deepEqual([first.text, first.proposals], ['What do you sell?', []]);
  assert.match(ai.got[0].body.messages.at(-1).content, /Start the interview/);

  const messages = [{ role: 'assistant', text: 'What do you sell?' }, { role: 'user', text: 'Bread, to shops' }];
  ai.play(call('propose_scope', { scope: 'The bakery and its deliveries', description: '' }), call('propose_risks', { risks: [{ title: 'The oven fails', why: 'One oven' }] }), say('Done.'));
  const { proposals } = (await app.admin('POST', '/api/assist', { path, agent: 'interviewer', messages })).data;
  // The page comes first, and the question stays before its answer.
  const sent = ai.got[0].body.messages.slice(1);
  assert.deepEqual(sent.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.match(sent[0].content, /^<page>/);
  assert.match(sent[2].content, /^Bread, to shops\n\n<interview answers="1"/);
  assert.deepEqual(proposals.map((p) => p.kind), ['scope', 'risks']);
  assert.deepEqual(proposals[0].items.map((x) => [x.field, x.after]), [['scope', 'The bakery and its deliveries']]);

  // A contributor may add risks, not change the scope.
  const cora = await app.person('cora');
  await app.admin('PUT', `/api/registers/${empty}/members`, { type: 'user', id: cora.id, role: 'contributor' });
  ai.play(say('ok'));
  await cora('POST', '/api/assist', { path, agent: 'interviewer', messages });
  const names = ai.got[0].body.tools.map((x) => x.function.name);
  assert.ok(names.includes('propose_risks') && !names.includes('propose_scope'));
});

test('an incident leads to other ratings, actions and findings, with the rights of the person', async () => {
  const path = registerPath();
  assert.equal((await app.admin('POST', '/api/assist', { path, agent: 'learner' })).status, 400);
  const risk = (await app.admin('GET', `/api/risks/${risks[0].id}`)).data;
  const on = risk.residual_result?.complete ? 'residual' : 'inherent';
  let wanted;
  ai.play(call('read_ratings', { ref: risk.ref }), (b) => {
    const { factors, ...r } = JSON.parse(b.messages.at(-1).content);
    const f = factors.find((x) => !x.areas);
    wanted = { factor: f.id, value: f.levels.find((l) => l.value !== r[on].ratings[f.id]).value };
    return { calls: [{ name: 'propose_ratings', args: { ref: risk.ref, changes: [{ factor: f.id, value: 99 }], why: 'x' } }, { name: 'propose_ratings', args: { ref: risk.ref, changes: [wanted], why: 'It happened twice' } }, { name: 'propose_actions', args: { ref: risk.ref, actions: [{ title: 'Test the backup', why: 'It was empty' }] } }, { name: 'propose_actions', args: { ref: risks[1].ref, actions: [{ title: 'Call the host', why: 'Late' }] } }] };
  }, say('Done.'));
  const { proposals } = (await app.admin('POST', '/api/assist', { path, agent: 'learner', input: 'The site stopped for 6 hours' })).data;
  assert.match(ai.got[0].body.messages.at(-1).content, /<incident>\nThe site stopped for 6 hours/);
  assert.deepEqual(proposals.map((p) => [p.kind, p.ref]), [['ratings', risk.ref], ['actions', risk.ref], ['actions', risks[1].ref]]);
  const [item] = proposals[0].items;
  assert.deepEqual([item.on, item.changes.length, item.changes[0].value], [on, 1, wanted.value]);
  assert.ok(item.before && item.after);
  assert.deepEqual((await app.admin('GET', `/api/risks/${risk.id}`)).data[on], risk[on], 'nothing is saved');

  // A contributor gets no proposal on a risk of someone else.
  const dan = await app.person('dan');
  await app.admin('PUT', `/api/registers/${reg}/members`, { type: 'user', id: dan.id, role: 'contributor' });
  ai.play(call('propose_actions', { ref: risk.ref, actions: [{ title: 'Do', why: 'x' }] }), say('ok'));
  assert.deepEqual((await dan('POST', '/api/assist', { path, agent: 'learner', input: 'Fire' })).data.proposals, []);
  assert.match(ai.got[1].body.messages.at(-1).content, /may not change/);

  const s = (await app.admin('POST', '/api/suppliers', { name: 'Host Ltd' })).data;
  ai.play(call('propose_findings', { findings: [{ text: 'Restore tests every month', severity: 'high', why: 'The backup was empty' }, { text: 'Restore tests every month', severity: 'low', why: 'again' }] }), say('ok'));
  const found = (await app.admin('POST', '/api/assist', { path: `/suppliers/${s.id}`, agent: 'learner', input: 'Backup lost' })).data.proposals;
  assert.deepEqual(found[0].items.map((x) => [x.text, x.severity]), [['Restore tests every month', 'high']]);
  const names = ai.got[0].body.tools.map((x) => x.function.name);
  assert.ok(!names.includes('propose_ratings') && !names.includes('read_ratings'), 'by default the risks of other pages stay closed');
});

test('vulnerabilities come sorted, and a decision is prepared only where a risk can carry it', async () => {
  const assets = (await app.admin('POST', '/api/asset-registers', { name: 'IT' })).data;
  const make = async (name, tech, high) => (await app.admin('POST', `/api/asset-registers/${assets.id}/assets`, { name, type: 'server', tech, valuation: { confidentiality: high ? 4 : 1 } })).data;
  const web = await make('Web', { vendor: 'acme', product: 'portal', version: '1.0' }, true);
  const lab = await make('Lab', { vendor: 'acme', product: 'tool', version: '2.0' }, false);
  const r1 = (await app.admin('POST', '/api/registers', { name: 'Ops', methodologyId: 'iso-31000', assetRegisterId: assets.id })).data;
  await app.admin('PUT', `/api/registers/${r1.id}`, { assetRegisterId: assets.id });
  const risk = (await app.admin('POST', `/api/registers/${r1.id}/risks`, { title: 'The portal is attacked', asset_ids: [web.id] })).data;
  const csv = 'cve,vendor,product,severity,cvss,title\nCVE-2026-1,acme,portal,high,8,Portal flaw\nCVE-2026-2,acme,portal,critical,9.9,Portal hole\nCVE-2026-3,acme,tool,high,8,Tool flaw\n';
  const imported = await app.admin('POST', '/api/vulns/import', { name: 'feed.csv', content: Buffer.from(csv).toString('base64') });
  assert.equal(imported.status, 200, JSON.stringify(imported.data));
  const path = `/registers/${r1.id}`;
  assert.ok((await app.admin('GET', `/api/assist?path=${path}`)).data.checks.some((c) => c.text.startsWith('2 new vulnerabilities')));

  ai.play(call('list_vulnerabilities', {}), call('propose_decisions', { decisions: [
    { id: 'CVE-2026-2', asset: web.ref, decision: 'treat', why: 'Exposed' },
    { id: 'CVE-2026-1', asset: web.ref, decision: 'not_applicable', why: 'Module not installed' },
    { id: 'CVE-2026-3', asset: lab.ref, decision: 'treat', why: 'No risk' },
    { id: 'CVE-2026-9', asset: web.ref, decision: 'treat', why: 'Invented' },
  ] }), call('propose_risks', { risks: [{ title: 'The lab tool is attacked', why: 'No risk covers it', assets: [lab.ref, 'A-999'] }] }), say('ok'));
  const { proposals } = (await app.admin('POST', '/api/assist', { path, agent: 'triage' })).data;
  assert.deepEqual(toolAnswer(1).vulnerabilities.map((v) => v.id), ['CVE-2026-2', 'CVE-2026-1', 'CVE-2026-3']);
  assert.equal(toolAnswer(2).prepared, 2);
  assert.match(toolAnswer(2).refused.join(), /no risk is linked.*not in the list/);
  const [first, second] = proposals[0].items;
  assert.deepEqual([first.status, first.risks[0].ref, Boolean(first.action), second.status, second.action], ['confirmed', risk.ref, true, 'dismissed', null]);
  assert.deepEqual(proposals[1].items[0].asset_ids, [lab.id]);

  // A risk that is not rated yet is listed too.
  ai.play(call('list_risks', {}), say('ok'));
  await app.admin('POST', '/api/assist', { path, agent: 'scout' });
  assert.deepEqual(toolAnswer(1).risks.map((r) => r.ref), [risk.ref]);

  // What the panel sends when the person applies it.
  const items = proposals[0].items.map((x) => ({ asset_id: x.asset_id, key: x.key, status: x.status, note: x.why }));
  assert.equal((await app.admin('PUT', `/api/risks/${risk.id}/weaknesses`, { items })).status, 200);
  ai.play(call('list_vulnerabilities', {}), say('ok'));
  await app.admin('POST', '/api/assist', { path: `${path}/risks/${risk.id}`, agent: 'triage' });
  assert.equal(toolAnswer(1).total, 0);

  // Someone who cannot open the asset register hears only about the assets the risks mention.
  const eve = await app.person('eve');
  await app.admin('PUT', `/api/registers/${r1.id}/members`, { type: 'user', id: eve.id, role: 'contributor' });
  ai.play(call('list_vulnerabilities', { all: true }), say('ok'));
  await eve('POST', '/api/assist', { path, agent: 'triage' });
  assert.deepEqual(new Set(toolAnswer(1).vulnerabilities.map((v) => v.asset)), new Set([web.ref]));
});

test('two AIs: the local one answers unless the person chooses the other, and keys stay apart', async () => {
  const outside = { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'c' };
  const local = { provider: 'openai-compatible', baseUrl: 'http://localhost:1/v1', model: 'l' };
  assert.deepEqual(connectedAis({ ...outside, second: local }).map((x) => x.id), ['second', 'main']);
  assert.deepEqual(connectedAis({ ...local, second: outside }).map((x) => x.id), ['main', 'second']);
  assert.deepEqual(connectedAis({ provider: 'none', second: outside }), [], 'disabled turns both off');

  const claude = await startAi([say('From the second')]);
  try {
    const second = { provider: 'anthropic', baseUrl: claude.url, model: 'big', apiKey: 'k-2' };
    await settings({ apiKey: 'k-main', second });
    const shown = (await app.admin('GET', '/api/settings/ai')).data.settings;
    assert.deepEqual([shown.hasApiKey, shown.second.hasApiKey, shown.second.model], [true, true, 'big']);
    assert.ok(!/k-main|k-2/.test(JSON.stringify(shown)), 'keys are never shown');
    const page = (await app.admin('GET', `/api/assist?path=${registerPath()}`)).data;
    assert.deepEqual(page.ai.choices.map((x) => x.id), ['main', 'second']);

    const question = { path: registerPath(), messages: [{ role: 'user', text: 'Hi' }] };
    ai.play(say('From the first'));
    assert.equal((await app.admin('POST', '/api/assist', question)).data.text, 'From the first');
    assert.equal(claude.got.length, 0);
    assert.equal((await app.admin('POST', '/api/assist', { ...question, ai: 'second' })).data.text, 'From the second');
    assert.deepEqual([claude.got[0].headers['x-api-key'], ai.got[0].headers.authorization], ['k-2', 'Bearer k-main']);
    assert.equal((await app.admin('POST', '/api/ai/run', { purpose: 'testConnection', ai: 'second' })).data.result, 'From the second');

    // The first one fails: the question does not go to the other.
    const before = claude.got.length;
    ai.play(() => ({ status: 500, raw: 'down' }));
    assert.equal((await app.admin('POST', '/api/assist', question)).status, 502);
    assert.equal(claude.got.length, before);

    // Saved again without its key it keeps it, at another address it loses it, and "none" removes it.
    await settings({ second: { ...second, apiKey: '', model: 'bigger' } });
    assert.equal((await app.admin('GET', '/api/settings/ai')).data.settings.second.hasApiKey, true);
    const moved = (await settings({ second: { ...second, apiKey: '', baseUrl: 'http://127.0.0.1:9' } })).data;
    assert.deepEqual([moved.second.hasApiKey, moved.keyRemoved], [false, true]);
    await settings({ second: { provider: 'none' } });
    assert.equal((await app.admin('POST', '/api/assist', { ...question, ai: 'second' })).status, 400);
  } finally {
    await claude.stop();
  }
});
