// As consultas que um ramo faz numa cidade: a base, pelo nome da cidade, e as quatro células
// da área, só com o ramo, cada uma olhando um quarto da caixa. A caixa vem dos resultados
// da base, porque o mapa só mostra bem o que está na janela dele.
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { semelhanca } from '../compartilhado/texto.mjs'
import { distanciaKm } from './negocio.mjs'

const KM_POR_GRAU = 111.195
const ZOOM_DA_BASE = 14
const ALCANCE_MINIMO_M = 1000
const MARGEM_KM = 1
const RAIO_SEM_RESULTADOS_KM = 8
const PONTOS_PARA_CAIXA = 3
const SEMELHANCA_DA_CIDADE = 0.9
// o fim do endereço do mapa: "..., Cidade - UF, CEP" ou "..., Cidade - UF"
const ESTADO_NO_ENDERECO = / - ([A-Z]{2})(?=,|\s*$)/g

/**
 * @typedef {{ minLat: number, minLng: number, maxLat: number, maxLng: number }} Caixa
 * @typedef {{ lat: number, lng: number }} Ponto
 * @typedef {object} ConsultaDoRamo
 * @property {string} ramo
 * @property {string} tipo base, ou celula-1 a celula-4
 * @property {string} consulta o texto que vai ao mapa
 * @property {{ lat: number, lng: number, zoom?: number, alcanceM?: number }} visao
 */

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

/** @param {unknown} p */
const ehPonto = (p) => typeof p === 'object' && p !== null &&
  Number.isFinite(/** @type {any} */ (p).lat) && Number.isFinite(/** @type {any} */ (p).lng)

/**
 * A base e, com a área, as quatro células (sudoeste, sudeste, noroeste, nordeste).
 * @param {string} ramo
 * @param {string} cidade
 * @param {string} uf
 * @param {Caixa | null} caixa
 * @param {{ area?: boolean, centro: Ponto }} opcoes
 * @returns {ConsultaDoRamo[]}
 */
export function consultasDoRamo (ramo, cidade, uf, caixa, { area = true, centro } = /** @type {any} */ ({})) {
  const nome = typeof ramo === 'string' ? ramo.trim() : ''
  if (nome === '') throw invalida('o ramo está vazio')
  if (!ehPonto(centro)) throw invalida('faltou o centro da cidade')
  if (area && !caixa) throw invalida('a área precisa da caixa dos resultados')

  /** @type {ConsultaDoRamo[]} */
  const lista = [{
    ramo: nome, tipo: 'base', consulta: `${nome} em ${cidade}, ${uf}`,
    visao: { lat: centro.lat, lng: centro.lng, zoom: ZOOM_DA_BASE }
  }]
  if (!area || !caixa) return lista

  const meioLat = (caixa.minLat + caixa.maxLat) / 2
  const meioLng = (caixa.minLng + caixa.maxLng) / 2
  const quartos = [
    [caixa.minLat, meioLat, caixa.minLng, meioLng], [caixa.minLat, meioLat, meioLng, caixa.maxLng],
    [meioLat, caixa.maxLat, caixa.minLng, meioLng], [meioLat, caixa.maxLat, meioLng, caixa.maxLng]
  ]
  quartos.forEach(([minLat, maxLat, minLng, maxLng], i) => {
    const lat = (minLat + maxLat) / 2
    const lng = (minLng + maxLng) / 2
    const altura = distanciaKm({ lat: minLat, lng }, { lat: maxLat, lng })
    const largura = distanciaKm({ lat, lng: minLng }, { lat, lng: maxLng })
    const alcanceM = Math.max(ALCANCE_MINIMO_M, Math.round(Math.max(altura, largura) * 1000))
    lista.push({ ramo: nome, tipo: `celula-${i + 1}`, consulta: nome, visao: { lat, lng, alcanceM } })
  })
  return lista
}

/**
 * O ponto está dentro da caixa, com as bordas. Sem ponto, não está.
 * @param {Caixa} caixa
 * @param {Ponto | null} ponto
 */
export const dentroDaCaixa = (caixa, ponto) => ponto !== null &&
  ponto.lat >= caixa.minLat && ponto.lat <= caixa.maxLat &&
  ponto.lng >= caixa.minLng && ponto.lng <= caixa.maxLng

/**
 * O estado que o endereço diz no fim, ou null quando ele não diz.
 * @param {string} endereco
 */
export function estadoDoEndereco (endereco) {
  return [...String(endereco ?? '').matchAll(ESTADO_NO_ENDERECO)].at(-1)?.[1] ?? null
}

/**
 * A caixa da cidade: o menor retângulo dos lugares que dizem ser dela, com 1 km de margem.
 * Com menos de três, um quadrado de 8 km de raio em volta do centro. Com o estado, o
 * lugar cujo endereço diz outro estado fica de fora: é a cidade de mesmo nome noutro
 * estado (no Brasil o nome do município não se repete dentro do estado). O endereço que
 * não diz o estado vale pelo nome.
 * @param {import('../compartilhado/tipos.mjs').Negocio[]} lugares
 * @param {string} cidade
 * @param {Ponto} centro
 * @param {string} [uf]
 * @returns {Caixa}
 */
export function caixaDosResultados (lugares, cidade, centro, uf) {
  const doEstado = (/** @type {string} */ endereco) => {
    const dito = estadoDoEndereco(endereco)
    return uf === undefined || dito === null || dito === uf
  }
  const pontos = lugares
    .filter((l) => l.coordenadas !== null && l.cidadeDoEndereco !== '' && semelhanca(l.cidadeDoEndereco, cidade) >= SEMELHANCA_DA_CIDADE)
    .filter((l) => doEstado(l.endereco))
    .map((l) => /** @type {Ponto} */ (l.coordenadas))
  const graus = (/** @type {number} */ km, /** @type {number} */ lat) => km / (KM_POR_GRAU * Math.cos((lat * Math.PI) / 180))

  if (pontos.length < PONTOS_PARA_CAIXA) {
    const dLat = RAIO_SEM_RESULTADOS_KM / KM_POR_GRAU
    const dLng = graus(RAIO_SEM_RESULTADOS_KM, centro.lat)
    return { minLat: centro.lat - dLat, maxLat: centro.lat + dLat, minLng: centro.lng - dLng, maxLng: centro.lng + dLng }
  }
  const lats = pontos.map((p) => p.lat)
  const lngs = pontos.map((p) => p.lng)
  const dLat = MARGEM_KM / KM_POR_GRAU
  const dLng = graus(MARGEM_KM, (Math.min(...lats) + Math.max(...lats)) / 2)
  return {
    minLat: Math.min(...lats) - dLat, maxLat: Math.max(...lats) + dLat,
    minLng: Math.min(...lngs) - dLng, maxLng: Math.max(...lngs) + dLng
  }
}
