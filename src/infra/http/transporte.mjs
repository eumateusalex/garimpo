// O transporte do pedido de site. A conferência do destino resolve o nome antes do pedido, mas o
// fetch resolve de novo ao conectar: quem controla o DNS do próprio domínio responde público na
// primeira vez e interno na segunda. Aqui a conferência mora na mesma resolução que abre a conexão
// (a opção `lookup` do node:http), e o endereço interno derruba o pedido antes do primeiro byte.
// Sem dependência: o node:http e o node:zlib fazem o que o fetch faria (redirecionamento nunca se
// segue: o cliente confere cada salto).
import http from 'node:http'
import https from 'node:https'
import { lookup as consultarDoSistema } from 'node:dns'
import { Readable, pipeline } from 'node:stream'
import { createGunzip, createBrotliDecompress, createInflate } from 'node:zlib'

import { ehEnderecoInterno } from '../../compartilhado/url.mjs'

export const CODIGO_DE_DESTINO_INTERNO = 'EDESTINOINTERNO'
const SEM_CORPO = new Set([204, 205, 304])
const DESCOMPACTAR = { gzip: createGunzip, 'x-gzip': createGunzip, br: createBrotliDecompress, deflate: createInflate }

/**
 * @typedef {(nome: string, opcoes: any, retorno: (erro: Error | null, endereco?: any, familia?: number) => void) => void} ConsultaDeDns
 */

/**
 * @param {object} [opcoes]
 * @param {ConsultaDeDns} [opcoes.consultarDns] a resolução de nome de baixo (padrão: a do sistema)
 * @param {boolean} [opcoes.permitirRedeLocal] desligado por padrão; só os testes com servidor local ligam
 * @returns {typeof fetch} recebe o endereço em texto, como o cliente o passa
 */
export function criarTransporte ({ consultarDns = consultarDoSistema, permitirRedeLocal = false } = {}) {
  /** @type {ConsultaDeDns} */
  function lookup (nome, opcoes, retorno) {
    consultarDns(nome, { ...opcoes, all: true }, (erro, enderecos) => {
      if (erro) return retorno(erro)
      /** @type {Array<{ address: string, family: number }>} */
      const lista = enderecos
      if (!permitirRedeLocal && lista.some((a) => ehEnderecoInterno(a.address))) {
        return retorno(Object.assign(new Error('o nome resolve para a rede interna'), { code: CODIGO_DE_DESTINO_INTERNO }))
      }
      if (opcoes?.all) return retorno(null, lista)
      retorno(null, lista[0].address, lista[0].family)
    })
  }

  // um agente por transporte: a conexão guardada para reuso passou pela conferência deste transporte,
  // nunca pela de outro com a rede local permitida
  const agentes = { http: new http.Agent({ keepAlive: true }), https: new https.Agent({ keepAlive: true }) }

  /** @type {typeof fetch} */
  return function buscar (entrada, init = {}) {
    const url = String(entrada)
    return new Promise((resolver, rejeitar) => {
      const alvo = new URL(url)
      const seguro = alvo.protocol === 'https:'
      const modulo = seguro ? https : http
      const cabecalhos = { 'accept-encoding': 'gzip, deflate, br', .../** @type {Record<string, string>} */ (init.headers ?? {}) }
      const pedido = modulo.request(alvo, { method: init.method ?? 'GET', headers: cabecalhos, lookup, agent: seguro ? agentes.https : agentes.http, signal: init.signal ?? undefined }, (res) => {
        try {
          resolver(montarResposta(res, url, init.method))
        } catch (erro) {
          // status fora de 200 a 599 ou cabeçalho que o Headers recusa: o servidor respondeu o que
          // um fetch também recusaria, e o pedido falha como falha de rede
          res.destroy()
          rejeitar(erro)
        }
      })
      pedido.on('error', rejeitar)
      if (typeof init.body === 'string') pedido.write(init.body)
      pedido.end()
    })
  }
}

/**
 * A resposta do node:http no formato do fetch, com o corpo já descompactado em fluxo.
 * @param {import('node:http').IncomingMessage} res
 * @param {string} url
 * @param {string | undefined} metodo
 */
function montarResposta (res, url, metodo) {
  const status = res.statusCode ?? 0
  const recebidos = new Headers()
  for (let i = 0; i < res.rawHeaders.length; i += 2) recebidos.append(res.rawHeaders[i], res.rawHeaders[i + 1])
  const semCorpo = SEM_CORPO.has(status) || metodo === 'HEAD'
  const codificacao = /** @type {keyof typeof DESCOMPACTAR} */ (String(res.headers['content-encoding'] ?? '').trim().toLowerCase())
  // o pipeline amarra os dois lados: o corpo cancelado (o teto, o salto descartado) destrói a resposta
  // e solta a conexão, e o erro da conexão chega a quem lê
  const fluxo = !semCorpo && DESCOMPACTAR[codificacao]
    ? pipeline(res, DESCOMPACTAR[codificacao](), () => { /* silêncio declarado: o erro chega a quem lê pelo próprio fluxo */ })
    : res
  const resposta = new Response(semCorpo ? null : /** @type {any} */ (Readable.toWeb(fluxo)), { status, headers: recebidos })
  if (semCorpo) res.resume()
  Object.defineProperty(resposta, 'url', { value: url })
  return resposta
}
