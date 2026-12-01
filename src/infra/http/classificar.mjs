/**
 * O que a fonte espera achar na resposta e o que denuncia bloqueio. Quem lê a
 * fonte passa os dois, porque só ela sabe como a página dela é.
 * @typedef {object} Marcadores
 * @property {string | RegExp} [positivo] precisa existir no texto; sem ele, o formato mudou
 * @property {Array<string | RegExp>} [bloqueio] página de verificação, de login ou casca,
 *   procurados no texto e no endereço do redirecionamento
 */

/** @typedef {'ok' | 'bloqueio' | 'retentar' | 'formato'} Classe */

/**
 * @param {string | RegExp} marcador
 * @param {string} texto
 */
function bate (marcador, texto) {
  if (typeof marcador === 'string') return texto.includes(marcador)
  marcador.lastIndex = 0
  return marcador.test(texto)
}

/**
 * @param {Headers | Record<string, string> | undefined} cabecalhos
 * @param {string} nome
 */
function cabecalho (cabecalhos, nome) {
  if (!cabecalhos) return ''
  if (cabecalhos instanceof Headers) return cabecalhos.get(nome) ?? ''
  const procurado = nome.toLowerCase()
  for (const [chave, valor] of Object.entries(cabecalhos)) {
    if (chave.toLowerCase() === procurado) return String(valor)
  }
  return ''
}

/**
 * Diz o que a resposta é, para quem chama saber o que fazer: seguir, parar o
 * host, tentar de novo ou admitir que a página mudou de forma. Sem o marcador
 * positivo o erro é "formato mudou", nunca "não achei nada".
 * @param {{ status: number, cabecalhos?: Headers | Record<string, string>, texto?: string }} resposta
 * @param {Marcadores} [marcadores]
 * @returns {Classe}
 */
export function classificar (resposta, marcadores) {
  const { status } = resposta
  if (typeof status !== 'number' || status < 100) return 'retentar'
  if (status === 429 || status === 403) return 'bloqueio'
  if (status === 408 || status >= 500) return 'retentar'

  const texto = resposta.texto ?? ''
  const destino = cabecalho(resposta.cabecalhos, 'location')
  if (marcadores?.bloqueio?.some((m) => bate(m, texto) || bate(m, destino))) return 'bloqueio'
  if (marcadores?.positivo !== undefined && !bate(marcadores.positivo, texto)) return 'formato'
  return 'ok'
}
