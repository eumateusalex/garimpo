// O pedido de busca do mapa. O formato dele vem SÓ da página de busca do próprio Maps:
// o link no cabeçalho dela traz o `pb` que o navegador usaria. Daqui se tira um modelo
// (sem a consulta e sem a sessão) e o motor troca nele só a visão (centro, alcance e
// zoom) e o deslocamento da página. Se a página deixar de trazer o link, a fonte do mapa
// usa o modelo de reserva abaixo e avisa; se o trecho de visão sumir do modelo, o formato
// mudou e o pedido não sai.
import { ErroGarimpo, CODIGOS } from '../../compartilhado/erros.mjs'

const ORIGEM_PADRAO = 'https://www.google.com'

/**
 * O modelo de reserva, para quando a página não trouxer o link. Foi lido da página de
 * busca em 08/11/2026 e já vem sem a consulta e sem a sessão; envelhece, e o motor avisa
 * toda vez que precisa dele.
 */
export const MODELO_DE_RESERVA =
  '!4m8!1m3!1d57651.954142898365!2d-49.27!3d-25.43!3m2!1i1024!2i768!4f13.1!7i20!10b1!12m59!1m5!18b1!30b1!31m1!1b1!34e1!2m4!5m1!6e2!20e3!39b1!6m29!32i1!49b1!63m0!66b1!85b1!114b1!149b1!206b1!209b1!212b1!215b1!216b1!222b1!223b1!234b1!235b1!246b1!253b1!260b1!262b1!266b1!270b1!271b1!273b1!281b1!294b1!302i300!303i100!317b1!10b1!12b1!13b1!14b1!16b1!17m1!3e1!20m4!5e2!6b1!8b1!14b1!46m1!1b0!96b1!97m1!2b1!99b1!19m4!2m3!1i360!2i120!4i8!20m57!2m2!1i203!2i100!3m2!2i4!5b1!6m6!1m2!1i86!2i86!1m2!1i408!2i240!7m33!1m3!1e1!2b0!3e3!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e8!2b0!3e3!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e4!1m3!1e9!2b1!3e2!2b1!9b0!15m8!1m7!1m2!1m1!1e2!2m2!1i195!2i195!3i20!24m107!1m25!13m9!2b1!3b1!4b1!6i1!8b1!9b1!14b1!20b1!25b1!18m14!3b1!4b1!5b1!6b1!13b1!14b1!17b1!21b1!22b1!32b1!33m1!1b1!34b1!36e2!10m1!8e3!11m1!3e1!17b1!20m2!1e3!1e6!24b1!25b1!26b1!27b1!29b1!30m1!2b1!36b1!37b1!39m3!2m2!2i1!3i1!43b1!52b1!54m1!1b1!55b1!56m1!1b1!61m2!1m1!1e1!65m5!3m4!1m3!1m2!1i224!2i298!72m22!1m8!2b1!5b1!7b1!12m4!1b1!2b1!4m1!1e1!4b1!8m10!1m6!4m1!1e1!4m1!1e3!4m1!1e4!3sother_user_google_review_posts__and__hotel_and_vr_partner_review_posts!6m1!1e1!9b1!89b1!90m2!1m1!1e2!98m3!1b1!2b1!3b1!103b1!113b1!114m3!1b1!2m1!1b1!117b1!122m1!1b1!126b1!127b1!128m1!1b1!26m4!2m3!1i80!2i92!4i8!30m28!1m6!1m2!1i0!2i0!2m2!1i530!2i768!1m6!1m2!1i974!2i0!2m2!1i1024!2i768!1m6!1m2!1i0!2i0!2m2!1i1024!2i20!1m6!1m2!1i0!2i748!2m2!1i1024!2i768!34m19!2b1!3b1!4b1!6b1!8m6!1b1!3b1!4b1!5b1!6b1!7b1!9b1!12b1!14b1!20b1!23b1!25b1!26b1!31b1!37m1!1e81!42b1!49m10!3b1!6m2!1b1!2b1!7m2!1e3!2b1!8b1!9b1!10e2!50m3!2e2!3m1!3b1!61b1!67m5!7b1!10b1!14b1!15m1!1b0!69i802!77b1'

// A visão: alcance (m), longitude, latitude, tamanho da janela e zoom. É o único
// trecho que o motor reescreve.
const VISAO = /!4m8!1m3!1d[^!]+!2d[^!]+!3d[^!]+!3m2!1i(\d+)!2i(\d+)!4f[^!]+/
const TAMANHO_DA_PAGINA = /!7i20(?!\d)(?:!8i\d+)?/
// A sessão do navegador: troca a cada abertura da página e não serve de modelo.
const SESSAO = /!22m5!1s[^!]*!7e81!14m1!3s[^!]*!15i\d+/

// Relação medida entre o alcance da janela e o zoom: 57651 m no zoom 13,1, e cada
// zoom a mais divide o alcance por dois.
const ALCANCE_NO_ZOOM_BASE = 57651
const ZOOM_BASE = 13.1

/** @param {number} zoom */
export const alcanceDoZoom = (zoom) => Math.round(ALCANCE_NO_ZOOM_BASE * 2 ** (ZOOM_BASE - zoom))

/** @param {number} alcanceM */
export const zoomDoAlcance = (alcanceM) => Math.round((ZOOM_BASE - Math.log2(alcanceM / ALCANCE_NO_ZOOM_BASE)) * 10) / 10

/** @param {string} texto */
const desescapar = (texto) => texto.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0*39;/g, "'")

/**
 * O modelo do pedido a partir da página de busca, ou null se ela não o traz.
 * @param {string} html
 * @returns {string | null}
 */
export function lerModeloDaPagina (html) {
  for (const tag of String(html).match(/<link\b[^>]*>/gi) ?? []) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    if (!href) continue
    let url
    try {
      url = new URL(desescapar(href[1] ?? href[2]), ORIGEM_PADRAO)
    } catch {
      continue // href que nem é endereço: não é o link procurado
    }
    if (url.pathname !== '/search' || url.searchParams.get('tbm') !== 'map') continue
    const pb = url.searchParams.get('pb')
    if (!pb) continue
    const modelo = pb.replace(/^!1s[^!]*/, '').replace(SESSAO, '')
    if (VISAO.test(modelo) && TAMANHO_DA_PAGINA.test(modelo)) return modelo
  }
  return null
}

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

/**
 * @param {unknown} v
 * @param {number} limite
 */
const dentro = (v, limite) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limite

/**
 * A URL completa do pedido de uma página de resultados.
 * @param {string} modelo
 * @param {object} entrada
 * @param {string} entrada.consulta
 * @param {number} entrada.lat
 * @param {number} entrada.lng
 * @param {number} [entrada.alcanceM] sem ele, sai do zoom
 * @param {number} [entrada.zoom] sem ele, sai do alcance
 * @param {number} [entrada.deslocamento] quantos resultados pular; 0 é a primeira página
 * @param {string} [entrada.base] endereço do mapa; os testes apontam para um servidor local
 */
export function montarPedido (modelo, { consulta, lat, lng, alcanceM, zoom, deslocamento = 0, base = ORIGEM_PADRAO }) {
  if (typeof consulta !== 'string' || consulta.trim() === '') throw invalida('a consulta está vazia')
  if (!dentro(lat, 90) || !dentro(lng, 180)) throw invalida('as coordenadas estão fora do mundo')
  if (!Number.isInteger(deslocamento) || deslocamento < 0) throw invalida('o deslocamento da página é inválido')
  if (alcanceM === undefined && zoom === undefined) throw invalida('faltou o alcance ou o zoom da visão')
  if (alcanceM !== undefined && !(Number.isFinite(alcanceM) && alcanceM > 0)) throw invalida('o alcance da visão é inválido')
  if (zoom !== undefined && !(Number.isFinite(zoom) && zoom >= 0 && zoom <= 21)) throw invalida('o zoom da visão é inválido')
  const alcance = alcanceM ?? alcanceDoZoom(/** @type {number} */ (zoom))
  const nivel = zoom ?? zoomDoAlcance(alcance)

  if (!VISAO.test(modelo)) throw new ErroGarimpo(CODIGOS.FORMATO_MUDOU, 'o modelo do pedido não traz o trecho de visão')
  if (deslocamento > 0 && !TAMANHO_DA_PAGINA.test(modelo)) {
    throw new ErroGarimpo(CODIGOS.FORMATO_MUDOU, 'o modelo do pedido não traz o tamanho da página')
  }
  const pb = modelo
    .replace(VISAO, (_, largura, altura) => `!4m8!1m3!1d${alcance}!2d${lng}!3d${lat}!3m2!1i${largura}!2i${altura}!4f${nivel}`)
    .replace(TAMANHO_DA_PAGINA, deslocamento > 0 ? `!7i20!8i${deslocamento}` : '!7i20')

  const parametros = new URLSearchParams({ tbm: 'map', authuser: '0', hl: 'pt-BR', gl: 'br', q: consulta, pb })
  return `${base}/search?${parametros}`
}
