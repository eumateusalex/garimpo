// Relógio, sorteio e fetch falsos para os testes. Não é teste (não termina em
// .test.mjs): é o que os testes de ritmo, de cliente e de fontes importam.

/** Quanto tempo real o relógio falso espera por disco antes de dizer que o código parou. */
const ESPERA_REAL_MS = 500

/** Um instante redondo, em milissegundos, para o `Date.parse` dos cabeçalhos bater. */
export const INICIO = Date.UTC(2026, 10, 8, 12, 0, 0)

/**
 * Relógio virtual: o tempo só anda quando o teste manda. `dormir` registra um
 * temporizador que fica pendente; `rodar` solta as promessas do código sob teste
 * e, quando tudo o que ele pode fazer sem esperar já foi feito, avança o relógio
 * até o próximo temporizador.
 * @param {number} [inicio]
 */
export function criarRelogioFalso (inicio = INICIO) {
  let tempo = inicio
  /** @type {Array<{ em: number, resolver: () => void }>} */
  let temporizadores = []
  /** @type {number[]} */
  const dormidas = []

  /** @param {number} ms @param {AbortSignal} [sinal] */
  function dormir (ms, sinal) {
    return new Promise((resolver, rejeitar) => {
      if (sinal?.aborted) {
        rejeitar(sinal.reason)
        return
      }
      dormidas.push(ms)
      const temporizador = { em: tempo + ms, resolver: () => resolver(undefined) }
      temporizadores.push(temporizador)
      sinal?.addEventListener('abort', () => {
        temporizadores = temporizadores.filter((t) => t !== temporizador)
        rejeitar(sinal.reason)
      }, { once: true })
    })
  }

  async function soltar () {
    for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r))
  }

  /**
   * @template T
   * @param {Promise<T>} promessa
   * @returns {Promise<T>}
   */
  async function rodar (promessa) {
    let acabou = false
    /** @type {{ ok: boolean, valor?: any, erro?: any }} */
    let resultado = { ok: true }
    promessa.then(
      (valor) => { acabou = true; resultado = { ok: true, valor } },
      (erro) => { acabou = true; resultado = { ok: false, erro } }
    )
    for (let voltas = 0; voltas < 10000; voltas += 1) {
      await soltar()
      if (acabou) break
      if (temporizadores.length === 0) {
        // Sem temporizador, o que falta pode ser disco de verdade: espera um pouco de tempo real antes de desistir.
        for (let ms = 0; ms < ESPERA_REAL_MS && !acabou && temporizadores.length === 0; ms += 2) {
          await new Promise((resolver) => setTimeout(resolver, 2))
        }
        if (acabou) break
        if (temporizadores.length === 0) throw new Error('o código sob teste parou esperando algo que não é o relógio')
      }
      temporizadores.sort((a, b) => a.em - b.em)
      const [proximo] = temporizadores
      temporizadores = temporizadores.slice(1)
      tempo = Math.max(tempo, proximo.em)
      proximo.resolver()
    }
    if (!acabou) throw new Error('o código sob teste não terminou')
    if (!resultado.ok) throw resultado.erro
    return resultado.valor
  }

  return {
    agora: () => tempo,
    dormir,
    dormidas,
    rodar,
    soltar,
    /** @param {number} ms */
    avancar (ms) { tempo += ms },
    pendentes: () => temporizadores.length
  }
}

/**
 * Sorteio que devolve os valores dados, em ordem, e repete o último.
 * @param {...number} valores
 * @returns {() => number}
 */
export function sorteioFixo (...valores) {
  let i = 0
  return () => valores[Math.min(i++, valores.length - 1)]
}

/**
 * @typedef {object} RespostaFalsa
 * @property {number} [status]
 * @property {string} [texto]
 * @property {Record<string, string>} [cabecalhos]
 * @property {boolean} [rede] o fetch rejeita, como numa queda de conexão
 * @property {string} [causa] o fetch rejeita com este código de erro de sistema na causa (CERT_HAS_EXPIRED, ECONNRESET...)
 * @property {string} [url] o endereço final da resposta, depois de redirecionamentos
 * @property {boolean} [pendurar] o fetch nunca responde, só reage ao sinal
 */

/**
 * Um `fetch` que devolve o roteiro, uma resposta por chamada (a última se
 * repete), e guarda o que recebeu.
 * @param {RespostaFalsa[]} roteiro
 */
export function criarFetchFalso (roteiro) {
  /** @type {Array<{ url: string, metodo: string, cabecalhos: Record<string, string>, corpo: string | undefined, sinal: AbortSignal | undefined }>} */
  const chamadas = []
  /**
   * @param {string | URL | Request} url
   * @param {RequestInit} [init]
   * @returns {Promise<Response>}
   */
  async function falso (url, init = {}) {
    const item = roteiro[Math.min(chamadas.length, roteiro.length - 1)]
    const sinal = init.signal ?? undefined
    chamadas.push({
      url: String(url),
      metodo: init.method ?? 'GET',
      cabecalhos: /** @type {Record<string, string>} */ (init.headers ?? {}),
      corpo: typeof init.body === 'string' ? init.body : undefined,
      sinal
    })
    if (item.rede) throw new TypeError('fetch failed')
    if (item.causa) throw new TypeError('fetch failed', { cause: Object.assign(new Error('falha de sistema'), { code: item.causa }) })
    if (item.pendurar) {
      return new Promise((_resolver, rejeitar) => {
        if (sinal?.aborted) rejeitar(sinal.reason)
        sinal?.addEventListener('abort', () => rejeitar(sinal.reason), { once: true })
      })
    }
    const resposta = new Response(item.texto ?? '', { status: item.status ?? 200, headers: item.cabecalhos ?? {} })
    // Response.url não se escreve pelo construtor: o fetch de verdade a preenche depois de seguir o redirecionamento
    if (item.url) Object.defineProperty(resposta, 'url', { value: item.url })
    return resposta
  }
  return { fetch: falso, chamadas }
}

/**
 * Validador para `assert.rejects`: a rejeição é exatamente esta razão.
 * @param {unknown} razao
 */
export const comRazao = (razao) => (/** @type {unknown} */ e) => e === razao

/**
 * Validador para `assert.rejects`: a rejeição é um ErroGarimpo com este código.
 * @param {string} codigo
 */
export const erroGarimpo = (codigo) => (/** @type {any} */ e) =>
  e?.name === 'ErroGarimpo' && e.codigo === codigo

/**
 * Consome a busca do motor no relógio falso e devolve os eventos e o evento de fim. O erro sobe:
 * o teste que não espera erro falha com ele.
 * @param {ReturnType<typeof criarRelogioFalso>} relogio @param {AsyncIterable<any>} iterador
 */
export function consumir (relogio, iterador) {
  return relogio.rodar((async () => {
    /** @type {any[]} */
    const eventos = []
    for await (const e of iterador) eventos.push(e)
    return { eventos, fim: eventos.find((e) => e.tipo === 'fim') }
  })())
}

/**
 * Como o `consumir`, mas o erro volta junto dos eventos, para o teste que mede o que o motor
 * gravou antes de o erro subir. `aoEvento` vê cada evento na hora em que ele chega.
 * @param {ReturnType<typeof criarRelogioFalso>} relogio @param {AsyncIterable<any>} iterador
 * @param {(evento: any, indice: number) => void} [aoEvento]
 */
export function consumirComErro (relogio, iterador, aoEvento) {
  return relogio.rodar((async () => {
    /** @type {any[]} */
    const eventos = []
    /** @type {any} */
    let erro = null
    try {
      for await (const e of iterador) {
        eventos.push(e)
        aoEvento?.(e, eventos.length - 1)
      }
    } catch (e) {
      erro = e
    }
    return { eventos, erro, fim: eventos.find((e) => e.tipo === 'fim') }
  })())
}
