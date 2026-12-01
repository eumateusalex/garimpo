// As etapas do motor e o que elas somam ao relatório. Montar as piscinas, entregar o negócio a
// cada uma e contar o que cada uma fez moram aqui para o motor ficar só com o fluxo da busca.
import { ErroGarimpo } from '../compartilhado/erros.mjs'
import { contagensDoInstagram, contagensDoMapa, contagensDoSite } from '../dominio/contagens.mjs'
import { chaveDoDiario } from '../infra/diario.mjs'
import { criarPiscina } from './motor-fila.mjs'

/**
 * @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {import('./motor-fila.mjs').Etapa} Etapa
 * @typedef {ReturnType<typeof criarPiscina>} Piscina
 */

/**
 * Uma piscina por etapa: o que a etapa lê se junta ao negócio que o motor guarda e sai como evento.
 * A etapa que depende de outra (`depoisDe`) só recebe o negócio quando a outra termina, ou falha: o
 * que a primeira somou (o @ do site, por exemplo) já está no negócio que a segunda lê. Quem
 * depende de etapa que o negócio não passa, ou que não está ligada, recebe o negócio direto.
 * @param {object} opcoes
 * @param {Etapa[]} opcoes.etapas
 * @param {Map<string, Negocio>} opcoes.lugares
 * @param {{ empurrar: (evento: any) => Promise<void> }} opcoes.fila
 * @param {AbortSignal} opcoes.sinal
 * @param {{ registrar: (evento: { tipo: 'falha', chave: string, estado: string }) => Promise<void> }} opcoes.diario onde a falha de uma etapa fica, com dono
 * @param {import('../compartilhado/privacidade/log.mjs').Log} opcoes.log
 * @param {(codigo: string, mensagem: string) => Promise<void>} opcoes.aviso
 * @returns {{ piscinas: Piscina[], alimentar: (negocio: Negocio) => void, parar: () => void, drenar: () => Promise<void>, motivo: () => string | null }}
 */
export function criarPiscinas ({ etapas, lugares, fila, sinal, diario, log, aviso }) {
  /** @type {Piscina[]} */
  const piscinas = []
  // depois de um erro da busca, o que ainda termina não alimenta a etapa seguinte
  let parada = false
  /** As etapas que já avisaram a primeira falha: as outras só entram na contagem do relatório. */
  const avisadas = new Set()
  /** @param {Etapa} etapa @param {Negocio} negocio */
  const seguir = (etapa, negocio) => {
    if (sinal.aborted || parada) return
    const atual = lugares.get(negocio.id) ?? negocio
    for (const p of piscinas) if (p.etapa.depoisDe === etapa.nome && p.etapa.aceita(atual)) p.empurrar(atual)
  }
  for (const etapa of etapas) {
    piscinas.push(criarPiscina(
      etapa,
      async (negocio, resultado) => {
        if (etapa.juntar) lugares.set(negocio.id, etapa.juntar(lugares.get(negocio.id) ?? negocio, resultado))
        await fila.empurrar({ tipo: etapa.evento ?? 'etapa', etapa: etapa.nome, id: negocio.id, resultado })
        seguir(etapa, negocio)
      },
      async (negocio, erro) => {
        if (sinal.aborted) return // o que a parada interrompeu não é falha da etapa
        // o código, nunca a mensagem, que pode carregar dado; o id sai em hash, como no diário
        const codigo = erro instanceof ErroGarimpo ? erro.codigo.toLowerCase() : 'inesperado'
        const chave = chaveDoDiario('l', negocio.id)
        log.aviso('motor.etapa_falhou', { etapa: etapa.nome, negocioId: chave, codigo })
        // o diário que não grava não pode virar rejeição solta: a busca segue e o log diz
        await diario.registrar({ tipo: 'falha', chave, estado: etapa.nome })
          .catch(() => log.aviso('motor.diario_falhou', { etapa: etapa.nome, codigo }))
        if (!avisadas.has(etapa.nome)) {
          avisadas.add(etapa.nome)
          await aviso('etapa-falhou', `a etapa ${etapa.nome} falhou num negócio; a busca segue, e o relatório conta as falhas`)
        }
        seguir(etapa, negocio)
      }
    ))
  }
  /** Os negócios já entregues: cada um entra nas etapas uma vez só por execução. */
  const entregues = new Set()
  return {
    piscinas,
    /**
     * Entrega o negócio às etapas que não esperam por outra que ele ainda vai passar. O mesmo
     * negócio entregue de novo não entra outra vez.
     * @param {Negocio} negocio
     */
    alimentar (negocio) {
      if (parada || entregues.has(negocio.id)) return
      entregues.add(negocio.id)
      for (const p of piscinas) {
        if (!p.etapa.aceita(negocio)) continue
        const antes = piscinas.find((q) => q.etapa.nome === p.etapa.depoisDe)
        if (antes !== undefined && antes.etapa.aceita(negocio)) continue
        p.empurrar(negocio)
      }
    },
    /** Para de alimentar as etapas e esvazia o que esperava: o que está em voo termina sem seguir adiante. */
    parar () {
      parada = true
      for (const p of piscinas) p.cancelar()
    },
    /** Espera todas ficarem ociosas, na ordem: quem depende de outra só recebe depois que a outra termina. */
    async drenar () {
      for (const p of piscinas) await p.ocioso()
    },
    /** O primeiro motivo que uma etapa deu para a execução sair parcial, ou null. */
    motivo: () => piscinas.map((p) => p.etapa.motivo?.() ?? null).find((m) => m !== null) ?? null
  }
}

/**
 * As contagens da execução que vão para o relatório.
 * @param {object} entrada
 * @param {Negocio[]} entrada.final
 * @param {{ lerSite: boolean, instagram: boolean }} entrada.ligadas
 * @param {number} entrada.consultas
 * @param {number} entrada.retomadas
 * @param {Piscina[]} entrada.piscinas
 * @param {Record<string, { pedidos: number }>} entrada.hosts
 * @returns {Record<string, number>}
 */
export function contagensDoRelatorio ({ final, ligadas, consultas, retomadas, piscinas, hosts }) {
  /** @type {Record<string, number>} */
  const etapas = {
    ...contagensDoMapa(final),
    consultas,
    consultasRetomadas: retomadas,
    pedidos: Object.values(hosts).reduce((soma, h) => soma + h.pedidos, 0)
  }
  for (const p of piscinas) {
    const { feitas, falhas } = p.contagem()
    etapas[p.etapa.nome] = feitas
    etapas[`${p.etapa.nome}Falhas`] = falhas
  }
  if (ligadas.lerSite) Object.assign(etapas, contagensDoSite(final))
  if (ligadas.instagram) Object.assign(etapas, contagensDoInstagram(final))
  return etapas
}
