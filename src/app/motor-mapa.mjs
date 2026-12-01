// A leitura do mapa no motor: uma consulta do primeiro pedido ao último, a pausa e a repetição
// depois de um bloqueio, o diário de cada consulta para a retomada e o controle que confirma a
// suspeita de bloqueio silencioso (oito consultas vazias seguidas). Quem guarda o lugar lido é o
// motor, pelo `absorver` que ele passa; aqui só se anda pelas consultas.
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { chaveDoDiario } from '../infra/diario.mjs'
import { PAUSA_TETO_MS } from '../infra/http/cliente.mjs'
import { anexarLugares } from '../infra/saida.mjs'
import { CONTROLE_DO_MAPA } from './motor-opcoes.mjs'

const VAZIAS_PARA_CONTROLE = 8
const MARGEM_DA_PAUSA_MS = 1000

/** Para a busca por um motivo que não é erro de quem chamou. */
export class Parada extends Error {
  /** @param {string} motivo */
  constructor (motivo) {
    super(motivo)
    this.motivo = motivo
  }
}

/** @param {unknown} erro @param {string} codigo */
export const ehErro = (erro, codigo) => erro instanceof ErroGarimpo && erro.codigo === codigo

/**
 * @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {import('../dominio/consultas.mjs').ConsultaDoRamo} ConsultaDoRamo
 * @typedef {import('../dominio/consultas.mjs').Caixa} Caixa
 * @typedef {{ lat: number, lng: number }} Ponto
 */

/**
 * @param {object} entrada
 * @param {ReturnType<typeof import('../infra/fontes/maps.mjs').criarFonteDoMapa>} entrada.fonte
 * @param {Map<string, Negocio>} entrada.lugares os lugares que a execução conhece
 * @param {(lugar: Negocio, de: { ramo: string, consulta: string, centro: Ponto }) => Promise<Negocio>} entrada.absorver guarda o lugar e devolve a leitura desta vez
 * @param {Awaited<ReturnType<typeof import('../infra/diario.mjs').abrirDiario>>} entrada.diario
 * @param {(codigo: string, mensagem: string) => Promise<void>} entrada.aviso
 * @param {(evento: any) => Promise<void>} entrada.progresso
 * @param {{ dormir: (ms: number, sinal?: AbortSignal) => Promise<void> }} entrada.relogio
 * @param {() => number} entrada.agora
 * @param {string} entrada.pasta
 * @param {number} entrada.total quantas consultas a execução faz
 * @param {AbortSignal} entrada.sinal
 */
export function criarLeitorDoMapa ({ fonte, lugares, absorver, diario, aviso, progresso, relogio, agora, pasta, total, sinal }) {
  /** @type {import('../compartilhado/tipos.mjs').RelatorioDaConsulta[]} */
  const entradas = []
  let retomadas = 0
  let bloqueiosSeguidos = 0
  let vaziasSeguidas = 0
  let feitas = 0

  async function controleResponde () {
    for await (const e of fonte.buscarConsulta({ consulta: CONTROLE_DO_MAPA.consulta, visao: CONTROLE_DO_MAPA.visao, sinal, semCache: true })) {
      if (e.tipo === 'lugar') return true
      if (e.tipo === 'falha') return false
    }
    return false
  }

  /**
   * Uma consulta, do primeiro pedido ao último: devolve a linha do relatório. Na célula
   * (com caixa), o lugar de fora da caixa não se guarda: a pergunta dela era sobre a área.
   * @param {ConsultaDoRamo} c
   * @param {Caixa | undefined} daCelula
   * @param {Ponto} centro
   * @param {(id: string) => boolean} conhecido
   * @param {Set<string>} novos onde se anota o lugar que esta consulta trouxe pela primeira vez
   */
  async function lerConsulta (c, daCelula, centro, conhecido, novos) {
    /** @type {Negocio[]} */
    const lidos = []
    let falhou = false
    /** @type {any} */
    let fim = null
    try {
      const busca = daCelula === undefined
        ? fonte.buscarConsulta({ consulta: c.consulta, visao: c.visao, sinal })
        : fonte.buscarConsulta({ consulta: c.consulta, visao: c.visao, caixa: daCelula, sinal, conhecido })
      for await (const e of busca) {
        if (e.tipo === 'lugar') {
          if (daCelula === undefined || e.dentroDaCaixa) {
            const lugar = /** @type {Negocio} */ (e.lugar)
            if (!lugares.has(lugar.id)) novos.add(lugar.id)
            lidos.push(await absorver(lugar, { ramo: c.ramo, consulta: c.consulta, centro }))
          }
        } else if (e.tipo === 'falha') falhou = true
        else fim = e
      }
    } finally {
      await anexarLugares(pasta, lidos)
    }
    return { ramo: c.ramo, tipo: c.tipo, paginas: fim.paginas, motivo: falhou ? 'falha' : fim.motivo, lugares: fim.lugares, vazia: fim.lugares === 0 && !falhou }
  }

  /**
   * Um bloqueio espera a pausa e tenta a mesma consulta; o segundo seguido, ou a pausa acima do
   * teto, para a busca (docs/adr/0010). O que a execução já conhecia é o de antes da primeira
   * tentativa: o que ela mesma leu (e o cache devolve de novo) não conta como página sem novos.
   * @param {ConsultaDoRamo} c
   * @param {Caixa | undefined} caixa
   * @param {Ponto} centro
   */
  async function lerComPausa (c, caixa, centro) {
    // as consultas correm uma de cada vez: o conhecido é o que já estava antes desta, e só o
    // novo se anota, em vez de copiar todos os lugares a cada consulta
    /** @type {Set<string>} */
    const novos = new Set()
    const conhecido = (/** @type {string} */ id) => lugares.has(id) && !novos.has(id)
    for (;;) {
      try {
        const entrada = await lerConsulta(c, caixa, centro, conhecido, novos)
        bloqueiosSeguidos = 0
        return entrada
      } catch (erro) {
        if (sinal.aborted || !ehErro(erro, CODIGOS.BLOQUEIO)) throw erro
        bloqueiosSeguidos += 1
        const pausa = Math.max(0, Date.parse(String(/** @type {ErroGarimpo} */ (erro).detalhe.pausaAte)) - agora())
        if (pausa > PAUSA_TETO_MS) await aviso('pausa-longa', 'o mapa bloqueou e pediu uma pausa maior que o teto de 15 minutos: a busca para em vez de esperar')
        if (bloqueiosSeguidos >= 2 || pausa > PAUSA_TETO_MS) throw new Parada('mapa-bloqueado')
        await aviso('bloqueio-do-mapa', 'o mapa bloqueou os pedidos; esperando a pausa e tentando de novo uma vez')
        await relogio.dormir(pausa + MARGEM_DA_PAUSA_MS, sinal)
      }
    }
  }

  /**
   * Uma consulta da execução: pula a que o diário já tem, registra a que terminou ou falhou,
   * avisa o progresso e confere o controle depois de vazias demais.
   * @param {ConsultaDoRamo} c
   * @param {Caixa | undefined} caixa
   * @param {Ponto} centro
   */
  async function fazer (c, caixa, centro) {
    sinal.throwIfAborted()
    const chave = chaveDoDiario('c', JSON.stringify([c.consulta, c.visao]))
    const retomada = diario.concluido('consulta', chave)
    const entrada = retomada
      ? { ramo: c.ramo, tipo: c.tipo, paginas: 0, motivo: 'retomada', lugares: 0, vazia: false }
      : await lerComPausa(c, caixa, centro)
    if (retomada) retomadas += 1
    else if (entrada.motivo === 'falha') {
      await diario.registrar({ tipo: 'falha', chave, estado: 'consulta' })
      await aviso('consulta-falhou', `uma consulta de ${c.ramo} não terminou (o serviço não respondeu direito); o resto segue`)
    } else await diario.registrar({ tipo: 'consulta', chave, estado: 'completa' })
    entradas.push(entrada)
    feitas += 1
    await progresso({ tipo: 'progresso', ramo: c.ramo, consulta: c.tipo, feitas, total, negocios: lugares.size })
    if (retomada) return
    vaziasSeguidas = entrada.vazia ? vaziasSeguidas + 1 : 0
    if (vaziasSeguidas >= VAZIAS_PARA_CONTROLE) {
      if (!(await controleResponde())) {
        await aviso('suspeita-de-bloqueio', 'oito consultas seguidas vieram vazias e a consulta de controle também: o mapa deve estar bloqueando')
        throw new Parada('mapa-bloqueado')
      }
      vaziasSeguidas = 0
    }
  }

  return { fazer, entradas, retomadas: () => retomadas }
}
