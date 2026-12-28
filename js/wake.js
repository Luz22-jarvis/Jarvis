// Palavra de ativação. A transcrição erra nomes estrangeiros, então aceita as grafias mais prováveis.
const NAME = /(?<![\p{L}\p{N}])(?:[dt]?j[aáeé]r?v[ieí][sz]?|[gy][aeé]rv[ií][sz]|charvis|iarvis|jarb[ai]s|j[aá]r? vis)(?![\p{L}\p{N}])/iu;
const words = (t) => t.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
const tidy = (t) => t.replace(/^[\s,.;:!?…-]+|[\s,;:-]+$/g, '');

/**
 * Procura "JARVIS" na frase. Devolve null se não houver, ou o comando que veio junto ('' se só chamou).
 * Aceita "Jarvis, que horas são?" e "que horas são, Jarvis?".
 */
export function wakeCommand(text) {
  const m = NAME.exec(text);
  if (!m) return null;
  const after = text.slice(m.index + m[0].length), before = text.slice(0, m.index);
  if (words(after)) return tidy(after.replace(NAME, ''));
  return words(before) > 2 ? tidy(before) : ''; // "oi, Jarvis" é só um chamado
}
