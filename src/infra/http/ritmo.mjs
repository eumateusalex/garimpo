// O ritmo de saída dos pedidos, host a host: intervalo mínimo com variação, teto
// de concorrência por host e global, e um atraso que só cresce quando o host
// reclama. Intervalo fixo sincroniza e não se adapta; balde de fichas permite
// rajada, que é o que dispara o bloqueio de quem conta por janela.

/**
 * O relógio entra por parâmetro para o teste não esperar de verdade.
 * @typedef {{ agora: () => number, dormir: (ms: number, sinal?: AbortSignal) => Promise<void> }} Relogio
 */

/** @typedef {'ok' | 'falha' | 'neutro'} ResultadoDoPedido */

const VARIACAO = 0.3
const TETO_DO_FATOR = 8
const SUCESSOS_PARA_RECUAR = 10

/** @returns {Relogio} */
export function relogioReal () {
  return {
    agora: () => Date.now(),
    dormir: (ms, sinal) => new Promise((resolver, rejeitar) => {
      if (sinal?.aborted) {
        rejeitar(sinal.reason)
        return
      }
      const aoAbortar = () => {
        clearTimeout(temporizador)
        rejeitar(sinal?.reason)
      }
      const temporizador = setTimeout(() => {
        sinal?.removeEventListener('abort', aoAbortar)
        resolver()
      }, ms)
      sinal?.addEventListener('abort', aoAbortar, { once: true })
    })
  }
}

/**
 * Um semáforo cuja fila aceita cancelamento: quem desiste sai da fila sem
 * segurar a vaga de ninguém.
 * @param {number} limite
 */
function criarSemaforo (limite) {
  let ativos = 0
  /** @type {Array<() => void>} */
  const fila = []

  /** Devolve a vaga: ela passa direto para o próximo da fila, sem nunca ficar livre no meio. */
  function devolver () {
    const proximo = fila.shift()
    if (proximo) proximo()
    else ativos -= 1
  }

  return {
    /** @param {AbortSignal} [sinal] */
    adquirir (sinal) {
      return new Promise((resolver, rejeitar) => {
        if (sinal?.aborted) {
          rejeitar(sinal.reason)
          return
        }
        if (ativos < limite) {
          ativos += 1
          resolver(devolver)
          return
        }
        const entrar = () => {
          sinal?.removeEventListener('abort', desistir)
          resolver(devolver)
        }
        const desistir = () => {
          fila.splice(fila.indexOf(entrar), 1)
          rejeitar(sinal?.reason)
        }
        fila.push(entrar)
        sinal?.addEventListener('abort', desistir, { once: true })
      })
    }
  }
}

/**
 * @param {object} opcoes
 * @param {Relogio} opcoes.relogio
 * @param {() => number} opcoes.sorteio devolve um número em [0, 1]
 * @param {number} [opcoes.intervaloMs] intervalo mínimo padrão entre dois pedidos ao mesmo host
 * @param {number} [opcoes.concorrenciaPorHost]
 * @param {number} [opcoes.concorrenciaGlobal]
 * @param {Record<string, { intervaloMs?: number, concorrencia?: number }>} [opcoes.hosts] ajuste por host
 */
export function criarRitmo ({
  relogio, sorteio, intervaloMs = 1000, concorrenciaPorHost = 1, concorrenciaGlobal = Infinity, hosts = {}
}) {
  const global = criarSemaforo(concorrenciaGlobal)
  /** @type {Map<string, ReturnType<typeof novoEstado>>} */
  const estados = new Map()

  /** @param {string} host */
  function novoEstado (host) {
    return {
      base: hosts[host]?.intervaloMs ?? intervaloMs,
      semaforo: criarSemaforo(hosts[host]?.concorrencia ?? concorrenciaPorHost),
      proximo: 0,
      ultimoInicio: 0,
      variacao: 1,
      fator: 1,
      sucessos: 0
    }
  }

  /** @param {string} host */
  function estadoDe (host) {
    let estado = estados.get(host)
    if (!estado) {
      estado = novoEstado(host)
      estados.set(host, estado)
    }
    return estado
  }

  /** @param {ReturnType<typeof novoEstado>} estado */
  const intervaloComVariacao = (estado) => Math.round(estado.base * estado.fator * estado.variacao)

  /**
   * @param {ReturnType<typeof novoEstado>} estado
   * @param {ResultadoDoPedido} resultado
   */
  function adaptar (estado, resultado) {
    if (resultado === 'falha') {
      estado.fator = Math.min(TETO_DO_FATOR, estado.fator * 2)
      estado.sucessos = 0
      // o próximo pedido espera o intervalo novo a contar de agora, não do início do que falhou
      estado.proximo = Math.max(estado.proximo, relogio.agora() + intervaloComVariacao(estado))
    } else if (resultado === 'ok') {
      estado.sucessos += 1
      if (estado.sucessos >= SUCESSOS_PARA_RECUAR) {
        estado.sucessos = 0
        estado.fator = Math.max(1, estado.fator / 2)
      }
    }
  }

  return {
    /**
     * Espera a vez do host e devolve a função que se chama quando o pedido
     * termina, com o resultado dele: é assim que o atraso aprende.
     * @param {string} host
     * @param {AbortSignal} [sinal]
     * @returns {Promise<(resultado: ResultadoDoPedido) => void>}
     */
    async esperar (host, sinal) {
      const estado = estadoDe(host)
      const devolverDoHost = await estado.semaforo.adquirir(sinal)
      /** @type {() => void} */
      let devolverGlobal = () => {}
      try {
        const inicio = Math.max(relogio.agora(), estado.proximo)
        estado.ultimoInicio = inicio
        estado.variacao = 1 + (2 * sorteio() - 1) * VARIACAO
        estado.proximo = inicio + intervaloComVariacao(estado)
        const espera = inicio - relogio.agora()
        if (espera > 0) await relogio.dormir(espera, sinal)
        devolverGlobal = await global.adquirir(sinal)
      } catch (erro) {
        devolverDoHost()
        throw erro
      }
      let terminou = false
      return (resultado) => {
        if (terminou) return
        terminou = true
        devolverGlobal()
        adaptar(estado, resultado)
        devolverDoHost()
      }
    },

    /** @param {string} host */
    intervaloAtual (host) {
      const estado = estadoDe(host)
      return estado.base * estado.fator
    }
  }
}
