// A data de um post sem pedido nenhum: o código do post é o id da mídia escrito em base 64, e o
// id carrega o instante em que ela nasceu (medido em 08/11/2026: 4 de 4 posts, diferença de
// zero segundo contra a data que a própria plataforma mostra).

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
// O id guarda os milissegundos desde esta origem nos bits acima dos 23 de baixo.
const ORIGEM_MS = 1314220021721n
const BITS_DE_BAIXO = 23n
const MAIOR_CODIGO = 11
// Um código que decodifica para depois disso não é de post: é lixo que cabia no alfabeto.
const LIMITE_MS = Date.UTC(2100, 0, 1)

/**
 * O instante do post em milissegundos, tirado do código dele, ou null quando o código não é de post.
 * @param {string} codigo
 * @returns {number | null}
 */
export function instanteDoCodigo (codigo) {
  if (typeof codigo !== 'string' || codigo.length > MAIOR_CODIGO) return null
  let id = 0n
  for (const letra of codigo) {
    const valor = ALFABETO.indexOf(letra)
    if (valor < 0) return null
    id = id * 64n + BigInt(valor)
  }
  if (id === 0n) return null
  const instante = Number((id >> BITS_DE_BAIXO) + ORIGEM_MS)
  return instante < LIMITE_MS ? instante : null
}

/**
 * O mesmo instante em UTC, ISO 8601.
 * @param {string} codigo
 * @returns {string | null}
 */
export function dataDoCodigo (codigo) {
  const instante = instanteDoCodigo(codigo)
  return instante === null ? null : new Date(instante).toISOString()
}
