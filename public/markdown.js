// 提案の表示に必要な記法（見出し・表・箇条書き・太字）だけを扱う。入力は必ずエスケープする。
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
const NUMERIC = /^[+-]?[\d,]+円$/;

export function render(md) {
  const lines = md.split('\n');
  const out = [];
  let list = null;
  const close = () => { if (list) out.push(`</${list}>`); list = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#{1,4})\s+(.*)/);
    const li = line.match(/^\s*(?:([-*])|(\d+)\.)\s+(.*)/);
    if (heading) {
      close();
      const level = Math.min(Math.max(heading[1].length, 2), 4);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (line.trim().startsWith('|')) {
      close();
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
      i--;
      const [head, ...rest] = rows;
      const body = rest.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
      out.push(`<div class="table-scroll"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        body.map((r) => `<tr>${r.map((c) => `<td${NUMERIC.test(c) ? ' class="num"' : ''}>${/^[高中低]$/.test(c) ? `<span class="room" data-room="${c}">${c}</span>` : inline(c)}</td>`).join('')}</tr>`).join('')
      }</tbody></table></div>`);
    } else if (li) {
      const type = li[1] ? 'ul' : 'ol';
      if (list !== type) { close(); out.push(`<${type}>`); list = type; }
      out.push(`<li>${inline(li[3])}</li>`);
    } else if (line.trim()) {
      close();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  close();
  return out.join('');
}
