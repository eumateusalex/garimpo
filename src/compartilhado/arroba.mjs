// Primeiro trecho do caminho que a rede usa para outra coisa que não perfil.
const NAO_E_PERFIL = new Set([
  'p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'about', 'legal'
])

const LINK_DO_PERFIL = /^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com(?=[/?#]|$)([^?#]*)/i
const NOME_VALIDO = /^[a-z0-9._]{1,30}$/

/**
 * O usuário de um link da rede, ou null quando o caminho não é de perfil.
 * @param {string} caminho o que vem depois do host
 */
function usuarioDoCaminho (caminho) {
  const [primeiro] = caminho.split('/').filter(Boolean)
  if (!primeiro || NAO_E_PERFIL.has(primeiro.toLowerCase())) return null
  return primeiro
}

/**
 * Normaliza `@usuario`, `usuario` ou o link do perfil para o usuário em
 * minúsculo. null quando não é um @ possível: o motor só lê perfil de @
 * apontado, e @ torto não vira pedido.
 * @param {string} texto
 * @returns {string | null}
 */
export function normalizarArroba (texto) {
  if (typeof texto !== 'string') return null
  const limpo = texto.trim()
  const link = limpo.match(LINK_DO_PERFIL)
  const candidato = link
    ? usuarioDoCaminho(link[1])
    : limpo.replace(/^@/, '')
  if (candidato === null) return null

  const nome = candidato.toLowerCase()
  if (!NOME_VALIDO.test(nome) || nome.endsWith('.')) return null
  return nome
}
