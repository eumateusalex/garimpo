// Funções puras do cliente HTTP: ler o certificado na causa do erro, o Retry-After e o percentil.

const SO_CERTIFICADO = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'ERR_TLS_CERT_ALTNAME_INVALID'
])

/**
 * O erro de rede veio do certificado do servidor? O código mora na causa (às vezes dentro de outra).
 * Repetir não conserta: o certificado do servidor não muda entre uma tentativa e outra.
 * @param {unknown} erro
 */
export function erroDeCertificado (erro) {
  let atual = /** @type {any} */ (erro)
  for (let nivel = 0; nivel < 3 && atual; nivel += 1) {
    const codigo = String(atual.code ?? '')
    if (codigo.startsWith('CERT_') || SO_CERTIFICADO.has(codigo)) return true
    atual = atual.cause
  }
  return false
}

/**
 * Quanto o servidor pediu para esperar, em ms (segundos ou data), ou 0.
 * @param {Headers} cabecalhos
 * @param {number} agora
 */
export function esperaPedida (cabecalhos, agora) {
  const valor = cabecalhos.get('retry-after')?.trim()
  if (!valor) return 0
  if (/^\d+$/.test(valor)) return Number(valor) * 1000
  const data = Date.parse(valor)
  return Number.isNaN(data) ? 0 : Math.max(0, data - agora)
}

/**
 * O valor no posto mais próximo do percentil, ou null sem medida.
 * @param {number[]} valores
 * @param {number} fracao
 */
export function percentil (valores, fracao) {
  if (valores.length === 0) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  return ordenados[Math.ceil(fracao * ordenados.length) - 1]
}
