// O perfil do Instagram ligado a um negócio: a prova de que o perfil é dele (o telefone da bio, o
// nome parecido, o domínio do link) e as médias de curtidas e comentários dos posts lidos. Nada
// aqui pede nada à rede: recebe o que a fonte leu e diz o que se pode afirmar. O que não se leu
// fica null ou "não lido", nunca zero, e a curtida oculta nunca entra na média.
import { normalizarTelefone } from '../compartilhado/telefone.mjs'
import { semelhanca } from '../compartilhado/texto.mjs'
import { hostDe, tipoDeSite } from '../compartilhado/url.mjs'

/**
 * @typedef {import('../compartilhado/tipos.mjs').Perfil} Perfil
 * @typedef {import('../compartilhado/tipos.mjs').PerfilLido} PerfilLido
 * @typedef {import('../compartilhado/tipos.mjs').PostRecente} PostRecente
 * @typedef {import('../compartilhado/tipos.mjs').MediaDosPosts} MediaDosPosts
 * @typedef {import('../compartilhado/tipos.mjs').Par} Par
 */

/**
 * O que se sabe do negócio para provar o perfil.
 * @typedef {object} NegocioParaProvar
 * @property {string} nome
 * @property {import('../compartilhado/tipos.mjs').Negocio['telefone']} telefone
 * @property {import('../compartilhado/tipos.mjs').Negocio['site']} site
 * @property {{ telefones: string[], whatsapp: string[], urlFinal: string | null } | null} [siteLido]
 */

// Abaixo disto dois nomes são só duas palavras que dividem um pedaço ("Exemplo", "Padaria").
const LIMIAR_DO_NOME = 0.6
const TELEFONE_NO_TEXTO = /\+?\d[\d\s().-]{7,}\d/g

/**
 * Os números de telefone que um texto livre ou um link de conversa mostram, em E.164.
 * @param {string | null} bio
 * @param {string[]} links
 * @returns {Set<string>}
 */
function telefonesDoPerfil (bio, links) {
  /** @type {string[]} */
  const crus = [...(bio ?? '').matchAll(TELEFONE_NO_TEXTO)].map((m) => m[0])
  for (const link of links) {
    if (tipoDeSite(link) !== 'whatsapp') continue
    try {
      const url = new URL(link)
      crus.push(url.searchParams.get('phone') ?? '', url.pathname.split('/').filter(Boolean)[0] ?? '')
    } catch {
      // o link que o parser recusa não leva número: segue sem ele
      continue
    }
  }
  const achados = new Set()
  for (const cru of crus) {
    const { e164 } = normalizarTelefone(cru)
    if (e164 !== null) achados.add(e164)
  }
  return achados
}

/**
 * Os domínios que são do próprio negócio: o do site guardado e o do site depois de redirecionar.
 * @param {NegocioParaProvar} negocio
 * @returns {string[]}
 */
function dominiosDoNegocio (negocio) {
  const enderecos = [negocio.site?.tipo === 'proprio' ? negocio.site.url : null, negocio.siteLido?.urlFinal ?? null]
  return enderecos.flatMap((e) => (e !== null && tipoDeSite(e) === 'proprio' ? [hostDe(e) ?? ''] : [])).filter((h) => h !== '')
}

/** @param {string} a @param {string} b */
const mesmoDominio = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)

/**
 * O que prova que o perfil é do negócio: o telefone da bio (ou do link de conversa) é um dos
 * dele, o nome do perfil ou o @ se parece com o nome dele, o link da bio leva ao site dele.
 * Perfil que não foi lido não tem o que provar.
 * @param {PerfilLido} lido
 * @param {NegocioParaProvar} negocio
 * @returns {Array<'telefone' | 'nome' | 'dominio'> | 'sem-prova' | 'nao-lido'}
 */
export function provarPerfil (lido, negocio) {
  if (lido.estado !== 'lido') return 'nao-lido'
  /** @type {Array<'telefone' | 'nome' | 'dominio'>} */
  const provas = []

  const dele = new Set([negocio.telefone?.e164 ?? null, ...(negocio.siteLido?.telefones ?? []), ...(negocio.siteLido?.whatsapp ?? [])])
  if ([...telefonesDoPerfil(lido.bio, lido.linksDaBio)].some((t) => dele.has(t))) provas.push('telefone')

  if (Math.max(semelhanca(lido.nome ?? '', negocio.nome), semelhanca(lido.arroba, negocio.nome)) >= LIMIAR_DO_NOME) provas.push('nome')

  const dominios = dominiosDoNegocio(negocio)
  const dosLinks = lido.linksDaBio.filter((l) => tipoDeSite(l) === 'proprio').map((l) => hostDe(l) ?? '')
  if (dosLinks.some((h) => h !== '' && dominios.some((d) => mesmoDominio(h, d)))) provas.push('dominio')

  return provas.length === 0 ? 'sem-prova' : provas
}

/**
 * A média de uma lista, a uma casa, ou null quando não há número.
 * @param {number[]} numeros
 */
function media (numeros) {
  if (numeros.length === 0) return null
  return Math.round((numeros.reduce((soma, n) => soma + n, 0) / numeros.length) * 10) / 10
}

/**
 * @param {PostRecente[]} posts
 * @returns {Par}
 */
function par (posts) {
  return {
    curtidas: media(posts.flatMap((p) => (typeof p.curtidas === 'number' ? [p.curtidas] : []))),
    comentarios: media(posts.flatMap((p) => (typeof p.comentarios === 'number' ? [p.comentarios] : [])))
  }
}

/**
 * As médias dos posts lidos: com todos, sem o primeiro (que costuma ser o fixado) e sem os que se
 * sabe fixados. Curtida oculta ou não lida fica fora da média de curtidas, e quantas ficaram de
 * fora por serem ocultas se diz. null sem nenhum post.
 * @param {PostRecente[]} recentes
 * @returns {MediaDosPosts | null}
 */
export function mediaDosPosts (recentes) {
  if (recentes.length === 0) return null
  return {
    comTodos: par(recentes),
    semPrimeiro: par(recentes.slice(1)),
    semFixado: par(recentes.filter((p) => p.fixado !== 'sim')),
    fixadoVerificado: recentes.every((p) => p.fixado !== 'nao-verificado'),
    curtidasOcultas: recentes.filter((p) => p.curtidas === 'oculto').length
  }
}

/**
 * O estado do perfil para o motivo: bloqueio e formato que mudou têm estado próprio, porque o
 * resto da busca decide por eles; qualquer outro motivo é "não verificado".
 * @param {string} motivo
 * @returns {'bloqueio' | 'formato-mudou' | 'nao-verificado'}
 */
function estadoDoMotivo (motivo) {
  return motivo === 'bloqueio' || motivo === 'formato-mudou' ? motivo : 'nao-verificado'
}

/**
 * Um perfil que não foi lido: o motivo diz por quê. Sem número, sem post, sem prova.
 * @param {string} arroba
 * @param {'mapa' | 'site' | 'quem-chama'} origem
 * @param {string} motivo
 * @returns {Perfil}
 */
export function perfilNaoLido (arroba, origem, motivo) {
  return {
    arroba, origem, estado: estadoDoMotivo(motivo), motivo, nome: null, privado: false, verificado: false,
    seguidores: null, seguindo: null, posts: null, bio: null, linksDaBio: [], ultimoPost: null, recentes: [],
    media: null, prova: 'nao-lido'
  }
}

/**
 * O perfil do negócio, a partir do que a fonte leu do @ apontado.
 * @param {{ lido: PerfilLido, origem: 'mapa' | 'site' | 'quem-chama', negocio: NegocioParaProvar }} entrada
 * @returns {Perfil}
 */
export function montarPerfil ({ lido, origem, negocio }) {
  if (lido.estado === 'nao-existe') return { ...perfilNaoLido(lido.arroba, origem, ''), estado: 'nao-existe', motivo: null }
  if (lido.estado !== 'lido') return perfilNaoLido(lido.arroba, origem, lido.motivo ?? 'nao-verificado')
  return {
    arroba: lido.arroba,
    origem,
    estado: 'lido',
    motivo: lido.motivo,
    nome: lido.nome,
    privado: lido.privado,
    verificado: lido.verificado,
    seguidores: lido.seguidores,
    seguindo: lido.seguindo,
    posts: lido.posts,
    bio: lido.bio,
    linksDaBio: lido.linksDaBio,
    ultimoPost: lido.ultimoPost,
    recentes: lido.recentes,
    media: mediaDosPosts(lido.recentes),
    prova: provarPerfil(lido, negocio)
  }
}
