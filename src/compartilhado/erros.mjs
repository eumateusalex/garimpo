export const CODIGOS = Object.freeze({
  ENTRADA_INVALIDA: 'ENTRADA_INVALIDA',
  TRAVADO: 'TRAVADO',
  FORMATO_MUDOU: 'FORMATO_MUDOU',
  BLOQUEIO: 'BLOQUEIO'
})

const OMITIDO = '[omitido]'

/**
 * A mensagem de erro vai para o terminal, para o log e para o relatório. Como
 * nem todo chamador lembra de não colar dado de negócio nela, o que parece e-mail,
 * arroba ou telefone sai antes de a mensagem existir.
 * @param {string} texto
 */
function semDadoPessoal (texto) {
  return String(texto)
    .replace(/\S*@\S*/g, OMITIDO)
    .replace(/\+?\d[\d\s().-]{6,}\d/g, OMITIDO)
}

export class ErroGarimpo extends Error {
  /**
   * @param {string} codigo um dos CODIGOS
   * @param {string} mensagem sem dado pessoal; o que parecer dado sai
   * @param {Record<string, unknown>} [detalhe] contexto para quem trata o erro, também sem dado pessoal
   */
  constructor (codigo, mensagem, detalhe = {}) {
    if (!Object.hasOwn(CODIGOS, codigo)) {
      throw new TypeError('código de erro fora do contrato')
    }
    super(semDadoPessoal(mensagem))
    this.name = 'ErroGarimpo'
    this.codigo = codigo
    this.detalhe = detalhe
  }
}

/**
 * O erro de entrada inválida, o mais comum: a mensagem diz o que a pessoa precisa corrigir.
 * @param {string} mensagem
 */
export const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)
