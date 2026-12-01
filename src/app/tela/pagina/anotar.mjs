// O acompanhamento de um negócio no detalhe: a situação (de "a contatar" a "fechado") e uma
// nota livre. A situação grava no clique; a nota, quando a pessoa para de digitar ou sai do
// campo. A linha de baixo diz se gravou, e o erro fica nela até a próxima tentativa.
import { el } from './dom.mjs'
import { SITUACOES, podeAnotar } from './estado.mjs'
import { daBusca } from './painel.mjs'
import { tela } from './vista.mjs'

const TETO_DA_NOTA = 2000
const PAUSA_MS = 700
const HORA = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * O selo da situação, para a linha da tabela; null sem situação.
 * @param {string | null | undefined} situacao
 */
export function seloDaSituacao (situacao) {
  if (!situacao || !Object.hasOwn(SITUACOES, situacao)) return null
  return el('span', { class: 'situacao', 'data-situacao': situacao }, SITUACOES[situacao])
}

/**
 * @param {string} nome a busca
 * @param {{ id: string, situacao?: string | null, nota?: string }} pedido
 */
async function gravar (nome, pedido) {
  const resposta = await fetch(`${daBusca(nome)}/anotar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pedido) })
  const dados = await resposta.json().catch(() => ({}))
  if (!resposta.ok) throw new Error(dados.erro ?? `a tela respondeu ${resposta.status}`)
  return dados.anotacao
}

/**
 * A seção do detalhe. `aoGravar` recebe o id do negócio, para a linha dele se refazer.
 * @param {(id: string) => void} aoGravar
 */
export function criarAcompanhamento (aoGravar) {
  /** @param {any} negocio */
  return function secao (negocio) {
    const vista = tela.vista
    const titulo = el('h3', {}, 'Acompanhamento')
    if (!podeAnotar(vista)) return [titulo, el('p', { class: 'apagado' }, 'Dá para anotar quando a busca terminar.')]
    const nome = /** @type {string} */ (vista.nome)
    const atual = vista.anotacoes.get(negocio.id)
    const linha = el('p', { class: 'gravado', 'aria-live': 'polite' }, atual?.em ? `Anotado às ${HORA.format(new Date(atual.em))}` : '')

    /** @param {{ situacao?: string | null, nota?: string }} mudanca */
    async function salvar (mudanca) {
      linha.textContent = 'Gravando…'
      linha.classList.remove('gravado-erro')
      try {
        const anotacao = await gravar(nome, { id: negocio.id, ...mudanca })
        if (anotacao === null) vista.anotacoes.delete(negocio.id)
        else vista.anotacoes.set(negocio.id, anotacao)
        linha.textContent = anotacao === null ? 'Sem anotação' : `Anotado às ${HORA.format(new Date(anotacao.em))}`
        aoGravar(negocio.id)
      } catch (erro) {
        linha.textContent = `Não gravou: ${/** @type {Error} */ (erro).message}`
        linha.classList.add('gravado-erro')
      }
    }

    const opcoes = [['', 'Sem situação'], ...Object.entries(SITUACOES)].map(([valor, texto]) => {
      const radio = /** @type {HTMLInputElement} */ (el('input', { type: 'radio', name: 'situacao', value: valor, checked: (atual?.situacao ?? '') === valor }))
      radio.addEventListener('change', () => salvar({ situacao: valor === '' ? null : valor }))
      return el('label', { 'data-situacao': valor || undefined }, radio, el('span', {}, texto))
    })
    const grupo = el('fieldset', { class: 'situacoes' }, el('legend', {}, 'Situação'), ...opcoes)

    const nota = /** @type {HTMLTextAreaElement} */ (el('textarea', { id: 'nota-do-negocio', rows: '3', maxlength: String(TETO_DA_NOTA), placeholder: 'O que combinou, quando voltar a falar' }))
    nota.value = atual?.nota ?? ''
    let gravada = nota.value
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let pausa
    const gravarNota = () => {
      clearTimeout(pausa)
      if (nota.value.trim() === gravada.trim()) return
      gravada = nota.value
      salvar({ nota: nota.value })
    }
    nota.addEventListener('input', () => {
      clearTimeout(pausa)
      pausa = setTimeout(gravarNota, PAUSA_MS)
    })
    nota.addEventListener('blur', gravarNota)

    return [titulo, el('div', { class: 'acompanhamento' },
      grupo,
      el('label', { class: 'campo', for: 'nota-do-negocio' }, el('span', {}, 'Nota')),
      nota,
      linha
    )]
  }
}
