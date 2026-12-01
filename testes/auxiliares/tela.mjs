// O que os testes da tela usam: o pedido HTTP com o Host e o cookie que o teste quiser
// (o fetch do Node não deixa mudar o Host), o ouvinte de SSE e uma busca de roteiro, que
// solta os eventos quando o teste manda.
import { request } from 'node:http'

import { garimpar as garimparDoMotor } from '../../src/app/motor.mjs'

/**
 * @typedef {object} Resposta
 * @property {number} status
 * @property {import('node:http').IncomingHttpHeaders} cabecalhos
 * @property {string} texto
 * @property {any} json o corpo lido como JSON, ou null
 */

/**
 * @param {string} base o endereço da tela, como http://127.0.0.1:porta
 * @param {string} caminho
 * @param {{ metodo?: string, corpo?: string | object, cabecalhos?: Record<string, string>, cookie?: string }} [como]
 * @returns {Promise<Resposta>}
 */
export function pedir (base, caminho, { metodo = 'GET', corpo, cabecalhos = {}, cookie } = {}) {
  const url = new URL(caminho, base)
  const texto = corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo)
  /** @type {Record<string, string>} */
  const todos = {
    host: url.host,
    ...(texto !== undefined && typeof corpo !== 'string' ? { 'content-type': 'application/json' } : {}),
    ...(cookie === undefined ? {} : { cookie: `garimpo_sessao_${url.port}=${cookie}` }),
    ...cabecalhos
  }
  return new Promise((resolver, rejeitar) => {
    const pedido = request({ host: '127.0.0.1', port: url.port, path: url.pathname + url.search, method: metodo, headers: todos }, (resposta) => {
      /** @type {Buffer[]} */
      const partes = []
      resposta.on('data', (p) => partes.push(p))
      resposta.on('end', () => {
        const lido = Buffer.concat(partes).toString('utf8')
        /** @type {any} */
        let json
        try {
          json = JSON.parse(lido)
        } catch {
          json = null
        }
        resolver({ status: resposta.statusCode ?? 0, cabecalhos: resposta.headers, texto: lido, json })
      })
    })
    pedido.on('error', rejeitar)
    if (texto !== undefined) pedido.write(texto)
    pedido.end()
  })
}

/**
 * Ouve o SSE da tela até `parar` dizer que basta, e devolve os eventos com o id de cada um.
 * @param {string} base
 * @param {string} cookie
 * @param {(evento: any, todos: any[]) => boolean} parar
 * @param {{ ultimo?: string }} [como]
 * @returns {Promise<Array<{ id: number, dados: any }>>}
 */
export function ouvir (base, cookie, parar, { ultimo } = {}) {
  const url = new URL('/api/eventos', base)
  return new Promise((resolver, rejeitar) => {
    /** @type {Array<{ id: number, dados: any }>} */
    const eventos = []
    let resto = ''
    const pedido = request({
      host: '127.0.0.1',
      port: url.port,
      path: url.pathname,
      headers: { host: url.host, cookie: `garimpo_sessao_${url.port}=${cookie}`, accept: 'text/event-stream', ...(ultimo === undefined ? {} : { 'last-event-id': ultimo }) }
    }, (resposta) => {
      if (resposta.statusCode !== 200) {
        rejeitar(new Error(`o SSE respondeu ${resposta.statusCode}`))
        resposta.resume()
        return
      }
      resposta.setEncoding('utf8')
      resposta.on('data', (/** @type {string} */ pedaco) => {
        resto += pedaco
        let fim
        while ((fim = resto.indexOf('\n\n')) !== -1) {
          const bloco = resto.slice(0, fim)
          resto = resto.slice(fim + 2)
          const id = /^id: (\d+)$/m.exec(bloco)
          const dados = /^data: (.*)$/m.exec(bloco)
          if (id === null || dados === null) continue
          eventos.push({ id: Number(id[1]), dados: JSON.parse(dados[1]) })
          if (parar(eventos.at(-1)?.dados, eventos.map((e) => e.dados))) {
            pedido.destroy()
            resolver(eventos)
            return
          }
        }
      })
      resposta.on('end', () => resolver(eventos))
    })
    pedido.on('error', (erro) => {
      if (/** @type {any} */ (erro).code !== 'ECONNRESET') rejeitar(erro)
    })
    pedido.end()
  })
}

/**
 * Uma busca de roteiro: devolve os eventos dados, um por vez, e espera o teste soltar o
 * portão antes do último. Guarda as opções de cada chamada.
 * @param {any[]} roteiro
 */
export function buscaDeRoteiro (roteiro) {
  /** @type {any[]} */
  const chamadas = []
  /** @type {() => void} */
  let soltar = () => {}
  const portao = new Promise((resolver) => { soltar = () => resolver(undefined) })
  /** @param {any} opcoes */
  async function * garimpar (opcoes) {
    chamadas.push(opcoes)
    for (const [i, evento] of roteiro.entries()) {
      if (i === roteiro.length - 1) {
        await Promise.race([portao, new Promise((resolver) => opcoes.sinal?.addEventListener('abort', resolver, { once: true }))])
      }
      if (opcoes.sinal?.aborted) {
        yield { tipo: 'fim', relatorio: { veredito: 'abortado', motivo: 'cancelado', etapas: {} }, pasta: opcoes.saida, negocios: [] }
        return
      }
      if (evento instanceof Error) throw evento
      yield evento
    }
  }
  return { garimpar, chamadas, soltar }
}

/**
 * A busca do motor contra os servidores falsos: o mesmo `garimpar`, com os endereços de
 * teste, a rede local liberada e sem intervalo entre pedidos.
 * @param {{ mapa: string, instagram?: string }} enderecos
 */
export function buscaContraOsFalsos ({ mapa, instagram = 'http://127.0.0.1:1' }) {
  const hosts = [...new Set([new URL(mapa).hostname, new URL(instagram).hostname])]
  /** @param {any} opcoes */
  return (opcoes) => garimparDoMotor({
    ...opcoes,
    enderecos: { mapa, instagram },
    permitirRedeLocal: true,
    ritmo: Object.fromEntries(hosts.map((h) => [h, { intervaloMs: 0 }]))
  })
}
