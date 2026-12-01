// O número de WhatsApp de um negócio: a mesma regra no CSV e na tela. Este arquivo não importa
// nada, porque a tela o serve ao navegador como está.

const BRASILEIRO = /^\+55\d{10,11}$/
const CELULAR = /^\+55\d{2}9\d{8}$/

/**
 * O número que o site do negócio aponta para conversa ou, sem ele, o telefone do mapa quando é
 * celular. Fixo do mapa não entra: ninguém garante que ele atende no WhatsApp.
 * @param {any} negocio
 * @returns {{ numero: string, deOnde: 'site' | 'mapa' } | null} o número em E.164, com o "+"
 */
export function whatsappDe (negocio) {
  const doSite = (negocio?.siteLido?.whatsapp ?? []).find((/** @type {unknown} */ n) => typeof n === 'string' && BRASILEIRO.test(n))
  if (doSite) return { numero: doSite, deOnde: 'site' }
  const e164 = negocio?.telefone?.e164
  if (typeof e164 === 'string' && CELULAR.test(e164)) return { numero: e164, deOnde: 'mapa' }
  return null
}
