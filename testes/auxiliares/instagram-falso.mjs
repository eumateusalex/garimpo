// O Instagram de mentira dos testes: monta a página do perfil a partir dos blocos anonimizados
// de `testes/fixturas/instagram/` e responde a página inicial (cookies e token), a página de cada
// perfil e a consulta de cada post, conferindo o contrato da consulta como o servidor confere:
// consulta com cookie, token ou cabeçalho faltando volta como página, não como JSON. Não é
// teste (não termina em .test.mjs).
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const PASTA = new URL('../fixturas/instagram/', import.meta.url)
const lerBloco = (/** @type {string} */ nome) => JSON.parse(readFileSync(new URL(nome, PASTA), 'utf8'))

export const BASE = 'https://www.instagram.com'

/** @param {any} bloco */
const dadosDe = (bloco) => bloco.require[0][3][0].__bbox.require[0][3][1].__bbox.result.data.xig_user_by_username

/** Os doze códigos da fixtura, do mais novo ao mais velho (o primeiro costuma ser o fixado). */
export const CODIGOS = /** @type {string[]} */ (dadosDe(lerBloco('bloco-posts.json'))
  .polaris_ordered_timeline_connection.edges.map((/** @type {any} */ e) => e.node.code))

const DOC_ID = '27128499623469141'
const APP_ID = '936619743392459'

/**
 * @typedef {object} PerfilFalso
 * @property {Record<string, unknown>} [usuario] o que sobrescreve os campos do usuário da fixtura
 * @property {string[]} [codigos] os códigos dos posts da página (padrão: os doze da fixtura)
 * @property {number} [status] resposta com este status e sem página
 * @property {'login' | 'casca' | 'inexistente' | 'inexistente-nula' | 'dados-em-texto' | 'restrita'} [pagina] o que a página é, quando não é a do perfil
 *   (restrita: a página do perfil com a consulta presente e o usuário nulo, como a de quem não está logado vê)
 * @property {string} [descricao] a descrição da página (a meta og:description), como a página real a escreve
 */

/**
 * A página de um perfil: os dois blocos de JSON dentro de `<script type="application/json">`.
 * @param {string} usuario
 * @param {PerfilFalso} [perfil]
 */
export function paginaDoPerfil (usuario, perfil = {}) {
  const blocoPerfil = lerBloco('bloco-perfil.json')
  const blocoPosts = lerBloco('bloco-posts.json')
  Object.assign(dadosDe(blocoPerfil), { username: usuario, ...perfil.usuario })
  dadosDe(blocoPosts).polaris_ordered_timeline_connection.edges = (perfil.codigos ?? CODIGOS).map((code) => ({ node: { code } }))
  if (perfil.pagina === 'restrita') {
    for (const b of [blocoPerfil, blocoPosts]) b.require[0][3][0].__bbox.require[0][3][1].__bbox.result.data.xig_user_by_username = null
  }
  const bloco = (/** @type {unknown} */ j) => `<script type="application/json" data-sjs>${JSON.stringify(j)}</script>`
  const meta = perfil.descricao === undefined ? '' : `<meta property="og:description" content="${perfil.descricao}" />`
  return `<html><head><title>x</title>${meta}</head><body>${bloco(blocoPerfil)}<script>var a = 1</script>${bloco(blocoPosts)}</body></html>`
}

const PAGINA_DE_ERRO = '<html><body><script type="application/json">{"require":[["PolarisErrorRoot","render",[],[]]]}</script></body></html>'
/** A página de erro que também traz a consulta do usuário respondendo nulo. */
const PAGINA_DE_ERRO_COM_USUARIO_NULO = '<html><body><script type="application/json">{"require":[["PolarisErrorRoot","render",[],[]]],"data":{"xig_user_by_username":null}}</script></body></html>'
const PAGINA_CASCA = '<html><body><div id="mount"></div><script src="/static/app.js"></script></body></html>'

/**
 * @typedef {object} PostFalso
 * @property {number} [taken_at]
 * @property {number} [like_count]
 * @property {number} [comment_count]
 * @property {boolean} [like_and_view_counts_disabled]
 * @property {number} [status] resposta com este status e sem corpo de post
 * @property {'html' | 'vazio' | 'limite' | 'erro' | 'documento'} [resposta] html: a página no lugar do JSON; vazio: o post não existe mais;
 *   limite: a lista de erros do limite de pedidos, sem dados (a forma lida em 24/11/2026); erro: outra lista de erros, sem dados;
 *   documento: o erro de consulta que não existe mais (a forma lida em 25/11/2026)
 */

/**
 * @param {object} [opcoes]
 * @param {Record<string, PerfilFalso>} [opcoes.perfis] o perfil por usuário; o que não está na tabela não existe
 * @param {Record<string, PostFalso>} [opcoes.posts] a consulta por código de post; o que falta devolve um post comum
 * @param {number} [opcoes.sessaoValidaAPartirDe] a consulta só vale com o token da N-ésima página inicial em diante
 * @param {boolean} [opcoes.semCookie] a página inicial não manda o csrftoken
 * @param {boolean} [opcoes.semToken] a página inicial não traz o token da consulta
 * @param {boolean} [opcoes.tokenVazio] a página inicial traz o lugar do token, sem valor
 * @param {string[]} [opcoes.queda] os endereços que derrubam a conexão
 */
export function criarInstagramFalso ({ perfis = {}, posts = {}, sessaoValidaAPartirDe = 1, semCookie = false, semToken = false, tokenVazio = false, queda = [] } = {}) {
  /** @type {Array<{ metodo: string, url: string, cabecalhos: Record<string, string>, corpo: string | null }>} */
  const chamadas = []
  let homes = 0

  /**
   * @param {string} corpo
   * @param {{ status?: number, tipo?: string, cabecalhos?: Array<[string, string]>, url?: string }} [extra]
   */
  function responder (corpo, { status = 200, tipo = 'text/html; charset=utf-8', cabecalhos = [], url } = {}) {
    const h = new Headers({ 'content-type': tipo })
    for (const [nome, valor] of cabecalhos) h.append(nome, valor)
    const resposta = new Response(corpo, { status, headers: h })
    if (url !== undefined) Object.defineProperty(resposta, 'url', { value: url })
    return resposta
  }

  /** @param {string} corpo @param {Record<string, string>} c */
  function consulta (corpo, c) {
    const campos = new URLSearchParams(corpo)
    const variaveis = JSON.parse(campos.get('variables') ?? '{}')
    const valido = c['x-ig-app-id'] === APP_ID && c['sec-fetch-mode'] === 'cors' && c['sec-fetch-dest'] === 'empty' &&
      campos.get('doc_id') === DOC_ID && campos.get('server_timestamps') === 'true' &&
      variaveis.__relay_internal__pv__PolarisAIGMMediaWebLabelEnabledrelayprovider === false &&
      /^[A-Za-z0-9_-]+$/.test(variaveis.shortcode ?? '') &&
      (c.cookie ?? '').includes('csrftoken=csrf-inventado') && (c.cookie ?? '').includes('mid=mid-inventado') &&
      c['x-csrftoken'] === 'csrf-inventado' && c['x-fb-lsd'] === campos.get('lsd') &&
      Number(/lsd-inventado-(\d+)/.exec(c['x-fb-lsd'] ?? '')?.[1] ?? 0) >= sessaoValidaAPartirDe &&
      (c.referer ?? '').startsWith(`${BASE}/`) && c['content-type'] === 'application/x-www-form-urlencoded'
    if (!valido) return responder(PAGINA_CASCA)
    const codigo = variaveis.shortcode
    const post = posts[codigo] ?? { taken_at: 1700000000, like_count: 10, comment_count: 2 }
    if (post.status !== undefined) return responder('{}', { status: post.status, tipo: 'application/json' })
    if (post.resposta === 'html') return responder(PAGINA_CASCA)
    if (post.resposta === 'limite') return responder(JSON.stringify({ errors: [{ message: 'Rate limit exceeded', severity: 'CRITICAL', code: 1675004 }] }), { tipo: 'application/json' })
    if (post.resposta === 'documento') return responder(JSON.stringify({ errors: [{ message: 'The GraphQL document with ID 1 was not found.', severity: 'CRITICAL' }] }), { tipo: 'application/json' })
    if (post.resposta === 'erro') return responder(JSON.stringify({ errors: [{ message: 'Texto inventado 1', severity: 'CRITICAL', code: 1 }] }), { tipo: 'application/json' })
    const campo = { ...post }
    delete campo.status
    delete campo.resposta
    const items = post.resposta === 'vazio' ? [] : [{ code: codigo, ...campo }]
    return responder(JSON.stringify({ data: { xdt_api__v1__media__shortcode__web_info: { items } } }), { tipo: 'application/json' })
  }

  /**
   * @param {string | URL | Request} entrada
   * @param {RequestInit} [init]
   * @returns {Promise<Response>}
   */
  async function falso (entrada, init = {}) {
    const url = String(entrada)
    const metodo = init.method ?? 'GET'
    const cabecalhos = Object.fromEntries(Object.entries(/** @type {Record<string, string>} */ (init.headers ?? {})).map(([k, v]) => [k.toLowerCase(), v]))
    chamadas.push({ metodo, url, cabecalhos, corpo: typeof init.body === 'string' ? init.body : null })
    if (queda.includes(url)) throw new TypeError('fetch failed')
    if (url === `${BASE}/api/graphql` && metodo === 'POST') return consulta(String(init.body ?? ''), cabecalhos)
    if (url === `${BASE}/`) {
      homes += 1
      /** @type {Array<[string, string]>} */
      const marcas = [['set-cookie', 'mid=mid-inventado; Path=/; Secure']]
      if (!semCookie) marcas.push(['set-cookie', 'csrftoken=csrf-inventado; Path=/; Secure'])
      const token = semToken ? '' : `["LSD",[],{"token":"${tokenVazio ? '' : `lsd-inventado-${homes}`}"},323]`
      return responder(`<html><body><script type="application/json">{"define":[${token}]}</script></body></html>`, { cabecalhos: marcas })
    }
    const usuario = url.slice(`${BASE}/`.length).replace(/\/$/, '')
    const perfil = perfis[usuario]
    if (perfil === undefined) return responder(PAGINA_DE_ERRO)
    if (perfil.status !== undefined) return responder('{}', { status: perfil.status })
    if (perfil.pagina === 'login') return responder('<html><body>entre</body></html>', { url: `${BASE}/accounts/login/?next=%2F${usuario}%2F` })
    if (perfil.pagina === 'casca') return responder(PAGINA_CASCA)
    if (perfil.pagina === 'inexistente') return responder(PAGINA_DE_ERRO)
    if (perfil.pagina === 'inexistente-nula') return responder(PAGINA_DE_ERRO_COM_USUARIO_NULO)
    if (perfil.pagina === 'dados-em-texto') return responder(paginaDoPerfil(usuario, perfil).replaceAll('application/json', 'text/plain'))
    return responder(paginaDoPerfil(usuario, perfil))
  }

  return {
    fetch: falso,
    chamadas,
    urls: () => chamadas.map((c) => `${c.metodo} ${c.url}`),
    /** @param {string} codigo quantas consultas pediram este post */
    consultasDe: (codigo) => chamadas.filter((c) => c.corpo !== null && decodeURIComponent(c.corpo).includes(`"shortcode":"${codigo}"`)).length
  }
}

/**
 * O Instagram falso num servidor de verdade, na porta que o sistema der, para o teste da linha de
 * comando (que roda um processo). O pedido chega ao falso com o endereço da plataforma no lugar do
 * local, porque o falso confere o contrato (o `referer`) contra o endereço dela. A volta ao login
 * não passa pelo servidor: o endereço final de uma resposta só existe dentro do processo.
 * @param {Parameters<typeof criarInstagramFalso>[0]} [opcoes]
 */
export async function servirOInstagram (opcoes) {
  const falso = criarInstagramFalso(opcoes)
  /** @type {string} */
  let local = ''
  const servidor = createServer(async (req, res) => {
    /** @type {Buffer[]} */
    const partes = []
    for await (const parte of req) partes.push(/** @type {Buffer} */ (parte))
    const cabecalhos = Object.fromEntries(Object.entries(req.headers).map(([nome, valor]) => [nome, String(valor).replaceAll(local, BASE)]))
    const resposta = await falso.fetch(`${BASE}${req.url}`, { method: req.method, headers: cabecalhos, ...(partes.length === 0 ? {} : { body: Buffer.concat(partes).toString('utf8') }) })
    res.writeHead(resposta.status, { 'content-type': resposta.headers.get('content-type') ?? 'text/plain', 'set-cookie': resposta.headers.getSetCookie() })
    res.end(await resposta.text())
  })
  await new Promise((resolver) => servidor.listen(0, '127.0.0.2', () => resolver(undefined)))
  const { port } = /** @type {import('node:net').AddressInfo} */ (servidor.address())
  // outro endereço de loopback que o do mapa falso: o ritmo e a pausa valem por host, e o Instagram não pode herdar a pausa do mapa
  local = `http://127.0.0.2:${port}`
  return {
    endereco: local,
    falso,
    fechar: () => new Promise((resolver) => {
      servidor.closeAllConnections()
      servidor.close(() => resolver(undefined))
    })
  }
}
