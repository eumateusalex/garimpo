// O corpo de uma resposta, lido em pedaços com teto de bytes. O fetch descompacta gzip e br
// sozinho: poucos MB comprimidos de um site hostil viram GB na memória, e o prazo de segundos só
// limita o tempo, não o tamanho. Acima do teto a leitura para e o fluxo se cancela. O texto sai
// na codificação que a resposta declara.

export const TETO_PADRAO_DE_BYTES = 8 * 1024 * 1024

/**
 * O texto do corpo, ou null quando passa do teto (pelo content-length, sem ler nada, ou
 * pela contagem de bytes do que já foi lido).
 * @param {Response} resposta
 * @param {number} teto
 * @returns {Promise<string | null>}
 */
export async function lerCorpo (resposta, teto) {
  const declarado = Number(resposta.headers.get('content-length'))
  if (Number.isFinite(declarado) && declarado > teto) {
    await resposta.body?.cancel()
    return null
  }
  if (resposta.body === null) return ''
  const leitor = resposta.body.getReader()
  /** @type {Uint8Array[]} */
  const pedacos = []
  let lidos = 0
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) break
    lidos += value.byteLength
    if (lidos > teto) {
      await leitor.cancel()
      return null
    }
    pedacos.push(value)
  }
  const bytes = Buffer.concat(pedacos)
  return decodificar(bytes, codificacaoDe(resposta.headers.get('content-type'), bytes))
}

// O charset do cabeçalho, ou o da meta nos primeiros bytes da página.
const CHARSET = /charset\s*=\s*["']?([\w:.-]+)/i
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?([\w:.-]+)/i

/**
 * A codificação do corpo: a do cabeçalho, senão a que a página declara no começo, senão UTF-8.
 * Site antigo em latin1 ou windows-1252 sai com os acentos certos.
 * @param {string | null} tipo o content-type
 * @param {Buffer} bytes
 */
function codificacaoDe (tipo, bytes) {
  const doCabecalho = CHARSET.exec(tipo ?? '')?.[1]
  if (doCabecalho) return doCabecalho
  return META_CHARSET.exec(bytes.subarray(0, 1024).toString('latin1'))?.[1] ?? 'utf-8'
}

/**
 * O texto nos bytes; rótulo que o decodificador não conhece vale como UTF-8.
 * @param {Uint8Array} bytes
 * @param {string} rotulo
 */
function decodificar (bytes, rotulo) {
  try {
    return new TextDecoder(rotulo).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}
