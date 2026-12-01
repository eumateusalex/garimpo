// O quanto cada @ que um site mostra se parece com o negócio. O site se lê uma vez por host, mas
// dois negócios podem dividir o host com nomes diferentes: a semelhança se refaz para cada um.
// Sem rede nem disco.
import { semelhanca } from '../compartilhado/texto.mjs'
import { hostDe, tipoDeSite } from '../compartilhado/url.mjs'

/**
 * @typedef {import('../compartilhado/tipos.mjs').SiteLido} SiteLido
 * @typedef {import('../compartilhado/tipos.mjs').ArrobaDoSite} ArrobaDoSite
 */

// O link aponta mais que os dados estruturados, que apontam mais que o @ solto no texto.
export const ORDEM_DA_ORIGEM = { link: 0, sameAs: 1, texto: 2 }

/**
 * O rótulo do domínio que mais se parece com o nome: o primeiro, sem o `www`.
 * @param {string | null} host
 */
const rotuloDe = (host) => (host ?? '').split('.')[0]

/**
 * O quanto o @ se parece com o negócio: o melhor entre o nome dele, o domínio do endereço
 * guardado e o domínio depois do redirecionamento (quando ele ainda é um site próprio).
 * @param {string} nome
 * @param {string} urlDoSite o endereço que o mapa guardou
 * @param {string} arroba
 * @param {string | null} [urlFinal]
 */
export function parecencaDoArroba (nome, urlDoSite, arroba, urlFinal = null) {
  const final = urlFinal !== null && tipoDeSite(urlFinal) === 'proprio' ? hostDe(urlFinal) : null
  return Math.max(semelhanca(arroba, nome), semelhanca(arroba, rotuloDe(hostDe(urlDoSite))), semelhanca(arroba, rotuloDe(final)))
}

/**
 * Do que mais se parece para o que menos; no empate, a origem mais forte primeiro.
 * @param {ArrobaDoSite[]} arrobas
 */
export const ordenarArrobas = (arrobas) => arrobas.sort((a, b) => b.semelhanca - a.semelhanca || ORDEM_DA_ORIGEM[a.origem] - ORDEM_DA_ORIGEM[b.origem])

/**
 * O site lido com a semelhança de cada @ refeita para este negócio.
 * @param {{ nome: string, site: { url: string } | null }} negocio
 * @param {SiteLido} site
 * @returns {SiteLido}
 */
export function siteParaONegocio (negocio, site) {
  if (site.arrobas.length === 0 || !negocio.site) return site
  const url = negocio.site.url
  const arrobas = site.arrobas.map((a) => ({ ...a, semelhanca: parecencaDoArroba(negocio.nome, url, a.arroba, site.urlFinal) }))
  return { ...site, arrobas: ordenarArrobas(arrobas) }
}
