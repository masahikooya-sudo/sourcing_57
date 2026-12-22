import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { aiConfigured, describeError, streamProposal } from './lib/ai.js';
import {
  InputError, analyze, buildUserMessage, checkTalk, maskAnalysis, maskCase, normalizeCase, normalizeRecord, ruleProposal, summary,
} from './lib/engine.js';
import { createStore } from './lib/store.js';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const json = (p) => JSON.parse(readFileSync(path(p), 'utf8'));

export function createApp({ recordsFile = path('./data/records.json') } = {}) {
  const playbook = json('./data/playbook.json');
  const samples = json('./data/samples.json');
  const store = createStore(recordsFile);
  const app = express();
  app.use(express.json({ limit: '200kb' }));
  app.use(express.static(path('./public')));

  app.get('/api/config', (_req, res) => res.json({ ai: aiConfigured(), samples: samples.cases }));
  app.get('/api/records', async (_req, res) => res.json(await store.list()));
  app.post('/api/records', async (req, res) => res.status(201).json(await store.add(normalizeRecord(req.body))));
  app.delete('/api/records/:id', async (req, res) => { await store.remove(req.params.id); res.sendStatus(204); });

  // 1行1JSONで返す：calc → text（複数回）→ done。AIが失敗したら reset してルール版を返す
  app.post('/api/proposal', async (req, res) => {
    const input = normalizeCase(req.body?.case);
    // サンプルの記録と本物の記録は混ぜない
    const records = req.body.sample ? samples.records : await store.list();
    const analysis = maskAnalysis(analyze(input, records, playbook));
    const masked = maskCase(input, analysis);
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.type('application/x-ndjson');
    const send = (event) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`); };

    send({ type: 'calc', ...summary(analysis) });
    let markdown;
    let mode = 'rule';
    if (req.body.useAi) {
      try {
        markdown = await streamProposal(buildUserMessage(masked, analysis, playbook), {
          signal: abort.signal, onText: (t) => send({ type: 'text', text: t }),
        });
        mode = 'ai';
      } catch (err) {
        if (abort.signal.aborted) return;
        console.error('AI生成エラー:', err.name, err.status ?? '');
        send({ type: 'reset', message: `${describeError(err)} 代わりに、AIを使わない提案を表示しています。` });
      }
    }
    if (mode === 'rule') {
      markdown = ruleProposal(masked, analysis, playbook);
      send({ type: 'text', text: markdown });
    }
    send({ type: 'done', mode, warnings: checkTalk(markdown, analysis) });
    res.end();
  });

  app.use((err, _req, res, _next) => {
    if (res.headersSent) return res.destroy();
    if (err instanceof InputError) return res.status(400).json({ error: err.message });
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'リクエストの形式が正しくありません。' });
    console.error(err);
    res.status(500).json({ error: 'サーバーでエラーが発生しました。' });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  createApp().listen(port, host, (err) => {
    if (err) throw err;
    console.log(`http://${host}:${port} で起動しました（AI: ${aiConfigured() ? '認証設定あり' : '未設定・ルール版のみ'}）`);
  });
}
