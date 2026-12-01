// O negócio como o motor o junta: duas leituras do mesmo lugar viram uma, campo a campo,
// cada campo com a fonte e o instante de onde veio. Sem rede nem disco.
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'

const RAIO_DA_TERRA_KM = 6371

/**
 * @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {{ lat: number, lng: number }} Ponto
 */

/**
 * A distância em linha reta entre dois pontos, em km (haversine).
 * @param {Ponto} a
 * @param {Ponto} b
 */
export function distanciaKm (a, b) {
  const rad = (/** @type {number} */ graus) => (graus * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * RAIO_DA_TERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Campos em que a leitura mais nova vale, e a antiga preenche o que a nova não trouxe.
const CAMPOS = ['nome', 'endereco', 'cidadeDoEndereco', 'coordenadas', 'telefone', 'site', 'nota', 'avaliacoes', 'horario']

/** @param {unknown} v */
const vazio = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)

/** @param {Negocio} n */
const instanteDe = (n) => Date.parse(n.fontes?.nome?.em ?? '') || 0

/**
 * @template T
 * @param {T[]} velho
 * @param {T[]} novo
 */
const uniao = (velho, novo) => [...new Set([...velho, ...novo])]

// Qual @ vale: quem chama manda mais que o mapa, e o mapa mais que o site. É a única regra, e a
// junção de duas leituras, a leitura do site e a marca de quem chama a usam.
const FORCA_DA_ORIGEM = { site: 1, mapa: 2, 'quem-chama': 3 }
// O @ solto na frase só vale como apontado quando se parece com o negócio.
const SEMELHANCA_MINIMA_DO_TEXTO = 0.5

/**
 * O @ apontado que vale entre os candidatos: o de origem mais forte, e entre iguais o último.
 * @param {...Negocio['arrobaApontada'] | undefined} candidatos
 * @returns {Negocio['arrobaApontada']}
 */
export function arrobaQueVale (...candidatos) {
  /** @type {Negocio['arrobaApontada']} */
  let vale = null
  for (const c of candidatos) {
    if (c === null || c === undefined) continue
    if (vale === null || FORCA_DA_ORIGEM[c.origem] >= FORCA_DA_ORIGEM[vale.origem]) vale = c
  }
  return vale
}

/**
 * O @ que o site aponta: o primeiro de link ou de dados estruturados (a lista já vem do que
 * mais se parece com o negócio para o que menos); sem ele, o solto no texto que se parece
 * o bastante.
 * @param {import('../compartilhado/tipos.mjs').SiteLido | null} site
 * @returns {{ arroba: string, origem: 'site' } | null}
 */
export function arrobaDoSite (site) {
  if (site === null) return null
  const apontado = site.arrobas.find((a) => a.origem !== 'texto')
  const achado = apontado ?? site.arrobas.find((a) => a.semelhanca >= SEMELHANCA_MINIMA_DO_TEXTO)
  return achado === undefined ? null : { arroba: achado.arroba, origem: 'site' }
}

/**
 * O @ do negócio depois de ler o site: o de quem chama e o do mapa ficam, e o que já veio do
 * site é refeito pela leitura nova (inclusive para nenhum).
 * @param {Negocio['arrobaApontada'] | undefined} atual
 * @param {import('../compartilhado/tipos.mjs').SiteLido} site
 */
export function arrobaAposSite (atual, site) {
  return arrobaQueVale(atual?.origem === 'site' ? null : atual, arrobaDoSite(site))
}

/**
 * Junta duas leituras do mesmo lugar. Onde as duas trazem o campo vale a mais nova (no
 * empate, a segunda); onde só uma traz, vale a que trouxe; a fonte vai com o valor. O
 * aviso de fechado segue a mais nova mesmo quando ela não traz aviso: o lugar reabriu.
 * @param {Negocio} a
 * @param {Negocio} b
 * @returns {Negocio}
 */
export function juntar (a, b) {
  if (a.id !== b.id) throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'só se juntam leituras do mesmo lugar')
  const [velha, nova] = instanteDe(b) >= instanteDe(a) ? [a, b] : [b, a]
  const registroNovo = /** @type {Record<string, any>} */ (/** @type {unknown} */ (nova))
  const registroVelho = /** @type {Record<string, any>} */ (/** @type {unknown} */ (velha))

  /** @type {Record<string, any>} */
  const junto = {
    esquema: nova.esquema,
    id: nova.id,
    ramos: uniao(velha.ramos, nova.ramos),
    consultas: uniao(velha.consultas, nova.consultas),
    categorias: uniao(velha.categorias, nova.categorias),
    distanciaKm: nova.distanciaKm ?? velha.distanciaKm,
    naArea: nova.naArea ?? velha.naArea ?? null,
    linkDoMapa: nova.linkDoMapa ?? velha.linkDoMapa,
    arrobaApontada: arrobaQueVale(velha.arrobaApontada, nova.arrobaApontada),
    aviso: nova.aviso
  }
  // o que o site mostrou não vem do mapa: a leitura nova do mapa não o apaga
  const siteLido = nova.siteLido ?? velha.siteLido
  if (siteLido !== undefined) junto.siteLido = structuredClone(siteLido)
  // idem o perfil do Instagram: null é "sem @ apontado" e também se guarda
  const perfil = nova.perfil !== undefined ? nova.perfil : velha.perfil
  if (perfil !== undefined) junto.perfil = structuredClone(perfil)
  /** @type {Negocio['fontes']} */
  const fontes = {}
  /**
   * @param {string} campo
   * @param {Negocio} dono
   */
  const fonteDe = (campo, dono) => {
    if (dono.fontes?.[campo]) fontes[campo] = { ...dono.fontes[campo] }
  }
  for (const campo of CAMPOS) {
    const dono = vazio(registroNovo[campo]) ? velha : nova
    junto[campo] = structuredClone((dono === velha ? registroVelho : registroNovo)[campo])
    fonteDe(campo, dono)
  }
  fonteDe('categorias', nova.categorias.length > 0 ? nova : velha)
  fonteDe('aviso', nova)
  junto.fontes = fontes
  return /** @type {Negocio} */ (junto)
}
