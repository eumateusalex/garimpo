// A etapa do site do motor: lê o site próprio de cada negócio que o mapa achou, guarda o que
// leu (para a retomada não pedir de novo) e soma ao negócio o que o site mostra. Cada host é
// lido uma vez por busca, mesmo que dois negócios apontem para ele. A falha passageira (rede,
// prazo, servidor fora, recusa) vale para esta busca e não se guarda: a retomada lê de novo.
import { hostDe } from '../compartilhado/url.mjs'
import { siteParaONegocio } from '../dominio/arroba-do-site.mjs'
import { arrobaAposSite } from '../dominio/negocio.mjs'
import { anexarSites, lerSites } from '../infra/saida.mjs'

/**
 * @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {import('../compartilhado/tipos.mjs').SiteLido} SiteLido
 */

const CONCORRENCIA = 6

// O que pode dar certo na próxima tentativa: rede, prazo, espera, orçamento de novas tentativas
// esgotado, erro de HTTP, bloqueio, servidor fora (5xx) e recusa passageira (408 e 429).
const PASSAGEIRO = /^(rede|prazo|espera|orcamento|http|bloqueio|http-(408|429|5\d\d))$/

/**
 * Se a leitura do site se guarda para a retomada: só a que não muda na próxima tentativa.
 * @param {SiteLido} site
 */
export const leituraEstavel = (site) => site.motivo === null || !PASSAGEIRO.test(site.motivo)

/**
 * Soma o site ao negócio sem mudar o de quem chamou, com a semelhança de cada @ refeita para
 * este negócio (o host pode ser de outro também). Qual @ vale é do domínio.
 * @param {Negocio} negocio
 * @param {SiteLido} site
 * @returns {Negocio}
 */
export function juntarSite (negocio, site) {
  const doNegocio = siteParaONegocio(negocio, site)
  return { ...negocio, siteLido: doNegocio, arrobaApontada: arrobaAposSite(negocio.arrobaApontada, doNegocio) }
}

/**
 * @param {object} opcoes
 * @param {{ lerSite: (negocio: any, opcoes?: { sinal?: AbortSignal }) => Promise<SiteLido | null> }} opcoes.fonte
 * @param {string} opcoes.pasta onde moram os sites já lidos
 * @param {AbortSignal} [opcoes.sinal]
 * @returns {Promise<import('./motor-fila.mjs').Etapa>}
 */
export async function criarEtapaDoSite ({ fonte, pasta, sinal }) {
  // O dado manda, não a marca do diário: host sem o site no disco volta a ser lido.
  const guardados = await lerSites(pasta)
  /** @type {Map<string, Promise<SiteLido | null>>} */
  const emVoo = new Map()

  /** @param {string} host @param {Negocio} negocio */
  async function ler (host, negocio) {
    const site = await fonte.lerSite(negocio, { sinal })
    if (site === null) return null
    if (leituraEstavel(site)) await anexarSites(pasta, [{ host, site }])
    guardados.set(host, site)
    return site
  }

  return {
    nome: 'site',
    evento: 'site',
    concorrencia: CONCORRENCIA,
    aceita: (negocio) => negocio.site?.tipo === 'proprio',
    async processar (negocio) {
      const host = hostDe(negocio.site.url)
      if (host === null) return null
      const guardado = guardados.get(host)
      if (guardado !== undefined) return guardado
      let lendo = emVoo.get(host)
      if (lendo === undefined) {
        lendo = ler(host, negocio).finally(() => emVoo.delete(host))
        emVoo.set(host, lendo)
      }
      return lendo
    },
    juntar: (negocio, resultado) => (resultado === null ? negocio : juntarSite(negocio, resultado))
  }
}
