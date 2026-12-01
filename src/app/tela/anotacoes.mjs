// As anotações de uma busca: a situação e a nota que a pessoa dá a cada negócio na tela, para
// acompanhar a conversa sem outra planilha. Moram no anotacoes.json da pasta da busca, que o
// motor nunca lê nem apaga. Arquivo torto não derruba a busca: ela abre sem anotações. As
// gravações de uma mesma pasta entram em fila, para duas notas seguidas nunca se perderem.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ErroGarimpo, CODIGOS } from '../../compartilhado/erros.mjs'
import { gravarInteiro } from '../../infra/saida.mjs'

/** A ordem é a da conversa: do primeiro contato ao desfecho. */
export const SITUACOES = ['a-contatar', 'contatado', 'conversando', 'fechado', 'descartado']
export const TETO_DA_NOTA = 2000
const ARQUIVO = 'anotacoes.json'

/**
 * @typedef {{ situacao: string | null, nota: string, em: string }} Anotacao
 */

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

/** O id que o motor dá ao negócio: texto curto, sem quebra de linha. @param {unknown} id */
const idValido = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[\r\n]/.test(id)

/**
 * A anotação lida do disco, ou null quando a forma não serve (o arquivo pode ter vindo de
 * outra pessoa, junto com a pasta).
 * @param {unknown} a
 * @returns {Anotacao | null}
 */
function anotacaoLida (a) {
  if (typeof a !== 'object' || a === null) return null
  const { situacao, nota, em } = /** @type {Record<string, unknown>} */ (a)
  if (situacao !== null && !SITUACOES.includes(/** @type {string} */ (situacao))) return null
  if (typeof nota !== 'string' || nota.length > TETO_DA_NOTA) return null
  return { situacao: /** @type {string | null} */ (situacao), nota, em: typeof em === 'string' ? em : '' }
}

/**
 * As anotações da busca, por id do negócio. Sem arquivo, ou com ele torto, o mapa vem vazio.
 * @param {string} pasta
 * @returns {Promise<Map<string, Anotacao>>}
 */
export async function lerAnotacoes (pasta) {
  /** @type {Map<string, Anotacao>} */
  const mapa = new Map()
  let lido
  try {
    lido = JSON.parse(await readFile(join(pasta, ARQUIVO), 'utf8'))
  } catch {
    // silêncio declarado: sem arquivo, ou com ele torto, a busca abre sem anotações
    return mapa
  }
  if (lido?.versao !== 1 || typeof lido.negocios !== 'object' || lido.negocios === null) return mapa
  for (const [id, a] of Object.entries(lido.negocios)) {
    const anotacao = anotacaoLida(a)
    if (idValido(id) && anotacao !== null) mapa.set(id, anotacao)
  }
  return mapa
}

/**
 * Confere o corpo que o navegador mandou: o id do negócio, a situação (uma das cinco, ou
 * null para tirar) e a nota (texto até o teto). O que falta fica como estava.
 * @param {unknown} corpo
 * @returns {{ id: string, situacao?: string | null, nota?: string }}
 */
export function pedidoDeAnotacao (corpo) {
  if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) throw invalida('a anotação precisa ser um objeto')
  const c = /** @type {Record<string, unknown>} */ (corpo)
  for (const chave of Object.keys(c)) if (!['id', 'situacao', 'nota'].includes(chave)) throw invalida(`a anotação não tem o campo "${chave}"`)
  if (!idValido(c.id)) throw invalida('faltou o id do negócio')
  if ('situacao' in c && c.situacao !== null && !SITUACOES.includes(/** @type {string} */ (c.situacao))) throw invalida(`a situação é uma destas: ${SITUACOES.join(', ')}`)
  if ('nota' in c && typeof c.nota !== 'string') throw invalida('a nota precisa ser texto')
  if (typeof c.nota === 'string' && c.nota.length > TETO_DA_NOTA) throw invalida(`a nota passa de ${TETO_DA_NOTA} caracteres`)
  if (!('situacao' in c) && !('nota' in c)) throw invalida('a anotação precisa da situação ou da nota')
  return /** @type {any} */ (c)
}

/** @type {Map<string, Promise<unknown>>} */
const filas = new Map()

/**
 * Grava a anotação de um negócio e devolve como ela ficou; a que fica sem situação e sem nota
 * sai do arquivo. Quem chama já conferiu o pedido e que o negócio é da busca.
 * @param {string} pasta
 * @param {{ id: string, situacao?: string | null, nota?: string }} pedido
 * @param {Date} [agora]
 * @returns {Promise<Anotacao | null>}
 */
export function anotar (pasta, pedido, agora = new Date()) {
  const antes = filas.get(pasta) ?? Promise.resolve()
  const vez = antes.then(async () => {
    const mapa = await lerAnotacoes(pasta)
    const velha = mapa.get(pedido.id)
    /** @type {Anotacao} */
    const nova = {
      situacao: pedido.situacao === undefined ? velha?.situacao ?? null : pedido.situacao,
      nota: pedido.nota === undefined ? velha?.nota ?? '' : pedido.nota.trim(),
      em: agora.toISOString()
    }
    const vazia = nova.situacao === null && nova.nota === ''
    if (vazia) mapa.delete(pedido.id)
    else mapa.set(pedido.id, nova)
    await gravarInteiro(pasta, ARQUIVO, `${JSON.stringify({ versao: 1, negocios: Object.fromEntries(mapa) }, null, 2)}\n`)
    return vazia ? null : nova
  })
  // a fila segue mesmo quando uma gravação falha; quem pediu recebe o erro dela
  const segue = vez.catch(() => {})
  filas.set(pasta, segue)
  segue.then(() => { if (filas.get(pasta) === segue) filas.delete(pasta) })
  return vez
}
