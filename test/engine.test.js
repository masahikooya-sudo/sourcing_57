import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { analyze, buildUserMessage, checkTalk, maskAnalysis, maskCase, normalizeCase, ruleProposal } from '../lib/engine.js';
import { createApp } from '../server.js';

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const playbook = load('../data/playbook.json');
const samples = load('../data/samples.json');
const build = (raw, records = samples.records) => {
  const c = normalizeCase(raw);
  const a = maskAnalysis(analyze(c, records, playbook));
  const m = maskCase(c, a);
  return { c: m, a, md: ruleProposal(m, a, playbook) };
};
const sample = (i, patch = {}) => ({ ...structuredClone(samples.cases[i].case), ...patch });

test('付帯作業費：費目別の材料を出し、他社名も他社金額もトーク例に出さない', () => {
  const { a, md } = build(sample(0));
  // 本体 200,000×0.5 + 付帯 450,000 + 保守 80,000×0.5 = 590,000
  assert.equal(a.goal, 5300000); // 積み上げは5,310,000円。予算を上限にする
  assert.equal(a.budgetShortfall, 10000);
  assert.equal(a.lines[1].room, '高');
  assert.match(md, /\+450,000円/);
  assert.doesNotMatch(md, /見本オフィス|テスト商会/);
  assert.deepEqual(checkTalk(md, a), []);
});

test('一律10%：おそれを指摘し、10%の額を目標にしない', () => {
  const { a, md } = build(sample(1));
  assert.match(a.notices.join(), /買いたたき/);
  assert.match(md, /中小受託取引適正化法/);
  assert.equal(a.goal, 8000000);
  assert.doesNotMatch(md, /7,560,000/);
});

test('過去の記録なし：実績がないことを明記する', () => {
  const { md } = build(sample(2));
  assert.match(md, /実績なし/);
  assert.doesNotMatch(md, /## 過去の類似案件/);
});

test('根拠データがなければ目標価格を作らない', () => {
  const { a, md } = build(sample(1, { currentPrice: null }), []);
  assert.equal(a.goal, null);
  assert.match(md, /目標価格 \| 設定なし/);
});

test('要件が未充足の他社は比較に使わず、空欄は0円として扱わない', () => {
  const raw = sample(0);
  raw.vendors[1].fulfillment = '未充足';
  raw.vendors[2].amounts[1] = '';
  const { a } = build(raw);
  assert.equal(a.lines[1].compare, null);
  assert.equal(a.lines[0].compare, 3600000);
  assert.notEqual(a.alternative.amount, 0);
});

test('AIへの入力に他社名を含めない', () => {
  const { c, a } = build(sample(0, { request: '見本オフィスより高い' }));
  const message = buildUserMessage(c, a, playbook);
  assert.doesNotMatch(message, /見本オフィス|テスト商会/);
  assert.match(message, /他社Aより高い/);
});

test('トーク例の漏えいチェックが、金額・万円表記・差額・記号を検出する', () => {
  const { a } = build(sample(0));
  for (const s of ['他社は750,000円です', '75万円まで', '45万円の差', '他社Aは安い']) {
    assert.equal(checkTalk(`## トーク例\n- ${s}\n## 根拠\n`, a).length, 1, s);
  }
  assert.deepEqual(checkTalk('## トーク例\n- 総額530万円\n## 根拠\n- 750,000円', a), []);
});

test('API：入力エラー、記録の保存、サンプル記録との分離', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nego-'));
  const server = createApp({ recordsFile: join(dir, 'records.json') }).listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  assert.equal((await post('/api/proposal', {})).status, 400);
  assert.equal((await post('/api/proposal', { case: { ...sample(0), budget: 'abc' } })).status, 400);
  assert.match(await (await post('/api/proposal', { case: sample(0), sample: true })).text(), /支社複合機の更新/);
  assert.match(await (await post('/api/proposal', { case: sample(0) })).text(), /実績なし/);

  const { id: _id, ...record } = samples.records[0];
  const results = await Promise.all([1, 2, 3].map((n) => post('/api/records', { ...record, title: `実案件${n}` })));
  assert.ok(results.every((r) => r.status === 201));
  const all = await (await fetch(`${base}/api/records`)).json();
  assert.equal(all.length, 3);
  assert.equal((await fetch(`${base}/api/records/${all[0].id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await (await fetch(`${base}/api/records`)).json()).length, 2);
});
