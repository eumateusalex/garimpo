// A página: monta a busca, ouve os eventos dela (uma conexão só, que o navegador reabre
// sozinho) e abre as buscas anteriores. O estado mora em estado.mjs, o painel em painel.mjs e
// a tabela em tabela.mjs; aqui fica a ligação entre eles.
import { $, anunciar, depoisDe, el, trocarVista } from './dom.mjs'
import { criarAcompanhamento } from './anotar.mjs'
import { criarDetalhe } from './detalhe.mjs'
import { aplicar, deAnterior, dizerData, dizerFalhaDoPedido, dizerNumero, dizerVeredito, parada, tomDoVeredito } from './estado.mjs'
import { criarPainel, daBusca } from './painel.mjs'
import { criarTabela } from './tabela.mjs'
import { tela } from './vista.mjs'

const form = /** @type {HTMLFormElement} */ ($('busca'))
const detalhe = criarDetalhe(/** @type {HTMLDialogElement} */ ($('detalhe')), criarAcompanhamento((id) => tabela.linha(id, false)))
const tabela = criarTabela({
  abrirDetalhe: (negocio, origem) => detalhe.abrir(negocio, origem, parada(tela.vista)),
  aoMudarFiltro: () => painel.desenhar()
})
/** O resumo da busca que a lista de anteriores tem, se tem. */
const resumoDe = (/** @type {string | null} */ nome) => tela.anteriores.find((b) => b.nome === nome) ?? null
const painel = criarPainel({ soFiltro: tabela.soFiltro, resumoDe })
/** Esta página pediu a busca: quando ela começar, o foco vai para o resultado. */
let pediu = false
/** O tempo até o sinal de espera: o pedido mais rápido que isso não mostra nenhum. */
const ESPERA_MS = 200

// ---- o tema ----------------------------------------------------------------------------------

for (const radio of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[name="tema"]'))) {
  radio.checked = radio.value === (document.documentElement.dataset.tema ?? 'sistema')
  radio.addEventListener('change', () => {
    if (radio.value === 'sistema') delete document.documentElement.dataset.tema
    else document.documentElement.dataset.tema = radio.value
    try {
      localStorage.setItem('garimpo.tema', radio.value)
    } catch {
      // silêncio declarado: sem armazenamento local, o tema vale só nesta visita
    }
  })
}

// ---- a API -----------------------------------------------------------------------------------

/** O pedido à tela que falhou: status null quando ele nem chegou (a tela parou). */
class FalhaDoPedido extends Error {
  /** @param {number | null} status @param {string} mensagem */
  constructor (status, mensagem) {
    super(mensagem)
    this.status = status
  }
}

/**
 * @param {string} caminho
 * @param {unknown} [corpo] com corpo, o pedido é um POST em JSON
 */
async function api (caminho, corpo) {
  let resposta
  try {
    resposta = await fetch(caminho, corpo === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  } catch {
    throw new FalhaDoPedido(null, '')
  }
  const dados = await resposta.json().catch(() => ({}))
  if (!resposta.ok) throw new FalhaDoPedido(resposta.status, String(dados.erro ?? ''))
  return dados
}

/** @param {unknown} erro */
const dizerFalha = (erro) => dizerFalhaDoPedido(erro instanceof FalhaDoPedido ? { status: erro.status, mensagem: erro.message } : { status: null, mensagem: '' })

/**
 * A falha do sistema (a tela que não respondeu, a busca que não abriu), longe do formulário:
 * aparece em cima do resultado, com a lista vazia ou com o painel.
 * @param {string | null} texto
 */
function falha (texto) {
  const p = $('falha')
  p.textContent = texto ?? ''
  p.hidden = texto === null
  if (texto !== null) p.scrollIntoView({ block: 'nearest' })
}

// ---- o formulário ----------------------------------------------------------------------------

/** @param {FormDataEntryValue | null} texto */
const listaDe = (texto) => String(texto ?? '').split(',').map((s) => s.trim()).filter(Boolean)

/**
 * O corpo do pedido, ou o campo que está errado.
 * @returns {{ corpo: Record<string, unknown> } | { campo: string, erro: string }}
 */
function lerFormulario () {
  const d = new FormData(form)
  const cidade = String(d.get('cidade') ?? '').trim()
  if (cidade === '') return { campo: 'cidade', erro: 'Diga a cidade.' }
  if (!d.get('uf')) return { campo: 'uf', erro: 'Escolha a UF.' }
  const ramos = listaDe(d.get('ramos'))
  if (ramos.length === 0) return { campo: 'ramos', erro: 'Diga ao menos um ramo.' }
  /** @type {Record<string, unknown>} */
  const filtro = {}
  if (d.get('site') === 'sem-proprio') filtro.semSiteProprio = true
  else if (d.get('site')) filtro.semSite = d.get('site') === 'sem'
  if (d.get('arroba')) filtro.comArroba = d.get('arroba') === 'com'
  for (const campo of ['notaMinima', 'avaliacoesMinimas', 'distanciaMaximaKm']) {
    const valor = String(d.get(campo) ?? '').trim()
    if (valor === '') continue
    const n = Number(valor)
    if (!Number.isFinite(n) || n < 0) return { campo, erro: 'Use um número de 0 para cima.' }
    filtro[campo] = n
  }
  if (listaDe(d.get('soRamos')).length > 0) filtro.ramos = listaDe(d.get('soRamos'))
  if (listaDe(d.get('soCategorias')).length > 0) filtro.categorias = listaDe(d.get('soCategorias'))
  const posts = Number(d.get('posts') || 0)
  if (!Number.isInteger(posts) || posts < 0 || posts > 12) return { campo: 'posts', erro: 'Posts por perfil vai de 0 a 12.' }
  const marcado = (/** @type {string} */ nome) => d.get(nome) === 'on'
  return { corpo: { cidade, uf: d.get('uf'), ramos, filtro, area: marcado('area'), lerSite: marcado('lerSite'), instagram: marcado('instagram'), lerForaDaArea: marcado('lerForaDaArea'), csv: marcado('csv'), posts } }
}

/** @param {string | null} texto */
function erroDoFormulario (texto) {
  const p = $('busca-erro')
  p.textContent = texto ?? ''
  p.hidden = texto === null
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  for (const campo of form.querySelectorAll('[aria-invalid]')) campo.removeAttribute('aria-invalid')
  const lido = lerFormulario()
  if ('campo' in lido) {
    const campo = /** @type {HTMLElement} */ (form.elements.namedItem(lido.campo))
    if (campo.closest('details')) /** @type {HTMLDetailsElement} */ (campo.closest('details')).open = true
    campo.setAttribute('aria-invalid', 'true')
    campo.focus()
    return erroDoFormulario(lido.erro)
  }
  erroDoFormulario(null)
  falha(null)
  const botao = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'))
  botao.disabled = true
  pediu = true
  const esperar = depoisDe(ESPERA_MS, () => { if (!tela.aoVivo.rodando) botao.textContent = 'Começando…' })
  try {
    await api('/api/buscas', lido.corpo)
  } catch (erro) {
    pediu = false
    // o 400 é o pedido que a tela recusou pelo que foi digitado: fica junto do formulário
    if (erro instanceof FalhaDoPedido && erro.status === 400) erroDoFormulario(dizerFalha(erro))
    else falha(dizerFalha(erro))
  } finally {
    esperar()
    botao.disabled = tela.aoVivo.rodando
    botao.textContent = tela.aoVivo.rodando ? 'Buscando…' : 'Buscar'
  }
})

// ---- os eventos ------------------------------------------------------------------------------

const eventos = new EventSource('/api/eventos')
eventos.addEventListener('message', (m) => {
  let evento
  try {
    evento = JSON.parse(m.data)
  } catch {
    return
  }
  const aoVivo = tela.aoVivo
  const mudou = aplicar(aoVivo, evento)
  if (mudou === null) return
  if (mudou.tipo === 'inicio') {
    trocarVista(() => {
      tela.vista = aoVivo
      redesenhar()
    })
    if (pediu) {
      $('resultado').focus({ preventScroll: matchMedia('(min-width: 961px)').matches })
      anunciar('A busca começou.')
    }
    pediu = false
    return
  }
  if (mudou.tipo === 'encerrada') {
    painel.fim()
    // as anotações moram no disco, não nos eventos: a página que abriu depois do fim, ou a busca
    // retomada, já pode ter as suas. O que foi anotado aqui enquanto o pedido ia fica como está
    if (aoVivo.nome !== null) {
      api(daBusca(aoVivo.nome)).then((aberta) => {
        for (const [id, anotacao] of Object.entries(aberta.anotacoes ?? {})) if (!aoVivo.anotacoes.has(id)) aoVivo.anotacoes.set(id, anotacao)
        if (tela.vista === aoVivo) tabela.todas()
      }).catch(() => { /* silêncio declarado: sem a lista, a busca fica sem as anotações até ser aberta de novo */ })
    }
    // o Retomar depende da lista de anteriores: o foco se decide depois que ela chega
    carregarAnteriores().then(() => {
      painel.desenhar()
      if (tela.vista === aoVivo) focarDepoisDoFim()
    })
  }
  // o fim da busca ao vivo devolve o Nova busca à lista vazia, mesmo com outra busca na tela
  if (mudou.tipo === 'encerrada') tabela.vazio()
  if (tela.vista !== aoVivo) return painel.desenhar()
  if (mudou.tipo === 'negocio' && mudou.id) tabela.linha(mudou.id, mudou.novo === true)
  // no fim o site e o perfil que não foram lidos saem da fila: a tabela se refaz
  else if (mudou.tipo === 'fim' || (mudou.tipo === 'encerrada' && aoVivo.relatorio === null)) tabela.todas(mudou.tipo === 'fim')
  painel.desenhar()
  // o detalhe aberto acompanha o negócio que mostra: o site lido, o perfil lido, o fim da busca
  const aberto = detalhe.idAberto
  const doAberto = aberto === null ? undefined : aoVivo.negocios.get(aberto)
  if (doAberto && (mudou.id === aberto || mudou.tipo === 'fim' || mudou.tipo === 'encerrada')) detalhe.renovar(doAberto, parada(aoVivo))
})

/** O Cancelar some com o foco nele: o foco vai para o Retomar, ou para o resultado. */
function focarDepoisDoFim () {
  if (document.activeElement !== $('cancelar') && document.activeElement !== document.body) return
  const retomar = $('retomar')
  if (!retomar.hidden) retomar.focus()
  else $('resultado').focus({ preventScroll: true })
}

function redesenhar () {
  tabela.zerar()
  painel.desenhar()
}

// ---- cancelar e retomar ----------------------------------------------------------------------

$('cancelar').addEventListener('click', async () => {
  const botao = /** @type {HTMLButtonElement} */ ($('cancelar'))
  botao.disabled = true
  botao.textContent = 'Cancelando…'
  try {
    await api('/api/cancelar', {})
  } catch {
    // silêncio declarado: a busca já acabou, e o evento de encerramento atualiza a tela
  } finally {
    botao.disabled = false
    botao.textContent = 'Cancelar'
  }
})

$('retomar').addEventListener('click', async () => {
  if (tela.vista.nome === null) return
  pediu = true
  falha(null)
  try {
    await api(`${daBusca(tela.vista.nome)}/retomar`, {})
  } catch (erro) {
    pediu = false
    falha(dizerFalha(erro))
  }
})

// ---- as buscas anteriores --------------------------------------------------------------------

async function carregarAnteriores () {
  try {
    tela.anteriores = (await api('/api/buscas')).buscas
  } catch {
    return
  }
  const lista = $('anteriores')
  $('anteriores-vazio').hidden = tela.anteriores.length > 0
  lista.replaceChildren(...tela.anteriores.map((b) => {
    const botao = el('button', { type: 'button', class: 'anterior', 'aria-current': b.nome === tela.vista.nome ? 'true' : undefined },
      el('span', { class: 'anterior-lugar' }, b.cidade ? `${b.cidade}${b.uf ? `, ${b.uf}` : ''}` : b.nome),
      el('span', { class: `selo selo-${tomDoVeredito(b.veredito, b.motivo)}` }, dizerVeredito(b.veredito, b.motivo)),
      el('span', { class: 'anterior-meta' }, [b.ramos.join(', '), dizerData(b.quando), b.negocios === null ? null : `${dizerNumero(b.negocios)} negócios`].filter(Boolean).join(' · '))
    )
    botao.addEventListener('click', () => abrirAnterior(b.nome, botao))
    return el('li', {}, botao)
  }))
  if (tela.vista !== tela.aoVivo || !tela.aoVivo.rodando) painel.desenhar()
}

/**
 * @param {string} nome
 * @param {HTMLElement} botao o da lista, que mostra a espera quando a busca demora a abrir
 */
async function abrirAnterior (nome, botao) {
  if (nome === tela.aoVivo.nome) {
    if (tela.vista !== tela.aoVivo) trocarVista(() => { tela.vista = tela.aoVivo; redesenhar(); marcarAtual() })
  } else {
    let aberta
    const esperar = depoisDe(ESPERA_MS, () => botao.setAttribute('aria-busy', 'true'))
    try {
      aberta = await api(daBusca(nome))
    } catch (erro) {
      falha(dizerFalha(erro))
      return
    } finally {
      esperar()
      botao.removeAttribute('aria-busy')
    }
    falha(null)
    trocarVista(() => {
      tela.vista = deAnterior(aberta)
      redesenhar()
      marcarAtual()
    })
  }
  $('resultado').focus({ preventScroll: matchMedia('(min-width: 961px)').matches })
}

function marcarAtual () {
  for (const b of $('anteriores').querySelectorAll('.anterior')) {
    const li = /** @type {HTMLElement} */ (b)
    const nome = tela.anteriores[[...$('anteriores').children].indexOf(/** @type {HTMLElement} */ (li.parentElement))]?.nome
    if (nome === tela.vista.nome) li.setAttribute('aria-current', 'true')
    else li.removeAttribute('aria-current')
  }
}

carregarAnteriores()
painel.desenhar()
