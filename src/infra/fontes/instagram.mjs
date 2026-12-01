// O Instagram como fonte: lê o perfil de um @ da página pública, sem login. A página traz o
// perfil e os códigos dos posts recentes em blocos de JSON; a data de cada post sai do código
// dele (sem pedido) e as curtidas e os comentários vêm de uma consulta por post, com a sessão
// que a página inicial dá. Cada coisa que não se leu tem o motivo dito: bloqueio, formato que
// mudou, rede. Nunca se vira "não existe" nem zero por falta de resposta, e "não existe" só
// vale depois de um perfil que sabidamente existe responder certo no mesmo instante.
import { normalizarArroba } from '../../compartilhado/arroba.mjs'
import { CODIGOS, ErroGarimpo } from '../../compartilhado/erros.mjs'
import { dataDoCodigo, instanteDoCodigo } from './codigo-do-post.mjs'
import { analisarPagina, codigosDaPagina, linksDaBio, numeroOuNulo, textoOuNulo } from './instagram-pagina.mjs'
import { NAVEGADOR } from '../http/navegador.mjs'

/**
 * @typedef {import('../../compartilhado/tipos.mjs').PerfilLido} PerfilLido
 * @typedef {import('../../compartilhado/tipos.mjs').PostRecente} PostRecente
 */

export const ENDERECO_DO_INSTAGRAM = 'https://www.instagram.com'
/** Quantos posts recentes ganham a consulta de curtidas e comentários, se ninguém disser outro número. */
export const POSTS_PADRAO = 3
/** A página mostra doze códigos, então não há o que consultar além deles. */
export const POSTS_TETO = 12

const PRAZO_MS = 15000
const TENTATIVAS = 2
const IDENTIFICADOR_DO_APP = '936619743392459'
const DOCUMENTO_DA_CONSULTA = '27128499623469141'
const CAMPO_DA_CONSULTA = 'xdt_api__v1__media__shortcode__web_info'
const ABRE_O_TOKEN = '"LSD",[],{"token":"'
const MARCADORES_DA_PAGINA = { positivo: /xig_user_by_username|PolarisErrorRoot/ }
// A consulta responde os dados do post ou uma lista de erros sem dados (o limite de pedidos, lido
// em 24/11/2026): as duas são respostas que se entendem, e só o resto é formato que mudou.
const MARCADORES_DA_CONSULTA = { positivo: new RegExp(`${CAMPO_DA_CONSULTA}|"errors"\\s*:`) }
/** O código do limite de pedidos da consulta, lido na resposta real de 24/11/2026. */
const CODIGO_DO_LIMITE = 1675004
// O perfil restrito a quem não está logado vem como a página dele com a consulta respondendo
// nulo (medido em 25/11/2026: marcas com restrição de idade, entre perfis comuns que leem
// normal). Um só é daquele perfil; cinco seguidos, sem nenhum perfil lido entre eles, já não
// parecem restrição de perfil e passam a valer como bloqueio disfarçado.
const RESTRITOS_SEGUIDOS_PARA_BLOQUEIO = 5
/** Os motivos que param a consulta de post na execução inteira: repetir só gasta pedido. */
const PARAM_A_CONSULTA = new Set(['limite', 'bloqueio', 'formato-mudou'])
const CABECALHOS_DE_NAVEGACAO = {
  accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'accept-language': 'pt-BR,pt;q=0.9,en;q=0.5',
  'user-agent': NAVEGADOR,
  'upgrade-insecure-requests': '1',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1'
}

/**
 * O erro que diz que a consulta não existe mais (a forma lida em 25/11/2026).
 * @param {any} erro
 */
const consultaSumiu = (erro) => /document with ID [^ ]+ was not found/i.test(String(erro?.message ?? ''))

/**
 * O erro que diz limite de pedidos: o código dele ou a mensagem.
 * @param {any} erro
 */
const ehLimite = (erro) => erro?.code === CODIGO_DO_LIMITE || /rate limit/i.test(String(erro?.message ?? ''))

/**
 * @param {object} opcoes
 * @param {Pick<ReturnType<typeof import('../http/cliente.mjs').criarCliente>, 'pedir'>} opcoes.cliente
 * @param {{ agora: () => number }} opcoes.relogio
 * @param {number} [opcoes.posts] quantos recentes ganham a consulta (de 0 a 12)
 * @param {string | null} [opcoes.controle] um @ que sabidamente existe; sem ele nunca se diz "não existe"
 * @param {string} [opcoes.endereco]
 * @param {import('../../compartilhado/privacidade/log.mjs').Log} [opcoes.log]
 */
export function criarFonteDoInstagram ({ cliente, relogio, posts = POSTS_PADRAO, controle = null, endereco = ENDERECO_DO_INSTAGRAM, log }) {
  const quantos = Math.min(POSTS_TETO, Math.max(0, Math.trunc(posts)))
  const controleNormalizado = controle === null ? null : normalizarArroba(controle)
  /** @type {Promise<{ sessao: Sessao } | { motivo: string }> | null} */
  let sessaoAberta = null
  /** Por que a consulta de post parou nesta execução, ou null enquanto ela anda. @type {string | null} */
  let consultaParou = null
  /** Quantas páginas restritas vieram seguidas, sem perfil lido nem página de erro entre elas. */
  let restritosSeguidos = 0

  /**
   * @typedef {object} Sessao
   * @property {string} cookie
   * @property {string} csrf
   * @property {string} lsd
   */

  /**
   * Um pedido; o bloqueio do host vira o motivo, e o resto do que dá errado vira o motivo da
   * resposta. Só o cancelamento de quem chamou sobe como erro.
   * @param {string} url
   * @param {Parameters<typeof cliente.pedir>[1]} opcoesDoPedido
   * @returns {Promise<{ r: Awaited<ReturnType<typeof cliente.pedir>> } | { motivo: string }>}
   */
  async function pedir (url, opcoesDoPedido) {
    /** @type {Awaited<ReturnType<typeof cliente.pedir>>} */
    let r
    try {
      r = await cliente.pedir(url, { prazoMs: PRAZO_MS, tentativas: TENTATIVAS, ...opcoesDoPedido })
    } catch (erro) {
      if (erro instanceof ErroGarimpo && erro.codigo === CODIGOS.BLOQUEIO) return { motivo: 'bloqueio' }
      throw erro
    }
    if (r.status === 0) return { motivo: r.motivo ?? 'rede' }
    if (new URL(r.url).pathname.startsWith('/accounts/login')) return { motivo: 'bloqueio' }
    if (r.status === 401) return { motivo: 'bloqueio' }
    if (r.status >= 400) return { motivo: `http-${r.status}` }
    if (r.classe === 'formato') return { motivo: 'formato-mudou' }
    if (r.classe !== 'ok') return { motivo: r.motivo ?? 'rede' }
    return { r }
  }

  /**
   * A página inicial dá o que a consulta de post exige: os cookies e o token.
   * @param {AbortSignal | undefined} sinal
   * @returns {Promise<{ sessao: Sessao } | { motivo: string }>}
   */
  async function abrirSessao (sinal) {
    const resposta = await pedir(`${endereco}/`, { cabecalhos: CABECALHOS_DE_NAVEGACAO, marcadores: { positivo: ABRE_O_TOKEN }, sinal })
    if ('motivo' in resposta) return resposta
    /** @type {Record<string, string>} */
    const cookies = {}
    for (const linha of resposta.r.cabecalhos.getSetCookie()) {
      const [par] = linha.split(';')
      const igual = par.indexOf('=')
      if (igual > 0) cookies[par.slice(0, igual).trim()] = par.slice(igual + 1).trim()
    }
    const de = resposta.r.texto.indexOf(ABRE_O_TOKEN) + ABRE_O_TOKEN.length
    const lsd = resposta.r.texto.slice(de, resposta.r.texto.indexOf('"', de))
    if (!cookies.csrftoken || lsd === '') return { motivo: 'formato-mudou' }
    const cookie = ['csrftoken', 'mid'].filter((n) => cookies[n]).map((n) => `${n}=${cookies[n]}`).join('; ')
    return { sessao: { cookie, csrf: cookies.csrftoken, lsd } }
  }

  /**
   * A sessão da execução: uma só, dividida entre quem pede junto. `renovar` abre outra no lugar
   * da que a consulta recusou, a menos que alguém já a tenha trocado.
   * @param {AbortSignal | undefined} sinal
   * @param {Promise<unknown> | null} [recusada]
   */
  async function sessaoDaExecucao (sinal, recusada = null) {
    if (sessaoAberta === null || (recusada !== null && sessaoAberta === recusada)) {
      const nova = abrirSessao(sinal)
      sessaoAberta = nova
      nova.then((r) => { if ('motivo' in r && sessaoAberta === nova) sessaoAberta = null }, () => { if (sessaoAberta === nova) sessaoAberta = null })
    }
    const minha = sessaoAberta
    return { ...(await minha), promessa: minha }
  }

  /**
   * A página de um @ lida e analisada. Só a página que se lê como o perfil pedido fica no cache:
   * a de erro, a casca e a de outro perfil vão à rede a cada leitura.
   * @param {string} arroba
   * @param {AbortSignal | undefined} sinal
   * @param {boolean} [comCache] o controle vai sempre à rede
   */
  async function lerPagina (arroba, sinal, comCache = true) {
    /** @param {{ texto: string }} r */
    const ehOPerfil = (r) => {
      const nome = analisarPagina(r.texto).usuario?.username
      return typeof nome === 'string' && nome.toLowerCase() === arroba
    }
    const resposta = await pedir(`${endereco}/${arroba}/`, {
      cabecalhos: CABECALHOS_DE_NAVEGACAO,
      ...(comCache ? { tipoDeCache: 'instagram', validar: ehOPerfil } : {}),
      marcadores: MARCADORES_DA_PAGINA,
      sinal
    })
    if ('motivo' in resposta) return resposta
    return analisarPagina(resposta.r.texto)
  }

  /**
   * Curtidas, comentários e fixado de um post, pela consulta.
   * @param {string} codigo
   * @param {string} arroba
   * @param {Sessao} sessao
   * @param {AbortSignal | undefined} sinal
   * @returns {Promise<{ post: Pick<PostRecente, 'curtidas' | 'comentarios' | 'fixado'> } | { motivo: string }>}
   */
  async function consultar (codigo, arroba, sessao, sinal) {
    const corpo = new URLSearchParams({
      variables: JSON.stringify({ shortcode: codigo, __relay_internal__pv__PolarisAIGMMediaWebLabelEnabledrelayprovider: false }),
      doc_id: DOCUMENTO_DA_CONSULTA,
      server_timestamps: 'true',
      lsd: sessao.lsd
    }).toString()
    const resposta = await pedir(`${endereco}/api/graphql`, {
      metodo: 'POST',
      corpo,
      tentativas: 1,
      marcadores: MARCADORES_DA_CONSULTA,
      sinal,
      cabecalhos: {
        accept: '*/*',
        'accept-language': CABECALHOS_DE_NAVEGACAO['accept-language'],
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': NAVEGADOR,
        'x-ig-app-id': IDENTIFICADOR_DO_APP,
        'x-fb-lsd': sessao.lsd,
        'x-csrftoken': sessao.csrf,
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
        referer: `${endereco}/${arroba}/`,
        cookie: sessao.cookie
      }
    })
    if ('motivo' in resposta) return resposta
    /** @type {any} */
    let json
    try {
      json = JSON.parse(resposta.r.texto)
    } catch {
      return { motivo: 'formato-mudou' }
    }
    if ((json?.data === undefined || json?.data === null) && Array.isArray(json?.errors) && json.errors.length > 0) {
      // a consulta que não existe mais pede troca do identificador: esperar não resolve
      if (json.errors.some(consultaSumiu)) return { motivo: 'formato-mudou' }
      return { motivo: json.errors.some(ehLimite) ? 'limite' : 'bloqueio' }
    }
    const consulta = json?.data?.[CAMPO_DA_CONSULTA]
    if (consulta === null || typeof consulta !== 'object') return { motivo: 'formato-mudou' }
    const item = Array.isArray(consulta.items) ? consulta.items[0] : undefined
    if (item === undefined || item === null) {
      return { post: { curtidas: null, comentarios: null, fixado: 'nao-verificado' } }
    }
    const curtidas = item.like_and_view_counts_disabled === true ? 'oculto' : numeroOuNulo(item.like_count)
    // a consulta não traz sinal de fixado (nenhum dos 51 posts medidos em 08/11/2026, nem os fora de ordem)
    return { post: { curtidas, comentarios: numeroOuNulo(item.comment_count), fixado: 'nao-verificado' } }
  }

  /**
   * @param {string} arroba
   * @param {'nao-existe' | 'nao-verificado'} estado
   * @param {string | null} motivo
   * @returns {PerfilLido}
   */
  function semLeitura (arroba, estado, motivo) {
    return {
      arroba, estado, motivo, nome: null, seguidores: null, seguindo: null, posts: null, bio: null, linksDaBio: [],
      privado: false, verificado: false, ultimoPost: null, recentes: [], lidoEm: new Date(relogio.agora()).toISOString()
    }
  }

  /**
   * "Não existe" só vale quando o controle, pedido agora, responde como perfil que existe.
   * @param {string} arroba
   * @param {AbortSignal | undefined} sinal
   * @returns {Promise<PerfilLido>}
   */
  async function confirmarInexistente (arroba, sinal) {
    if (controleNormalizado === null || controleNormalizado === arroba) return semLeitura(arroba, 'nao-verificado', 'sem-controle')
    const pagina = await lerPagina(controleNormalizado, sinal, false)
    if ('motivo' in pagina) return semLeitura(arroba, 'nao-verificado', pagina.motivo === 'bloqueio' ? 'bloqueio' : 'sem-controle')
    const responde = pagina.usuario !== null && String(pagina.usuario.username ?? '').toLowerCase() === controleNormalizado
    return responde ? semLeitura(arroba, 'nao-existe', null) : semLeitura(arroba, 'nao-verificado', 'sem-controle')
  }

  /**
   * Preenche os recentes com o que a consulta de cada post traz. Limite, bloqueio e formato que
   * mudou param a consulta da execução inteira (o perfil já lido fica, e os seguintes se leem
   * pela página, sem consulta, com o mesmo motivo); rede e http deixam o post sem número e
   * seguem. A sessão recusada se renova uma vez por perfil.
   * @param {PerfilLido} perfil
   * @param {AbortSignal | undefined} sinal
   * @returns {Promise<string | null>} o primeiro motivo de falha, ou null
   */
  async function consultarRecentes (perfil, sinal) {
    if (perfil.recentes.length === 0) return null
    if (consultaParou !== null) return consultaParou
    const motivo = await consultarCada(perfil, sinal)
    if (motivo !== null && PARAM_A_CONSULTA.has(motivo)) consultaParou ??= motivo
    return motivo
  }

  /**
   * @param {PerfilLido} perfil
   * @param {AbortSignal | undefined} sinal
   * @returns {Promise<string | null>}
   */
  async function consultarCada (perfil, sinal) {
    /** @type {string | null} */
    let motivo = null
    let renovou = false
    for (const recente of perfil.recentes) {
      let sessao = await sessaoDaExecucao(sinal)
      if ('motivo' in sessao) return motivo ?? sessao.motivo
      let resultado = await consultar(recente.codigo, perfil.arroba, sessao.sessao, sinal)
      if ('motivo' in resultado && resultado.motivo === 'formato-mudou' && !renovou) {
        renovou = true
        sessao = await sessaoDaExecucao(sinal, sessao.promessa)
        if ('motivo' in sessao) return motivo ?? sessao.motivo
        resultado = await consultar(recente.codigo, perfil.arroba, sessao.sessao, sinal)
      }
      if ('post' in resultado) {
        Object.assign(recente, resultado.post)
        continue
      }
      motivo ??= resultado.motivo
      if (PARAM_A_CONSULTA.has(resultado.motivo)) return motivo
    }
    return motivo
  }

  /**
   * Lê o perfil de um @. Devolve sempre um perfil: lido, não existe (com o controle) ou não
   * verificado com o motivo. Só o erro de entrada (@ torto) e o cancelamento sobem como erro.
   * @param {string} entrada
   * @param {{ sinal?: AbortSignal }} [opcoes]
   * @returns {Promise<PerfilLido>}
   */
  async function lerPerfil (entrada, { sinal } = {}) {
    const arroba = normalizarArroba(entrada)
    if (arroba === null) throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o @ não é um usuário possível')

    const pagina = await lerPagina(arroba, sinal)
    if ('motivo' in pagina) return semLeitura(arroba, 'nao-verificado', pagina.motivo)
    const { usuario, erro, usuarioNulo } = pagina
    if (usuario === null && !erro && usuarioNulo) {
      restritosSeguidos += 1
      return semLeitura(arroba, 'nao-verificado', restritosSeguidos >= RESTRITOS_SEGUIDOS_PARA_BLOQUEIO ? 'bloqueio' : 'restrito')
    }
    if (usuario !== null || erro) restritosSeguidos = 0
    if (usuario === null) {
      return erro ? confirmarInexistente(arroba, sinal) : semLeitura(arroba, 'nao-verificado', 'formato-mudou')
    }
    if (typeof usuario.username !== 'string') return semLeitura(arroba, 'nao-verificado', 'formato-mudou')
    if (usuario.username.toLowerCase() !== arroba) return semLeitura(arroba, 'nao-verificado', 'outro-perfil')

    const privado = usuario.is_private === true
    const codigos = privado ? [] : codigosDaPagina(usuario)
    const instantes = codigos.map((c) => /** @type {number} */ (instanteDoCodigo(c)))
    /** @type {PerfilLido} */
    const perfil = {
      ...semLeitura(arroba, 'nao-verificado', null),
      estado: 'lido',
      nome: textoOuNulo(usuario.full_name),
      seguidores: numeroOuNulo(usuario.follower_count),
      seguindo: numeroOuNulo(usuario.following_count),
      posts: numeroOuNulo(usuario.all_media_count) ?? pagina.posts,
      bio: textoOuNulo(usuario.biography),
      linksDaBio: linksDaBio(usuario.bio_links),
      privado,
      verificado: usuario.is_verified === true,
      ultimoPost: instantes.length === 0 ? null : new Date(Math.max(...instantes)).toISOString(),
      recentes: codigos.slice(0, quantos).map((codigo) => ({
        codigo, data: /** @type {string} */ (dataDoCodigo(codigo)), curtidas: null, comentarios: null, fixado: 'nao-verificado'
      }))
    }
    perfil.motivo = await consultarRecentes(perfil, sinal)
    log?.info('perfil.lido', { etapa: 'instagram', contagem: perfil.recentes.length })
    return perfil
  }

  return {
    lerPerfil,
    /**
     * Por que a consulta de post parou nesta execução (os perfis seguem lidos pela página), ou
     * null enquanto ela anda. É a única fonte desse motivo: quem lê os perfis pergunta aqui.
     * @returns {string | null}
     */
    consultaParou: () => consultaParou
  }
}
