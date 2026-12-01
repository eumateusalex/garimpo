// O gerador da identidade. Lê marca/tokens.json e marca/desenho.json, as duas
// fontes únicas, e escreve o que se usa: marca/marca.css (as variáveis do claro e
// do escuro, as fontes, a escala e o movimento), marca/simbolo.svg, marca/logo.svg,
// marca/icone.svg e marca/icone-pequeno.svg (o favicon, de 16 e 32 px). Nenhum desses arquivos se edita à mão: muda o token, roda o
// gerador. O teste em testes/marca/ reprova o arquivo que não bate com o gerador.
//
// Uso: node scripts/marca.mjs            escreve os quatro arquivos
//      node scripts/marca.mjs --conferir sai 1 se algum estiver desatualizado
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const PASTA = new URL('../marca/', import.meta.url)

/**
 * @typedef {{ primitiva: Record<string, string>, claro: Record<string, string>, escuro: Record<string, string> }} Cores
 * @typedef {{ cor: Cores, fonte: Record<string, string>, tamanho: Record<string, string>, peso: Record<string, string>,
 *   entrelinha: Record<string, string>, espacejamento: Record<string, string>, espaco: Record<string, string>,
 *   raio: Record<string, string>, movimento: { curva: Record<string, string>, duracao: Record<string, string> },
 *   sombra: { claro: Record<string, string>, escuro: Record<string, string> } }} Tokens
 * @typedef {{ x: number, y: number, r: number, papel: 'apoio' | 'achado' }} Ponto
 * @typedef {{ quadro: number, pontos: Ponto[] }} Simbolo
 * @typedef {{ simbolo: Simbolo, simboloPequeno: Simbolo, nome: { texto: string, largura: number, d: string } }} Desenho
 */

/** As chaves que começam com `$` são descrição, não valor. @param {Record<string, any>} objeto */
const entradas = (objeto) => Object.entries(objeto).filter(([chave]) => !chave.startsWith('$'))

/**
 * A cor de cada papel de um tema, já resolvida para o hexadecimal.
 * @param {Tokens} tokens
 * @param {'claro' | 'escuro'} tema
 * @returns {Record<string, string>}
 */
export function coresDoTema (tokens, tema) {
  /** @type {Record<string, string>} */
  const cores = {}
  for (const [papel, primitiva] of entradas(tokens.cor[tema])) {
    const hex = tokens.cor.primitiva[primitiva]
    if (hex === undefined) throw new Error(`o papel ${tema}.${papel} aponta para a primitiva ${primitiva}, que não existe`)
    cores[papel] = hex
  }
  return cores
}

/** @param {string} prefixo @param {Record<string, string>} grupo @param {string} recuo */
const variaveis = (prefixo, grupo, recuo) => entradas(grupo).map(([nome, valor]) => `${recuo}--${prefixo}-${nome}: ${valor};`).join('\n')

// As fontes servidas de marca/fontes/, cada família em dois recortes: o latino
// básico e o estendido. O navegador baixa só o recorte que a página usa.
const LATINO = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215'
const LATINO_ESTENDIDO = 'U+0100-024F, U+1E00-1EFF, U+2020, U+20A0-20AB, U+20AD-20CF, U+2113, U+2C60-2C7F, U+A720-A7FF'
export const FONTES = [
  { familia: 'Manrope', arquivo: 'manrope-variavel-latin.woff2', pesos: '200 800', recorte: LATINO },
  { familia: 'Manrope', arquivo: 'manrope-variavel-latin-ext.woff2', pesos: '200 800', recorte: LATINO_ESTENDIDO },
  { familia: 'Geist Mono', arquivo: 'geist-mono-variavel-latin.woff2', pesos: '100 900', recorte: LATINO },
  { familia: 'Geist Mono', arquivo: 'geist-mono-variavel-latin-ext.woff2', pesos: '100 900', recorte: LATINO_ESTENDIDO }
]

/** @param {{ familia: string, arquivo: string, pesos: string, recorte: string }} fonte */
const faceDaFonte = (fonte) => `@font-face {
  font-family: "${fonte.familia}";
  src: url("fontes/${fonte.arquivo}") format("woff2");
  font-weight: ${fonte.pesos};
  font-display: swap;
  unicode-range: ${fonte.recorte};
}`

/**
 * O CSS das variáveis. O tema segue o sistema, e `data-tema="claro"` ou
 * `data-tema="escuro"` no elemento raiz fixa um dos dois.
 * @param {Tokens} tokens
 */
export function gerarCss (tokens) {
  const claro = coresDoTema(tokens, 'claro')
  const escuro = coresDoTema(tokens, 'escuro')
  const reduzido = Object.fromEntries(entradas(tokens.movimento.duracao).map(([nome]) => [nome, '0ms']))
  return `/* Gerado por scripts/marca.mjs a partir de marca/tokens.json. Não edite à mão. */
${FONTES.map(faceDaFonte).join('\n')}

:root {
  color-scheme: light dark;
${variaveis('fonte', tokens.fonte, '  ')}
${variaveis('tam', tokens.tamanho, '  ')}
${variaveis('peso', tokens.peso, '  ')}
${variaveis('entrelinha', tokens.entrelinha, '  ')}
${variaveis('espacejamento', tokens.espacejamento, '  ')}
${variaveis('esp', tokens.espaco, '  ')}
${variaveis('raio', tokens.raio, '  ')}
${variaveis('curva', tokens.movimento.curva, '  ')}
${variaveis('dur', tokens.movimento.duracao, '  ')}
}

:root,
[data-tema="claro"] {
  color-scheme: light;
${variaveis('cor', claro, '  ')}
${variaveis('sombra', tokens.sombra.claro, '  ')}
}

@media (prefers-color-scheme: dark) {
  :root:not([data-tema="claro"]) {
    color-scheme: dark;
${variaveis('cor', escuro, '    ')}
${variaveis('sombra', tokens.sombra.escuro, '    ')}
  }
}

[data-tema="escuro"] {
  color-scheme: dark;
${variaveis('cor', escuro, '  ')}
${variaveis('sombra', tokens.sombra.escuro, '  ')}
}

/* O crivo peneira: os pontos de apoio descem e voltam em onda, de cima para
   baixo, e o achado cresce e assenta. Um ciclo dura --dur-peneirar; quem usa
   escalona os pontos com animation-delay. */
@keyframes peneirar-apoio {
  0%, 100% { transform: none; opacity: 1; }
  18% { transform: translateY(12%) scale(0.8); opacity: 0.5; }
  42% { transform: none; opacity: 1; }
}
@keyframes peneirar-achado {
  0%, 30%, 100% { transform: none; }
  48% { transform: scale(1.3); }
  70% { transform: none; }
}

@media (prefers-reduced-motion: reduce) {
  :root {
${variaveis('dur', reduzido, '    ')}
  }
}
`
}

/** @param {Simbolo} simbolo */
const pontos = (simbolo) => simbolo.pontos
  .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" class="${p.papel}"/>`).join('')

/**
 * O estilo dentro do SVG, para o arquivo trocar de cor com o tema do sistema
 * também quando é aberto sozinho ou usado como favicon.
 * @param {Tokens} tokens
 * @param {boolean} comNome
 */
function estiloDoSvg (tokens, comNome) {
  const claro = coresDoTema(tokens, 'claro')
  const escuro = coresDoTema(tokens, 'escuro')
  /** @param {Record<string, string>} c */
  const regras = (c) => `.apoio{fill:${c.apoio}}.achado{fill:${c.achado}}${comNome ? `.nome{fill:${c.texto}}` : ''}`
  return `<style>${regras(claro)}@media (prefers-color-scheme:dark){${regras(escuro)}}</style>`
}

// O nome entra a 0,0242 da escala de desenho, com a linha de base na altura do
// ponto de baixo do símbolo, e começa a 42 unidades da borda esquerda (10 de vão).
const ESCALA_DO_NOME = 0.0242
const LINHA_DE_BASE = 22.2
const INICIO_DO_NOME = 42

/** @param {Tokens} tokens @param {Desenho} desenho */
export function gerarSimbolo (tokens, desenho) {
  const q = desenho.simbolo.quadro
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${q} ${q}" width="${q}" height="${q}" role="img" aria-label="${desenho.nome.texto}">${estiloDoSvg(tokens, false)}${pontos(desenho.simbolo)}</svg>\n`
}

/** @param {Tokens} tokens @param {Desenho} desenho */
export function gerarLogo (tokens, desenho) {
  const q = desenho.simbolo.quadro
  const largura = Math.ceil(INICIO_DO_NOME + desenho.nome.largura * ESCALA_DO_NOME)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largura} ${q}" width="${largura * 2}" height="${q * 2}" role="img" aria-label="${desenho.nome.texto}">${estiloDoSvg(tokens, true)}${pontos(desenho.simbolo)}<path class="nome" transform="translate(${INICIO_DO_NOME} ${LINHA_DE_BASE}) scale(${ESCALA_DO_NOME})" d="${desenho.nome.d}"/></svg>\n`
}

/**
 * A primitiva pelo nome; a que não existe é erro, para o arquivo gerado nunca
 * sair com uma cor vazia.
 * @param {Tokens} tokens @param {string} nome
 */
export function primitiva (tokens, nome) {
  const hex = tokens.cor.primitiva[nome]
  if (hex === undefined) throw new Error(`a primitiva ${nome} não existe`)
  return hex
}

// As cores do ícone, iguais nos dois temas: o quadro escuro, os pontos de
// apoio em cinza e o achado no verde vivo.
const DO_ICONE = ['escuro-950', 'escuro-500', 'verde-400']

/**
 * O ícone: o símbolo sobre o quadro escuro, igual nos dois temas. O raio do
 * quadro é 22,5% do lado. O pequeno usa o símbolo de três pontos e é desenhado
 * para 16 e 32 px (o favicon).
 * @param {Tokens} tokens @param {Desenho} desenho @param {'simbolo' | 'simboloPequeno'} [qual]
 */
export function gerarIcone (tokens, desenho, qual = 'simbolo') {
  const simbolo = desenho[qual]
  const q = simbolo.quadro
  const lado = qual === 'simbolo' ? q * 4 : q
  const [quadro, apoio, achado] = DO_ICONE.map((nome) => primitiva(tokens, nome))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${q} ${q}" width="${lado}" height="${lado}" role="img" aria-label="${desenho.nome.texto}"><style>.apoio{fill:${apoio}}.achado{fill:${achado}}</style><rect width="${q}" height="${q}" rx="${q * 0.225}" fill="${quadro}"/>${pontos(simbolo)}</svg>\n`
}

/** Lê as duas fontes e devolve o conteúdo esperado de cada arquivo gerado. @param {URL} [pasta] */
export async function gerarTudo (pasta = PASTA) {
  /** @type {Tokens} */
  const tokens = JSON.parse(await readFile(new URL('tokens.json', pasta), 'utf8'))
  /** @type {Desenho} */
  const desenho = JSON.parse(await readFile(new URL('desenho.json', pasta), 'utf8'))
  return {
    'marca.css': gerarCss(tokens),
    'simbolo.svg': gerarSimbolo(tokens, desenho),
    'logo.svg': gerarLogo(tokens, desenho),
    'icone.svg': gerarIcone(tokens, desenho),
    'icone-pequeno.svg': gerarIcone(tokens, desenho, 'simboloPequeno')
  }
}

/**
 * Os arquivos gerados que não batem com o que está em disco.
 * @param {URL} [pasta]
 */
export async function desatualizados (pasta = PASTA) {
  const esperado = await gerarTudo(pasta)
  /** @type {string[]} */
  const errados = []
  for (const [nome, conteudo] of Object.entries(esperado)) {
    const atual = await readFile(new URL(nome, pasta), 'utf8').catch((/** @type {any} */ erro) => {
      if (erro?.code === 'ENOENT') return null // o arquivo que falta conta como desatualizado
      throw erro
    })
    if (atual !== conteudo) errados.push(nome)
  }
  return errados
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--conferir')) {
    const errados = await desatualizados()
    if (errados.length > 0) {
      console.error(`desatualizado: ${errados.join(', ')}. Rode: node scripts/marca.mjs`)
      process.exitCode = 1
    } else console.log('marca em dia')
  } else {
    for (const [nome, conteudo] of Object.entries(await gerarTudo())) await writeFile(new URL(nome, PASTA), conteudo)
    console.log('marca gerada')
  }
}
