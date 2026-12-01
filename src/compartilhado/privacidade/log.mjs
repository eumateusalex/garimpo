// O log do motor: uma linha de JSON por evento, e só o que a lista branca deixa.
// Lista negra vazaria o campo novo até alguém lembrar; aqui o campo novo some
// até alguém decidir que ele pode sair. E a chave permitida também não basta:
// o valor é conferido, porque um descuido de quem chama põe telefone, @ ou nome
// de negócio justamente numa chave que parece segura.
import { ErroGarimpo, CODIGOS } from '../erros.mjs'

/**
 * @typedef {object} Log
 * @property {(evento: string, campos?: Record<string, unknown>) => void} info
 * @property {(evento: string, campos?: Record<string, unknown>) => void} aviso
 * @property {(evento: string, campos?: Record<string, unknown>) => void} erro
 */

// Rótulo: minúsculo, sem espaço, sem acento, sem arroba.
const ROTULO = /^[a-z0-9_.:-]{1,64}$/
// Quem tem oito dígitos seguidos ou nenhuma letra pode ser telefone.
const SEQUENCIA_DE_TELEFONE = /\d{8}/
const TEM_LETRA = /[a-z]/

const NOME_DE_HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/
const PORTA = /^\d{1,5}$/
const INSTANTE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

// Janela de milissegundos que um instante plausível ocupa (2001 a 2100).
const EPOCA_MINIMA = 1.0e12
const EPOCA_MAXIMA = 4.1e12

/** @param {unknown} v */
function eRotulo (v) {
  return typeof v === 'string' && ROTULO.test(v)
}

/** @param {unknown} v */
function eRotuloSemPinta (v) {
  return eRotulo(v) && TEM_LETRA.test(/** @type {string} */ (v)) && !SEQUENCIA_DE_TELEFONE.test(/** @type {string} */ (v))
}

/** @param {unknown} v */
function eHost (v) {
  if (typeof v !== 'string') return false
  const [nome, porta, ...resto] = v.split(':')
  if (resto.length > 0 || (porta !== undefined && !PORTA.test(porta))) return false
  return nome === 'localhost' || IPV4.test(nome) || NOME_DE_HOST.test(nome)
}

/**
 * @param {number} minimo
 * @param {number} maximo
 * @param {boolean} inteiro
 * @returns {(v: unknown) => boolean}
 */
function numeroEntre (minimo, maximo, inteiro) {
  return (v) => typeof v === 'number' && Number.isFinite(v) && v >= minimo && v <= maximo &&
    (!inteiro || Number.isInteger(v))
}

/** @param {unknown} v */
function eInstante (v) {
  if (typeof v === 'string') return INSTANTE_ISO.test(v) && !Number.isNaN(Date.parse(v))
  return numeroEntre(EPOCA_MINIMA, EPOCA_MAXIMA, true)(v)
}

/**
 * As chaves que podem sair, na ordem em que saem, cada uma com a conferência do
 * seu valor. Acrescentar uma chave aqui é decidir que ela nunca leva dado pessoal.
 * @type {Array<[string, (v: unknown) => boolean]>}
 */
const LISTA_BRANCA = [
  ['negocioId', eRotuloSemPinta],
  ['etapa', eRotuloSemPinta],
  ['host', eHost],
  ['status', numeroEntre(100, 599, true)],
  ['ms', numeroEntre(0, 1e8, false)],
  ['tentativa', numeroEntre(0, 20, true)],
  ['codigo', eRotuloSemPinta],
  ['contagem', numeroEntre(0, 1e6, true)],
  ['pausaAte', eInstante]
]

/**
 * @param {Record<string, unknown>} campos
 * @returns {{ saida: Record<string, unknown>, descartados: number }}
 */
function filtrar (campos) {
  /** @type {Record<string, unknown>} */
  const saida = {}
  const permitidas = new Set()
  let descartados = 0
  for (const [chave, confere] of LISTA_BRANCA) {
    permitidas.add(chave)
    if (!Object.hasOwn(campos, chave)) continue
    const valor = campos[chave]
    if (!confere(valor)) {
      descartados += 1
      continue
    }
    saida[chave] = chave === 'pausaAte' && typeof valor === 'number' ? new Date(valor).toISOString() : valor
  }
  for (const chave of Object.keys(campos)) {
    if (!permitidas.has(chave)) descartados += 1
  }
  return { saida, descartados }
}

/**
 * @param {{ escrever: (linha: string) => void, execId: string, agora?: () => number }} opcoes
 *   `escrever` recebe cada linha pronta; `agora` devolve milissegundos (relógio injetado nos testes)
 * @returns {Log}
 */
export function criarLog ({ escrever, execId, agora = Date.now }) {
  if (typeof escrever !== 'function') {
    throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o log precisa de uma função que escreva a linha')
  }
  if (!eRotulo(execId)) {
    throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o id da execução precisa ser um rótulo em minúsculo')
  }

  /**
   * @param {'info' | 'aviso' | 'erro'} nivel
   * @param {string} evento
   * @param {Record<string, unknown>} [campos]
   */
  const emitir = (nivel, evento, campos) => {
    const simples = typeof campos === 'object' && campos !== null && !Array.isArray(campos)
    const { saida, descartados } = filtrar(simples ? /** @type {Record<string, unknown>} */ (campos) : {})
    const eventoLimpo = eRotuloSemPinta(evento) ? evento : 'evento_invalido'
    const perdidos = descartados + (eventoLimpo === evento ? 0 : 1)
    const linha = {
      t: new Date(agora()).toISOString(),
      nivel,
      evento: eventoLimpo,
      execId,
      ...saida,
      ...(perdidos > 0 ? { descartados: perdidos } : {})
    }
    escrever(JSON.stringify(linha))
  }

  return {
    info: (evento, campos) => emitir('info', evento, campos),
    aviso: (evento, campos) => emitir('aviso', evento, campos),
    erro: (evento, campos) => emitir('erro', evento, campos)
  }
}
