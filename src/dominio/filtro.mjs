// O filtro puro: dado um negócio e o que o usuário quer, passa ou não passa. As chaves são as
// da tabela do filtro da biblioteca, no README; chave desconhecida ou valor torto é entrada inválida, nunca "passa tudo".
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { semAcento } from '../compartilhado/texto.mjs'

/**
 * @typedef {object} Filtro
 * @property {boolean} [semSite] sem site no mapa (um perfil de rede conta como site)
 * @property {boolean} [comSite]
 * @property {boolean} [semSiteProprio] sem site próprio: sem site, ou só um perfil de rede ou uma página de links no campo
 * @property {number} [notaMinima]
 * @property {number} [avaliacoesMinimas]
 * @property {string[]} [ramos]
 * @property {string[]} [categorias]
 * @property {number} [distanciaMaximaKm]
 * @property {number} [seguidoresMinimos] precisa do perfil lido
 * @property {boolean} [comArroba] tem um @ apontado (pelo mapa, pelo site ou por quem chama)
 */

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

/** @param {unknown} v */
const booleano = (v) => typeof v === 'boolean'
/**
 * @param {number} min
 * @param {number} max
 * @param {boolean} inteiro
 * @returns {(v: unknown) => boolean}
 */
const numero = (min, max, inteiro) => (v) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!inteiro || Number.isInteger(v))
/** @param {unknown} v */
const lista = (v) => Array.isArray(v) && v.length > 0 && v.every((t) => typeof t === 'string' && t.trim() !== '')
/** @param {unknown} v */
const maiorQueZero = (v) => numero(0, Infinity, false)(v) && /** @type {number} */ (v) > 0

/** @type {Record<string, [(v: unknown) => boolean, string]>} */
const CHAVES = {
  semSite: [booleano, 'verdadeiro ou falso'],
  comSite: [booleano, 'verdadeiro ou falso'],
  semSiteProprio: [booleano, 'verdadeiro ou falso'],
  comArroba: [booleano, 'verdadeiro ou falso'],
  notaMinima: [numero(0, 5, false), 'um número de 0 a 5'],
  avaliacoesMinimas: [numero(0, Infinity, true), 'um inteiro de 0 para cima'],
  distanciaMaximaKm: [maiorQueZero, 'um número maior que zero'],
  seguidoresMinimos: [numero(0, Infinity, true), 'um inteiro de 0 para cima'],
  ramos: [lista, 'uma lista de textos'],
  categorias: [lista, 'uma lista de textos']
}

/**
 * Recusa o filtro torto. Chama antes de qualquer pedido.
 * @param {unknown} filtro
 * @returns {asserts filtro is Filtro}
 */
export function validarFiltro (filtro) {
  if (typeof filtro !== 'object' || filtro === null || Array.isArray(filtro)) throw invalida('o filtro precisa ser um objeto')
  const f = /** @type {Record<string, unknown>} */ (filtro)
  for (const [chave, valor] of Object.entries(f)) {
    if (!Object.hasOwn(CHAVES, chave)) throw invalida(`o filtro não tem a chave "${chave}"`)
    const [confere, esperado] = CHAVES[chave]
    if (!confere(valor)) throw invalida(`o filtro "${chave}" precisa ser ${esperado}`)
  }
  // semSite: true e comSite: true se contradizem; semSite: false é o mesmo que comSite: true
  const exige = [f.semSite === undefined ? null : !f.semSite, f.comSite === undefined ? null : f.comSite].filter((v) => v !== null)
  if (exige.length === 2 && exige[0] !== exige[1]) throw invalida('semSite e comSite se contradizem')
  // pedir site próprio e pedir nenhum site não deixa ninguém passar
  if (f.semSiteProprio === false && exige[0] === false) throw invalida('semSiteProprio: false pede site, e semSite ou comSite pedem nenhum')
}

/** @param {string} texto */
const chaveDe = (texto) => semAcento(texto).toLowerCase().trim()

/**
 * O filtro que vale para decidir quais lugares seguem para as etapas: sem o que só se sabe
 * depois delas (o perfil lido) e sem o @ apontado, que as etapas é que procuram.
 * @param {Filtro} filtro
 * @returns {Filtro}
 */
export function filtroDasEtapas (filtro) {
  const resto = { ...filtro }
  delete resto.seguidoresMinimos
  delete resto.comArroba
  return resto
}

/**
 * @param {import('../compartilhado/tipos.mjs').Negocio[]} negocios
 * @param {Filtro} [filtro]
 */
export function filtrar (negocios, filtro = {}) {
  validarFiltro(filtro)
  const ramos = filtro.ramos && new Set(filtro.ramos.map(chaveDe))
  const categorias = filtro.categorias && new Set(filtro.categorias.map(chaveDe))
  const querSemSite = filtro.semSite === true || filtro.comSite === false
  const querComSite = filtro.semSite === false || filtro.comSite === true

  return negocios.filter((n) => {
    if (querSemSite && n.site !== null) return false
    if (querComSite && n.site === null) return false
    if (filtro.semSiteProprio !== undefined && (n.site?.tipo === 'proprio') === filtro.semSiteProprio) return false
    if (filtro.notaMinima !== undefined && !(n.nota !== null && n.nota >= filtro.notaMinima)) return false
    if (filtro.avaliacoesMinimas !== undefined && !(n.avaliacoes !== null && n.avaliacoes >= filtro.avaliacoesMinimas)) return false
    if (ramos && !n.ramos.some((r) => ramos.has(chaveDe(r)))) return false
    if (categorias && !n.categorias.some((c) => categorias.has(chaveDe(c)))) return false
    if (filtro.distanciaMaximaKm !== undefined && !(n.distanciaKm !== null && n.distanciaKm <= filtro.distanciaMaximaKm)) return false
    if (filtro.comArroba !== undefined && (n.arrobaApontada !== null) !== filtro.comArroba) return false
    if (filtro.seguidoresMinimos !== undefined) {
      const seguidores = n.perfil?.seguidores
      if (seguidores === undefined || seguidores === null || seguidores < filtro.seguidoresMinimos) return false
    }
    return true
  })
}
