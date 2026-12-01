// A página pública de um perfil do Instagram, lida sem rede: os blocos de JSON com o usuário e os
// códigos dos posts, a página de erro de perfil que não existe, e a descrição da página, que é
// onde a contagem de posts aparece (o bloco do usuário a traz vazia).
import { instanteDoCodigo } from './codigo-do-post.mjs'

const CAMPO_DO_USUARIO = 'xig_user_by_username'
const PROFUNDIDADE_MAXIMA = 40
// "1.234 posts", "8,640 posts", "6 Posts", "1.204 publicações"; com "mil", "K" ou "M" é abreviado
const CONTAGEM_DE_POSTS = /(\d[\d.,]*)\s*(mil|mi|k|m)?\s+(?:posts|publica(?:ções|ção|coes|cao))/i
const ATRIBUTO = /([a-z:-]+)\s*=\s*"([^"]*)"/gi

/** @param {unknown} v */
export const numeroOuNulo = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** @param {unknown} v */
export const textoOuNulo = (v) => (typeof v === 'string' ? v : null)

/**
 * Os blocos de JSON de uma página, lidos do texto por posição (sem expressão regular sobre o
 * documento). O bloco que não é JSON de verdade fica de fora: a página tem scripts de todo tipo.
 * @param {string} html
 * @returns {unknown[]}
 */
function blocosDeJson (html) {
  /** @type {unknown[]} */
  const blocos = []
  let de = 0
  for (;;) {
    const abre = html.indexOf('<script', de)
    if (abre === -1) break
    const fimDaTag = html.indexOf('>', abre)
    if (fimDaTag === -1) break
    const fecha = html.indexOf('</script>', fimDaTag)
    if (fecha === -1) break
    de = fecha + 9
    if (!html.slice(abre, fimDaTag).includes('application/json')) continue
    try {
      blocos.push(JSON.parse(html.slice(fimDaTag + 1, fecha)))
    } catch { /* silêncio declarado: um script que se diz JSON e não é: o que importa são os blocos que se leem */ }
  }
  return blocos
}

/**
 * Todo objeto guardado na chave do usuário, em qualquer fundo do JSON, e se a chave apareceu nula.
 * @param {unknown} valor
 * @param {{ usuarios: Array<Record<string, unknown>>, nulo: boolean }} achados
 * @param {number} [nivel]
 */
function juntarUsuarios (valor, achados, nivel = 0) {
  if (valor === null || typeof valor !== 'object' || nivel > PROFUNDIDADE_MAXIMA) return
  if (!Array.isArray(valor)) {
    const usuario = /** @type {Record<string, unknown>} */ (valor)[CAMPO_DO_USUARIO]
    if (usuario === null) achados.nulo = true
    if (usuario !== null && typeof usuario === 'object' && !Array.isArray(usuario)) achados.usuarios.push(/** @type {Record<string, unknown>} */ (usuario))
  }
  for (const filho of Object.values(valor)) juntarUsuarios(filho, achados, nivel + 1)
}

/**
 * A descrição da página: a meta og:description, ou a description quando aquela falta.
 * @param {string} html
 * @returns {string | null}
 */
function descricaoDaPagina (html) {
  /** @type {Record<string, string>} */
  const achadas = {}
  for (let de = html.indexOf('<meta'); de !== -1; de = html.indexOf('<meta', de + 5)) {
    const fim = html.indexOf('>', de)
    if (fim === -1) break
    const atributos = Object.fromEntries([...html.slice(de, fim).matchAll(ATRIBUTO)].map((m) => [m[1].toLowerCase(), m[2]]))
    const nome = atributos.property ?? atributos.name
    if ((nome === 'og:description' || nome === 'description') && atributos.content !== undefined) achadas[nome] ??= atributos.content
  }
  const crua = achadas['og:description'] ?? achadas.description
  if (crua === undefined) return null
  return crua
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
}

/**
 * A contagem de posts que a descrição diz, só quando ela vem inteira (abreviada não é número).
 * @param {string | null} descricao
 * @returns {number | null}
 */
export function postsDaDescricao (descricao) {
  const achado = descricao === null ? null : CONTAGEM_DE_POSTS.exec(descricao)
  if (achado === null || achado[2] !== undefined) return null
  return Number(achado[1].replace(/[.,]/g, ''))
}

/**
 * O que a página diz: o usuário (os blocos do perfil e dos posts se juntam num só), se é a
 * página de erro de perfil que não existe, se a consulta do usuário respondeu nulo em algum bloco
 * (sem usuário nenhum, é o perfil que a página não mostra a quem não está logado) e a contagem
 * de posts da descrição.
 * @param {string} texto
 * @returns {{ usuario: Record<string, unknown> | null, erro: boolean, usuarioNulo: boolean, posts: number | null }}
 */
export function analisarPagina (texto) {
  /** @type {{ usuarios: Array<Record<string, unknown>>, nulo: boolean }} */
  const achados = { usuarios: [], nulo: false }
  for (const bloco of blocosDeJson(texto)) juntarUsuarios(bloco, achados)
  return {
    usuario: achados.usuarios.length === 0 ? null : Object.assign({}, ...achados.usuarios),
    usuarioNulo: achados.nulo,
    erro: texto.includes('PolarisErrorRoot'),
    posts: postsDaDescricao(descricaoDaPagina(texto))
  }
}

/**
 * Os códigos dos posts da página, do mais novo na tela ao mais velho, só os que decodificam.
 * @param {Record<string, unknown>} usuario
 * @returns {string[]}
 */
export function codigosDaPagina (usuario) {
  const conexao = /** @type {any} */ (usuario).polaris_ordered_timeline_connection
  const arestas = Array.isArray(conexao?.edges) ? conexao.edges : []
  return arestas
    .map((/** @type {any} */ a) => a?.node?.code)
    .filter((/** @type {unknown} */ c) => typeof c === 'string' && instanteDoCodigo(c) !== null)
}

/**
 * @param {unknown} valor
 * @returns {string[]}
 */
export function linksDaBio (valor) {
  if (!Array.isArray(valor)) return []
  return valor.map((l) => l?.url).filter((u) => typeof u === 'string')
}
