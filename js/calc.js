// Calculadora segura: interpreta a conta sem usar eval().
export function calc(src) {
  const s = src.replace(/\s+/g, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/−/g, '-');
  let i = 0;
  const bad = () => { throw new Error('Não entendi essa conta.'); };
  const eat = (c) => (s[i] === c ? (i++, true) : false);
  function sum() {
    let v = product();
    // Como nas calculadoras: 200 + 10% soma 10% de 200.
    const term = () => { const from = i, t = product(); return /^[\d.,]+%$/.test(s.slice(from, i)) ? v * t : t; };
    for (;;) { if (eat('+')) v += term(); else if (eat('-')) v -= term(); else return v; }
  }
  function product() {
    let v = unary();
    for (;;) {
      if (eat('*')) v *= unary();
      else if (eat('/')) { const d = unary(); if (d === 0) throw new Error('Não dá para dividir por zero.'); v /= d; }
      else return v;
    }
  }
  function unary() { if (eat('-')) return -unary(); if (eat('+')) return unary(); return power(); }
  function power() { const b = atom(); return eat('^') ? b ** unary() : b; }
  function atom() {
    let v;
    if (eat('(')) { v = sum(); if (!eat(')')) bad(); }
    else {
      const m = /^\d[\d.]*(,\d+)?/.exec(s.slice(i));
      if (!m) bad();
      i += m[0].length;
      v = toNumber(m[0]);
      if (Number.isNaN(v)) bad();
    }
    while (eat('%')) v /= 100;
    return v;
  }
  const v = sum();
  if (i !== s.length || !Number.isFinite(v)) bad();
  return Number(v.toPrecision(14));
}
// Formato brasileiro: 1.234,5. Um ponto sem agrupar de três em três é decimal: 3.5
function toNumber(t) {
  if (t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  return Number(t);
}
