// A fronteira da tela. O servidor escuta só em 127.0.0.1, mas isso não basta: uma página
// de fora pode apontar um nome dela para 127.0.0.1 (DNS rebinding) e o navegador manda o
// pedido com o Host desse nome. Por isso todo pedido passa por três conferências, nesta
// ordem: o Host é o da própria tela; o Origin, quando vem, também; e o token de sessão,
// sorteado a cada `garimpo tela`, está no cookie. O token chega uma vez, no endereço que o
// comando abre, e vira um cookie HttpOnly e SameSite=Strict: outra página não o lê e o
// navegador não o manda em pedido que nasce nela.
import { randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * O nome do cookie leva a porta: o navegador manda o cookie de 127.0.0.1 a toda porta da
 * máquina, e duas telas abertas não podem trocar a chave uma da outra.
 * @param {number} porta
 */
export const nomeDoCookie = (porta) => `garimpo_sessao_${porta}`
const NOMES = new Set(['127.0.0.1', 'localhost'])

/**
 * O Host é o 127.0.0.1 ou o localhost, na porta da tela.
 * @param {string | undefined} host
 * @param {number} porta
 */
export function aceitarHost (host, porta) {
  if (typeof host !== 'string') return false
  const m = /^([^:]+):(\d+)$/.exec(host.toLowerCase())
  return m !== null && NOMES.has(m[1]) && Number(m[2]) === porta
}

/**
 * Sem Origin (o pedido que o navegador faz ao abrir a página) passa; com ele, só o da tela.
 * @param {string | undefined} origem
 * @param {number} porta
 */
export function aceitarOrigem (origem, porta) {
  if (origem === undefined) return true
  const m = /^http:\/\/([^/]+)$/.exec(origem)
  return m !== null && aceitarHost(m[1], porta)
}

/**
 * O token do cookie da sessão, ou null.
 * @param {string | undefined} cabecalho
 * @param {string} cookie o nome do cookie da sessão
 */
export function tokenDoCookie (cabecalho, cookie) {
  if (typeof cabecalho !== 'string') return null
  for (const parte of cabecalho.split(';')) {
    const [nome, ...valor] = parte.trim().split('=')
    if (nome === cookie && valor.join('=') !== '') return valor.join('=')
  }
  return null
}

/**
 * Compara em tempo constante, para o tempo da resposta não contar quantos caracteres batem.
 * @param {string | null} dado
 * @param {string} certo
 */
function mesmoToken (dado, certo) {
  if (dado === null) return false
  const a = Buffer.from(dado)
  const b = Buffer.from(certo)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * @typedef {{ url?: string, headers: Record<string, string | string[] | undefined> }} PedidoVisto
 * @typedef {{ status: 200 | 401 | 403 } | { status: 303, local: string, cookie: string }} Veredito
 */

/** @param {string | string[] | undefined} valor */
const um = (valor) => (Array.isArray(valor) ? undefined : valor)

/**
 * A sessão de uma tela aberta na porta dada.
 * @param {number} porta
 */
export function criarSessao (porta) {
  const token = randomBytes(32).toString('base64url')
  return {
    token,
    endereco: `http://127.0.0.1:${porta}/?t=${token}`,
    /**
     * O que fazer com o pedido: 200 segue, 303 troca o token do endereço pelo cookie, 401 e
     * 403 param.
     * @param {PedidoVisto} pedido
     * @returns {Veredito}
     */
    conferir (pedido) {
      if (!aceitarHost(um(pedido.headers.host), porta) || !aceitarOrigem(um(pedido.headers.origin), porta)) return { status: 403 }
      // o token do endereço vira cookie e sai do endereço, também quando o cookie já existe
      const url = new URL(pedido.url ?? '/', 'http://tela')
      if (url.pathname === '/' && mesmoToken(url.searchParams.get('t'), token)) {
        return { status: 303, local: '/', cookie: `${nomeDoCookie(porta)}=${token}; HttpOnly; SameSite=Strict; Path=/` }
      }
      if (mesmoToken(tokenDoCookie(um(pedido.headers.cookie), nomeDoCookie(porta)), token)) return { status: 200 }
      return { status: 401 }
    }
  }
}
