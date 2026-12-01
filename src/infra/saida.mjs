// A saída da execução: negocios.jsonl (a fonte, uma linha por negócio), o CSV
// para planilha e o relatorio.json. Cada arquivo nasce provisório e é renomeado,
// para uma queda no meio nunca deixar a saída velha pela metade.
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { whatsappDe } from '../dominio/whatsapp.mjs'

const COLUNAS = [
  'id', 'nome', 'ramos', 'consultas', 'categorias', 'endereco', 'cidade', 'lat', 'lng', 'distanciaKm', 'naArea',
  'telefone', 'whatsapp', 'site', 'tipoDeSite', 'estadoDoSite', 'arroba', 'seguidores', 'nota', 'avaliacoes', 'horario', 'aviso',
  'linkDoMapa'
]

// Planilha trata como fórmula o trecho que começa com um destes caracteres, mesmo com espaço ou
// aspas antes. Trecho começa no início do valor e depois de cada ponto e vírgula (a planilha em
// português separa colunas por ele) e de cada quebra de linha: o apóstrofo ali a desarma.
const COMECO_DE_FORMULA = /(^|[;\r\n])(?=[\s"]*[=+\-@\t\r])/g

/**
 * Número sai como número: o sinal de menos de uma coordenada não é fórmula. Texto tem cada
 * trecho desarmado, e o valor com aspas, vírgula, ponto e vírgula ou quebra sai entre aspas.
 * @param {string | number | boolean | null | undefined} valor
 */
function celula (valor) {
  if (valor === null || valor === undefined) return ''
  let texto = String(valor)
  if (typeof valor === 'string') texto = texto.replace(COMECO_DE_FORMULA, (_, antes) => `${antes}'`)
  return /[",;\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto
}

/** O número sem o "+" do E.164, que a planilha leria como fórmula. */
const soDigitos = (/** @type {string | null | undefined} */ e164) => e164?.replace(/^\+/, '') ?? null

/** @param {import('../compartilhado/tipos.mjs').Negocio} n */
function linhaDoCsv (n) {
  const valores = [
    n.id, n.nome, n.ramos.join(';'), n.consultas.join(';'), n.categorias.join(';'), n.endereco, n.cidadeDoEndereco,
    n.coordenadas?.lat, n.coordenadas?.lng, n.distanciaKm, n.naArea,
    n.telefone ? (soDigitos(n.telefone.e164) ?? n.telefone.cru) : null,
    soDigitos(whatsappDe(n)?.numero),
    n.site?.url, n.site?.tipo, n.siteLido?.estado,
    // o @ do perfil lido é o que o Instagram confirmou; sem ele, o que o mapa ou o site apontou
    n.perfil?.arroba ?? n.arrobaApontada?.arroba,
    n.perfil?.estado === 'lido' ? n.perfil.seguidores : null,
    n.nota, n.avaliacoes, n.horario, n.aviso, n.linkDoMapa
  ]
  return valores.map(celula).join(',')
}

/**
 * @param {string} pasta
 * @param {string} nome
 * @param {string} conteudo
 */
export async function gravarInteiro (pasta, nome, conteudo) {
  const destino = join(pasta, nome)
  // um nome por gravação: duas gravações do mesmo arquivo em voo não dividem o provisório
  const provisorio = `${destino}.${randomUUID()}.tmp`
  try {
    await writeFile(provisorio, conteudo)
    await rename(provisorio, destino)
  } finally {
    await rm(provisorio, { force: true })
  }
}

/**
 * O CSV dos negócios. Com as anotações (a situação e a nota que a pessoa deu a cada negócio na
 * tela), duas colunas entram no fim.
 * @param {import('../compartilhado/tipos.mjs').Negocio[]} negocios
 * @param {Map<string, { situacao: string | null, nota: string }>} [anotacoes]
 */
export function comoCsv (negocios, anotacoes) {
  const cabecalho = anotacoes ? [...COLUNAS, 'situacao', 'anotacao'] : COLUNAS
  /** @param {import('../compartilhado/tipos.mjs').Negocio} n */
  const comAnotacao = (n) => [linhaDoCsv(n), celula(anotacoes?.get(n.id)?.situacao), celula(anotacoes?.get(n.id)?.nota)].join(',')
  return '\uFEFF' + [cabecalho.join(','), ...negocios.map(anotacoes ? comAnotacao : linhaDoCsv)].join('\r\n') + '\r\n'
}

/** @param {import('../compartilhado/tipos.mjs').Negocio[]} negocios */
export const comoJsonl = (negocios) => negocios.map((n) => `${JSON.stringify(n)}\n`).join('')

/**
 * @param {string} pasta
 * @param {import('../compartilhado/tipos.mjs').Negocio[]} negocios
 * @param {import('../compartilhado/tipos.mjs').Relatorio} relatorio
 * @param {{ csv?: boolean }} [opcoes] sem a opção, o CSV sai; o motor passa o que quem chamou pediu (por padrão, não)
 * @returns {Promise<void>}
 */
export async function gravarSaida (pasta, negocios, relatorio, { csv = true } = {}) {
  await mkdir(pasta, { recursive: true })
  await gravarInteiro(pasta, 'negocios.jsonl', comoJsonl(negocios))
  // o CSV de uma rodada anterior não fica ao lado do JSON novo dizendo outra coisa
  if (csv) await gravarInteiro(pasta, 'negocios.csv', comoCsv(negocios))
  else await rm(join(pasta, 'negocios.csv'), { force: true })
  await gravarInteiro(pasta, 'relatorio.json', `${JSON.stringify(relatorio, null, 2)}\n`)
}

/**
 * Os negócios que passaram no filtro, ao lado da saída completa.
 * @param {string} pasta
 * @param {import('../compartilhado/tipos.mjs').Negocio[]} negocios
 * @param {{ csv?: boolean }} [opcoes] o CSV só sai quando pedido
 * @returns {Promise<void>}
 */
export async function gravarFiltrado (pasta, negocios, { csv = false } = {}) {
  await mkdir(pasta, { recursive: true })
  await gravarInteiro(pasta, 'filtrado.jsonl', comoJsonl(negocios))
  if (csv) await gravarInteiro(pasta, 'filtrado.csv', comoCsv(negocios))
  else await rm(join(pasta, 'filtrado.csv'), { force: true })
}

/**
 * Apaga o filtrado de uma rodada anterior quando esta não teve filtro: ele descreveria outra busca.
 * @param {string} pasta
 * @returns {Promise<void>}
 */
export async function apagarFiltrado (pasta) {
  await rm(join(pasta, 'filtrado.jsonl'), { force: true })
  await rm(join(pasta, 'filtrado.csv'), { force: true })
}

/**
 * O texto do arquivo, ou vazio se ele não existe.
 * @param {string} arquivo
 */
async function lerOuVazio (arquivo) {
  try {
    return await readFile(arquivo, 'utf8')
  } catch (erro) {
    if (/** @type {any} */ (erro)?.code === 'ENOENT') return ''
    throw erro
  }
}

/**
 * Se o arquivo existe e não acaba em quebra de linha. Lê só o último byte: o arquivo
 * cresce a execução inteira e relê-lo a cada anexo seria quadrático.
 * @param {string} arquivo
 */
async function acabaCortado (arquivo) {
  let h
  try {
    h = await open(arquivo, 'r')
  } catch (erro) {
    if (/** @type {any} */ (erro)?.code === 'ENOENT') return false
    throw erro
  }
  try {
    const { size } = await h.stat()
    if (size === 0) return false
    const ultimo = Buffer.alloc(1)
    await h.read(ultimo, 0, 1, size - 1)
    return ultimo[0] !== 0x0a
  } finally {
    await h.close()
  }
}

/**
 * Anexa linhas JSON ao arquivo. Uma queda pode ter deixado a última linha cortada, e a
 * anexação começa em linha nova.
 * @param {string} pasta
 * @param {string} nome
 * @param {unknown[]} registros
 */
async function anexarLinhas (pasta, nome, registros) {
  if (registros.length === 0) return
  await mkdir(pasta, { recursive: true })
  const arquivo = join(pasta, nome)
  const quebra = (await acabaCortado(arquivo)) ? '\n' : ''
  await appendFile(arquivo, quebra + registros.map((r) => `${JSON.stringify(r)}\n`).join(''))
}

/**
 * Anexa o que o mapa mostrou, para uma retomada achar sem pedir de novo.
 * @param {string} pasta
 * @param {import('../compartilhado/tipos.mjs').Negocio[]} negocios
 * @returns {Promise<void>}
 */
export async function anexarLugares (pasta, negocios) {
  await anexarLinhas(pasta, 'lugares.jsonl', negocios)
}

/**
 * Os lugares anexados, na ordem. A mesma leitura pode aparecer mais de uma vez; juntar é com o domínio.
 * @param {string} pasta
 * @returns {Promise<import('../compartilhado/tipos.mjs').Negocio[]>}
 */
export async function lerLugares (pasta) {
  const texto = await lerOuVazio(join(pasta, 'lugares.jsonl'))
  /** @type {import('../compartilhado/tipos.mjs').Negocio[]} */
  const lugares = []
  for (const linha of texto.split('\n')) {
    if (linha === '') continue
    try {
      lugares.push(JSON.parse(linha))
    } catch {
      // linha cortada por uma queda: o lugar volta na próxima leitura do mapa
    }
  }
  return lugares
}

/**
 * Anexa o que o site de cada host mostrou (um registro por linha), para a retomada achar sem
 * pedir de novo. Mesma proteção da linha cortada que `anexarLugares` tem.
 * @param {string} pasta
 * @param {Array<{ host: string, site: import('../compartilhado/tipos.mjs').SiteLido }>} registros
 * @returns {Promise<void>}
 */
export async function anexarSites (pasta, registros) {
  await anexarLinhas(pasta, 'sites.jsonl', registros)
}

// As listas que quem usa o site lido percorre: registro sem uma delas não volta.
const LISTAS_DO_SITE = ['paginas', 'arrobas', 'emails', 'telefones', 'whatsapp', 'redes']

/**
 * Os sites já lidos, por host. Quando um host aparece mais de uma vez vale a última linha;
 * linha cortada por uma queda se pula, e o host volta a ser lido.
 * @param {string} pasta
 * @returns {Promise<Map<string, import('../compartilhado/tipos.mjs').SiteLido>>}
 */
export async function lerSites (pasta) {
  const texto = await lerOuVazio(join(pasta, 'sites.jsonl'))
  /** @type {Map<string, import('../compartilhado/tipos.mjs').SiteLido>} */
  const sites = new Map()
  for (const linha of texto.split('\n')) {
    if (linha === '') continue
    try {
      const lido = JSON.parse(linha)
      const site = lido?.site
      if (typeof lido?.host === 'string' && typeof site === 'object' && site !== null && LISTAS_DO_SITE.every((c) => Array.isArray(site[c]))) sites.set(lido.host, site)
    } catch {
      // linha cortada por uma queda: o site volta na próxima leitura
    }
  }
  return sites
}

/**
 * Anexa o perfil que cada @ mostrou (um registro por linha), para a retomada achar sem pedir
 * de novo. Mesma proteção da linha cortada que `anexarSites` tem.
 * @param {string} pasta
 * @param {Array<{ arroba: string, perfil: import('../compartilhado/tipos.mjs').PerfilLido }>} registros
 * @returns {Promise<void>}
 */
export async function anexarPerfis (pasta, registros) {
  await anexarLinhas(pasta, 'perfis.jsonl', registros)
}

/**
 * Os perfis já lidos, por @. Quando um @ aparece mais de uma vez vale a última linha; linha
 * cortada por uma queda se pula, e o @ volta a ser lido.
 * @param {string} pasta
 * @returns {Promise<Map<string, import('../compartilhado/tipos.mjs').PerfilLido>>}
 */
export async function lerPerfis (pasta) {
  const texto = await lerOuVazio(join(pasta, 'perfis.jsonl'))
  /** @type {Map<string, import('../compartilhado/tipos.mjs').PerfilLido>} */
  const perfis = new Map()
  for (const linha of texto.split('\n')) {
    if (linha === '') continue
    try {
      const lido = JSON.parse(linha)
      if (typeof lido?.arroba === 'string' && typeof lido?.perfil === 'object' && lido.perfil !== null) perfis.set(lido.arroba, lido.perfil)
    } catch { /* silêncio declarado: linha cortada por uma queda, e o perfil volta na próxima leitura */ }
  }
  return perfis
}
