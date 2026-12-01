// O cliente HTTP único das três fontes: ritmo por host, novas tentativas com
// espera crescente, prazo, detecção de bloqueio, pausa do host e cache. Retentar
// sem teto é o caminho mais curto para o bloqueio, então cada limite aqui tem
// número: três tentativas, orçamento de 10% por host, pausa que dobra.
import { ErroGarimpo, CODIGOS } from '../../compartilhado/erros.mjs'
import { hostDe, normalizarUrl } from '../../compartilhado/url.mjs'
import { classificar } from './classificar.mjs'
import { erroDeCertificado, esperaPedida, percentil } from './apoio.mjs'
import { lerCorpo, TETO_PADRAO_DE_BYTES } from './corpo.mjs'
import { buscarConferindo, criarConferidorDeDestino, resolverNome } from './destino.mjs'
import { criarTransporte, CODIGO_DE_DESTINO_INTERNO } from './transporte.mjs'

/**
 * @typedef {object} Resposta
 * @property {number} status 0 quando não houve resposta (rede ou prazo)
 * @property {Headers} cabecalhos
 * @property {string} texto
 * @property {string} url o endereço depois dos redirecionamentos (o do pedido, se não houve)
 * @property {import('./classificar.mjs').Classe} classe
 * @property {number} tentativas
 * @property {boolean} deCache
 * @property {'http' | 'rede' | 'prazo' | 'orcamento' | 'certificado' | 'tamanho' | 'destino' | 'espera'} [motivo] por que "retentar" esgotou
 *   (tamanho: o corpo passou do teto; destino: o endereço ou um redirecionamento levava a rede interna; nenhum dos dois se repete;
 *   espera: o servidor pediu no Retry-After mais espera do que o teto, e o pedido desistiu em vez de dormir)
 */

/**
 * @typedef {object} OpcoesDoPedido
 * @property {string} [metodo]
 * @property {Record<string, string>} [cabecalhos]
 * @property {string} [corpo]
 * @property {number} [prazoMs] prazo de cada tentativa
 * @property {number} [tentativas] quantas tentativas no máximo (de 1 a 3; mais que o teto não vale)
 * @property {string} [tipoDeCache] sem ele o pedido não usa o cache
 * @property {import('./classificar.mjs').Marcadores} [marcadores]
 * @property {AbortSignal} [sinal]
 * @property {'site'} [fonte] a fonte do site: o destino se confere (rede interna recusada, a cada
 *   redirecionamento, com teto de saltos), e o domínio não vai para o relatório nem para o log
 * @property {number} [tetoDeBytes] o corpo maior que isso é recusado (padrão 8 MiB)
 * @property {(resposta: Resposta) => boolean | Promise<boolean>} [validar] chamado numa resposta ok,
 *   antes de ela entrar no cache: só o que ele aprova é gravado. A resposta volta a quem pediu de
 *   qualquer jeito; o validador que lança derruba o pedido e nada é gravado
 */

/**
 * O que o cache guarda de uma resposta ok.
 * @typedef {{ status: number, cabecalhos: Record<string, string>, texto: string, url?: string }} RespostaGuardada
 */

/**
 * @typedef {object} Cache
 * @property {(tipo: string, pedido: string) => Promise<RespostaGuardada | null>} obter
 * @property {(tipo: string, pedido: string, resposta: RespostaGuardada) => Promise<boolean | void>} gravar o cache que não grava não derruba o pedido
 */

const TENTATIVAS = 3
const PRAZO_PADRAO_MS = 15000
/** O teto da pausa do host bloqueado: o motor não dorme além dele (docs/adr/0010). */
export const PAUSA_TETO_MS = 900000
const FRACAO_DO_ORCAMENTO = 0.1
const PEDIDOS_ANTES_DO_ORCAMENTO = 10
// Repetir o pedido não conserta: o certificado, o tamanho do corpo e o destino não mudam entre uma tentativa e outra.
const SEM_NOVA_TENTATIVA = new Set(['certificado', 'tamanho', 'destino'])

/**
 * O prazo de um pedido, medido pelo relógio injetado: o sinal aborta quando o
 * prazo estoura, e `cancelar` desarma o temporizador quando o pedido acaba antes.
 * @param {import('./ritmo.mjs').Relogio} relogio
 * @param {number} ms
 */
function criarPrazo (relogio, ms) {
  const estouro = new AbortController()
  const desarme = new AbortController()
  const prazo = { estourou: false }
  relogio.dormir(ms, desarme.signal).then(
    () => {
      prazo.estourou = true
      estouro.abort(new Error('o prazo do pedido estourou'))
    },
    () => { /* o pedido terminou antes do prazo: o temporizador foi desarmado de propósito */ }
  )
  return { sinal: estouro.signal, prazo, cancelar: () => desarme.abort() }
}

// O teto de latências guardadas por host: uma busca longa num host só não cresce a memória sem
// fim, e o percentil sai das respostas mais recentes.
export const LATENCIAS_TETO = 2000

/**
 * Guarda a latência da resposta de número `vista` (contando do zero): até o teto, no fim da lista;
 * dali em diante, no lugar da mais antiga.
 * @param {number[]} latencias
 * @param {number} vista
 * @param {number} ms
 * @param {number} [teto]
 */
export function guardarLatencia (latencias, vista, ms, teto = LATENCIAS_TETO) {
  if (latencias.length < teto) latencias.push(ms)
  else latencias[vista % teto] = ms
}

/**
 * @param {object} opcoes
 * @param {typeof fetch} [opcoes.fetch]
 * @param {import('./ritmo.mjs').Relogio} opcoes.relogio
 * @param {() => number} opcoes.sorteio
 * @param {ReturnType<typeof import('./ritmo.mjs').criarRitmo>} opcoes.ritmos
 * @param {import('../../compartilhado/privacidade/log.mjs').Log} [opcoes.log]
 * @param {Cache} [opcoes.cache]
 * @param {number} [opcoes.esperaBaseMs] base da espera entre tentativas
 * @param {number} [opcoes.esperaTetoMs]
 * @param {number} [opcoes.pausaBaseMs] pausa do host no primeiro bloqueio
 * @param {number} [opcoes.pausaTetoMs]
 * @param {import('./destino.mjs').Resolvedor} [opcoes.resolver] como o nome do site vira endereço; o padrão
 *   é o DNS do sistema quando o fetch é o de verdade, e nenhum quando o fetch é injetado
 * @param {boolean} [opcoes.permitirRedeLocal] desligado por padrão: deixa o pedido do site alcançar a rede
 *   interna, só para os testes cujos servidores falsos escutam em 127.0.0.x
 * @param {import('./transporte.mjs').ConsultaDeDns} [opcoes.consultarDns] a resolução de nome da conexão do
 *   site (padrão: a do sistema); com o fetch de verdade, o site vai pelo transporte que confere nela
 */
export function criarCliente ({
  fetch: buscar = globalThis.fetch, relogio, sorteio, ritmos, log, cache,
  esperaBaseMs = 1000, esperaTetoMs = 30000, pausaBaseMs = 60000, pausaTetoMs = PAUSA_TETO_MS,
  resolver = buscar === globalThis.fetch ? resolverNome : undefined, permitirRedeLocal = false, consultarDns
}) {
  const conferirDestino = criarConferidorDeDestino({ resolver, permitirRedeLocal })
  const buscarSite = buscar === globalThis.fetch ? criarTransporte({ consultarDns, permitirRedeLocal }) : buscar
  /** Os hosts de site já lidos: no relatório viram um balde só, e no log não aparecem. */
  const hostsDeSite = new Set()
  /** @type {Map<string, { pedidos: number, novasTentativas: number, bloqueiosSeguidos: number, pausaAte: number | null }>} */
  const hosts = new Map()

  /** @type {Map<string, { porStatus: Record<string, number>, latencias: number[], respostas: number, bloqueios: number, pausas: number }>} */
  const medidas = new Map()

  /** @param {string} host */
  function medidaDe (host) {
    let medida = medidas.get(host)
    if (!medida) {
      medida = { porStatus: {}, latencias: [], respostas: 0, bloqueios: 0, pausas: 0 }
      medidas.set(host, medida)
    }
    return medida
  }

  /** @param {string} host */
  function estadoDe (host) {
    let estado = hosts.get(host)
    if (!estado) {
      estado = { pedidos: 0, novasTentativas: 0, bloqueiosSeguidos: 0, pausaAte: null }
      hosts.set(host, estado)
    }
    return estado
  }

  /** @param {ReturnType<typeof estadoDe>} estado */
  function podeRetentar (estado) {
    return estado.pedidos < PEDIDOS_ANTES_DO_ORCAMENTO ||
      (estado.novasTentativas + 1) / estado.pedidos <= FRACAO_DO_ORCAMENTO
  }

  /**
   * @param {string} host
   * @param {ReturnType<typeof estadoDe>} estado
   * @param {number} status
   * @param {number} pausaAte
   */
  function bloqueio (host, estado, status, pausaAte) {
    return new ErroGarimpo(CODIGOS.BLOQUEIO, 'o servidor bloqueou os pedidos', {
      host, status, bloqueiosSeguidos: estado.bloqueiosSeguidos, pausaAte: new Date(pausaAte).toISOString()
    })
  }

  /**
   * Resposta ok: o host está bem, e a resposta vai para o cache se o pedido pediu e o validador
   * (quando há) a aprova: só o que o leitor conseguiu ler fica para as próximas execuções.
   * @param {ReturnType<typeof estadoDe>} estado
   * @param {string | undefined} tipo
   * @param {string} chave
   * @param {Resposta} r
   * @param {OpcoesDoPedido['validar']} validar
   */
  async function aceitar (estado, tipo, chave, r, validar) {
    estado.bloqueiosSeguidos = 0
    estado.pausaAte = null
    if (!cache || !tipo) return
    if (validar && !(await validar(r))) return
    const cabecalhos = Object.fromEntries(r.cabecalhos)
    await cache.gravar(tipo, chave, { status: r.status, cabecalhos, texto: r.texto, url: r.url })
  }

  /**
   * Como o host aparece no log e no erro: o próprio, ou só "site" quando é de site (o domínio
   * de um negócio pequeno costuma ser o nome dele).
   * @param {string} host
   * @param {boolean} deSite
   * @returns {Record<string, string>}
   */
  const hostNoLog = (host, deSite) => (deSite ? { etapa: 'site' } : { host })

  /**
   * Bloqueio: o host fica pausado, com a pausa dobrando a cada bloqueio seguido
   * (ou o que o servidor pediu, se for mais), e o erro volta para quem chamou.
   * @param {string} host
   * @param {ReturnType<typeof estadoDe>} estado
   * @param {{ status: number, cabecalhos: Headers }} r
   * @param {boolean} deSite
   */
  function registrarBloqueio (host, estado, r, deSite) {
    estado.bloqueiosSeguidos += 1
    const medida = medidaDe(host)
    medida.bloqueios += 1
    // o bloqueio seguido estende a pausa que já havia; só o primeiro abre uma
    if (estado.bloqueiosSeguidos === 1) medida.pausas += 1
    const dobrada = Math.min(pausaTetoMs, pausaBaseMs * 2 ** (estado.bloqueiosSeguidos - 1))
    const pausa = Math.max(dobrada, esperaPedida(r.cabecalhos, relogio.agora()))
    estado.pausaAte = relogio.agora() + pausa
    const { pausaAte, bloqueiosSeguidos } = estado
    log?.aviso('http.bloqueio', { ...hostNoLog(host, deSite), status: r.status, pausaAte, contagem: bloqueiosSeguidos })
    return bloqueio(deSite ? 'sites' : host, estado, r.status, pausaAte)
  }

  /**
   * Quando não há resposta aproveitável: rede, prazo, certificado, corpo grande demais, destino recusado.
   * @param {string} url
   * @param {number} ms
   * @param {'rede' | 'prazo' | 'certificado' | 'tamanho' | 'destino'} motivo
   */
  const semResposta = (url, ms, motivo) => ({
    status: 0, cabecalhos: new Headers(), texto: '', url, classe: /** @type {const} */ ('retentar'), ms, motivo
  })

  /**
   * Uma tentativa, com a vez do ritmo e o prazo. Quem chamou cancelar é erro
   * dele, não do host: devolve a razão do cancelamento.
   */
  async function tentar (/** @type {string} */ alvo, /** @type {string} */ host, /** @type {OpcoesDoPedido} */ opcoes) {
    const { sinal, prazoMs = PRAZO_PADRAO_MS } = opcoes
    const liberar = await ritmos.esperar(host, sinal)
    const inicio = relogio.agora()
    const prazo = criarPrazo(relogio, prazoMs)
    const combinado = AbortSignal.any(sinal ? [prazo.sinal, sinal] : [prazo.sinal])
    /** @type {'ok' | 'falha' | 'neutro'} */
    let resultado = 'falha'
    try {
      const init = { method: opcoes.metodo ?? 'GET', headers: opcoes.cabecalhos, body: opcoes.corpo, signal: combinado }
      let r
      let urlFinal = alvo
      if (opcoes.fonte === 'site') {
        const visto = await buscarConferindo({ buscar: buscarSite, conferir: conferirDestino, alvo, init })
        if ('recusa' in visto) {
          resultado = 'neutro'
          return semResposta(alvo, relogio.agora() - inicio, visto.recusa === 'nao-resolve' ? 'rede' : 'destino')
        }
        r = visto.resposta
        urlFinal = visto.url
      } else {
        r = await buscar(alvo, init)
        urlFinal = r.url || alvo
      }
      const texto = await lerCorpo(r, opcoes.tetoDeBytes ?? TETO_PADRAO_DE_BYTES)
      if (texto === null) {
        resultado = 'ok'
        return semResposta(urlFinal, relogio.agora() - inicio, 'tamanho')
      }
      const classe = classificar({ status: r.status, cabecalhos: r.headers, texto }, opcoes.marcadores)
      resultado = classe === 'bloqueio' || classe === 'retentar' ? 'falha' : 'ok'
      return { status: r.status, cabecalhos: r.headers, texto, url: urlFinal, classe, ms: relogio.agora() - inicio, motivo: /** @type {'http' | 'rede' | 'prazo' | 'certificado' | 'tamanho' | 'destino'} */ ('http') }
    } catch (erro) {
      if (sinal?.aborted) {
        resultado = 'neutro'
        throw sinal.reason
      }
      if (/** @type {any} */ (erro)?.code === CODIGO_DE_DESTINO_INTERNO) {
        resultado = 'neutro'
        return semResposta(alvo, relogio.agora() - inicio, 'destino')
      }
      const motivo = prazo.prazo.estourou ? /** @type {const} */ ('prazo') : erroDeCertificado(erro) ? /** @type {const} */ ('certificado') : /** @type {const} */ ('rede')
      return semResposta(alvo, relogio.agora() - inicio, motivo)
    } finally {
      prazo.cancelar()
      liberar(resultado)
    }
  }

  /**
   * @param {string} url
   * @param {OpcoesDoPedido} [opcoes]
   * @returns {Promise<Resposta>}
   */
  async function pedir (url, opcoes = {}) {
    const alvo = normalizarUrl(url)
    const host = alvo === null ? null : hostDe(alvo)
    if (alvo === null || host === null) {
      throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o endereço do pedido não é http nem https')
    }
    opcoes.sinal?.throwIfAborted()

    const chave = `${(opcoes.metodo ?? 'GET').toUpperCase()} ${alvo}` + (opcoes.corpo === undefined ? '' : `\n${opcoes.corpo}`)
    const tipo = opcoes.tipoDeCache
    if (cache && tipo) {
      const guardada = await cache.obter(tipo, chave)
      if (guardada) {
        return {
          status: guardada.status, cabecalhos: new Headers(guardada.cabecalhos), texto: guardada.texto,
          url: guardada.url ?? alvo, classe: 'ok', tentativas: 0, deCache: true
        }
      }
    }

    const deSite = opcoes.fonte === 'site'
    if (deSite) hostsDeSite.add(host)
    const estado = estadoDe(host)
    if (estado.pausaAte !== null && relogio.agora() < estado.pausaAte) {
      throw bloqueio(deSite ? 'sites' : host, estado, 0, estado.pausaAte)
    }
    estado.pedidos += 1
    const maximo = Math.min(TENTATIVAS, Math.max(1, opcoes.tentativas ?? TENTATIVAS))

    for (let tentativa = 1; ; tentativa += 1) {
      const r = await tentar(alvo, host, opcoes)
      /** @type {Record<string, string | number>} */
      const campos = { ...hostNoLog(host, deSite), ms: r.ms, tentativa }
      if (r.status > 0) {
        campos.status = r.status
        const medida = medidaDe(host)
        medida.porStatus[r.status] = (medida.porStatus[r.status] ?? 0) + 1
        guardarLatencia(medida.latencias, medida.respostas, r.ms)
        medida.respostas += 1
      }
      if (r.motivo !== 'http') campos.codigo = r.motivo
      log?.info('http.pedido', campos)

      /** @type {Resposta} */
      const resposta = {
        status: r.status, cabecalhos: r.cabecalhos, texto: r.texto, url: r.url, classe: r.classe, tentativas: tentativa, deCache: false
      }
      if (r.classe === 'ok') await aceitar(estado, tipo, chave, resposta, opcoes.validar)
      if (r.classe === 'bloqueio') throw registrarBloqueio(host, estado, r, deSite)
      if (r.classe !== 'retentar') return resposta

      if (tentativa >= maximo || SEM_NOVA_TENTATIVA.has(r.motivo)) return { ...resposta, motivo: r.motivo }
      const pedida = esperaPedida(r.cabecalhos, relogio.agora())
      if (pedida > esperaTetoMs) {
        // O servidor pediu mais espera do que o teto (um 503 com "volte amanhã"): dormir isso segura a
        // etapa inteira, e a busca só acaba quando a etapa acaba. Desistir respeita o pedido sem pedir de novo.
        log?.aviso('http.espera_longa', { ...hostNoLog(host, deSite), ms: pedida, codigo: 'espera' })
        return { ...resposta, motivo: 'espera' }
      }
      if (!podeRetentar(estado)) return { ...resposta, motivo: 'orcamento' }
      estado.novasTentativas += 1
      const teto = Math.min(esperaTetoMs, esperaBaseMs * 2 ** (tentativa - 1))
      const espera = Math.max(Math.round(sorteio() * teto), pedida)
      if (espera > 0) await relogio.dormir(espera, opcoes.sinal)
    }
  }

  return {
    pedir,
    /** @param {string} host */
    estadoDoHost: (host) => ({ ...estadoDe(host) }),
    /**
     * O que o relatório diz de cada host: pedidos, status, tentativas, bloqueios e a
     * latência (mediana e percentil 95, pelo posto mais próximo). Os hosts de site não
     * aparecem pelo nome (o domínio de um negócio pequeno costuma ser o nome dele): somam
     * num balde só, `sites`.
     * @returns {Record<string, import('../../compartilhado/tipos.mjs').RelatorioDoHost>}
     */
    metricas () {
      /** @type {Record<string, import('../../compartilhado/tipos.mjs').RelatorioDoHost>} */
      const saida = {}
      const sites = { pedidos: 0, novasTentativas: 0, bloqueios: 0, pausas: 0, porStatus: /** @type {Record<string, number>} */ ({}), latencias: /** @type {number[]} */ ([]) }
      for (const [host, estado] of hosts) {
        const { porStatus, latencias, bloqueios, pausas } = medidaDe(host)
        if (hostsDeSite.has(host)) {
          sites.pedidos += estado.pedidos
          sites.novasTentativas += estado.novasTentativas
          sites.bloqueios += bloqueios
          sites.pausas += pausas
          sites.latencias.push(...latencias)
          for (const [status, n] of Object.entries(porStatus)) sites.porStatus[status] = (sites.porStatus[status] ?? 0) + n
          continue
        }
        saida[host] = {
          pedidos: estado.pedidos, porStatus: { ...porStatus }, novasTentativas: estado.novasTentativas,
          bloqueios, pausas, latenciaP50: percentil(latencias, 0.5), latenciaP95: percentil(latencias, 0.95)
        }
      }
      if (hostsDeSite.size > 0) {
        const { latencias, ...soma } = sites
        saida.sites = { ...soma, latenciaP50: percentil(latencias, 0.5), latenciaP95: percentil(latencias, 0.95) }
      }
      return saida
    }
  }
}
