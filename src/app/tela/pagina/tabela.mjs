// A tabela de negócios e as ferramentas dela: procurar na lista (atalho "/"), mostrar todos ou
// só os do filtro, ordenar e copiar o telefone. A linha que já está na tela não muda de lugar
// enquanto a busca roda (só a que chega entra no lugar da ordem): quem lê não perde a linha.
// No fim, ou ao trocar a ordem, a lista inteira se refaz.
import { $, anunciar, animar, copiar, el, selo } from './dom.mjs'
import { dizerNumero, dizerTelefone, linkDoWhatsapp, parada as estaParada, seloDoPerfil, seloDoSite } from './estado.mjs'
import { ORDENS, casa, dizerListaVazia, dizerNadaAchado, ordenar } from './lista.mjs'
import { seloDaSituacao } from './anotar.mjs'
import { tela } from './vista.mjs'

const linhas = $('linhas')
const procurar = /** @type {HTMLInputElement} */ ($('procurar'))
const ordem = /** @type {HTMLSelectElement} */ ($('ordem'))
const mostrar = /** @type {HTMLFieldSetElement} */ ($('mostrar'))
/** @type {Map<string, HTMLTableRowElement>} */
const linhaDe = new Map()

for (const [chave, { rotulo }] of Object.entries(ORDENS)) ordem.append(el('option', { value: chave }, rotulo))

/** A coluna que mostra o valor de cada ordem, para o aria-sort. @type {Record<string, string>} */
const COLUNA_DA_ORDEM = { nome: 'col-negocio', nota: 'col-nota', avaliacoes: 'col-nota', seguidores: 'col-instagram' }

/**
 * O @ com um ponto de quebra antes de cada _ e de cada ponto: na coluna estreita ele quebra entre
 * as partes do nome, não no meio de uma palavra.
 * @param {string} texto
 */
const quebravel = (texto) => texto.split(/(?=[_.])/).flatMap((parte, i) => i === 0 ? [parte] : [el('wbr'), parte])

/**
 * @param {{ abrirDetalhe: (negocio: any, origem: HTMLElement) => void, aoMudarFiltro: () => void }} ligacoes
 */
export function criarTabela ({ abrirDetalhe, aoMudarFiltro }) {
  /** @param {'todos' | 'filtro'} valor */
  const escolha = (valor) => /** @type {HTMLInputElement} */ (mostrar.querySelector(`input[value="${valor}"]`))
  const soFiltro = () => tela.vista.noFiltro !== null && escolha('filtro').checked
  const termo = () => procurar.value

  /** @param {any} n */
  function linhaNova (n) {
    const v = tela.vista
    const parada = estaParada(v)
    const nome = el('button', { type: 'button', class: 'negocio-nome' }, n.nome)
    nome.addEventListener('click', () => abrirDetalhe(v.negocios.get(n.id), nome))
    const { arroba, selo: doPerfil } = seloDoPerfil(n, parada)
    const noFiltro = v.noFiltro === null ? null : v.noFiltro.has(n.id)
    const telefone = dizerTelefone(n.telefone)
    let celulaDoTelefone = /** @type {Node | string} */ (telefone)
    if (telefone !== '—') {
      const botao = el('button', { type: 'button', class: 'copiar', title: 'Copiar o telefone', 'aria-label': `Copiar o telefone de ${n.nome}: ${telefone}` }, telefone)
      botao.addEventListener('click', () => copiar(botao, telefone, 'Telefone'))
      celulaDoTelefone = botao
    }
    const conversa = linkDoWhatsapp(n)
    if (conversa !== null) {
      celulaDoTelefone = el('span', { class: 'com-conversa' }, celulaDoTelefone,
        el('a', { class: 'conversa', href: conversa.url, target: '_blank', rel: 'noopener noreferrer', title: 'Abrir conversa no WhatsApp', 'aria-label': `Abrir conversa no WhatsApp com ${n.nome}` }, 'WhatsApp'))
    }
    const situacao = seloDaSituacao(v.anotacoes.get(n.id)?.situacao)
    const tr = el('tr', { 'data-id': n.id, 'data-fora': noFiltro === false ? '' : undefined },
      el('td', { class: 'col-filtro' }, noFiltro === null ? '' : noFiltro ? el('span', { class: 'achado achado-aceso', title: 'Passou no filtro' }, el('span', { class: 'so-leitor' }, 'Passou no filtro')) : el('span', { class: 'achado' })),
      el('td', {}, nome, el('span', { class: 'sob' }, situacao, [n.naArea === false ? 'fora da área' : null, typeof n.distanciaKm === 'number' ? `${dizerNumero(n.distanciaKm)} km` : null].filter(Boolean).join(' · '))),
      el('td', { class: 'col-ramo' }, n.ramos?.join(', ') ?? ''),
      el('td', { class: 'col-nota' }, typeof n.nota === 'number' ? `${dizerNumero(n.nota)} (${dizerNumero(n.avaliacoes)})` : '—'),
      el('td', { class: 'col-telefone' }, celulaDoTelefone),
      el('td', { class: 'col-site' }, selo(seloDoSite(n, parada))),
      el('td', {}, arroba === null ? selo(null) : el('span', { class: 'perfil' }, el('span', { class: 'arroba' }, ...quebravel(`@${arroba}`)), selo(doPerfil)))
    )
    return /** @type {HTMLTableRowElement} */ (tr)
  }

  /** @param {HTMLTableRowElement} tr */
  function aplicarNaLinha (tr) {
    const n = tela.vista.negocios.get(tr.dataset.id ?? '')
    tr.hidden = (soFiltro() && tr.hasAttribute('data-fora')) || !casa(n, termo())
  }

  /** Quantos aparecem, as contagens da escolha e a mensagem de nada achado. */
  function contar () {
    const v = tela.vista
    const total = v.ordem.length
    let visiveis = 0
    for (const tr of linhaDe.values()) if (!tr.hidden) visiveis++
    $('mostrar-todos').textContent = dizerNumero(total)
    $('mostrar-filtro').textContent = v.noFiltro === null ? '' : dizerNumero(v.noFiltro.size)
    mostrar.hidden = v.noFiltro === null
    const restrita = termo().trim() !== '' || soFiltro()
    const contagem = $('contagem')
    contagem.hidden = !restrita || total === 0
    contagem.textContent = `Mostrando ${dizerNumero(visiveis)} de ${dizerNumero(total)}`
    const nada = $('nada-casa')
    nada.hidden = !(total > 0 && visiveis === 0)
    let foraDoFiltro = 0
    if (!nada.hidden && soFiltro()) for (const tr of linhaDe.values()) if (tr.hasAttribute('data-fora') && casa(v.negocios.get(tr.dataset.id ?? ''), termo())) foraDoFiltro++
    $('nada-casa-texto').textContent = dizerNadaAchado({ termo: termo(), soFiltro: soFiltro(), foraDoFiltro })
    vazio()
    return visiveis
  }

  /** A lista vazia diz por quê; parada, oferece outra busca, se nenhuma roda agora. */
  function vazio () {
    const caixa = $('linhas-vazio')
    caixa.hidden = tela.vista.ordem.length > 0
    if (caixa.hidden) return
    const { texto, novaBusca } = dizerListaVazia(tela.vista)
    $('linhas-vazio-texto').textContent = texto
    $('linhas-vazio-nova').hidden = !novaBusca || tela.aoVivo.rodando
  }

  function aplicarEmTodas () {
    for (const tr of linhaDe.values()) aplicarNaLinha(tr)
    return contar()
  }

  /** O aria-sort na coluna da ordem escolhida. */
  function marcarOrdem () {
    const coluna = COLUNA_DA_ORDEM[ordem.value]
    for (const th of document.querySelectorAll('.tabela th')) {
      if (coluna !== undefined && th.classList.contains(coluna)) th.setAttribute('aria-sort', ORDENS[ordem.value].direcao === 1 ? 'ascending' : 'descending')
      else th.removeAttribute('aria-sort')
    }
  }

  /**
   * Desenha uma linha: a que já existe é trocada no lugar; a nova entra no lugar da ordem.
   * @param {string} id
   * @param {boolean} chegou o negócio acabou de chegar: a linha entra com movimento
   */
  function linha (id, chegou) {
    const tr = linhaNova(tela.vista.negocios.get(id))
    const antiga = linhaDe.get(id)
    if (antiga) antiga.replaceWith(tr)
    else {
      const ordenados = ordenar(tela.vista.ordem, tela.vista.negocios, ordem.value)
      const depois = ordenados.slice(ordenados.indexOf(id) + 1).find((outro) => linhaDe.has(outro))
      linhas.insertBefore(tr, depois === undefined ? null : /** @type {HTMLTableRowElement} */ (linhaDe.get(depois)))
    }
    linhaDe.set(id, tr)
    aplicarNaLinha(tr)
    contar()
    if (chegou && !tr.hidden) animar(tr, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duracao: 'lenta', curva: 'mola' })
  }

  /**
   * Refaz a tabela inteira, na ordem escolhida. No fim da busca ao vivo, o filtro acaba de
   * decidir quem passou: os achados acendem em sequência, de cima para baixo (até o 24º).
   * @param {boolean} [acender]
   */
  function todas (acender = false) {
    linhaDe.clear()
    const v = tela.vista
    linhas.replaceChildren(...ordenar(v.ordem, v.negocios, ordem.value).map((id) => {
      const tr = linhaNova(v.negocios.get(id))
      linhaDe.set(id, tr)
      return tr
    }))
    // a coluna do filtro fica reservada desde o começo da busca que tem filtro: nada pula no fim
    const temFiltro = v.noFiltro !== null || Object.keys(v.opcoes?.filtro ?? {}).length > 0
    $('linhas').closest('table')?.classList.toggle('sem-filtro', !temFiltro)
    aplicarEmTodas()
    marcarOrdem()
    if (!acender) return
    linhas.querySelectorAll('tr:not([hidden]) .achado-aceso').forEach((ponto, i) =>
      animar(ponto, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duracao: 'lenta', curva: 'mola', atraso: Math.min(i, 24) * 40 }))
  }

  /** A troca de busca na tela: a escolha do filtro e a procura voltam ao começo; a ordem fica. */
  function zerar () {
    escolha('todos').checked = true
    procurar.value = ''
    todas()
  }

  // ---- as ferramentas ----

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let falar
  procurar.addEventListener('input', () => {
    const visiveis = aplicarEmTodas()
    clearTimeout(falar)
    // o leitor de tela ouve o resultado quando a pessoa para de digitar, não a cada letra
    falar = setTimeout(() => anunciar(termo().trim() === '' ? 'Mostrando a lista toda.' : `${dizerNumero(visiveis)} na lista casam com “${termo().trim()}”.`), 600)
  })
  procurar.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || procurar.value === '') return
    e.preventDefault()
    procurar.value = ''
    aplicarEmTodas()
  })
  $('linhas-vazio-nova').addEventListener('click', () => {
    const ramos = /** @type {HTMLInputElement} */ (/** @type {HTMLFormElement} */ ($('busca')).elements.namedItem('ramos'))
    ramos.focus()
    ramos.select()
  })
  $('nada-casa-limpar').addEventListener('click', () => {
    procurar.value = ''
    escolha('todos').checked = true
    aplicarEmTodas()
    aoMudarFiltro()
    procurar.focus()
  })
  mostrar.addEventListener('change', () => {
    aplicarEmTodas()
    aoMudarFiltro()
  })
  ordem.addEventListener('change', () => todas())

  // "/" leva à procura, de qualquer lugar que não seja um campo
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || $('painel').hidden) return
    const alvo = /** @type {HTMLElement} */ (e.target)
    if (alvo.closest('input, textarea, select, [contenteditable], dialog')) return
    e.preventDefault()
    procurar.focus()
    procurar.select()
  })

  return { linha, todas, zerar, soFiltro, vazio }
}
