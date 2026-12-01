// Para onde um pedido pode ir. O endereço do site vem do mapa, e quem cadastra um negócio
// escolhe esse endereço: sem esta conferência o motor busca o que o cadastro mandar, inclusive
// a rede da máquina onde ele roda e os metadados da nuvem. Vale para o endereço do pedido e
// para cada salto de redirecionamento.
import { isIP } from 'node:net'
import { lookup } from 'node:dns/promises'

import { normalizarUrl, ehEnderecoInterno } from '../../compartilhado/url.mjs'

/** @typedef {'interno' | 'porta' | 'destino-invalido' | 'saltos' | 'nao-resolve'} Recusa */
/** @typedef {(nome: string) => Promise<string[]>} Resolvedor */

export const MAXIMO_DE_SALTOS = 5
const REDIRECIONA = new Set([301, 302, 303, 307, 308])
// a porta padrão do esquema o URL deixa vazia; 80 e 443 escritas à mão também valem
const PORTAS_DA_WEB = new Set(['', '80', '443'])

/**
 * Todos os endereços a que o nome resolve (IPv4 e IPv6), como a conexão os veria.
 * @type {Resolvedor}
 */
export async function resolverNome (nome) {
  const achados = await lookup(nome, { all: true, verbatim: true })
  return achados.map((a) => a.address)
}

/**
 * O endereço é de rede interna? IP literal se confere pela faixa; nome se confere pelo que ele
 * resolve (basta UM endereço interno para recusar); `localhost` e `*.localhost` são internos de nascença.
 * Sem resolvedor o nome não se resolve: quem injeta o próprio fetch não tem rede de verdade a proteger.
 * @param {object} opcoes
 * @param {Resolvedor} [opcoes.resolver]
 * @param {boolean} [opcoes.permitirRedeLocal] desligado por padrão; é a opção explícita dos testes locais
 * @returns {(url: string) => Promise<null | 'interno' | 'porta' | 'nao-resolve'>}
 */
export function criarConferidorDeDestino ({ resolver, permitirRedeLocal = false }) {
  return async function conferir (url) {
    if (permitirRedeLocal) return null
    const alvo = new URL(url)
    // site é web: a porta que não é a de sempre leva a outro serviço da mesma máquina
    if (!PORTAS_DA_WEB.has(alvo.port)) return 'porta'
    const nome = alvo.hostname.replace(/\.$/, '')
    if (nome === 'localhost' || nome.endsWith('.localhost')) return 'interno'
    if (isIP(nome.replace(/^\[|\]$/g, '')) !== 0) return ehEnderecoInterno(nome) ? 'interno' : null
    if (resolver === undefined) return null
    /** @type {string[]} */
    let enderecos
    try {
      enderecos = await resolver(nome)
    } catch {
      // nome que não resolve é um site fora do ar: a falha é de rede, como seria no fetch
      return 'nao-resolve'
    }
    if (enderecos.length === 0) return 'nao-resolve'
    return enderecos.some(ehEnderecoInterno) ? 'interno' : null
  }
}

/**
 * Um GET (ou o método do pedido) com o redirecionamento na mão do cliente: cada destino se confere
 * antes de ser pedido, com teto de saltos. 303, e 301/302 de POST, viram GET sem corpo.
 * @param {object} entrada
 * @param {typeof fetch} entrada.buscar
 * @param {ReturnType<typeof criarConferidorDeDestino>} entrada.conferir
 * @param {string} entrada.alvo
 * @param {RequestInit} entrada.init
 * @returns {Promise<{ resposta: Response, url: string } | { recusa: Recusa }>}
 */
export async function buscarConferindo ({ buscar, conferir, alvo, init }) {
  let url = alvo
  let metodo = init.method
  let corpo = init.body
  for (let salto = 0; ; salto += 1) {
    const recusa = await ateOSinal(conferir(url), /** @type {AbortSignal} */ (init.signal))
    if (recusa !== null) return { recusa }
    const resposta = await buscar(url, { ...init, method: metodo, body: corpo, redirect: 'manual' })
    const destino = resposta.headers.get('location')
    if (!REDIRECIONA.has(resposta.status) || destino === null) return { resposta, url: resposta.url || url }
    await resposta.body?.cancel()
    if (salto >= MAXIMO_DE_SALTOS) return { recusa: 'saltos' }
    const proximo = enderecoDoSalto(destino, url)
    if (proximo === null) return { recusa: 'destino-invalido' }
    if (resposta.status === 303 || ((resposta.status === 301 || resposta.status === 302) && metodo?.toUpperCase() === 'POST')) {
      metodo = 'GET'
      corpo = undefined
    }
    url = proximo
  }
}

/**
 * A promessa, ou a razão do sinal quando ele aborta antes. A consulta do nome não obedece sinal
 * nenhum (o getaddrinfo do sistema não se cancela): sem isto, um DNS que não responde seguraria o
 * pedido além do prazo dele.
 * @template T
 * @param {Promise<T>} promessa
 * @param {AbortSignal} sinal
 * @returns {Promise<T>}
 */
function ateOSinal (promessa, sinal) {
  return new Promise((resolver, rejeitar) => {
    sinal.throwIfAborted()
    const aoAbortar = () => rejeitar(sinal.reason)
    sinal.addEventListener('abort', aoAbortar, { once: true })
    promessa.then(resolver, rejeitar).finally(() => sinal.removeEventListener('abort', aoAbortar))
  })
}

/**
 * @param {string} destino o Location, absoluto ou relativo
 * @param {string} base
 * @returns {string | null}
 */
function enderecoDoSalto (destino, base) {
  try {
    return normalizarUrl(new URL(destino, base).href)
  } catch {
    // Location que nem o parser entende não leva a lugar nenhum
    return null
  }
}
