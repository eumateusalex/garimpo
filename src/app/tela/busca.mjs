// A busca em andamento: chama a função de busca (a porta pública do motor), numera cada
// evento e entrega a quem ouve. Quem conecta depois recebe o que já passou da busca atual,
// a partir do último id que viu, e segue ao vivo. Uma busca por vez.
//
// Os eventos do motor passam como saem, menos o caminho da pasta (vai o nome) e a etapa
// (o tipo do evento já diz qual é). A tela acrescenta três: `inicio` (o nome da pasta e as
// opções), `erro` (o código e a mensagem do erro que subiu do motor) e `encerrada`, sempre o
// último. O terminal recebe só o nome da pasta, contagem e veredito: dado de negócio, nunca.
import { join } from 'node:path'

import { ErroGarimpo } from '../../compartilhado/erros.mjs'
import { gravarBusca, idsNoFiltro } from './anteriores.mjs'
import { nomeDaPasta } from './opcoes.mjs'

/**
 * @typedef {(opcoes: any) => AsyncIterable<any>} Garimpar
 * @typedef {{ id: number, dados: Record<string, unknown> }} EventoNumerado
 * @typedef {(evento: EventoNumerado) => void} Ouvinte
 */

/** Uma busca já roda: a tela não começa outra. */
export class BuscaOcupada extends Error {}

/**
 * O evento do motor como vai ao navegador.
 * @param {any} evento
 * @param {string} nome
 */
function traduzir (evento, nome) {
  const { pasta, ...resto } = evento
  delete resto.etapa
  return pasta === undefined ? resto : { ...resto, nome }
}

/**
 * @param {object} opcoes
 * @param {Garimpar} opcoes.garimpar
 * @param {string} opcoes.saida a pasta de saída, onde cada busca ganha a sua
 * @param {(texto: string) => void} opcoes.dizer o terminal
 * @param {() => Date} [opcoes.agora]
 */
export function criarBuscas ({ garimpar, saida, dizer, agora = () => new Date() }) {
  let proximoId = 1
  /** @type {EventoNumerado[]} os eventos da busca atual */
  let eventos = []
  /** @type {Set<Ouvinte>} */
  const ouvintes = new Set()
  /** @type {{ nome: string, controlador: AbortController, fim: Promise<void> } | null} */
  let rodando = null

  /** @param {Record<string, unknown>} dados */
  function publicar (dados) {
    const evento = { id: proximoId++, dados }
    eventos.push(evento)
    for (const ouvinte of ouvintes) ouvinte(evento)
  }

  /**
   * @param {import('../motor-opcoes.mjs').OpcoesDaPorta} opcoes
   * @param {string} nome
   * @param {boolean} retomada
   * @param {AbortController} controlador
   */
  async function rodar (opcoes, nome, retomada, controlador) {
    const pasta = join(saida, nome)
    let guardou = retomada
    try {
      // um cache só para todas as buscas da tela, o mesmo da linha de comando sem --saida
      for await (const evento of garimpar({ ...opcoes, saida: pasta, cache: join(saida, '.cache'), sinal: controlador.signal })) {
        // as opções se guardam quando o motor já aceitou a busca e preparou a pasta
        if (!guardou) {
          await gravarBusca(pasta, opcoes, agora())
          guardou = true
        }
        if (evento?.tipo === 'fim') {
          const e = evento.relatorio?.etapas ?? {}
          dizer(`busca ${nome}: negócios: ${e.negocios ?? 0}, veredito: ${evento.relatorio?.veredito}`)
          publicar({ ...traduzir(evento, nome), noFiltro: await idsNoFiltro(pasta) })
        } else publicar(traduzir(evento, nome))
      }
    } catch (erro) {
      // a mensagem do erro inesperado pode trazer pedaço de página de terceiro: fica só o nome dele
      const nosso = erro instanceof ErroGarimpo
      const mensagem = nosso ? erro.message : 'um erro inesperado parou a busca'
      dizer(`busca ${nome}: ${nosso ? mensagem : `erro inesperado (${erro instanceof Error ? erro.name : typeof erro})`}`)
      publicar({ tipo: 'erro', codigo: nosso ? erro.codigo : 'ERRO', mensagem })
    } finally {
      rodando = null
      publicar({ tipo: 'encerrada', nome })
    }
  }

  return {
    /**
     * Começa uma busca. Sem `nome`, a pasta é nova; com ele, é a retomada daquela pasta.
     * @param {import('../motor-opcoes.mjs').OpcoesDaPorta} opcoes
     * @param {string} [nome]
     * @returns {string} o nome da pasta
     */
    iniciar (opcoes, nome) {
      if (rodando !== null) throw new BuscaOcupada('já há uma busca rodando: espere ela acabar ou cancele')
      const retomada = nome !== undefined
      const pasta = nome ?? nomeDaPasta(opcoes.cidade, opcoes.uf, agora())
      const controlador = new AbortController()
      eventos = []
      dizer(`busca ${pasta}: ${retomada ? 'retomada' : 'começou'}`)
      publicar({ tipo: 'inicio', nome: pasta, opcoes, retomada })
      rodando = { nome: pasta, controlador, fim: Promise.resolve() }
      rodando.fim = rodar(opcoes, pasta, retomada, controlador)
      return pasta
    },

    /** Cancela a busca que roda; false se não há. */
    cancelar () {
      if (rodando === null) return false
      rodando.controlador.abort()
      return true
    },

    /** O nome da busca que roda, ou null. */
    get rodando () {
      return rodando?.nome ?? null
    },

    /**
     * Entrega os eventos da busca atual com id acima de `desde` e os que vierem depois.
     * @param {number} desde
     * @param {Ouvinte} ouvinte
     * @returns {() => void} para de ouvir
     */
    ouvir (desde, ouvinte) {
      for (const evento of eventos) if (evento.id > desde) ouvinte(evento)
      ouvintes.add(ouvinte)
      return () => ouvintes.delete(ouvinte)
    },

    /** Cancela o que roda e espera o motor gravar. */
    async fechar () {
      const atual = rodando
      if (atual === null) return
      atual.controlador.abort()
      await atual.fim
    }
  }
}
