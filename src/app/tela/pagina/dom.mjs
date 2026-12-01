// O pouco de DOM que a página usa. Todo texto entra como texto (textContent), nunca como
// HTML: o nome, a bio e o site vêm de página de terceiro. E o movimento: cada animação passa
// por `animar`, que não anima nada com o movimento reduzido.

/**
 * Um elemento com atributos e filhos; o filho texto vira nó de texto.
 * @param {string} tag
 * @param {Record<string, string | boolean | undefined>} [atributos]
 * @param {Array<Node | string | null | undefined | false>} filhos
 * @returns {HTMLElement}
 */
export function el (tag, atributos = {}, ...filhos) {
  const elemento = document.createElement(tag)
  for (const [nome, valor] of Object.entries(atributos)) {
    if (valor === undefined || valor === false) continue
    elemento.setAttribute(nome, valor === true ? '' : valor)
  }
  for (const filho of filhos) if (filho !== null && filho !== undefined && filho !== false) elemento.append(filho)
  return elemento
}

/**
 * O selo de estado (certo, aviso, erro, neutro), ou um traço.
 * @param {{ texto: string, tom: string } | null} selo
 */
export const selo = (selo) => (selo === null ? el('span', { class: 'apagado' }, '—') : el('span', { class: `selo selo-${selo.tom}` }, selo.texto))

const reduzido = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')

/** O movimento está liberado. */
export const comMovimento = () => reduzido?.matches !== true

/**
 * Anima, se o movimento está liberado. A duração vem da variável da marca.
 * @param {Element} elemento
 * @param {Keyframe[]} quadros
 * @param {{ duracao?: 'rapida' | 'base' | 'lenta', curva?: 'assentar' | 'mola' | 'sair', atraso?: number }} [como]
 */
export function animar (elemento, quadros, { duracao = 'base', curva = 'assentar', atraso = 0 } = {}) {
  if (!comMovimento()) return null
  const raiz = getComputedStyle(document.documentElement)
  const ms = Number.parseFloat(raiz.getPropertyValue(`--dur-${duracao}`)) || 0
  if (ms === 0) return null
  return elemento.animate(quadros, { duration: ms, delay: atraso, easing: raiz.getPropertyValue(`--curva-${curva}`).trim() || 'ease-out', fill: 'backwards' })
}

/**
 * Troca o que a tela mostra com a transição de vista do navegador, quando há e o movimento
 * está liberado; sem ela, troca direto.
 * @param {() => void} trocar
 */
export function trocarVista (trocar) {
  const doc = /** @type {any} */ (document)
  if (comMovimento() && typeof doc.startViewTransition === 'function') doc.startViewTransition(trocar)
  else trocar()
}

/** @type {WeakMap<Element, number>} */
const contando = new WeakMap()

/**
 * Leva o número do elemento do valor que ele mostra até o novo, contando. A primeira vez conta
 * do zero; com o movimento reduzido, troca direto. O leitor de tela ouve só o valor final: a
 * contagem corre num trecho escondido dele, e o valor vai num trecho só para ele.
 * @param {HTMLElement} elemento
 * @param {number} para
 * @param {(n: number) => string} formatar
 */
export function contar (elemento, para, formatar) {
  if (elemento.childElementCount === 0) elemento.replaceChildren(el('span', { 'aria-hidden': 'true' }), el('span', { class: 'so-leitor' }))
  const [visivel, falado] = /** @type {HTMLElement[]} */ ([...elemento.children])
  const de = Number(elemento.dataset.valor ?? 0)
  elemento.dataset.valor = String(para)
  falado.textContent = formatar(para)
  const raiz = getComputedStyle(document.documentElement)
  const ms = (Number.parseFloat(raiz.getPropertyValue('--dur-lenta')) || 0) * (de === 0 ? 2 : 1)
  cancelAnimationFrame(contando.get(elemento) ?? 0)
  if (de === para || !comMovimento() || ms === 0) {
    visivel.textContent = formatar(para)
    return
  }
  const inicio = performance.now()
  /** @param {number} agora */
  const passo = (agora) => {
    const k = Math.min(1, (agora - inicio) / ms)
    visivel.textContent = formatar(Math.round(de + (para - de) * (1 - (1 - k) ** 3)))
    if (k < 1) contando.set(elemento, requestAnimationFrame(passo))
  }
  contando.set(elemento, requestAnimationFrame(passo))
}

/** @param {string} id */
export const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id))

/**
 * Diz ao leitor de tela, uma vez, o que mudou de importante (o começo, o fim, o copiado). A
 * região é uma só e fica quieta no resto: os números que contam não falam a cada passo.
 * @param {string} texto
 */
export function anunciar (texto) {
  const regiao = $('anuncio')
  regiao.textContent = ''
  // o texto entra no quadro seguinte, para o leitor ouvir a mesma frase dita duas vezes
  requestAnimationFrame(() => { regiao.textContent = texto })
}

/** @type {WeakMap<HTMLElement, ReturnType<typeof setTimeout>>} */
const voltando = new WeakMap()

/**
 * Copia o texto e diz no próprio botão que copiou, por um instante, sem mudar a largura dele.
 * @param {HTMLElement} botao
 * @param {string} texto
 * @param {string} oQue o que foi copiado, dito ao leitor de tela
 */
export async function copiar (botao, texto, oQue) {
  let deu = true
  try {
    await navigator.clipboard.writeText(texto)
  } catch {
    deu = false
  }
  const original = botao.dataset.original ?? botao.textContent ?? ''
  botao.dataset.original = original
  botao.style.minWidth = `${botao.offsetWidth}px`
  botao.textContent = deu ? 'Copiado' : 'Não copiou'
  botao.dataset.copiado = deu ? 'sim' : 'nao'
  anunciar(deu ? `${oQue} copiado.` : `Não deu para copiar ${oQue.toLowerCase()}.`)
  clearTimeout(voltando.get(botao))
  voltando.set(botao, setTimeout(() => {
    botao.textContent = original
    botao.style.minWidth = ''
    delete botao.dataset.copiado
    delete botao.dataset.original
  }, 1600))
}

/**
 * Faz depois de um tempo, se ninguém cancelar antes. O sinal de espera só aparece no pedido que
 * demora: o rápido termina antes e não pisca nada na tela.
 * @param {number} ms
 * @param {() => void} fazer
 * @returns {() => void} o cancelamento
 */
export function depoisDe (ms, fazer) {
  const id = setTimeout(fazer, ms)
  return () => clearTimeout(id)
}
