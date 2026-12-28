// Markdown -> HTML. Todo o texto é escapado antes; só as marcações abaixo viram tags.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; }
}
export const link = (url, label, cls = '') =>
  `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;

function inline(raw) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = raw.replace(/\u0000/g, '')
    .replace(/`([^`]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`))
    .replace(/\[([^\]]+)\]\(([^\s)]+)\)/g, (m, t, u) => { const ok = safeUrl(u); return ok ? keep(link(ok, t)) : m; })
    .replace(/https?:\/\/[^\s<>"'\u0000]+[^\s<>"'\u0000.,;:!?)]/g, (u) => { const ok = safeUrl(u); return ok ? keep(link(ok, u)) : u; });
  s = esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
}
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

export function render(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const LI = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^\s*```/.test(l)) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if ((m = /^#{1,6}\s+(.*)$/.exec(l))) { flush(); out.push(`<h3>${inline(m[1])}</h3>`); }
    else if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) flush();
    else if ((m = LI.exec(l))) {
      flush();
      const tag = m[2] ? 'ol' : 'ul';
      const start = m[2] && m[2] !== '1' ? ` start="${Number(m[2])}"` : '';
      const items = [];
      let k;
      while (i < lines.length && (k = LI.exec(lines[i])) && !!k[2] === (tag === 'ol')) { items.push(`<li>${inline(k[3])}</li>`); i++; }
      i--;
      out.push(`<${tag}${start}>${items.join('')}</${tag}>`);
    } else if (l.includes('|') && /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('|')) {
      flush();
      const head = cells(l).map((c) => `<th>${c}</th>`).join('');
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|')) rows.push(`<tr>${cells(lines[i++]).map((c) => `<td>${c}</td>`).join('')}</tr>`);
      i--;
      out.push(`<div class="tablewrap"><table><tr>${head}</tr>${rows.join('')}</table></div>`);
    } else if (!l.trim()) flush();
    else para.push(l);
  }
  flush();
  return out.join('');
}

/** Texto limpo para leitura em voz alta. */
export const plain = (md) => md.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/https?:\/\/\S+/g, '').replace(/^\s*(#+|[-*•])\s+/gm, '').replace(/[*`|]/g, '').replace(/\s+/g, ' ').trim();
