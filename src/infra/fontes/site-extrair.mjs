// O que se tira de uma página de site já lida: os @ (de link, de dados estruturados ou soltos
// no texto), e-mails, telefones, WhatsApp, outras redes e as páginas de contato. Quem lê o
// HTML é o `html.mjs`; aqui só se olha para o que ele devolveu, por varredura de caracteres
// no texto curto, nunca por expressão regular sobre o documento.
import { normalizarArroba } from '../../compartilhado/arroba.mjs'
import { normalizarTelefone } from '../../compartilhado/telefone.mjs'
import { semAcento } from '../../compartilhado/texto.mjs'
import { hostDe, tipoDoHost } from '../../compartilhado/url.mjs'
import { ORDEM_DA_ORIGEM } from '../../dominio/arroba-do-site.mjs'

/** @typedef {{ arroba: string, origem: 'link' | 'sameAs' | 'texto' }} ArrobaAchado */

// Um @ solto na frase com menos letras que isto é ruído (o "@2x" de um nome de imagem, um "@a").
const MINIMO_DO_ARROBA_NO_TEXTO = 3
const PROFUNDIDADE_DOS_DADOS = 12
// Terminações de arquivo que o "e-mail" de um nome de imagem ou de script teria.
const ARQUIVOS_NO_LUGAR_DE_EMAIL = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'css', 'js', 'avif'])
const ARQUIVOS_QUE_NAO_SAO_PAGINA = new Set([
  'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'avif', 'zip', 'rar', 'doc', 'docx', 'xls', 'xlsx',
  'ppt', 'pptx', 'mp3', 'mp4', 'css', 'js', 'xml', 'json', 'txt'
])
// Primeiro trecho do caminho que é botão de compartilhar, não perfil.
const COMPARTILHAR = new Set(['share', 'sharer', 'sharer.php', 'sharing', 'intent', 'dialog', 'plugins'])
const PALAVRAS_DE_CONTATO = new Set([
  'contato', 'contatos', 'atendimento', 'localizacao', 'sobre', 'institucional',
  'faleconosco', 'quemsomos', 'sobrenos', 'comochegar', 'ondeestamos'
])
const DUPLAS_DE_CONTATO = new Set(['fale conosco', 'quem somos', 'sobre nos', 'como chegar', 'onde estamos'])
const TETO_DO_TEXTO_DE_CONTATO = 40
// Um telefone brasileiro se escreve em até sete grupos de dígitos ("55 11 9 00 00 00 01"); a janela de
// tentativa não passa disso, senão o custo vira cúbico numa página de dígitos soltos (a página vem de fora).
const JANELA_DO_TELEFONE = 6
// Só os primeiros caracteres do texto se varrem atrás de telefone: o resto de uma página gigante é ruído.
const TETO_DO_TEXTO_DO_TELEFONE = 200000

/** @param {string} c */
const ehDigito = (c) => c >= '0' && c <= '9'
/** @param {string} c */
const ehLetraOuDigito = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || ehDigito(c)

/**
 * Resolve o endereço contra a página; null quando não é http nem https.
 * @param {string} href
 * @param {string} base
 */
function resolver (href, base) {
  try {
    const url = new URL(href, base)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null // href que o parser recusa não é endereço: a página segue sendo lida
  }
}

/**
 * Anda sobre os dados estruturados e entrega cada texto que está sob a chave pedida
 * (em texto simples ou dentro de lista), em qualquer fundo do JSON.
 * @param {unknown} valor
 * @param {(chave: string, texto: string) => void} aoAchar
 * @param {number} [fundo]
 */
function percorrer (valor, aoAchar, fundo = 0) {
  if (fundo > PROFUNDIDADE_DOS_DADOS || valor === null || typeof valor !== 'object') return
  if (Array.isArray(valor)) {
    for (const item of valor) percorrer(item, aoAchar, fundo + 1)
    return
  }
  for (const [chave, filho] of Object.entries(valor)) {
    const textos = Array.isArray(filho) ? filho : [filho]
    for (const t of textos) if (typeof t === 'string') aoAchar(chave, t)
    percorrer(filho, aoAchar, fundo + 1)
  }
}

/**
 * Os telefones brasileiros de um texto, em E.164. Cada sequência de dígitos e separadores
 * é tentada a partir de cada grupo, da esquerda para a direita, e vale o maior trecho que
 * se prova número: assim "3 (11) 90000-0018" não vira um número torto com o 3 na frente.
 * @param {string} texto
 * @returns {string[]}
 */
function telefonesDoTexto (texto) {
  if (texto.length > TETO_DO_TEXTO_DO_TELEFONE) texto = texto.slice(0, TETO_DO_TEXTO_DO_TELEFONE)
  /** @type {string[]} */
  const achados = []
  /** @type {string[][]} */
  const sequencias = []
  /** @type {string[]} */
  let grupos = []
  let atual = ''
  const fecharGrupo = () => {
    if (atual !== '') grupos.push(atual)
    atual = ''
  }
  for (const c of texto) {
    if (ehDigito(c)) atual += c
    else if (c === '+' && atual === '') atual = '+'
    else if (c === ' ' || c === '-' || c === '.' || c === '(' || c === ')' || c === ' ') {
      if (atual !== '+') fecharGrupo()
    } else {
      fecharGrupo()
      if (grupos.length > 0) sequencias.push(grupos)
      grupos = []
    }
  }
  fecharGrupo()
  if (grupos.length > 0) sequencias.push(grupos)

  for (const seq of sequencias) {
    let i = 0
    while (i < seq.length) {
      let fim = -1
      let numero = null
      for (let j = i; j < seq.length && j <= i + JANELA_DO_TELEFONE; j += 1) {
        const prova = normalizarTelefone(seq.slice(i, j + 1).join(' '))
        if (prova.e164 !== null) {
          fim = j
          numero = prova.e164
        }
      }
      if (numero === null) {
        i += 1
        continue
      }
      achados.push(numero)
      i = fim + 1
    }
  }
  return achados
}

/**
 * Os e-mails de um texto: em cada @, o que vem colado antes e depois.
 * @param {string} texto
 * @returns {string[]}
 */
function emailsDoTexto (texto) {
  /** @type {string[]} */
  const achados = []
  let pos = texto.indexOf('@')
  while (pos !== -1) {
    let ini = pos
    while (ini > 0 && (ehLetraOuDigito(texto[ini - 1]) || '._%+-'.includes(texto[ini - 1]))) ini -= 1
    let fim = pos + 1
    while (fim < texto.length && (ehLetraOuDigito(texto[fim]) || texto[fim] === '.' || texto[fim] === '-')) fim += 1
    const dominio = texto.slice(pos + 1, fim).replace(/\.+$/, '')
    const local = texto.slice(ini, pos)
    const ultimo = dominio.split('.').pop() ?? ''
    const comPonto = dominio.includes('.') && !dominio.startsWith('.') && !dominio.includes('..')
    const terminacaoValida = ultimo.length >= 2 && [...ultimo].every((c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'))
    if (local !== '' && comPonto && terminacaoValida && !ARQUIVOS_NO_LUGAR_DE_EMAIL.has(ultimo.toLowerCase())) {
      achados.push(`${local}@${dominio}`.toLowerCase())
    }
    pos = texto.indexOf('@', pos + 1)
  }
  return achados
}

/**
 * Os @ soltos na frase: o @ que começa palavra, não o que está no meio de um e-mail.
 * @param {string} texto
 * @returns {string[]}
 */
function arrobasDoTexto (texto) {
  /** @type {string[]} */
  const achados = []
  let pos = texto.indexOf('@')
  while (pos !== -1) {
    const antes = pos === 0 ? ' ' : texto[pos - 1]
    const colado = ehLetraOuDigito(antes) || '._%+-'.includes(antes)
    let fim = pos + 1
    while (fim < texto.length && (ehLetraOuDigito(texto[fim]) || texto[fim] === '.' || texto[fim] === '_')) fim += 1
    const nome = texto.slice(pos + 1, fim).replace(/\.+$/, '')
    const arroba = colado ? null : normalizarArroba(nome)
    const soDigitos = nome !== '' && [...nome].every((c) => ehDigito(c) || c === '.')
    if (arroba !== null && arroba.length >= MINIMO_DO_ARROBA_NO_TEXTO && !soDigitos) achados.push(arroba)
    pos = texto.indexOf('@', fim)
  }
  return achados
}

/**
 * O endereço de uma rede que não é o Instagram nem o WhatsApp, sem parâmetro nem barra no
 * fim; null para a raiz da rede, para o botão de compartilhar e para o que não é rede.
 * @param {URL} url
 * @param {ReturnType<typeof tipoDoHost>} tipo o tipo do endereço, já lido por quem chama
 * @returns {string | null}
 */
function redeDe (url, tipo) {
  if (tipo !== 'facebook' && tipo !== 'outro' && tipo !== 'links') return null
  const segmentos = url.pathname.split('/').filter(Boolean)
  if (segmentos.length === 0) return null
  if (segmentos.some((s) => COMPARTILHAR.has(s.toLowerCase()))) return null
  return `https://${url.host}/${segmentos.join('/')}`
}

/**
 * O número do link de conversa do WhatsApp, em E.164; null quando o link não traz número.
 * @param {URL} url
 * @returns {string | null}
 */
function numeroDoWhatsapp (url) {
  const doParametro = url.searchParams.get('phone')
  const [primeiro] = url.pathname.split('/').filter(Boolean)
  const cru = url.hostname.replace(/^www\./, '') === 'wa.me' ? primeiro : doParametro
  if (cru === null || cru === undefined) return null
  const digitos = [...cru].filter(ehDigito).join('')
  return normalizarTelefone('+' + digitos).e164
}

/** Quantas páginas de contato de uma página se guardam: o site só segue as primeiras. */
const TETO_DE_CONTATOS = 20

/**
 * Soma os achados sem repetir, na ordem em que apareceram (o Set guarda a ordem de entrada).
 * @param {Set<string>} lista
 * @param {string[]} novos
 */
function somar (lista, novos) {
  for (const n of novos) lista.add(n)
}

/**
 * Se o link ou o texto dele é de uma página de contato: palavra inteira, nunca pedaço de
 * palavra ("sobremesas" não é "sobre"), e texto curto (frase longa que cita "sobre" não conta).
 * @param {string} caminho
 * @param {string} texto
 */
function ehDeContato (caminho, texto) {
  /** @param {string} t */
  const palavras = (t) => semAcento(t).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const lista = [...palavras(caminho), ...(texto.length <= TETO_DO_TEXTO_DE_CONTATO ? palavras(texto) : [])]
  for (let i = 0; i < lista.length; i += 1) {
    if (PALAVRAS_DE_CONTATO.has(lista[i])) return true
    if (i + 1 < lista.length && DUPLAS_DE_CONTATO.has(`${lista[i]} ${lista[i + 1]}`)) return true
  }
  return false
}

/**
 * @param {URL} url
 * @param {string} pagina
 */
function ehOutraPaginaDoMesmoHost (url, pagina) {
  if (hostDe(url.href) !== hostDe(pagina)) return false
  const ponta = url.pathname.split('/').pop() ?? ''
  const ponto = ponta.lastIndexOf('.')
  if (ponto !== -1 && ARQUIVOS_QUE_NAO_SAO_PAGINA.has(ponta.slice(ponto + 1).toLowerCase())) return false
  const igual = (/** @type {string} */ a, /** @type {string} */ b) => a.replace(/\/$/, '') === b.replace(/\/$/, '')
  const semFragmento = new URL(url.href)
  semFragmento.hash = ''
  const propria = new URL(pagina)
  propria.hash = ''
  return !igual(semFragmento.href, propria.href)
}

/**
 * @param {ReturnType<typeof import('./html.mjs').lerHtml>} lido
 * @param {string} pagina o endereço da página lida, contra o qual os links relativos se resolvem
 * @returns {{ arrobas: ArrobaAchado[], emails: string[], telefones: string[], whatsapp: string[], redes: string[], contatos: string[] }}
 */
export function extrairDaPagina (lido, pagina) {
  /** @type {Map<string, ArrobaAchado>} */
  const arrobas = new Map()
  /** @type {Set<string>} */
  const emails = new Set()
  /** @type {Set<string>} */
  const telefones = new Set()
  /** @type {Set<string>} */
  const whatsapp = new Set()
  /** @type {Set<string>} */
  const redes = new Set()
  /** @type {Set<string>} */
  const contatos = new Set()
  /** @param {string} arroba @param {'link' | 'sameAs' | 'texto'} origem */
  const guardarArroba = (arroba, origem) => {
    const antes = arrobas.get(arroba)
    if (antes === undefined || ORDEM_DA_ORIGEM[origem] < ORDEM_DA_ORIGEM[antes.origem]) {
      arrobas.set(arroba, { arroba, origem })
    }
  }
  /** @param {string} endereco @param {'link' | 'sameAs'} origem */
  const olharEndereco = (endereco, origem) => olharUrl(resolver(endereco, pagina), origem)
  /** @param {URL | null} url @param {'link' | 'sameAs'} origem */
  const olharUrl = (url, origem) => {
    if (url === null) return
    const tipo = tipoDoHost(url.hostname.replace(/^www\./, ''))
    if (tipo === 'instagram') {
      const arroba = normalizarArroba(url.href)
      if (arroba !== null) guardarArroba(arroba, origem)
    } else if (tipo === 'whatsapp') {
      const numero = numeroDoWhatsapp(url)
      if (numero !== null) somar(whatsapp, [numero])
    } else {
      const rede = redeDe(url, tipo)
      if (rede !== null) somar(redes, [rede])
    }
  }

  for (const { href, texto, tag } of lido.links) {
    if (tag !== 'a' && tag !== 'area') continue
    const baixo = href.toLowerCase()
    if (baixo.startsWith('mailto:')) {
      const [endereco] = href.slice(7).split('?')
      somar(emails, emailsDoTexto(decodeURIComponentSeguro(endereco)))
    } else if (baixo.startsWith('tel:')) {
      somar(telefones, telefonesDoTexto(decodeURIComponentSeguro(href.slice(4))))
    } else {
      const url = resolver(href, pagina)
      olharUrl(url, 'link')
      if (tag === 'a' && contatos.size < TETO_DE_CONTATOS && url !== null && ehOutraPaginaDoMesmoHost(url, pagina) && ehDeContato(url.pathname, texto)) {
        const limpa = new URL(url.href)
        limpa.hash = ''
        contatos.add(limpa.href)
      }
    }
  }

  for (const bloco of lido.blocosJson) {
    percorrer(bloco, (chave, texto) => {
      if (chave === 'sameAs') olharEndereco(texto, 'sameAs')
      else if (chave === 'telephone') somar(telefones, telefonesDoTexto(texto))
      else if (chave === 'email') somar(emails, emailsDoTexto(texto.replace(/^mailto:/i, '')))
    })
  }
  for (const meta of lido.metas) {
    somar(emails, emailsDoTexto(meta.conteudo))
    somar(telefones, telefonesDoTexto(meta.conteudo))
  }
  somar(emails, emailsDoTexto(lido.texto))
  somar(telefones, telefonesDoTexto(lido.texto))
  for (const arroba of arrobasDoTexto(lido.texto)) guardarArroba(arroba, 'texto')

  return { arrobas: [...arrobas.values()], emails: [...emails], telefones: [...telefones], whatsapp: [...whatsapp], redes: [...redes], contatos: [...contatos] }
}

/** @param {string} texto */
function decodeURIComponentSeguro (texto) {
  try {
    return decodeURIComponent(texto)
  } catch {
    return texto // escape quebrado no link: vale o texto como veio
  }
}
