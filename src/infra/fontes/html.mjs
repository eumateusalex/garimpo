// O leitor de HTML do site: um varredor de caracteres tolerante que só extrai o que o motor
// usa (os href de a, link e area, o content de meta, o JSON dos dados estruturados e o texto
// visível). Nada de expressão regular sobre o documento: ela erra em HTML torto sem avisar,
// e aqui cada regra (comentário, script, aspas, entidade) é um passo que se testa sozinho.

const TETO_PADRAO = 2 * 1024 * 1024
const TETO_DO_TEXTO_DA_ANCORA = 200
// Quantos links de uma página se guardam: página de verdade não chega perto, e a que passa
// disso é lixo que custaria uma leitura de endereço por link.
export const TETO_DE_LINKS = 5000
const BRANCOS = new Set([' ', '\t', '\n', '\r', '\f', ' '])
// Elementos cujo conteúdo não é texto visível nem tem o que ler: pula-se até o fecho.
const DE_CONTEUDO_CRU = new Set(['script', 'style', 'title', 'textarea'])
const TIPO_DOS_DADOS = 'application/ld+json'

const ENTIDADES = new Map([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' '],
  ['ordm', 'º'], ['ordf', 'ª'], ['copy', '©'], ['reg', '®'], ['middot', '·'], ['hellip', '…'],
  ['ndash', '–'], ['mdash', '—'], ['laquo', '«'], ['raquo', '»']
])
// letra + acento: &atilde; é "a" com til. As marcas combinantes do Unicode compõem a letra.
const MARCAS = new Map([
  ['acute', '́'], ['grave', '̀'], ['circ', '̂'], ['tilde', '̃'], ['cedil', '̧'], ['uml', '̈']
])

/** @param {string} c */
const ehLetra = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
/** @param {string} c */
const ehBranco = (c) => BRANCOS.has(c)

/**
 * Colapsa qualquer sequência de espaços em um só e apara as pontas.
 * @param {string} texto
 */
function colapsar (texto) {
  /** @type {string[]} */
  const palavras = []
  const n = texto.length
  let i = 0
  while (i < n) {
    while (i < n && ehBranco(texto[i])) i += 1
    let fim = i
    while (fim < n && !ehBranco(texto[fim])) fim += 1
    if (fim > i) palavras.push(texto.slice(i, fim))
    i = fim
  }
  return palavras.join(' ')
}

/** @param {string} nome o que está entre & e ; */
function entidadeNomeada (nome) {
  const direta = ENTIDADES.get(nome)
  if (direta !== undefined) return direta
  const marca = MARCAS.get(nome.slice(1))
  if (marca !== undefined && ehLetra(nome[0])) return (nome[0] + marca).normalize('NFC')
  return null
}

/** @param {string} nome o que está entre &# e ; */
function entidadeNumerica (nome) {
  const hexa = nome[0] === 'x' || nome[0] === 'X'
  const digitos = hexa ? nome.slice(1) : nome
  const valido = digitos !== '' && [...digitos].every((c) => (c >= '0' && c <= '9') || (hexa && ((c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))))
  if (!valido) return null
  const codigo = Number.parseInt(digitos, hexa ? 16 : 10)
  const fora = codigo < 1 || codigo > 0x10ffff || (codigo >= 0xd800 && codigo <= 0xdfff)
  return fora ? null : String.fromCodePoint(codigo)
}

/**
 * Troca as entidades que se conhecem; a que não se conhece fica como veio.
 * @param {string} texto
 */
function decodificar (texto) {
  let e = texto.indexOf('&')
  if (e === -1) return texto
  /** @type {string[]} */
  const saida = []
  let desde = 0
  while (e !== -1) {
    // o ";" se procura só na janela de uma entidade: "&" sem fecho não varre o resto do texto
    const ponto = texto.slice(e, e + 11).indexOf(';')
    const fim = ponto === -1 ? -1 : e + ponto
    const cabe = fim !== -1
    const corpo = cabe ? texto.slice(e + 1, fim) : ''
    const valor = !cabe ? null : corpo[0] === '#' ? entidadeNumerica(corpo.slice(1)) : entidadeNomeada(corpo)
    if (valor === null) {
      e = texto.indexOf('&', e + 1)
      continue
    }
    saida.push(texto.slice(desde, e), valor)
    desde = fim + 1
    e = texto.indexOf('&', desde)
  }
  saida.push(texto.slice(desde))
  return saida.join('')
}

/**
 * A posição do fecho `</nome` (em qualquer caixa) a partir de `desde`, ou -1.
 * @param {string} doc
 * @param {string} nome
 * @param {number} desde
 */
function acharFecho (doc, nome, desde) {
  let p = doc.indexOf('</', desde)
  while (p !== -1) {
    if (doc.slice(p + 2, p + 2 + nome.length).toLowerCase() === nome) return p
    p = doc.indexOf('</', p + 2)
  }
  return -1
}

/**
 * Lê uma tag de abertura a partir do `<`: o nome, os atributos e onde ela termina.
 * Aspas que nunca fecham não engolem a página: o valor vai até o próximo `>`.
 * @param {string} doc
 * @param {number} inicio posição do `<`
 */
function lerTag (doc, inicio) {
  const n = doc.length
  let p = inicio + 1
  while (p < n && !ehBranco(doc[p]) && doc[p] !== '/' && doc[p] !== '>') p += 1
  const nome = doc.slice(inicio + 1, p).toLowerCase()
  /** @type {Map<string, string>} */
  const atributos = new Map()
  for (;;) {
    while (p < n && (ehBranco(doc[p]) || doc[p] === '/')) p += 1
    if (p >= n) return { nome, atributos, fim: n }
    if (doc[p] === '>') return { nome, atributos, fim: p + 1 }
    const comeco = p
    // um "=" no começo do nome é lixo: entra no nome para o laço sempre avançar
    p += 1
    while (p < n && !ehBranco(doc[p]) && doc[p] !== '=' && doc[p] !== '/' && doc[p] !== '>') p += 1
    const chave = doc.slice(comeco, p).toLowerCase()
    while (p < n && ehBranco(doc[p])) p += 1
    let valor = ''
    if (doc[p] === '=') {
      p += 1
      while (p < n && ehBranco(doc[p])) p += 1
      const aspa = doc[p]
      if (aspa === '"' || aspa === "'") {
        // o valor fecha na aspa par; um "<" antes dela mostra aspa esquecida, e o valor acaba no ">"
        let q = p + 1
        while (q < n && doc[q] !== aspa && doc[q] !== '<') q += 1
        const fechou = doc[q] === aspa
        // sem a aspa par, o valor acaba no ">" que vem antes do "<": procurar além dele não muda nada
        const maior = fechou ? -1 : doc.slice(p + 1, q).indexOf('>')
        const ate = fechou || maior === -1 ? q : p + 1 + maior
        valor = doc.slice(p + 1, ate)
        p = fechou ? ate + 1 : ate
      } else {
        const comecoDoValor = p
        while (p < n && !ehBranco(doc[p]) && doc[p] !== '>') p += 1
        valor = doc.slice(comecoDoValor, p)
      }
    }
    if (!atributos.has(chave)) atributos.set(chave, decodificar(valor))
  }
}

/**
 * O tipo do script sem a caixa, sem os espaços e sem o parâmetro.
 * @param {string | undefined} tipo
 */
const tipoLimpo = (tipo) => (tipo ?? '').split(';')[0].trim().toLowerCase()

/**
 * @param {string} entrada
 * @param {{ teto?: number }} [opcoes] `teto`: quantos caracteres de entrada se leem; o resto se ignora
 * @returns {{ links: Array<{ href: string, texto: string, tag: string }>, metas: Array<{ nome: string, conteudo: string }>, blocosJson: unknown[], jsonInvalidos: number, texto: string, truncado: boolean }}
 */
export function lerHtml (entrada, { teto = TETO_PADRAO } = {}) {
  const inteiro = typeof entrada === 'string' ? entrada : ''
  const truncado = inteiro.length > teto
  const doc = truncado ? inteiro.slice(0, teto) : inteiro
  /** @type {Array<{ href: string, texto: string, tag: string }>} */
  const links = []
  /** @type {Array<{ nome: string, conteudo: string }>} */
  const metas = []
  /** @type {unknown[]} */
  const blocosJson = []
  let jsonInvalidos = 0
  /** @type {string[]} */
  const pedacos = []
  /** @type {{ href: string, partes: string[] } | null} */
  let ancora = null

  const fecharAncora = () => {
    if (ancora === null) return
    links.push({ href: ancora.href, texto: colapsar(ancora.partes.join('')).slice(0, TETO_DO_TEXTO_DA_ANCORA), tag: 'a' })
    ancora = null
  }
  /** @param {string} bruto */
  const texto = (bruto) => {
    const t = decodificar(bruto)
    pedacos.push(t)
    ancora?.partes.push(t)
  }
  /** @param {string} conteudo */
  const lerDados = (conteudo) => {
    try {
      blocosJson.push(JSON.parse(conteudo))
    } catch {
      jsonInvalidos += 1 // JSON quebrado se conta e se pula: a página segue sendo lida
    }
  }

  let i = 0
  while (i < doc.length) {
    const abre = doc.indexOf('<', i)
    if (abre === -1) {
      texto(doc.slice(i))
      break
    }
    if (abre > i) texto(doc.slice(i, abre))
    i = abre
    const proximo = doc[i + 1]
    if (doc.startsWith('<!--', i)) {
      const fim = doc.indexOf('-->', i + 4)
      i = fim === -1 ? doc.length : fim + 3
    } else if (proximo === '!' || proximo === '?') {
      const fim = doc.indexOf('>', i)
      i = fim === -1 ? doc.length : fim + 1
    } else if (proximo === '/') {
      const fim = doc.indexOf('>', i)
      const nome = doc.slice(i + 2, fim === -1 ? doc.length : fim).trim().toLowerCase()
      if (nome === 'a') fecharAncora()
      pedacos.push(' ')
      ancora?.partes.push(' ')
      i = fim === -1 ? doc.length : fim + 1
    } else if (proximo === undefined || !ehLetra(proximo)) {
      texto('<')
      i += 1
    } else {
      const tag = lerTag(doc, i)
      i = tag.fim
      pedacos.push(' ')
      ancora?.partes.push(' ')
      if (tag.nome === 'a') {
        fecharAncora()
        const href = (tag.atributos.get('href') ?? '').trim()
        if (href !== '' && links.length < TETO_DE_LINKS) ancora = { href, partes: [] }
      } else if (tag.nome === 'link' || tag.nome === 'area') {
        const href = (tag.atributos.get('href') ?? '').trim()
        if (href !== '' && links.length < TETO_DE_LINKS) links.push({ href, texto: '', tag: tag.nome })
      } else if (tag.nome === 'meta') {
        const nome = (tag.atributos.get('name') ?? tag.atributos.get('property') ?? '').trim().toLowerCase()
        const conteudo = tag.atributos.get('content')
        if (nome !== '' && conteudo !== undefined) metas.push({ nome, conteudo })
      } else if (DE_CONTEUDO_CRU.has(tag.nome)) {
        const fecho = acharFecho(doc, tag.nome, i)
        const conteudo = doc.slice(i, fecho === -1 ? doc.length : fecho)
        if (tag.nome === 'script' && tipoLimpo(tag.atributos.get('type')) === TIPO_DOS_DADOS) lerDados(conteudo)
        const fimDoFecho = fecho === -1 ? -1 : doc.indexOf('>', fecho)
        i = fecho === -1 || fimDoFecho === -1 ? doc.length : fimDoFecho + 1
      }
    }
  }
  fecharAncora()
  return { links, metas, blocosJson, jsonInvalidos, texto: colapsar(pedacos.join('')), truncado }
}
