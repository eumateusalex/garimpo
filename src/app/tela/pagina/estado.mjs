// O estado da página, sem DOM: os eventos da busca (os do motor e os três da tela) viram a
// lista de negócios, o andamento, os avisos e o relatório. Roda no navegador e no Node, onde
// é testado. Aqui também mora o jeito de dizer número, data e veredito na tela.

import { contagensDoInstagram, contagensDoMapa, contagensDoSite } from '../../../dominio/contagens.mjs'
import { whatsappDe } from '../../../dominio/whatsapp.mjs'

/**
 * @typedef {object} Estado
 * @property {string | null} nome a pasta da busca
 * @property {Record<string, any> | null} opcoes
 * @property {boolean} rodando
 * @property {boolean} retomada
 * @property {Map<string, any>} negocios por id
 * @property {string[]} ordem os ids, na ordem em que chegaram
 * @property {{ feitas: number, total: number }} progresso
 * @property {string[]} avisos
 * @property {Set<string>} codigos os códigos dos avisos da busca ao vivo, para a trilha que parou dizer isso nela
 * @property {Record<string, any> | null} relatorio
 * @property {Set<string> | null} noFiltro null: a busca não teve filtro
 * @property {string | null} erro
 * @property {Record<string, any> | null} resumo o da lista de anteriores, quando a busca foi aberta de lá
 * @property {number | null} desde quando a busca ao vivo começou, em milissegundos
 * @property {Ultimo | null} ultimo o último acontecimento da busca ao vivo, para dizer o que ela faz agora
 * @property {Map<string, Anotacao>} anotacoes a situação e a nota de cada negócio, por id
 */

/** @typedef {{ situacao: string | null, nota: string, em: string }} Anotacao */

/** @typedef {{ tipo: 'negocio' | 'site' | 'perfil' | 'progresso', id?: string }} Ultimo */

/** @returns {Estado} */
export function estadoInicial () {
  return {
    nome: null,
    opcoes: null,
    rodando: false,
    retomada: false,
    negocios: new Map(),
    ordem: [],
    progresso: { feitas: 0, total: 0 },
    avisos: [],
    codigos: new Set(),
    relatorio: null,
    noFiltro: null,
    erro: null,
    resumo: null,
    desde: null,
    ultimo: null,
    anotacoes: new Map()
  }
}

/**
 * Junta o negócio ao que o estado já tem dele.
 * @param {Estado} estado
 * @param {any} negocio
 */
function juntar (estado, negocio) {
  const antigo = estado.negocios.get(negocio.id)
  if (antigo === undefined) estado.ordem.push(negocio.id)
  estado.negocios.set(negocio.id, { ...antigo, ...negocio })
  return { tipo: 'negocio', id: negocio.id, novo: antigo === undefined }
}

/**
 * Aplica um evento e diz o que mudou, para a página redesenhar só aquilo; null se nada mudou.
 * @param {Estado} estado
 * @param {any} evento
 * @param {number} [agora] o relógio, em milissegundos
 * @returns {{ tipo: string, id?: string, novo?: boolean } | null}
 */
export function aplicar (estado, evento, agora = Date.now()) {
  switch (evento?.tipo) {
    case 'inicio':
      Object.assign(estado, estadoInicial(), { nome: evento.nome, opcoes: evento.opcoes, rodando: true, retomada: evento.retomada === true, desde: agora })
      return { tipo: 'inicio' }
    case 'negocio':
      estado.ultimo = { tipo: 'negocio', id: evento.negocio.id }
      return juntar(estado, evento.negocio)
    case 'site':
    case 'perfil': {
      if (!estado.negocios.has(evento.id)) return null
      estado.ultimo = { tipo: evento.tipo, id: evento.id }
      return juntar(estado, { id: evento.id, [evento.tipo === 'site' ? 'siteLido' : 'perfil']: evento.resultado })
    }
    case 'progresso':
      estado.progresso = { feitas: evento.feitas, total: evento.total }
      estado.ultimo = { tipo: 'progresso' }
      return { tipo: 'progresso' }
    case 'aviso':
      estado.avisos.push(evento.mensagem)
      if (typeof evento.codigo === 'string') estado.codigos.add(evento.codigo)
      return { tipo: 'aviso' }
    case 'fim':
      for (const negocio of evento.negocios ?? []) juntar(estado, negocio)
      estado.relatorio = evento.relatorio
      estado.noFiltro = Array.isArray(evento.noFiltro) ? new Set(evento.noFiltro) : null
      return { tipo: 'fim' }
    case 'erro':
      estado.erro = evento.mensagem
      return { tipo: 'erro' }
    case 'encerrada':
      estado.rodando = false
      return { tipo: 'encerrada' }
    default:
      return null
  }
}

/**
 * A busca anterior, aberta pela API, como estado parado.
 * @param {{ resumo: any, relatorio: any, opcoes: any, negocios: any[], noFiltro: string[] | null, anotacoes?: Record<string, Anotacao> }} aberta
 * @returns {Estado}
 */
export function deAnterior (aberta) {
  const estado = estadoInicial()
  estado.nome = aberta.resumo.nome
  estado.resumo = aberta.resumo
  estado.opcoes = aberta.opcoes
  for (const negocio of aberta.negocios) juntar(estado, negocio)
  estado.relatorio = aberta.relatorio
  estado.noFiltro = aberta.noFiltro === null ? null : new Set(aberta.noFiltro)
  estado.anotacoes = new Map(Object.entries(aberta.anotacoes ?? {}))
  return estado
}

/**
 * A busca não lê mais nada: parou, ou o fim já chegou (o encerramento vem logo depois dele).
 * O site e o perfil que não foram lidos até aqui não estão mais na fila.
 * @param {Estado} estado
 */
export const parada = (estado) => !estado.rodando || estado.relatorio !== null

/**
 * A busca aceita anotação: ela tem pasta e não está rodando. Enquanto roda, a lista ainda não
 * foi gravada, e a nota não teria onde morar.
 * @param {Estado} estado
 */
export const podeAnotar = (estado) => estado.nome !== null && !estado.rodando

/** As situações de um negócio, na ordem da conversa. @type {Record<string, string>} */
export const SITUACOES = {
  'a-contatar': 'A contatar',
  contatado: 'Contatado',
  conversando: 'Conversando',
  fechado: 'Fechado',
  descartado: 'Descartado'
}

/**
 * O link de conversa no WhatsApp, pela regra do domínio (a mesma da coluna do CSV). Só abre a
 * conversa, sem texto pronto.
 * @param {any} negocio
 * @returns {{ url: string, deOnde: 'site' | 'mapa' } | null}
 */
export function linkDoWhatsapp (negocio) {
  const achado = whatsappDe(negocio)
  return achado && { url: `https://wa.me/${achado.numero.slice(1)}`, deOnde: achado.deOnde }
}

/**
 * As contagens da busca pelas mesmas funções do relatório da linha de comando: a tela e o
 * terminal contam igual.
 * @param {Estado} estado
 */
export function contagens (estado) {
  const negocios = [...estado.negocios.values()]
  const mapa = contagensDoMapa(negocios)
  return {
    negocios: estado.ordem.length,
    comSite: mapa.comSite,
    comArroba: mapa.comArroba,
    sitesLidos: contagensDoSite(negocios).sitesLidos,
    perfisLidos: contagensDoInstagram(negocios).perfisLidos,
    noFiltro: estado.noFiltro === null ? null : estado.noFiltro.size
  }
}

const NUMERO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const DATA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** @param {number | null | undefined} n */
export const dizerNumero = (n) => (typeof n === 'number' && Number.isFinite(n) ? NUMERO.format(n) : '—')

/**
 * A cidade com a UF, ou null quando a busca não tem cidade.
 * @param {{ cidade?: string | null, uf?: string | null }} o
 */
export const dizerLugar = (o) => (o.cidade ? `${o.cidade}${o.uf ? `, ${o.uf}` : ''}` : null)

/** @param {string | null | undefined} iso */
export function dizerData (iso) {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN
  return Number.isNaN(ms) ? '—' : DATA.format(ms)
}

/** @param {{ e164: string | null, cru: string } | null | undefined} telefone */
export const dizerTelefone = (telefone) => telefone?.cru || '—'

/** @type {Record<string, string>} */
const VEREDITOS = { completo: 'Completa', parcial: 'Parcial', abortado: 'Cancelada', interrompida: 'Interrompida', ilegivel: 'Ilegível' }

/**
 * O veredito dito para gente; o abortado que não foi a pessoa que cancelou é "Parou".
 * @param {string | null | undefined} veredito
 * @param {string | null | undefined} [motivo]
 */
export const dizerVeredito = (veredito, motivo = null) =>
  veredito === 'abortado' && typeof motivo === 'string' && motivo !== 'cancelado' ? 'Parou' : VEREDITOS[veredito ?? ''] ?? '—'

/**
 * A cor do veredito: a cancelada pela pessoa é neutra; a que parou sozinha é erro.
 * @param {string | null | undefined} veredito
 * @param {string | null | undefined} [motivo]
 * @returns {Tom}
 */
export function tomDoVeredito (veredito, motivo = null) {
  if (veredito === 'completo') return 'certo'
  if (veredito === 'parcial' || veredito === 'interrompida') return 'aviso'
  if (veredito === 'abortado' && (motivo === 'cancelado' || motivo === null || motivo === undefined)) return 'neutro'
  return 'erro'
}

/**
 * O endereço que pode virar link na tela: só http e https. O resto (javascript:, data:) fica
 * texto, porque o dado vem de página de terceiro.
 * @param {unknown} url
 */
export function linkSeguro (url) {
  if (typeof url !== 'string') return null
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

/**
 * O link do mapa vira link só se é do Google Maps, em https: o arquivo da busca pode ter sido
 * editado, e o botão "Abrir no Google Maps" não leva a outro lugar.
 * @param {unknown} url
 * @returns {string | null}
 */
export function linkDoMapaSeguro (url) {
  const seguro = linkSeguro(url)
  if (seguro === null) return null
  const u = new URL(seguro)
  return u.protocol === 'https:' && ['www.google.com', 'google.com', 'maps.google.com'].includes(u.hostname) && u.pathname.startsWith('/maps') ? seguro : null
}

/**
 * O tom do selo: certo, aviso e erro são estado; neutro é o que ainda não se sabe; dado é
 * o número que não é estado (os seguidores) e sai sem cor.
 * @typedef {'certo' | 'aviso' | 'erro' | 'neutro' | 'dado'} Tom
 * @typedef {{ texto: string, tom: Tom } | null} Selo
 */

/** @type {Record<string, [string, Tom]>} */
const ESTADOS_DO_SITE = {
  'no-ar': ['No ar', 'certo'],
  'fora-do-ar': ['Fora do ar', 'erro'],
  redireciona: ['Redireciona', 'aviso'],
  lento: ['Lento', 'aviso'],
  certificado: ['Certificado inválido', 'erro'],
  recusou: ['Recusou a leitura', 'aviso']
}

/** @type {Record<string, string>} */
const TIPOS_DE_SITE = { instagram: 'Só Instagram', facebook: 'Só Facebook', links: 'Página de links', whatsapp: 'Só WhatsApp', outro: 'Outro' }

/**
 * O que a coluna do site diz: sem site, o tipo do que o mapa mostra, ou o estado da leitura.
 * Com a busca parada, o site que não foi lido não está mais na fila.
 * @param {any} negocio
 * @param {boolean} [parada]
 * @returns {Selo}
 */
export function seloDoSite (negocio, parada = false) {
  if (!negocio.site) return { texto: 'Sem site', tom: 'neutro' }
  if (negocio.site.tipo !== 'proprio') return { texto: TIPOS_DE_SITE[negocio.site.tipo] ?? 'Outro', tom: 'neutro' }
  const lido = negocio.siteLido
  if (!lido) return { texto: parada ? 'Não lido' : 'Na fila', tom: 'neutro' }
  const [texto, tom] = ESTADOS_DO_SITE[lido.estado] ?? ['Não lido', 'neutro']
  return { texto, tom }
}

/** @type {Record<string, [string, Tom]>} */
const ESTADOS_DO_PERFIL = {
  'nao-existe': ['Não existe', 'erro'],
  'nao-verificado': ['Não verificado', 'neutro'],
  bloqueio: ['Bloqueado', 'aviso'],
  'formato-mudou': ['Formato mudou', 'aviso']
}

/**
 * O @ do negócio e o que a leitura do perfil disse. Com a busca parada, o perfil que não foi
 * lido não está mais na fila.
 * @param {any} negocio
 * @param {boolean} [parada]
 * @returns {{ arroba: string | null, selo: Selo }}
 */
export function seloDoPerfil (negocio, parada = false) {
  const arroba = negocio.perfil?.arroba ?? negocio.arrobaApontada?.arroba ?? null
  if (arroba === null) return { arroba: null, selo: null }
  const perfil = negocio.perfil
  if (!perfil) return { arroba, selo: { texto: parada ? 'Não lido' : 'Na fila', tom: 'neutro' } }
  if (perfil.estado === 'lido') return { arroba, selo: { texto: `${dizerNumero(perfil.seguidores)} seguidores`, tom: 'dado' } }
  // O restrito é o perfil que o Instagram não mostra a quem não está logado: vale só para ele.
  if (perfil.motivo === 'restrito') return { arroba, selo: { texto: 'Restrito', tom: 'neutro' } }
  const [texto, tom] = ESTADOS_DO_PERFIL[perfil.estado] ?? ['Não lido', 'neutro']
  return { arroba, selo: { texto, tom } }
}

/** @type {Record<string, string>} */
const MOTIVOS = {
  cancelado: 'a busca foi cancelada',
  'mapa-bloqueado': 'o mapa bloqueou as consultas',
  'formato-mudou': 'a página do mapa mudou de formato',
  'mapa-sem-resposta': 'o mapa não respondeu',
  erro: 'um erro parou a busca',
  'instagram-bloqueado': 'o Instagram bloqueou os pedidos',
  'instagram-formato-mudou': 'a página do Instagram mudou de formato'
}
const CONSULTA_DE_POSTS = 'instagram-consulta-'

/**
 * O motivo do relatório dito para gente; o que a tela não conhece passa como veio.
 * @param {string | null | undefined} motivo
 */
export function dizerMotivo (motivo) {
  if (!motivo) return null
  if (MOTIVOS[motivo]) return MOTIVOS[motivo]
  if (motivo.startsWith(CONSULTA_DE_POSTS)) return `a consulta de posts do Instagram parou (${motivo.slice(CONSULTA_DE_POSTS.length)}): os perfis saíram sem curtidas nem comentários`
  return motivo
}

/** @param {string} texto a frase com a primeira letra maiúscula e o ponto final */
function frase (texto) {
  const t = texto.trim()
  if (t === '') return t
  return t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.')
}

/**
 * O pedido à tela que falhou, dito para gente. Sem status, o pedido nem chegou: o processo da
 * tela parou, e quem resolve é o terminal onde ele rodava.
 * @param {{ status: number | null, mensagem: string }} falha
 */
export function dizerFalhaDoPedido ({ status, mensagem }) {
  if (status === null) return 'A tela parou de responder. Veja se o terminal onde o garimpo tela roda continua aberto.'
  return mensagem.trim() === '' ? `A tela respondeu ${status}.` : frase(mensagem)
}

/**
 * O erro do motor que parou a busca, com o caminho do registro dela, onde mora o detalhe.
 * @param {Estado} estado
 */
export function dizerErroDaBusca (estado) {
  if (estado.erro === null) return null
  const texto = frase(estado.erro)
  return estado.nome === null ? texto : `${texto} O registro dela fica em saida/${estado.nome}/log.jsonl.`
}
