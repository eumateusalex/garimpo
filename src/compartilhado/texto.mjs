const PALAVRAS_VAZIAS = new Set(['de', 'da', 'do', 'e', 'ltda', 'me', 'eireli'])

/**
 * @param {string} texto
 * @returns {string} o mesmo texto sem acento (a letra base fica)
 */
export function semAcento (texto) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '')
}

/**
 * Só letras e dígitos, minúsculo, sem acento e sem as palavras vazias, tudo
 * junto: assim o nome "Padaria Pão Doce" e o domínio "padariapaodoce" se
 * comparam sem depender de onde estavam os espaços.
 * @param {string} texto
 */
function essencia (texto) {
  return semAcento(texto)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p !== '' && !PALAVRAS_VAZIAS.has(p))
    .join('')
}

/** @param {string} texto */
function pares (texto) {
  /** @type {Map<string, number>} */
  const contagem = new Map()
  for (let i = 0; i < texto.length - 1; i += 1) {
    const par = texto.slice(i, i + 2)
    contagem.set(par, (contagem.get(par) ?? 0) + 1)
  }
  return contagem
}

/**
 * Parecença entre dois nomes, de 0 a 1 (coeficiente de Dice sobre pares de letras).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function semelhanca (a, b) {
  const x = essencia(a)
  const y = essencia(b)
  if (x === '' || y === '') return 0
  if (x === y) return 1
  if (x.length < 2 || y.length < 2) return 0

  const paresX = pares(x)
  const paresY = pares(y)
  let comuns = 0
  for (const [par, n] of paresX) comuns += Math.min(n, paresY.get(par) ?? 0)
  return (2 * comuns) / (x.length - 1 + y.length - 1)
}
