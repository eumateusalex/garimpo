// DDDs que existem no Brasil: um número sem DDD válido não se prova brasileiro.
const DDDS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69,
  71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99
])

const NAO_GEOGRAFICOS = ['0800', '0300', '0500', '0900']

/**
 * Tira o que vem na frente do DDD: o 55 do país, o 0 de interurbano e a
 * operadora que se discava depois dele.
 * @param {string} d só dígitos
 * @param {boolean} comMais veio com "+" na frente
 * @returns {string | null} null quando o prefixo mostra que não é número brasileiro
 */
function semPrefixo (d, comMais) {
  if (comMais) return d.startsWith('55') ? d.slice(2) : null
  if (d.startsWith('0')) {
    // 0 + operadora (2 dígitos) + DDD + número, ou 0 + DDD + número
    if (d.length === 13 || d.length === 14) return d.slice(3)
    if (d.length === 11 || d.length === 12) return d.slice(1)
    return d
  }
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return d.slice(2)
  return d
}

/**
 * Normaliza um telefone brasileiro para E.164 quando dá para provar a forma
 * (DDD válido, 9 na frente do celular, fixo de 8 dígitos). Quando não dá, guarda
 * o cru e marca `normalizado: false`: o número ainda serve para quem for ler.
 * @param {string} cru
 * @returns {{ e164: string | null, cru: string, normalizado: boolean }}
 */
export function normalizarTelefone (cru) {
  const texto = typeof cru === 'string' ? cru : ''
  const falha = { e164: null, cru: texto, normalizado: false }
  const digitos = texto.replace(/\D/g, '')
  if (NAO_GEOGRAFICOS.some((p) => digitos.startsWith(p))) return falha

  const nacional = semPrefixo(digitos, texto.trim().startsWith('+'))
  if (nacional === null) return falha
  if (nacional.length !== 10 && nacional.length !== 11) return falha
  if (!DDDS.has(Number(nacional.slice(0, 2)))) return falha

  const primeiro = nacional[2]
  const celular = nacional.length === 11 && primeiro === '9'
  const fixo = nacional.length === 10 && '2345'.includes(primeiro)
  if (!celular && !fixo) return falha
  return { e164: '+55' + nacional, cru: texto, normalizado: true }
}
