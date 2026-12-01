// O mapa de mentira dos testes: serve as fixturas anonimizadas em `testes/fixturas/mapa/`
// como o Maps serve, e monta páginas a partir delas para os casos que a captura
// real não traz (várias páginas cheias, lugar fora da caixa, aviso de fechado).
// Não é teste (não termina em .test.mjs).
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { criarRelogioFalso, sorteioFixo } from './falsos.mjs'

const PASTA = new URL('../fixturas/mapa/', import.meta.url)

export const CIDADE = 'Barra do Chapéu'
export const UF = 'SP'
export const CONSULTA_DA_CIDADE = `${CIDADE}, ${UF}`
export const PREFIXO = ")]}'\n"

/** @param {string} nome o arquivo em testes/fixturas/mapa */
export const lerFixtura = (nome) => readFileSync(new URL(nome, PASTA), 'utf8')

/**
 * A fixtura de resposta já como JSON.
 * @param {string} nome
 * @returns {any}
 */
export function jsonDaFixtura (nome) {
  const texto = lerFixtura(nome)
  return JSON.parse(texto.slice(texto.indexOf('\n') + 1))
}

/**
 * Os lugares de uma fixtura de lista, cada um um vetor novo (o teste pode mexer).
 * @param {string} nome
 * @returns {any[][]}
 */
export function lugaresDaFixtura (nome) {
  return jsonDaFixtura(nome)[64].map((/** @type {any[]} */ item) => structuredClone(item[1]))
}

/**
 * Uma resposta de lista montada com estes lugares e este eco, na forma real.
 * Sem lugar nenhum, sai como a resposta vazia do mapa: sem `[64]`.
 * @param {any[][]} lugares
 * @param {string} [eco]
 */
export function paginaDeLista (lugares, eco = `padaria em ${CONSULTA_DA_CIDADE}`) {
  const j = jsonDaFixtura('lista-pequena.txt')
  j[0][0] = eco
  if (lugares.length === 0) j[64] = null
  else j[64] = lugares.map((l) => [null, l])
  return PREFIXO + JSON.stringify(j)
}

/**
 * Um lugar da fixtura com id, coordenadas e o que mais o teste quiser trocar.
 * @param {any[]} lugar
 * @param {{ id?: string, lat?: number, lng?: number, nome?: string, aviso?: string | null, cidade?: string, site?: string | null, telefone?: string | null }} troca
 */
export function variar (lugar, { id, lat, lng, nome, aviso, cidade, site, telefone } = {}) {
  const novo = structuredClone(lugar)
  if (id !== undefined) novo[78] = id
  if (lat !== undefined) novo[9][2] = lat
  if (lng !== undefined) novo[9][3] = lng
  if (nome !== undefined) novo[11] = nome
  if (aviso !== undefined) novo[88] = aviso === null ? null : [aviso]
  if (cidade !== undefined) novo[183][1][3] = cidade
  if (site !== undefined) novo[7] = site === null ? null : [site]
  if (telefone !== undefined) novo[178] = telefone === null ? null : [[telefone]]
  return novo
}

/**
 * @typedef {object} RespostaDoMapa
 * @property {number} status
 * @property {string} texto
 * @property {Record<string, string>} [cabecalhos]
 */

/**
 * O que o mapa falso responde: a página de busca para o caminho do Maps, e para o
 * pedido de busca a cidade, a lista ou a página vazia, pela consulta e pelo deslocamento.
 * @param {URL} url
 * @returns {RespostaDoMapa}
 */
export function responderComoOMapa (url) {
  if (url.pathname.startsWith('/maps/search/')) {
    return { status: 200, texto: lerFixtura('pagina-busca.html'), cabecalhos: { 'content-type': 'text/html; charset=utf-8' } }
  }
  if (url.pathname === '/search' && url.searchParams.get('tbm') === 'map') {
    const q = url.searchParams.get('q') ?? ''
    const deslocamento = Number(/!8i(\d+)/.exec(url.searchParams.get('pb') ?? '')?.[1] ?? 0)
    if (q === CONSULTA_DA_CIDADE) return { status: 200, texto: lerFixtura('unico-cidade.txt') }
    return { status: 200, texto: lerFixtura(deslocamento > 0 ? 'alem-do-fim.txt' : 'lista-pequena.txt') }
  }
  return { status: 404, texto: 'não achei' }
}

/**
 * @typedef {object} PedidoVisto
 * @property {string} url
 * @property {string} caminho
 * @property {string | null} q
 * @property {string | null} pb
 * @property {number} deslocamento
 * @property {Record<string, string>} cabecalhos
 */

/** @param {string} texto */
const deslocamentoDe = (texto) => Number(/!8i(\d+)/.exec(texto)?.[1] ?? 0)

/**
 * Um `fetch` que responde como o mapa e guarda o que foi pedido.
 * @param {(url: URL, pedido: PedidoVisto) => RespostaDoMapa | Promise<RespostaDoMapa>} [responder]
 */
export function criarFetchDoMapa (responder = responderComoOMapa) {
  /** @type {PedidoVisto[]} */
  const pedidos = []
  /**
   * @param {string | URL | Request} entrada
   * @param {RequestInit} [init]
   * @returns {Promise<Response>}
   */
  async function falso (entrada, init = {}) {
    const url = new URL(String(entrada))
    const pb = url.searchParams.get('pb')
    /** @type {PedidoVisto} */
    const pedido = {
      url: url.href, caminho: url.pathname, q: url.searchParams.get('q'), pb,
      deslocamento: deslocamentoDe(pb ?? ''), cabecalhos: /** @type {Record<string, string>} */ (init.headers ?? {})
    }
    pedidos.push(pedido)
    init.signal?.throwIfAborted()
    const r = await responder(url, pedido)
    return new Response(r.texto, { status: r.status, headers: r.cabecalhos ?? {} })
  }
  return { fetch: falso, pedidos }
}

/**
 * O mapa falso num servidor de verdade, na porta que o sistema der, para o teste
 * da linha de comando e o da instalação.
 * @param {(url: URL, pedido: PedidoVisto) => RespostaDoMapa} [responder]
 */
export async function servirOMapa (responder = responderComoOMapa) {
  /** @type {PedidoVisto[]} */
  const pedidos = []
  const servidor = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pb = url.searchParams.get('pb')
    /** @type {PedidoVisto} */
    const pedido = {
      url: url.href, caminho: url.pathname, q: url.searchParams.get('q'), pb,
      deslocamento: deslocamentoDe(pb ?? ''), cabecalhos: {}
    }
    pedidos.push(pedido)
    const r = responder(url, pedido)
    res.writeHead(r.status, r.cabecalhos ?? { 'content-type': 'text/plain; charset=utf-8' })
    res.end(r.texto)
  })
  await new Promise((resolver) => servidor.listen(0, '127.0.0.1', () => resolver(undefined)))
  const { port } = /** @type {import('node:net').AddressInfo} */ (servidor.address())
  return {
    endereco: `http://127.0.0.1:${port}`,
    pedidos,
    fechar: () => new Promise((resolver) => {
      servidor.closeAllConnections()
      servidor.close(() => resolver(undefined))
    })
  }
}

/** Os ids dos três lugares inventados que o `montarComTresLugares` serve. */
export const TRES_IDS = Object.freeze(['lugar-inventado-a1', 'lugar-inventado-b2', 'lugar-inventado-c3'])

/**
 * O motor numa cidade de mentira com três lugares numa página só, sem site, Instagram nem área:
 * o caso mínimo para medir o que o motor faz com a busca. `centroFalha` faz o mapa responder 500
 * à busca da cidade.
 * @param {string} pasta @param {{ centroFalha?: boolean }} [como]
 */
export function montarComTresLugares (pasta, { centroFalha = false } = {}) {
  const relogio = criarRelogioFalso()
  const [molde] = lugaresDaFixtura('lista-pequena.txt')
  const lugares = TRES_IDS.map((id, i) => variar(molde, { id, lat: -24.47 + i * 0.001, lng: -49.02, cidade: CIDADE }))
  const mapa = criarFetchDoMapa((/** @type {URL} */ url) => {
    const q = url.searchParams.get('q') ?? ''
    if (url.pathname === '/search' && q === CONSULTA_DA_CIDADE && centroFalha) return { status: 500, texto: '' }
    if (url.pathname !== '/search' || q === CONSULTA_DA_CIDADE) return responderComoOMapa(url)
    const pagina = Number(/!8i(\d+)/.exec(url.searchParams.get('pb') ?? '')?.[1] ?? 0) / 20
    return { status: 200, texto: paginaDeLista(pagina === 0 ? lugares : [], q) }
  })
  const opcoes = { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, instagram: false, area: false, saida: pasta, fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5) }
  return { relogio, opcoes }
}
