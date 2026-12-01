// O detalhe de um negócio: o acompanhamento (a situação e a nota), o que o mapa mostra, o que o
// site mostrou e o que o perfil do Instagram mostrou. Abre num diálogo modal (o foco entra nele, Esc fecha, o foco volta para
// quem o abriu).
import { animar, copiar, el, selo } from './dom.mjs'
import { dizerData, dizerNumero, dizerTelefone, linkDoMapaSeguro, linkDoWhatsapp, linkSeguro, seloDoPerfil, seloDoSite } from './estado.mjs'

/**
 * Uma linha da ficha; a que não tem valor não entra.
 * @param {string} rotulo
 * @param {Node | string | null | undefined} valor
 */
const linha = (rotulo, valor) => (valor === null || valor === undefined || valor === '' ? [] : [el('dt', {}, rotulo), el('dd', {}, valor)])

/** @param {string | null | undefined} url @param {string} [texto] */
function link (url, texto) {
  const seguro = linkSeguro(url)
  if (seguro === null) return url ?? null
  return el('a', { href: seguro, target: '_blank', rel: 'noopener noreferrer' }, texto ?? seguro.replace(/^https?:\/\//, '').replace(/\/$/, ''))
}

/** @param {string[] | undefined} itens */
const lista = (itens) => (itens && itens.length > 0 ? el('ul', {}, ...itens.map((i) => el('li', {}, i))) : null)

/**
 * O telefone com o botão de copiar ao lado.
 * @param {string} telefone
 */
function comCopiar (telefone) {
  if (telefone === '—') return telefone
  const botao = el('button', { type: 'button', class: 'botao botao-mini' }, 'Copiar')
  botao.setAttribute('aria-label', `Copiar o telefone ${telefone}`)
  botao.addEventListener('click', () => copiar(botao, telefone, 'Telefone'))
  return el('span', { class: 'com-copiar' }, el('span', {}, telefone), botao)
}

/**
 * O atalho para abrir a conversa no WhatsApp, e de onde veio o número.
 * @param {any} n
 */
function whatsapp (n) {
  const link = linkDoWhatsapp(n)
  if (link === null) return null
  return el('span', { class: 'com-copiar' },
    el('a', { class: 'botao botao-mini botao-whatsapp', href: link.url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir conversa'),
    el('span', { class: 'apagado' }, link.deOnde === 'site' ? 'o número que o site aponta' : 'o celular do mapa'))
}

/** @param {any} n */
function doMapa (n) {
  return el('dl', { class: 'ficha' },
    ...linha('Ramos', n.ramos?.join(', ')),
    ...linha('Categorias', n.categorias?.join(', ')),
    ...linha('Endereço', n.endereco),
    ...linha('Telefone', n.telefone ? comCopiar(dizerTelefone(n.telefone)) : null),
    ...linha('WhatsApp', whatsapp(n)),
    ...linha('Site', n.site ? link(n.site.url) : 'Sem site'),
    ...linha('Nota', typeof n.nota === 'number' ? `${dizerNumero(n.nota)} (${dizerNumero(n.avaliacoes)} avaliações)` : null),
    ...linha('Distância', typeof n.distanciaKm === 'number' ? `${dizerNumero(n.distanciaKm)} km do centro${n.naArea === false ? ', fora da área' : ''}` : null),
    ...linha('Horário', typeof n.horario === 'string' && n.horario !== '' ? el('span', { class: 'horario' }, ...n.horario.split('; ').map((/** @type {string} */ dia) => el('span', {}, dia))) : null),
    ...linha('Aviso', n.aviso),
    ...linha('No mapa', linkDoMapaSeguro(n.linkDoMapa) === null ? null : link(n.linkDoMapa, 'Abrir no Google Maps'))
  )
}

/** @param {any} n @param {boolean} parada */
function doSite (n, parada) {
  const s = n.siteLido
  if (!s) return el('p', { class: 'apagado' }, n.site?.tipo !== 'proprio' ? 'O negócio não tem site próprio no mapa.' : parada ? 'O site não foi lido nesta busca.' : 'O site ainda não foi lido.')
  return el('dl', { class: 'ficha' },
    ...linha('Estado', selo(seloDoSite(n, parada))),
    ...linha('Motivo', s.motivo),
    ...linha('Endereço final', s.urlFinal ? link(s.urlFinal) : null),
    ...linha('Páginas lidas', lista(s.paginas)),
    ...linha('@ achados', lista(s.arrobas?.map((/** @type {any} */ a) => `@${a.arroba}`))),
    ...linha('E-mails', lista(s.emails)),
    ...linha('Telefones', lista(s.telefones)),
    ...linha('WhatsApp', lista(s.whatsapp)),
    ...linha('Outras redes', lista(s.redes))
  )
}

/** @type {Record<string, string>} */
const PROVAS = { telefone: 'o telefone', nome: 'o nome', dominio: 'o domínio do site' }

/** @param {any} n @param {boolean} parada */
function doPerfil (n, parada) {
  const { arroba, selo: estado } = seloDoPerfil(n, parada)
  if (arroba === null) return el('p', { class: 'apagado' }, 'Nem o mapa nem o site apontam um @.')
  const p = n.perfil
  if (!p) return el('p', { class: 'apagado' }, parada ? `@${arroba} não foi lido nesta busca.` : `@${arroba} ainda não foi lido.`)
  const media = p.media?.comTodos
  const prova = Array.isArray(p.prova) ? `pelo ${p.prova.map((/** @type {string} */ x) => PROVAS[x] ?? x).join(', ')}` : p.prova === 'sem-prova' ? 'nada liga o perfil ao negócio' : null
  return el('dl', { class: 'ficha' },
    ...linha('Perfil', link(`https://www.instagram.com/${arroba}/`, `@${arroba}`)),
    ...linha('Estado', selo(estado)),
    ...linha('Motivo', p.motivo),
    ...linha('Nome', p.nome),
    ...linha('Seguidores', p.seguidores === null ? null : dizerNumero(p.seguidores)),
    ...linha('Posts', p.posts === null ? null : dizerNumero(p.posts)),
    ...linha('Último post', p.ultimoPost ? dizerData(p.ultimoPost) : null),
    ...linha('Média de curtidas', media && media.curtidas !== null ? `${dizerNumero(media.curtidas)} nos ${p.recentes?.length ?? 0} posts recentes` : null),
    ...linha('Bio', p.bio),
    ...linha('Links da bio', lista(p.linksDaBio)),
    ...linha('A prova', prova),
    ...linha('Privado', p.privado ? 'sim' : null)
  )
}

/**
 * Liga o diálogo do detalhe.
 * @param {HTMLDialogElement} dialogo
 * @param {(negocio: any) => Node[]} [acompanhamento] a seção de cima: a situação e a nota
 */
export function criarDetalhe (dialogo, acompanhamento = () => []) {
  const titulo = /** @type {HTMLElement} */ (dialogo.querySelector('#detalhe-titulo'))
  const corpo = /** @type {HTMLElement} */ (dialogo.querySelector('#detalhe-corpo'))
  /** @type {HTMLElement | null} */
  let quemAbriu = null
  /** @type {string | null} */
  let idAberto = null

  /** @param {any} negocio @param {boolean} parada */
  function preencher (negocio, parada) {
    titulo.textContent = negocio.nome
    corpo.replaceChildren(
      ...acompanhamento(negocio),
      el('h3', {}, 'No mapa'), doMapa(negocio),
      el('h3', {}, 'No site'), doSite(negocio, parada),
      el('h3', {}, 'No Instagram'), doPerfil(negocio, parada)
    )
  }

  async function fechar () {
    const lado = matchMedia('(max-width: 640px)').matches ? 'translateY(24px)' : 'translateX(24px)'
    const saida = animar(dialogo, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: lado }], { duracao: 'rapida', curva: 'sair' })
    if (saida) {
      saida.effect?.updateTiming({ fill: 'forwards' })
      // a janela que não desenha (minimizada, coberta) não anda a animação: o prazo fecha igual
      const prazo = new Promise((resolve) => setTimeout(resolve, 400))
      await Promise.race([saida.finished.catch(() => { /* silêncio declarado: a animação interrompida fecha igual */ }), prazo])
      saida.cancel()
    }
    dialogo.close()
  }

  dialogo.querySelector('#detalhe-fechar')?.addEventListener('click', () => fechar())
  dialogo.addEventListener('click', (e) => { if (e.target === dialogo) fechar() })
  dialogo.addEventListener('cancel', (e) => {
    e.preventDefault()
    fechar()
  })
  // a linha que abriu o detalhe pode ter sido refeita enquanto ele estava aberto: o foco vai ao
  // nome da linha nova do mesmo negócio
  dialogo.addEventListener('close', () => {
    const linhaNova = idAberto === null ? null : document.querySelector(`#linhas tr[data-id="${CSS.escape(idAberto)}"] .negocio-nome`)
    const alvo = quemAbriu?.isConnected ? quemAbriu : linhaNova
    if (alvo instanceof HTMLElement) alvo.focus()
    idAberto = null
  })

  return {
    /**
     * @param {any} negocio
     * @param {HTMLElement} origem quem recebe o foco de volta
     * @param {boolean} [parada] a busca não lê mais nada: o que não foi lido não está na fila
     */
    abrir (negocio, origem, parada = false) {
      quemAbriu = origem
      idAberto = negocio.id
      preencher(negocio, parada)
      corpo.scrollTop = 0
      dialogo.showModal()
      const lado = matchMedia('(max-width: 640px)').matches ? 'translateY(32px)' : 'translateX(32px)'
      animar(dialogo, [{ opacity: 0, transform: lado }, { opacity: 1, transform: 'none' }], { duracao: 'lenta' })
    },
    /** O id do negócio que o detalhe mostra agora; null com ele fechado. */
    get idAberto () {
      return dialogo.open ? idAberto : null
    },
    /**
     * Refaz o corpo do detalhe aberto com o negócio atualizado, sem abrir de novo nem rolar.
     * @param {any} negocio
     * @param {boolean} parada
     */
    renovar (negocio, parada) {
      if (!dialogo.open || negocio.id !== idAberto) return
      const rolagem = corpo.scrollTop
      preencher(negocio, parada)
      corpo.scrollTop = rolagem
    }
  }
}
