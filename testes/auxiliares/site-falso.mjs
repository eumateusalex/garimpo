// O site de mentira dos testes: serve as páginas inventadas de `testes/fixturas/site/` (ou o
// texto que o teste der) por endereço, como um servidor de verdade serve, com redirecionamento,
// queda, certificado inválido e página que não responde. Não é teste (não termina em .test.mjs).
import { readFileSync } from 'node:fs'

const PASTA = new URL('../fixturas/site/', import.meta.url)

/** @param {string} nome o arquivo em testes/fixturas/site */
export const paginaDoSite = (nome) => readFileSync(new URL(nome, PASTA), 'utf8')

/**
 * @typedef {object} PaginaFalsa
 * @property {string} [arquivo] a fixtura de testes/fixturas/site que vira o corpo
 * @property {string} [texto] o corpo, quando não é de fixtura
 * @property {number} [status]
 * @property {string} [tipo] o content-type; padrão text/html
 * @property {string} [url] o endereço final, depois de redirecionamentos
 * @property {boolean} [rede] o fetch rejeita, como numa queda de conexão
 * @property {string} [causa] o fetch rejeita com este código de erro de sistema na causa
 * @property {boolean} [pendurar] o fetch nunca responde, só reage ao sinal
 * @property {Record<string, string>} [cabecalhos]
 */

/** @typedef {{ url: string, cabecalhos: Record<string, string>, sinal: AbortSignal | undefined, redirect: RequestInit['redirect'] | undefined }} ChamadaDoSite */

/**
 * Um `fetch` que responde pelo endereço (com ou sem a barra do fim) e guarda o que foi pedido.
 * Endereço que não está na tabela responde 404 com uma página.
 * @param {Record<string, PaginaFalsa>} paginas
 * @param {{ aoPedir?: (url: string, sinal?: AbortSignal) => Promise<void> }} [opcoes]
 */
export function criarFetchDoSite (paginas, { aoPedir } = {}) {
  /** @type {ChamadaDoSite[]} */
  const chamadas = []
  /**
   * @param {string | URL | Request} entrada
   * @param {RequestInit} [init]
   * @returns {Promise<Response>}
   */
  async function falso (entrada, init = {}) {
    const url = String(entrada)
    const sinal = init.signal ?? undefined
    chamadas.push({ url, cabecalhos: /** @type {Record<string, string>} */ (init.headers ?? {}), sinal, redirect: init.redirect })
    await aoPedir?.(url, sinal)
    const item = paginas[url] ?? paginas[url.replace(/\/$/, '')] ?? { status: 404, texto: '<html><body>nada aqui</body></html>' }
    if (item.rede) throw new TypeError('fetch failed')
    if (item.causa) throw new TypeError('fetch failed', { cause: Object.assign(new Error('falha de sistema'), { code: item.causa }) })
    if (item.pendurar) {
      return new Promise((_resolver, rejeitar) => {
        if (sinal?.aborted) rejeitar(sinal.reason)
        sinal?.addEventListener('abort', () => rejeitar(sinal.reason), { once: true })
      })
    }
    const corpo = item.arquivo === undefined ? (item.texto ?? '') : paginaDoSite(item.arquivo)
    const resposta = new Response(corpo, {
      status: item.status ?? 200,
      headers: { 'content-type': item.tipo ?? 'text/html; charset=utf-8', ...item.cabecalhos }
    })
    // Response.url não se escreve pelo construtor: o fetch de verdade a preenche depois de seguir o redirecionamento
    Object.defineProperty(resposta, 'url', { value: item.url ?? url })
    return resposta
  }
  return { fetch: falso, chamadas, urls: () => chamadas.map((c) => c.url) }
}
