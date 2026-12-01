// O painel da busca: o cabeçalho com as ações, as três trilhas do andamento, a frase do que a
// busca faz agora, os números, os avisos e o relatório. E o que avisa o fim longe da tela: o
// título da aba e, se a pessoa pediu, o aviso do sistema.
import { $, anunciar, animar, contar, el } from './dom.mjs'
import { contagens, dizerData, dizerErroDaBusca, dizerMotivo, dizerNumero, dizerVeredito } from './estado.mjs'
import { avisoDoFim, dizerAgora, dizerDuracao, duracao, tituloDaAba, trilhas } from './trilhas.mjs'
import { tela } from './vista.mjs'

/** @param {string} nome */
export const daBusca = (nome) => `/api/buscas/${encodeURIComponent(nome)}`

const botaoBuscar = /** @type {HTMLButtonElement} */ (document.querySelector('#busca button[type="submit"]'))
const avisar = /** @type {HTMLButtonElement} */ ($('avisar'))
const temAviso = typeof Notification === 'function'
/** A pessoa pediu o aviso do sistema nesta visita. */
let querAviso = false
// o pedido que ficou sem o sim (recusado ou fechado) não volta a cada evento
let recusouAviso = false
/** A busca acabou com a aba fora de vista: o título guarda o veredito até ela voltar. */
let acabouLonge = false

/**
 * A faixa de números. Cada número fica no mesmo elemento entre um desenho e outro, para contar
 * do valor que mostrava até o novo.
 * @param {HTMLElement} dl
 * @param {Array<[string, number]>} pares
 */
function numeros (dl, pares) {
  const antes = new Map([...dl.children].map((d) => [/** @type {HTMLElement} */ (d).dataset.rotulo, d]))
  dl.replaceChildren(...pares.map(([rotulo, valor]) => {
    const div = antes.get(rotulo) ?? el('div', { 'data-rotulo': rotulo, class: rotulo === 'No filtro' ? 'no-filtro' : undefined }, el('dt', {}, rotulo), el('dd', {}))
    contar(/** @type {HTMLElement} */ (div.lastElementChild), valor, dizerNumero)
    return div
  }))
}

/** As trilhas, no mesmo elemento de um desenho para o outro: a barra do mapa anda, não pisca. */
function desenharTrilhas () {
  const ol = $('trilhas')
  for (const t of trilhas(tela.vista)) {
    let li = /** @type {HTMLElement | null} */ (ol.querySelector(`[data-trilha="${t.chave}"]`))
    if (li === null) {
      const barra = t.fracao === null
        ? el('span', { class: 'trilha-barra', 'aria-hidden': 'true' }, el('i', {}))
        : el('span', { class: 'trilha-barra', role: 'progressbar', 'aria-label': 'Consultas ao mapa', 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('i', {}))
      li = el('li', { class: 'trilha', 'data-trilha': t.chave }, el('span', { class: 'trilha-nome' }, t.rotulo), barra, el('span', { class: 'trilha-texto' }))
      ol.append(li)
    }
    li.dataset.situacao = t.situacao
    const texto = /** @type {HTMLElement} */ (li.querySelector('.trilha-texto'))
    texto.textContent = t.texto
    const barra = /** @type {HTMLElement} */ (li.querySelector('.trilha-barra'))
    const cheia = /** @type {HTMLElement} */ (barra.firstElementChild)
    if (t.fracao !== null) {
      barra.setAttribute('aria-valuenow', String(Math.round(t.fracao * 100)))
      barra.setAttribute('aria-valuetext', t.texto)
      cheia.style.transform = `scaleX(${t.fracao})`
    }
  }
}

/** A linha de baixo do título: os ramos e o tempo (ao vivo, conta a cada segundo). */
function desenharMeta () {
  const e = tela.vista
  const o = e.opcoes ?? {}
  const ms = duracao(e, Date.now())
  const tempo = e.rodando ? `${e.retomada ? 'retomando' : 'buscando'} há ${ms === null ? '—' : dizerDuracao(ms)}` : [e.relatorio?.inicio ?? e.resumo?.quando ? dizerData(e.relatorio?.inicio ?? e.resumo?.quando) : null, ms === null ? null : `levou ${dizerDuracao(ms)}`].filter(Boolean).join(', ')
  $('painel-meta').textContent = [Array.isArray(o.ramos) ? o.ramos.join(', ') : null, tempo || null].filter(Boolean).join(' · ')
  // no fim da busca ao vivo, a linha do que acontece agora fica com o desfecho: nada some e sobe
  const fim = e === tela.aoVivo && e.relatorio !== null ? avisoDoFim(e) : null
  const agora = dizerAgora(e) ?? (fim === null ? null : `${fim.titulo}. ${fim.corpo}`)
  const p = $('agora')
  p.hidden = agora === null
  p.toggleAttribute('data-fim', fim !== null && dizerAgora(e) === null)
  p.textContent = agora ?? ''
}

/** @type {ReturnType<typeof setInterval> | undefined} */
let relogio

/**
 * @param {{ soFiltro: () => boolean, resumoDe: (nome: string | null) => any }} ligacoes
 */
export function criarPainel ({ soFiltro, resumoDe }) {
  function desenhar () {
    const e = tela.vista
    const vivo = tela.aoVivo
    $('vazio').hidden = e.nome !== null
    $('painel').hidden = e.nome === null
    botaoBuscar.disabled = vivo.rodando
    botaoBuscar.textContent = vivo.rodando ? 'Buscando…' : 'Buscar'
    $('buscar-dica').hidden = !vivo.rodando
    document.body.classList.toggle('rodando', vivo.rodando)
    if (!acabouLonge || vivo.rodando) document.title = tituloDaAba(vivo)
    avisar.hidden = !(temAviso && vivo.rodando && !recusouAviso && Notification.permission !== 'denied')
    if (vivo.rodando && relogio === undefined) relogio = setInterval(desenharMeta, 1000)
    if (!vivo.rodando && relogio !== undefined) relogio = void clearInterval(relogio)
    if (e.nome === null) return

    const o = e.opcoes ?? {}
    $('painel-titulo').textContent = o.cidade ? `${o.cidade}${o.uf ? `, ${o.uf}` : ''}` : e.nome
    desenharMeta()

    const parada = !e.rodando
    $('cancelar').hidden = !(e === vivo && e.rodando)
    // a busca que a tela viu acabar completa não se retoma, diga o que disser a pasta
    $('retomar').hidden = !(parada && e.relatorio?.veredito !== 'completo' && resumoDe(e.nome)?.retomavel === true && !vivo.rodando)
    for (const formato of ['csv', 'jsonl']) {
      const a = /** @type {HTMLAnchorElement} */ ($(`exportar-${formato}`))
      a.hidden = !(parada && e.ordem.length > 0)
      a.href = `${daBusca(e.nome)}/exportar?formato=${formato}${soFiltro() ? '&so=filtrados' : ''}`
      a.title = soFiltro() ? 'Só os que passaram no filtro' : 'Todos os negócios'
    }

    desenharTrilhas()
    const c = contagens(e)
    /** @type {Array<[string, number]>} */
    const pares = [['Negócios', c.negocios], ['Com site', c.comSite], ['Com @', c.comArroba]]
    if (c.noFiltro !== null) pares.push(['No filtro', c.noFiltro])
    numeros($('numeros'), pares)

    const erro = $('painel-erro')
    erro.textContent = dizerErroDaBusca(e) ?? ''
    erro.hidden = e.erro === null
    const avisos = $('avisos')
    if (avisos.childElementCount !== e.avisos.length) avisos.replaceChildren(...e.avisos.map((a) => el('li', {}, a)))
    desenharRelatorio()
  }

  /** A busca ao vivo acabou: diz o fim na tela, na aba (se ela está longe) e no sistema (se pedido). */
  function fim () {
    const { titulo, corpo } = avisoDoFim(tela.aoVivo)
    anunciar(`${titulo}. ${corpo}`)
    if (document.hidden) {
      acabouLonge = true
      document.title = tituloDaAba(tela.aoVivo, { acabouLonge })
      if (querAviso && temAviso && Notification.permission === 'granted') new Notification(titulo, { body: corpo, icon: '/marca/icone.svg', tag: 'garimpo-fim' })
    }
    querAviso = false
    avisar.setAttribute('aria-pressed', 'false')
    avisar.textContent = 'Avisar no fim'
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !acabouLonge) return
    acabouLonge = false
    document.title = tituloDaAba(tela.aoVivo)
  })

  avisar.addEventListener('click', async () => {
    if (!querAviso && Notification.permission === 'default') await Notification.requestPermission()
    if (Notification.permission !== 'granted') {
      recusouAviso = true
      avisar.hidden = true
      anunciar('O navegador não deixou avisar. O título da aba avisa quando a busca acabar.')
      return
    }
    querAviso = !querAviso
    avisar.setAttribute('aria-pressed', String(querAviso))
    avisar.textContent = querAviso ? 'Aviso ligado' : 'Avisar no fim'
  })

  return { desenhar, fim }
}

/** O que o relatório soma à faixa de números do painel, sem repetir o que ela já mostra. @type {Array<[string, string]>} */
const DO_RELATORIO = [['naArea', 'Na área'], ['foraDaArea', 'Fora da área'], ['semSite', 'Sem site'], ['consultas', 'Consultas'], ['pedidos', 'Pedidos']]

function desenharRelatorio () {
  const v = tela.vista
  const r = v.relatorio
  const secao = $('relatorio')
  const veio = secao.hidden && r !== null
  secao.hidden = r === null
  if (r === null) return
  // o motivo de erro já está dito, com a mensagem de verdade, no erro do painel
  const motivo = r.motivo === 'cancelado' || (r.motivo === 'erro' && v.erro !== null) ? null : dizerMotivo(r.motivo)
  $('veredito').replaceChildren(el('strong', {}, dizerVeredito(r.veredito, r.motivo)), motivo ? `: ${motivo}.` : '.')
  numeros($('relatorio-numeros'), DO_RELATORIO.filter(([chave]) => typeof r.etapas?.[chave] === 'number').map(([chave, rotulo]) => [rotulo, r.etapas[chave]]))
  if (veio) animar(secao, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }])
}
