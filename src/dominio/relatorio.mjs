// O relatório da execução: o que ela faz questão de dizer, sem nenhum dado pessoal. O veredito
// sai do motivo: sem motivo é completo; cancelamento, formato que mudou e erro abortam; o resto
// (bloqueio, consulta que falhou) deixa parcial, com o que deu para colher.

const ABORTA = new Set(['cancelado', 'formato-mudou', 'erro'])

/** @param {number | string | null | undefined} instante */
const comoIso = (instante) => {
  if (instante === null || instante === undefined) return null
  return new Date(typeof instante === 'number' ? instante : Date.parse(instante)).toISOString()
}

/**
 * @param {object} entrada
 * @param {string} entrada.execId
 * @param {number | string} entrada.inicio epoch em ms ou instante ISO
 * @param {number | string | null} [entrada.fim]
 * @param {string | null} [entrada.motivo] por que não foi completo, quando não foi
 * @param {Record<string, number>} entrada.etapas contagens por etapa
 * @param {Record<string, import('../compartilhado/tipos.mjs').RelatorioDoHost>} entrada.hosts
 * @param {import('../compartilhado/tipos.mjs').RelatorioDaConsulta[]} entrada.consultas
 * @returns {import('../compartilhado/tipos.mjs').Relatorio}
 */
export function montarRelatorio ({ execId, inicio, fim = null, motivo = null, etapas, hosts, consultas }) {
  const falhou = consultas.some((c) => c.motivo === 'falha')
  const porQue = motivo ?? (falhou ? 'consulta-falhou' : null)
  const veredito = porQue === null ? 'completo' : ABORTA.has(porQue) ? 'abortado' : 'parcial'
  return {
    execId,
    inicio: /** @type {string} */ (comoIso(inicio)),
    fim: comoIso(fim),
    veredito,
    etapas: { ...etapas },
    hosts: structuredClone(hosts),
    consultasVazias: consultas.filter((c) => c.vazia).length,
    motivo: porQue,
    consultas: consultas.map((c) => ({ ...c }))
  }
}
