// As duas peças de fluxo do motor: a fila de eventos com contrapressão (quem produz só segue
// quando quem consome terminou de tratar o evento, então cancelar no meio não deixa o motor
// correr na frente) e a piscina de uma etapa (cada etapa com a sua concorrência).

/**
 * @typedef {{ evento: any, liberar: () => void }} Item
 */

export function criarFila () {
  /** @type {Item[]} */
  const itens = []
  /** @type {Set<() => void>} */
  const soltaveis = new Set()
  /** @type {(() => void) | null} */
  let acordar = null
  let concluida = false
  let abandonada = false
  /** @type {unknown} */
  let erro = null

  const chamar = () => {
    const a = acordar
    acordar = null
    a?.()
  }

  return {
    /**
     * Entrega o evento e espera quem consome terminar com ele.
     * @param {any} evento
     * @returns {Promise<void>}
     */
    empurrar (evento) {
      if (abandonada) return Promise.resolve()
      return new Promise((resolver) => {
        const liberar = () => {
          soltaveis.delete(liberar)
          resolver()
        }
        soltaveis.add(liberar)
        itens.push({ evento, liberar })
        chamar()
      })
    },
    /** Quem produz terminou; o consumidor esvazia o que falta e acaba (ou lança o erro). @param {unknown} [erroFinal] */
    concluir (erroFinal = null) {
      concluida = true
      erro = erroFinal
      chamar()
    },
    /** Quem consome foi embora: ninguém mais espera ninguém. */
    abandonar () {
      abandonada = true
      itens.length = 0
      for (const liberar of [...soltaveis]) liberar()
    },
    /** @returns {Promise<Item | null>} null quando acabou */
    async pegar () {
      for (;;) {
        const item = itens.shift()
        if (item) return item
        if (concluida) return null
        await new Promise((resolver) => { acordar = () => resolver(undefined) })
      }
    },
    get erro () { return erro }
  }
}

/**
 * @typedef {object} Etapa
 * @property {string} nome
 * @property {number} concorrencia
 * @property {(negocio: any) => boolean} aceita
 * @property {(negocio: any) => Promise<unknown>} processar
 * @property {string} [evento] o tipo do evento que o resultado vira; padrão: `etapa`
 * @property {(negocio: any, resultado: any) => any} [juntar] soma o resultado ao negócio que o motor guarda
 * @property {string} [depoisDe] o nome da etapa que precisa terminar antes: o negócio que ela aceita só entra aqui quando ela acaba (ou falha), já com o que ela somou
 * @property {() => string | null} [motivo] por que a etapa não deixou tudo lido (a execução sai parcial com ele), ou null
 */

/**
 * @param {Etapa} etapa
 * @param {(negocio: any, resultado: unknown) => Promise<void>} aoTerminar
 * @param {(negocio: any, erro: unknown) => Promise<void>} aoFalhar
 */
export function criarPiscina (etapa, aoTerminar, aoFalhar) {
  /** @type {any[]} */
  const espera = []
  let ativos = 0
  let feitas = 0
  let falhas = 0
  /** @type {Array<() => void>} */
  let ociosos = []

  function terminou () {
    ativos -= 1
    andar()
    if (ativos > 0 || espera.length > 0) return
    const prontos = ociosos
    ociosos = []
    for (const p of prontos) p()
  }

  function andar () {
    while (ativos < etapa.concorrencia && espera.length > 0) {
      const negocio = espera.shift()
      ativos += 1
      // o que lança ao somar o resultado (o juntar da etapa) também é falha do negócio, e
      // nada desta corrente fica como rejeição solta: ninguém espera por ela
      Promise.resolve()
        .then(() => etapa.processar(negocio))
        .then(async (resultado) => {
          await aoTerminar(negocio, resultado)
          feitas += 1
        })
        .catch(async (erro) => {
          falhas += 1
          await aoFalhar(negocio, erro)
        })
        .catch(() => { /* silêncio declarado: aoFalhar já registra no log e no diário o que consegue */ })
        .finally(terminou)
    }
  }

  return {
    etapa,
    /** @param {any} negocio */
    empurrar (negocio) {
      espera.push(negocio)
      andar()
    },
    /** Descarta o que ainda não começou; o que já está andando termina. */
    cancelar () { espera.length = 0 },
    /** @returns {Promise<void>} */
    ocioso () {
      if (ativos === 0 && espera.length === 0) return Promise.resolve()
      return new Promise((resolver) => { ociosos.push(resolver) })
    },
    contagem: () => ({ feitas, falhas })
  }
}
