import { render } from './markdown.js';

const $ = (s) => document.querySelector(s);
const form = $('#case-form');
const recordForm = $('#record-form');
// form.elements.item は組み込みメソッドと衝突するため、name属性で探す
const control = (f, name) => f.querySelector(`[name="${name}"]`);
const yen = (n) => `${n.toLocaleString('ja-JP')}円`;
const FULFILLMENT = ['未確認', '充足', '一部未充足', '未充足'];

const blankVendor = (n) => ({ name: '', amounts: Array(n).fill(''), fulfillment: '未確認', conditions: '', proposal: '' });
const blankQuotes = () => ({ items: ['本体', '付帯作業費', '保守費'], vendors: [blankVendor(3), blankVendor(3)], targetIndex: 0 });
let quotes = blankQuotes();
let isSample = false;
let lastCase = null;
let markdown = '';

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const commas = (v) => {
  const s = String(v ?? '').normalize('NFKC').replace(/[,\s円]/g, '');
  return /^\d+$/.test(s) ? Number(s).toLocaleString('ja-JP') : String(v ?? '');
};
const toNumber = (v) => Number(String(v).normalize('NFKC').replace(/[,\s円]/g, '')) || 0;

/* ---- 見積比較の表 ---- */
function field(value, label, onInput, numeric) {
  const input = el('input', { value: numeric ? commas(value) : value, ariaLabel: label });
  if (numeric) { input.className = 'num'; input.inputMode = 'numeric'; }
  input.addEventListener('input', () => { onInput(input.value); drawTotals(); });
  if (numeric) input.addEventListener('blur', () => { input.value = commas(input.value); onInput(input.value); });
  return input;
}
function removeButton(label, fn) {
  const b = el('button', { type: 'button', className: 'remove', textContent: '×', ariaLabel: label, title: label });
  b.addEventListener('click', () => { fn(); drawQuotes(); });
  return b;
}
function drawQuotes() {
  const { items, vendors } = quotes;
  const vName = (v, i) => v.name || `取引先${i + 1}`;
  const row = (label, make) => el('tr', {}, el('th', { scope: 'row', textContent: label }), ...vendors.map((v, i) => el('td', {}, make(v, i))), el('td'));
  const rows = [
    row('取引先', (v, i) => {
      const wrap = el('div', { className: 'cell' }, field(v.name, `取引先${i + 1}の名前`, (x) => { v.name = x; }));
      if (vendors.length > 1) wrap.append(removeButton(`${vName(v, i)}を削除`, () => {
        vendors.splice(i, 1);
        if (quotes.targetIndex >= i) quotes.targetIndex = Math.max(0, quotes.targetIndex - 1);
      }));
      return wrap;
    }),
    row('交渉相手', (v, i) => {
      const radio = el('input', { type: 'radio', name: 'target', checked: i === quotes.targetIndex });
      radio.addEventListener('change', () => { quotes.targetIndex = i; });
      return el('label', { className: 'check' }, radio, el('span', { textContent: '交渉する' }));
    }),
    ...items.map((name, k) => el('tr', {},
      el('th', { scope: 'row' }, field(name, `費目${k + 1}の名前`, (x) => { items[k] = x; })),
      ...vendors.map((v, i) => el('td', {}, field(v.amounts[k], `${vName(v, i)}の${name || `費目${k + 1}`}（円）`, (x) => { v.amounts[k] = x; }, true))),
      el('td', {}, ...(items.length > 1 ? [removeButton(`${name || `費目${k + 1}`}を削除`, () => { items.splice(k, 1); vendors.forEach((v) => v.amounts.splice(k, 1)); })] : [])))),
    el('tr', { className: 'total' }, el('th', { scope: 'row', textContent: '合計' }), ...vendors.map(() => el('td', { className: 'num' })), el('td')),
    row('要件の充足', (v, i) => {
      const s = el('select', { ariaLabel: `${vName(v, i)}の要件の充足状況` }, ...FULFILLMENT.map((f) => el('option', { textContent: f, selected: f === v.fulfillment })));
      s.addEventListener('change', () => { v.fulfillment = s.value; });
      return s;
    }),
    row('条件', (v, i) => field(v.conditions, `${vName(v, i)}の条件`, (x) => { v.conditions = x; })),
    row('代替提案', (v, i) => field(v.proposal, `${vName(v, i)}の代替提案`, (x) => { v.proposal = x; })),
  ];
  $('#quotes').replaceChildren(el('tbody', {}, ...rows));
  $('#add-vendor').disabled = vendors.length >= 6;
  $('#add-item').disabled = items.length >= 30;
  drawTotals();
}
function drawTotals() {
  document.querySelectorAll('#quotes .total td.num').forEach((td, i) => {
    td.textContent = yen(quotes.vendors[i].amounts.reduce((s, a) => s + toNumber(a), 0));
  });
}
$('#add-item').addEventListener('click', () => { quotes.items.push(''); quotes.vendors.forEach((v) => v.amounts.push('')); drawQuotes(); });
$('#add-vendor').addEventListener('click', () => { quotes.vendors.push(blankVendor(quotes.items.length)); drawQuotes(); });

/* ---- 入力 ---- */
function fillForm(c) {
  form.reset();
  if (!$('#use-ai').disabled) $('#use-ai').checked = true;
  for (const [k, v] of Object.entries(c)) {
    const input = control(form, k);
    if (input && typeof v !== 'object') input.value = input.classList.contains('num') ? commas(v) : v;
  }
  quotes = structuredClone({ items: c.items, vendors: c.vendors, targetIndex: c.targetIndex });
  drawQuotes();
}
function setSample(on) { isSample = on; $('#sample-note').hidden = !on; }
$('#clear').addEventListener('click', () => { fillForm(blankQuotes()); setSample(false); resetResult(); control(form, 'title').focus(); });
document.querySelectorAll('form input.num').forEach((i) => i.addEventListener('blur', () => { i.value = commas(i.value); }));

function readCase() {
  const c = Object.fromEntries(['title', 'category', 'item', 'quantity', 'schedule', 'budget', 'currentPrice', 'relationship', 'subcontract', 'knowledge', 'external', 'request'].map((k) => [k, control(form, k).value]));
  const num = (v) => (typeof v === 'string' ? v.normalize('NFKC') : v);
  c.budget = num(c.budget);
  c.currentPrice = num(c.currentPrice);
  return { ...c, items: quotes.items, vendors: quotes.vendors.map((v) => ({ ...v, amounts: v.amounts.map(num) })), targetIndex: quotes.targetIndex };
}

/* ---- 提案 ---- */
function resetResult() { $('#output').hidden = true; $('#empty').hidden = false; markdown = ''; }
function addNotice(message) { $('#notices').append(el('li', { textContent: message })); }

const handlers = {
  calc(e) {
    const figures = [['現在の見積', e.quoteTotal], ['目標価格', e.goal], ['支払額の上限', e.ceiling]];
    $('#figures').replaceChildren(...figures.map(([label, n]) => el('div', {},
      el('dt', { textContent: label }),
      el('dd', { textContent: n === null ? '設定なし' : yen(n) }),
      ...(label === '目標価格' && n !== null && n < e.quoteTotal ? [el('dd', { className: 'delta', textContent: `見積から −${yen(e.quoteTotal - n)}` })] : []))));
    $('#notices').replaceChildren();
    e.notices.forEach(addNotice);
    $('#aliases').textContent = e.aliases.length ? `表記の対応：${e.aliases.map((a) => `${a.label}＝${a.name}`).join('、')}` : '';
  },
  text(e) { markdown += e.text; $('#doc').innerHTML = render(markdown); },
  reset(e) { markdown = ''; $('#doc').replaceChildren(); addNotice(e.message); },
  done(e) {
    e.warnings.forEach(addNotice);
    $('#status').textContent = e.mode === 'ai' ? 'AIが作成しました。金額と表現を確認してから使ってください。' : '入力の計算と交渉の型から作成しました（AIは使っていません）。';
  },
};

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = $('#form-error');
  const submit = $('#submit');
  const useAi = $('#use-ai').checked;
  error.hidden = true;
  submit.disabled = true;
  submit.textContent = '作成中…';
  const sent = readCase();
  let finished = false;
  try {
    const res = await fetch('/api/proposal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ case: sent, sample: isSample, useAi }) });
    if (!res.ok) throw new Error((await res.json()).error);
    lastCase = sent;
    markdown = '';
    $('#doc').replaceChildren();
    $('#empty').hidden = true;
    $('#output').hidden = false;
    $('#to-record').hidden = isSample;
    document.querySelectorAll('.actions button').forEach((b) => { b.disabled = true; });
    $('#status').textContent = useAi ? 'AIが提案を考えています。1分以上かかることがあります。' : '';
    if (matchMedia('(max-width: 1000px)').matches) $('#result').scrollIntoView({ behavior: 'smooth' });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const parts = buffer.split('\n');
      buffer = parts.pop();
      for (const p of parts) {
        const e = JSON.parse(p);
        handlers[e.type](e);
        if (e.type === 'done') finished = true;
      }
    }
    if (!finished) throw new Error('接続が途中で切れました。もう一度お試しください。');
  } catch (err) {
    error.textContent = err instanceof TypeError ? 'サーバーに接続できませんでした。起動しているか確認してください。' : err.message;
    error.hidden = false;
    $('#status').textContent = '';
  } finally {
    submit.disabled = false;
    submit.textContent = '提案をつくる';
    document.querySelectorAll('.actions button').forEach((b) => { b.disabled = !finished; });
  }
});

$('#copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(markdown); e.target.textContent = 'コピーしました'; } catch { e.target.textContent = 'コピーできませんでした'; }
  setTimeout(() => { e.target.textContent = 'コピー'; }, 2000);
});
$('#download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
  el('a', { href: url, download: `価格交渉提案_${lastCase.title.replace(/[\\/:*?"<>|]/g, '_')}.md` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

/* ---- 交渉記録 ---- */
function showView(name) {
  $('#view-plan').hidden = name !== 'plan';
  $('#view-records').hidden = name !== 'records';
  document.querySelectorAll('nav button').forEach((b) => (b.dataset.view === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  scrollTo(0, 0);
}
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

async function loadRecords() {
  const list = $('#record-list');
  const res = await fetch('/api/records');
  if (!res.ok) { list.textContent = '記録を読み込めませんでした。'; return; }
  const records = await res.json();
  $('#categories').replaceChildren(...[...new Set(records.map((r) => r.category).filter(Boolean))].map((c) => el('option', { value: c })));
  if (!records.length) {
    list.replaceChildren(el('p', { className: 'empty', textContent: 'まだ記録がありません。まず5〜10件を登録すると、提案に過去の傾向が反映されます。' }));
    return;
  }
  list.replaceChildren(...records.map((r) => {
    const rate = (r.final - r.initial) / r.initial * 100;
    const del = el('button', { type: 'button', className: 'link', textContent: '削除', ariaLabel: `${r.title}を削除` });
    del.addEventListener('click', async () => {
      if (!confirm(`「${r.title}」の記録を削除しますか？元に戻せません。`)) return;
      await fetch(`/api/records/${r.id}`, { method: 'DELETE' });
      loadRecords();
    });
    return el('article', { className: 'record' },
      el('div', { className: 'record-head' }, el('h3', { textContent: r.title }), del),
      el('p', { className: 'hint', textContent: [r.category, r.item, r.supplier, r.period].filter(Boolean).join('・') }),
      el('p', { className: 'price', textContent: `${yen(r.initial)} → ${yen(r.final)}（${rate > 0 ? '+' : ''}${rate.toFixed(1)}%）` }),
      el('p', { textContent: `交渉材料：${r.levers}` }),
      ...(r.history ? [el('p', { textContent: `経緯：${r.history}` })] : []),
      ...(r.result ? [el('p', { textContent: `結果：${r.result}` })] : []));
  }));
}
recordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#record-message');
  const body = Object.fromEntries(new FormData(recordForm));
  for (const k of ['initial', 'final']) body[k] = body[k].normalize('NFKC');
  try {
    const res = await fetch('/api/records', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json()).error);
    recordForm.reset();
    message.className = 'hint';
    message.textContent = '保存しました。';
    loadRecords();
  } catch (err) {
    message.className = 'error';
    message.textContent = err instanceof TypeError ? 'サーバーに接続できませんでした。' : err.message;
  }
});
$('#to-record').addEventListener('click', () => {
  const t = lastCase.vendors[lastCase.targetIndex];
  const now = new Date();
  recordForm.reset();
  const values = {
    title: lastCase.title, category: lastCase.category, item: lastCase.item, supplier: t.name,
    period: `${now.getFullYear()}年${now.getMonth() + 1}月`, initial: commas(t.amounts.reduce((s, a) => s + toNumber(a), 0)),
  };
  for (const [k, v] of Object.entries(values)) control(recordForm, k).value = v;
  showView('records');
  control(recordForm, 'final').focus();
});

/* ---- 起動 ---- */
drawQuotes();
loadRecords();
const config = await (await fetch('/api/config')).json();
$('#use-ai').disabled = !config.ai;
$('#use-ai').checked = config.ai;
$('#ai-note').textContent = config.ai
  ? '入力内容（他社名を除く）をClaude APIに送ります。'
  : 'AIは未設定です。計算と交渉の型だけで提案します。';
$('#sample-buttons').append(...config.samples.map((s) => {
  const b = el('button', { type: 'button', textContent: s.label });
  b.addEventListener('click', () => { fillForm(s.case); setSample(true); resetResult(); });
  return b;
}));
