// As opções do motor, conferidas antes de qualquer pedido, pasta ou trava: entrada torta é
// ENTRADA_INVALIDA com a frase do que está errado, nunca um pedido gasto à toa.
import { join } from 'node:path'
import { normalizarArroba } from '../compartilhado/arroba.mjs'
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { semAcento } from '../compartilhado/texto.mjs'
import { hostDe, normalizarUrl } from '../compartilhado/url.mjs'
import { validarFiltro } from '../dominio/filtro.mjs'
import { ENDERECO_DO_INSTAGRAM, POSTS_PADRAO, POSTS_TETO } from '../infra/fontes/instagram.mjs'

export const ESTADOS = Object.freeze([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE',
  'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
])

const ORIGEM_DO_MAPA = 'https://www.google.com'
const INTERVALO_DO_MAPA_MS = 2500
const INTERVALO_DOS_OUTROS_MS = 1000
// Um pedido por vez no Instagram, a cada 8 s, com a variação do ritmo (docs/adr/0005).
const INTERVALO_DO_INSTAGRAM_MS = 8000
// O perfil que sabidamente existe e prova que a leitura responde: a conta pública da própria plataforma.
const CONTROLE_PADRAO = 'instagram'
// A consulta do mapa que sabidamente devolve lugares: prova que o mapa responde. O motor a faz quando
// uma consulta volta vazia, e o `conferir` em toda conferência.
export const CONTROLE_DO_MAPA = Object.freeze({ consulta: 'restaurante em São Paulo, SP', visao: Object.freeze({ lat: -23.55, lng: -46.63, zoom: 14 }) })

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

/** @param {unknown} v */
const texto = (v) => typeof v === 'string' && v.trim() !== ''
/** @param {unknown} v */
const finito = (v) => typeof v === 'number' && Number.isFinite(v)

/** @param {string} nome */
export const chaveDoRamo = (nome) => semAcento(nome).toLowerCase().trim()

/** @param {string} cidade @param {string} uf */
const pastaPadrao = (cidade, uf) => `${uf.toLowerCase()}-${semAcento(cidade).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`

/**
 * @typedef {object} OpcoesDoMotor
 * @property {string} cidade
 * @property {string} uf
 * @property {string[]} ramos
 * @property {import('../dominio/filtro.mjs').Filtro} [filtro] o que passa para o resultado filtrado e para as etapas
 * @property {boolean} [area] com a área (as quatro células); padrão: sim
 * @property {string} [saida] a pasta; padrão: saida/<uf>-<cidade> sob a raiz
 * @property {string} [raiz] de onde sai o padrão da pasta; padrão: a pasta de trabalho
 * @property {string} [cache] a pasta do cache; padrão: saida/.cache sob a raiz, ou .cache dentro da pasta dada em `saida`
 * @property {boolean} [csv] grava também o CSV
 * @property {boolean} [doZero] esquece o que a pasta guardou (diário, lugares, sites, perfis e centro) e não usa o cache
 * @property {{ minLat: number, minLng: number, maxLat: number, maxLng: number }} [caixa]
 * @property {{ lat: number, lng: number }} [centro] pula a busca do centro da cidade
 * @property {Record<string, { intervaloMs?: number, concorrencia?: number }>} [ritmo] por host
 * @property {{ mapa?: string, instagram?: string }} [enderecos]
 * @property {number} [posts] posts recentes por perfil que ganham curtidas e comentários, de 0 a 12; padrão: 3
 * @property {Record<string, string>} [arrobas] o @ que quem chama diz ser de cada negócio (a chave é o id do lugar); ganha do que o mapa e o site apontam
 * @property {string | null} [controleInstagram] o @ que sabidamente existe e confirma o "não existe"; null desliga a confirmação, e então nada se diz inexistente
 * @property {boolean} [lerSite] lê o site próprio de cada negócio; padrão: sim
 * @property {boolean} [lerForaDaArea] as etapas (o site, o Instagram) leem também os negócios de fora da área; padrão: não
 * @property {boolean} [permitirRedeLocal] deixa o pedido do site alcançar a rede local; padrão: não, e só os testes ligam
 * @property {boolean} [instagram] lê o perfil do @ apontado de cada negócio; padrão: sim
 * @property {typeof fetch} [fetch]
 * @property {import('../infra/http/ritmo.mjs').Relogio} [relogio]
 * @property {() => number} [sorteio]
 * @property {() => number} [agora]
 * @property {AbortSignal} [sinal]
 */

/**
 * As opções da porta pública: as do motor sem as que só os testes usam.
 * @typedef {Omit<OpcoesDoMotor, 'fetch' | 'permitirRedeLocal'>} OpcoesDaPorta
 */

const SO_POR_DENTRO = Object.freeze(['fetch', 'permitirRedeLocal'])

/**
 * A porta pública recusa o fetch de quem chama e a rede local permitida, antes de qualquer pedido.
 * A forma das outras opções se confere depois, no motor.
 * @param {unknown} opcoes
 */
export function recusarOpcoesDeDentro (opcoes) {
  if (typeof opcoes !== 'object' || opcoes === null) return
  for (const chave of SO_POR_DENTRO) {
    if (/** @type {Record<string, unknown>} */ (opcoes)[chave] !== undefined) throw invalida(`${chave} não é opção da biblioteca: é só dos testes`)
  }
}

/** @param {unknown} caixa */
function conferirCaixa (caixa) {
  const c = /** @type {Record<string, number>} */ (caixa)
  if (typeof caixa !== 'object' || caixa === null || !['minLat', 'minLng', 'maxLat', 'maxLng'].every((k) => finito(c[k]))) {
    throw invalida('a caixa precisa de minLat, minLng, maxLat e maxLng, todos números')
  }
  if (c.minLat > c.maxLat || c.minLng > c.maxLng) throw invalida('a caixa está de cabeça para baixo (o mínimo passa do máximo)')
}

/**
 * O @ de quem chama, normalizado, ou a razão de não valer.
 * @param {unknown} arrobas
 * @returns {Record<string, string>}
 */
function conferirArrobas (arrobas) {
  if (typeof arrobas !== 'object' || arrobas === null || Array.isArray(arrobas)) throw invalida('arrobas precisa ser um objeto: o id do lugar e o @')
  /** @type {Record<string, string>} */
  const saida = {}
  for (const [id, arroba] of Object.entries(arrobas)) {
    const normal = typeof arroba === 'string' ? normalizarArroba(arroba) : null
    if (normal === null) throw invalida('arrobas tem um @ que não é um usuário possível')
    saida[id] = normal
  }
  return saida
}

/** @param {unknown} ritmo */
function conferirRitmo (ritmo) {
  if (typeof ritmo !== 'object' || ritmo === null || Array.isArray(ritmo)) throw invalida('o ritmo precisa ser um objeto por host')
  for (const [host, ajuste] of Object.entries(ritmo)) {
    const a = /** @type {any} */ (ajuste)
    if (typeof a !== 'object' || a === null) throw invalida(`o ritmo de ${host} precisa ser um objeto`)
    if (a.intervaloMs !== undefined && !(finito(a.intervaloMs) && a.intervaloMs >= 0)) throw invalida(`o intervalo de ${host} precisa ser um número de 0 para cima`)
    if (a.concorrencia !== undefined && !(Number.isInteger(a.concorrencia) && a.concorrencia >= 1)) throw invalida(`a concorrência de ${host} precisa ser um inteiro de 1 para cima`)
  }
}

/**
 * O que as fontes pedem: os endereços, o ritmo por host e o @ de controle do Instagram. O motor e o
 * `conferir` dividem isto, para a conferência usar o mesmo endereço e o mesmo ritmo da busca.
 * @param {Pick<OpcoesDoMotor, 'enderecos' | 'ritmo' | 'controleInstagram'>} opcoes
 */
export function resolverFontes (opcoes) {
  if (opcoes.ritmo !== undefined) conferirRitmo(opcoes.ritmo)
  const dadoControle = opcoes.controleInstagram === undefined ? CONTROLE_PADRAO : opcoes.controleInstagram
  const controleInstagram = dadoControle === null ? null : normalizarArroba(String(dadoControle))
  if (dadoControle !== null && controleInstagram === null) throw invalida('controleInstagram precisa ser um @ possível, ou null')

  const dado = opcoes.enderecos?.mapa
  const mapa = dado === undefined ? ORIGEM_DO_MAPA : normalizarUrl(dado)
  const host = mapa === null ? null : hostDe(mapa)
  if (mapa === null || host === null) throw invalida('o endereço do mapa precisa ser http ou https')

  const dadoDoInstagram = opcoes.enderecos?.instagram
  const instagram = dadoDoInstagram === undefined ? ENDERECO_DO_INSTAGRAM : normalizarUrl(dadoDoInstagram)
  const hostDoInstagram = instagram === null ? null : hostDe(instagram)
  if (instagram === null || hostDoInstagram === null) throw invalida('o endereço do Instagram precisa ser http ou https')

  const dosOutros = Object.entries(opcoes.ritmo ?? {}).filter(([h]) => h !== host && h !== hostDoInstagram)
  /** @type {Record<string, { intervaloMs?: number, concorrencia?: number }>} */
  const ritmo = {
    [host]: { intervaloMs: INTERVALO_DO_MAPA_MS, concorrencia: 1, ...opcoes.ritmo?.[host] },
    [hostDoInstagram]: { intervaloMs: INTERVALO_DO_INSTAGRAM_MS, concorrencia: 1, ...opcoes.ritmo?.[hostDoInstagram] },
    ...Object.fromEntries(dosOutros)
  }
  return {
    controleInstagram,
    ritmo,
    intervaloPadraoMs: INTERVALO_DOS_OUTROS_MS,
    enderecos: { mapa: mapa.replace(/\/+$/, ''), instagram: instagram.replace(/\/+$/, '') }
  }
}

/**
 * Confere e completa as opções.
 * @param {OpcoesDoMotor} opcoes
 */
export function resolverOpcoes (opcoes) {
  if (typeof opcoes !== 'object' || opcoes === null) throw invalida('faltaram as opções da busca')
  const fontes = resolverFontes(opcoes)
  if (!texto(opcoes.cidade)) throw invalida('a cidade é obrigatória')
  if (typeof opcoes.uf !== 'string' || opcoes.uf.trim() === '') {
    throw invalida('o estado é obrigatório, com a sigla de duas letras (SP, MG...)')
  }
  if (!ESTADOS.includes(opcoes.uf.trim().toUpperCase())) {
    throw invalida(`o estado "${opcoes.uf.trim()}" não existe: use a sigla de duas letras (SP, MG...)`)
  }
  if (!Array.isArray(opcoes.ramos) || opcoes.ramos.length === 0 || !opcoes.ramos.every(texto)) {
    throw invalida('os ramos são obrigatórios: uma lista de textos, nenhum vazio')
  }
  const filtro = opcoes.filtro ?? {}
  validarFiltro(filtro)
  if (opcoes.posts !== undefined && !(Number.isInteger(opcoes.posts) && opcoes.posts >= 0 && opcoes.posts <= POSTS_TETO)) throw invalida(`os posts por perfil precisam ser um inteiro de 0 a ${POSTS_TETO}`)
  if (opcoes.instagram !== undefined && typeof opcoes.instagram !== 'boolean') throw invalida('instagram precisa ser verdadeiro ou falso')
  const arrobas = opcoes.arrobas === undefined ? {} : conferirArrobas(opcoes.arrobas)
  if (opcoes.lerSite !== undefined && typeof opcoes.lerSite !== 'boolean') throw invalida('lerSite precisa ser verdadeiro ou falso')
  if (opcoes.lerForaDaArea !== undefined && typeof opcoes.lerForaDaArea !== 'boolean') throw invalida('lerForaDaArea precisa ser verdadeiro ou falso')
  if (opcoes.permitirRedeLocal !== undefined && typeof opcoes.permitirRedeLocal !== 'boolean') throw invalida('permitirRedeLocal precisa ser verdadeiro ou falso')
  if (opcoes.caixa !== undefined) conferirCaixa(opcoes.caixa)
  if (opcoes.centro !== undefined && !(finito(opcoes.centro?.lat) && finito(opcoes.centro?.lng))) throw invalida('o centro precisa de lat e lng, números')
  if (opcoes.saida !== undefined && !texto(opcoes.saida)) throw invalida('a pasta de saída está vazia')
  if (opcoes.cache !== undefined && !texto(opcoes.cache)) throw invalida('a pasta do cache está vazia')
  if (opcoes.sinal !== undefined && !(opcoes.sinal instanceof AbortSignal)) throw invalida('o sinal de cancelamento precisa ser um AbortSignal')

  const cidade = opcoes.cidade.trim()
  const uf = opcoes.uf.trim().toUpperCase()
  /** @type {Map<string, string>} */
  const unicos = new Map()
  for (const r of opcoes.ramos) if (!unicos.has(chaveDoRamo(r))) unicos.set(chaveDoRamo(r), r.trim())

  const raiz = opcoes.raiz ?? '.'
  const pasta = opcoes.saida ?? join(raiz, 'saida', pastaPadrao(cidade, uf))
  return {
    cidade,
    uf,
    ramos: [...unicos.values()],
    filtro,
    area: opcoes.area !== false,
    lerSite: opcoes.lerSite !== false,
    lerForaDaArea: opcoes.lerForaDaArea === true,
    permitirRedeLocal: opcoes.permitirRedeLocal === true,
    instagram: opcoes.instagram !== false,
    posts: opcoes.posts ?? POSTS_PADRAO,
    arrobas,
    controleInstagram: fontes.controleInstagram,
    pasta,
    pastaDoCache: opcoes.cache ?? (opcoes.saida === undefined ? join(raiz, 'saida', '.cache') : join(pasta, '.cache')),
    csv: opcoes.csv === true,
    doZero: opcoes.doZero === true,
    caixa: opcoes.caixa ?? null,
    centro: opcoes.centro ?? null,
    ritmo: fontes.ritmo,
    intervaloPadraoMs: fontes.intervaloPadraoMs,
    enderecos: fontes.enderecos,
    fetch: opcoes.fetch,
    relogio: opcoes.relogio,
    sorteio: opcoes.sorteio,
    agora: opcoes.agora,
    sinal: opcoes.sinal
  }
}
