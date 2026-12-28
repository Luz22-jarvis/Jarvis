// Senhas e chaves nunca entram na memória. Usado pelo app e pelo servidor, para valer nos dois lados.
export const REMOVED = '[dado sigiloso removido]';

// Formatos conhecidos de chaves, e sequências longas que misturam maiúsculas, minúsculas e números.
const KEYS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g, /\bAIza[\w-]{30,}/g, /\b(?:gh[pousr]_|github_pat_|glpat-|xox[abprs]-|hf_|npm_)[\w-]{16,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, /\bBearer\s+[\w.~+/-]{16,}=*/gi,
  /(?<![\w/.%=&?#-])(?=[\w+-]*[a-z])(?=[\w+-]*[A-Z])(?=[\w+-]*\d)[A-Za-z0-9_+-]{28,}(?![\w/.])/g,
];
const WHAT = String.raw`(?:senhas?|password|passcode|pin|cvv|cvc|token|c[óo]digo (?:de acesso|de seguran[çc]a|de verifica[çc][ãa]o|do cart[ãa]o)|chaves? (?:de |da |do )?(?:api|acesso|secreta|privada)(?: d[aeo] [\p{L}\d]+)?|api[ _-]?key|secret|CODIGO_ACESSO|[A-Z]+_API_KEY)`;
// "minha senha do banco é abc123", "senha: abc", "PIN 1234"
const TOLD = [
  new RegExp(String.raw`(?<![\p{L}\d])(${WHAT}(?:\s+(?!(?:é|eh|era|são|is)\s)[\p{L}\d.-]+){0,5}?\s*(?::|=|\s(?:é|eh|era|são|is)(?=\s))\s*["“']?)([^\s"”']+)`, 'giu'),
  new RegExp(String.raw`(?<![\p{L}\d])(${WHAT}(?:\s+(?:d[aeo]s?|n[ao])\s+[\p{L}\d.-]+){0,2}\s+["“']?)((?=\S*\d)\S{3,})`, 'giu'),
];
// "a senha é importante" não revela nada.
const HARMLESS = /^(?:muito|bem|mais|importante|segur[ao]s?|fraca?s?|fortes?|diferentes?|secret[ao]s?|necess[áa]ri[ao]s?|obrigat[óo]ri[ao]s?|essenciais|essencial|uma?|o|a|os|as|que|para|n[ãa]o|melhor|bo[am]s?|[úu]nic[ao]s?|algo|como|pessoal|dif[íi]cil|f[áa]cil|longa|curta|fundamental)[.,;!?]*$/iu;

function isCard(digits) {
  let sum = 0;
  [...digits].reverse().forEach((c, i) => { let n = Number(c); if (i % 2 && (n *= 2) > 9) n -= 9; sum += n; });
  return sum % 10 === 0;
}

/** Troca senhas, chaves e números de cartão por um aviso. "own": segredos do próprio JARVIS. */
export function redact(text, own = []) {
  let t = text;
  for (const s of own) if (s?.length >= 8) t = t.split(s).join(REMOVED);
  for (const re of KEYS) t = t.replace(re, REMOVED);
  for (const re of TOLD) t = t.replace(re, (all, before, value) => (value.startsWith('[dado') || HARMLESS.test(value) ? all : before + REMOVED));
  return t.replace(/(?<![\d.,])\d(?:[ -]?\d){12,18}(?![\d])/g, (n) => (isCard(n.replace(/\D/g, '')) ? REMOVED : n));
}
export const hasSecret = (text, own) => redact(text, own) !== text;
