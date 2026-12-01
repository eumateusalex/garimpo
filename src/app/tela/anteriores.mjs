// As buscas da pasta de saída, lidas do que o motor grava: o relatorio.json, o
// negocios.jsonl e o filtrado.jsonl. A busca feita pela tela tem também o busca.json, com as
// opções, e só ela se retoma. Arquivo torto nunca derruba a lista: a busca aparece como
// ilegível. O nome que chega do navegador passa pelo `nomeValido` antes de virar caminho.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { comoCsv, comoJsonl, lerLugares } from '../../infra/saida.mjs'
import { lerAnotacoes } from './anotacoes.mjs'
import { nomeValido, opcoesDaTela } from './opcoes.mjs'

/**
 * @typedef {import('../../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {import('../../compartilhado/tipos.mjs').Relatorio} Relatorio
 * @typedef {{ versao: 1, opcoes: import('../motor-opcoes.mjs').OpcoesDaPorta, criadaEm: string }} BuscaGuardada
 */

/**
 * O JSON do arquivo; null se ele não existe, e 'torto' se não se lê.
 * @param {string} arquivo
 * @returns {Promise<any>}
 */
async function lerJson (arquivo) {
  let texto
  try {
    texto = await readFile(arquivo, 'utf8')
  } catch (erro) {
    if (/** @type {any} */ (erro)?.code === 'ENOENT') return null
    return 'torto'
  }
  try {
    const lido = JSON.parse(texto)
    return typeof lido === 'object' && lido !== null && !Array.isArray(lido) ? lido : 'torto'
  } catch {
    return 'torto'
  }
}

/**
 * As linhas de um JSONL, pulando a linha torta; null se o arquivo não existe.
 * @param {string} arquivo
 * @returns {Promise<any[] | null>}
 */
async function lerLinhas (arquivo) {
  let texto
  try {
    texto = await readFile(arquivo, 'utf8')
  } catch {
    return null
  }
  /** @type {any[]} */
  const linhas = []
  for (const linha of texto.split('\n')) {
    if (linha.trim() === '') continue
    try {
      linhas.push(JSON.parse(linha))
    } catch {
      // silêncio declarado: a linha cortada por uma queda fica de fora
    }
  }
  return linhas
}

/**
 * Grava as opções da busca da tela na pasta dela.
 * @param {string} pasta
 * @param {import('../motor-opcoes.mjs').OpcoesDaPorta} opcoes
 * @param {Date} criadaEm
 */
export async function gravarBusca (pasta, opcoes, criadaEm) {
  await mkdir(pasta, { recursive: true })
  /** @type {BuscaGuardada} */
  const guardada = { versao: 1, opcoes, criadaEm: criadaEm.toISOString() }
  await writeFile(join(pasta, 'busca.json'), `${JSON.stringify(guardada, null, 2)}\n`)
}

/**
 * As opções que a tela guardou, ou null (a busca da linha de comando, ou o arquivo torto).
 * O arquivo vem do disco, e a pasta de saída pode ter vindo de outra pessoa: as opções passam
 * pela mesma conferência do formulário, e a que a tela não oferece (os endereços, o ritmo)
 * deixa a busca fora da retomada.
 * @param {string} pasta
 * @returns {Promise<BuscaGuardada | null>}
 */
export async function lerBusca (pasta) {
  const lido = await lerJson(join(pasta, 'busca.json'))
  if (lido === null || lido === 'torto' || lido.versao !== 1) return null
  try {
    return { versao: 1, opcoes: opcoesDaTela(lido.opcoes), criadaEm: typeof lido.criadaEm === 'string' ? lido.criadaEm : '' }
  } catch {
    // silêncio declarado: as opções que a tela não aceitaria deixam a busca sem retomada
    return null
  }
}

/**
 * Os ids dos negócios que passaram no filtro, ou null quando a busca não teve filtro.
 * @param {string} pasta
 */
export async function idsNoFiltro (pasta) {
  const linhas = await lerLinhas(join(pasta, 'filtrado.jsonl'))
  return linhas === null ? null : linhas.map((n) => n?.id).filter((id) => typeof id === 'string')
}

/**
 * @typedef {object} BuscaAnterior
 * @property {string} nome a pasta, dentro da pasta de saída
 * @property {string | null} cidade
 * @property {string | null} uf
 * @property {string[]} ramos
 * @property {string | null} quando o início do relatório, ou a data em que a tela guardou as opções
 * @property {'completo' | 'parcial' | 'abortado' | 'interrompida' | 'ilegivel'} veredito interrompida: sem relatório (a execução caiu antes do fim)
 * @property {string | null} motivo
 * @property {number | null} negocios
 * @property {boolean} retomavel só a busca da tela, que guardou as opções, e que não terminou completa
 */

/**
 * O resumo de uma pasta, ou null se ela não é de busca.
 * @param {string} saida
 * @param {string} nome
 * @returns {Promise<BuscaAnterior | null>}
 */
async function resumir (saida, nome) {
  const pasta = join(saida, nome)
  const relatorio = await lerJson(join(pasta, 'relatorio.json'))
  const busca = await lerBusca(pasta)
  // o busca.json que existe e foi recusado (torto, ou com opção que a tela não oferece)
  const buscaRecusada = busca === null && (await lerJson(join(pasta, 'busca.json'))) !== null
  if (relatorio === null && busca === null && !buscaRecusada) return null
  const legivel = !buscaRecusada && relatorio !== 'torto' && (relatorio === null || typeof relatorio.veredito === 'string')
  /** @type {BuscaAnterior['veredito']} */
  const veredito = !legivel ? 'ilegivel' : relatorio === null ? 'interrompida' : relatorio.veredito
  const o = busca?.opcoes
  return {
    nome,
    cidade: typeof o?.cidade === 'string' ? o.cidade : null,
    uf: typeof o?.uf === 'string' ? o.uf : null,
    ramos: Array.isArray(o?.ramos) ? o.ramos : [],
    quando: legivel && relatorio !== null && typeof relatorio.inicio === 'string' ? relatorio.inicio : busca?.criadaEm ?? null,
    veredito,
    motivo: legivel && typeof relatorio?.motivo === 'string' ? relatorio.motivo : null,
    negocios: legivel && typeof relatorio?.etapas?.negocios === 'number' ? relatorio.etapas.negocios : null,
    retomavel: busca !== null && veredito !== 'completo'
  }
}

/**
 * As buscas da pasta de saída, da mais nova para a mais velha. A pasta que não é de busca (o
 * cache, uma pasta qualquer) fica de fora.
 * @param {string} saida a pasta de saída
 * @returns {Promise<BuscaAnterior[]>}
 */
export async function listarBuscas (saida) {
  let entradas
  try {
    entradas = await readdir(saida, { withFileTypes: true })
  } catch {
    return []
  }
  const resumos = await Promise.all(entradas.filter((e) => e.isDirectory() && nomeValido(e.name)).map((e) => resumir(saida, e.name)))
  return /** @type {BuscaAnterior[]} */ (resumos.filter((r) => r !== null))
    .sort((a, b) => (b.quando ?? '').localeCompare(a.quando ?? '') || b.nome.localeCompare(a.nome))
}

/**
 * Uma busca inteira: o resumo, o relatório, as opções, os negócios, quem passou no filtro e
 * as anotações que a pessoa deu a cada negócio.
 * A busca que caiu antes do fim mostra os lugares que o mapa já deu. Null se o nome não vale
 * ou a pasta não é de busca.
 * @param {string} saida
 * @param {string} nome
 */
export async function abrirBusca (saida, nome) {
  if (!nomeValido(nome)) return null
  const resumo = await resumir(saida, nome)
  if (resumo === null) return null
  const pasta = join(saida, nome)
  const relatorio = await lerJson(join(pasta, 'relatorio.json'))
  /** @type {Negocio[]} */
  const negocios = (await lerLinhas(join(pasta, 'negocios.jsonl'))) ?? await lerLugares(pasta)
  return {
    resumo,
    relatorio: relatorio === null || relatorio === 'torto' ? null : /** @type {Relatorio} */ (relatorio),
    opcoes: (await lerBusca(pasta))?.opcoes ?? null,
    negocios,
    noFiltro: await idsNoFiltro(pasta),
    anotacoes: Object.fromEntries(await lerAnotacoes(pasta))
  }
}

/**
 * O arquivo para baixar: o CSV (o mesmo da linha de comando) ou o JSONL, de todos ou só dos
 * que passaram no filtro. Com anotações na busca, o CSV ganha a situação e a nota no fim, e o
 * JSONL, o campo `anotacao`. Null se a busca não existe.
 * @param {string} saida
 * @param {string} nome
 * @param {'csv' | 'jsonl'} formato
 * @param {boolean} soFiltrados
 */
export async function exportar (saida, nome, formato, soFiltrados) {
  const aberta = await abrirBusca(saida, nome)
  if (aberta === null) return null
  const ids = soFiltrados && aberta.noFiltro !== null ? new Set(aberta.noFiltro) : null
  const negocios = ids === null ? aberta.negocios : aberta.negocios.filter((n) => ids.has(n.id))
  const arquivo = `${nome}${ids === null ? '' : '-filtrado'}.${formato}`
  const anotacoes = new Map(Object.entries(aberta.anotacoes))
  const comAnotacoes = anotacoes.size > 0 ? anotacoes : undefined
  if (formato === 'csv') return { arquivo, tipo: 'text/csv; charset=utf-8', conteudo: comoCsv(negocios, comAnotacoes) }
  const linhas = comAnotacoes ? negocios.map((n) => (anotacoes.has(n.id) ? { ...n, anotacao: anotacoes.get(n.id) } : n)) : negocios
  return { arquivo, tipo: 'application/x-ndjson; charset=utf-8', conteudo: comoJsonl(/** @type {Negocio[]} */ (linhas)) }
}
