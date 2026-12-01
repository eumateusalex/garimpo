// O anonimizador de capturas. Uma resposta real de cada fonte é capturada fora
// do repositório e passa por aqui: cada texto e cada número vira um valor
// inventado, a estrutura fica, e só a versão anonimizada pode entrar no Git.
//
// Duas garantias, as que o Git precisa: nenhum valor de entrada sobra na saída
// (o que sai nunca é igual a algo que entrou, mesmo quando a entrada já usava
// valores inventados), fora três coisas que ficam de propósito: o que se passa no
// `--manter`, o host das plataformas públicas (HOSTS_PUBLICOS) e o pedaço de caminho
// que é da estrutura do link (ESTRUTURAIS); e telefone e @ saem da lista única de
// inventados. A troca
// é determinística: a mesma entrada com a mesma semente dá a mesma saída, e o
// mesmo valor vira sempre o mesmo, para as ligações dentro da resposta (o mesmo
// @ no texto e no link) continuarem valendo.
//
// Aceita JSON puro (o Instagram) e a resposta da busca do mapa, que vem com o
// prefixo `)]}'` antes do JSON; o prefixo volta na saída.
//
// O `--manter` preserva o que se passa nele, e a política é usá-lo só para a consulta,
// os dias da semana e os marcadores da estrutura: horário e categoria nunca entram
// nele. O que o teste precisa com a forma real (coordenada e código de post da lista
// de inventados, categoria genérica, horário inventado) se põe à mão na saída. O
// teste das fixturas reprova a coordenada, o código e a categoria de fora da lista; o
// horário a máquina não tem como conferir, e se inventa com cuidado à mão (ver
// CONTRIBUTING.md, "Criar uma fixtura").
//
// Uso: node scripts/anonimizar.mjs <entrada.json> <saida.json> [--manter A,B] [--semente S]
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CODIGOS, ErroGarimpo } from '../src/compartilhado/erros.mjs'
import { normalizarTelefone } from '../src/compartilhado/telefone.mjs'
import { ARROBAS, FIXOS, TELEFONES } from '../testes/fixturas/inventados.mjs'

// Hosts que são da própria plataforma, não de quem foi lido: ficam como estão.
const HOSTS_PUBLICOS = ['instagram.com', 'facebook.com', 'wa.me', 'google.com', 'gstatic.com']
const REDES = ['instagram.com', 'facebook.com']
// Trechos de caminho que dizem o tipo da página, não de quem é: ficam.
const ESTRUTURAIS = new Set([
  'p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'about', 'legal',
  'maps', 'place', 'search', 'dir', 'url', 'img', 'images', 'mapfiles'
])

const SO_TELEFONE = /^\+?[\d\s().-]+$/
const EMAIL = /^[^\s@/:]+@((?:[a-z0-9-]+\.)+[a-z]{2,})$/i
const ARROBA = /^@([A-Za-z0-9._]{1,30})$/
const NOME_DE_PERFIL = /^[A-Za-z0-9._]{1,30}$/
const CONTATO = /^(tel|mailto):(.+)$/i
const ENDERECO = /^(?:(https?:)\/\/)?(www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?([^?#\s]*)(?:[?#]\S*)?$/i
const CELULARES = TELEFONES.map((t) => t.replace(/\D/g, ''))
const FIXOS_DIGITOS = FIXOS.map((t) => t.replace(/\D/g, ''))
const TENTATIVAS_POR_TAMANHO = 64
const MAX_DIGITOS = 15
const MAX_CASAS = 8

/** @param {string} texto */
const resumo = (texto) => BigInt('0x' + createHash('sha256').update(texto).digest('hex').slice(0, 16))

/** @param {string} host */
const publico = (host) => HOSTS_PUBLICOS.some((h) => host === h || host.endsWith(`.${h}`))
/** @param {string} host */
const rede = (host) => REDES.some((h) => host === h || host.endsWith(`.${h}`))

/**
 * A forma em que o telefone veio escrito, para sair na mesma forma.
 * @param {string} texto
 */
function formaDoTelefone (texto) {
  if (/[^\d+]/.test(texto)) return 'mascara'
  if (texto.startsWith('+')) return 'e164'
  return texto.length >= 12 ? 'com55' : 'digitos'
}

/**
 * @param {string} texto
 * @returns {{ nacional: string, forma: string } | null}
 */
function comoTelefone (texto) {
  if (!SO_TELEFONE.test(texto)) return null
  const n = normalizarTelefone(texto)
  if (!n.normalizado || n.e164 === null) return null
  return { nacional: n.e164.slice(3), forma: formaDoTelefone(texto) }
}

/**
 * O que um trecho do caminho de um link é, para saber se se mantém, se vira @,
 * se vira telefone ou se vira um trecho qualquer.
 * @param {string} host
 * @param {number} indice
 * @param {string} segmento
 * @returns {{ tipo: 'estrutural' | 'trecho' } | { tipo: 'arroba', nome: string } | { tipo: 'telefone', nacional: string, forma: string }}
 */
function classeDoSegmento (host, indice, segmento) {
  if (!publico(host)) return { tipo: 'trecho' }
  if (host === 'wa.me' && indice === 0) {
    const telefone = comoTelefone(segmento)
    return telefone ? { tipo: 'telefone', ...telefone } : { tipo: 'trecho' }
  }
  if (ESTRUTURAIS.has(segmento.toLowerCase())) return { tipo: 'estrutural' }
  if (rede(host) && indice === 0 && NOME_DE_PERFIL.test(segmento)) return { tipo: 'arroba', nome: segmento.toLowerCase() }
  return { tipo: 'trecho' }
}

/**
 * @typedef {{ tipo: 'vazio' }
 *   | { tipo: 'texto' }
 *   | { tipo: 'telefone', nacional: string, forma: string }
 *   | { tipo: 'email', dominio: string }
 *   | { tipo: 'arroba', nome: string }
 *   | { tipo: 'contato', esquema: string, interno: Descricao }
 *   | { tipo: 'endereco', esquema: string, www: string, host: string, caminho: string, segmentos: string[] }
 * } Descricao
 */

/**
 * O que um texto é. Só o texto inteiro conta: telefone ou @ no meio de uma frase
 * faz a frase ser texto livre, e o texto livre sai por inteiro.
 * @param {string} texto
 * @returns {Descricao}
 */
function descrever (texto) {
  if (texto.trim() === '') return { tipo: 'vazio' }
  const telefone = comoTelefone(texto)
  if (telefone) return { tipo: 'telefone', ...telefone }
  const email = texto.match(EMAIL)
  if (email) return { tipo: 'email', dominio: email[1].toLowerCase().replace(/^www\./, '') }
  const arroba = texto.match(ARROBA)
  if (arroba) return { tipo: 'arroba', nome: arroba[1].toLowerCase() }
  const contato = texto.match(CONTATO)
  if (contato) {
    const interno = descrever(contato[2])
    if (interno.tipo === 'telefone' || interno.tipo === 'email') return { tipo: 'contato', esquema: contato[1], interno }
    return { tipo: 'texto' }
  }
  const endereco = texto.match(ENDERECO)
  if (endereco) {
    const caminho = endereco[4]
    return {
      tipo: 'endereco', esquema: endereco[1] ?? '', www: endereco[2] ?? '', host: endereco[3].toLowerCase(),
      caminho, segmentos: caminho.split('/').filter(Boolean)
    }
  }
  return { tipo: 'texto' }
}

/**
 * O que a entrada já tem: nada disso pode sair na saída.
 * @typedef {{ telefones: Set<string>, arrobas: Set<string>, hosts: Set<string>, textos: Set<string>, numeros: Set<number> }} Proibidos
 */

/**
 * @param {Descricao} d
 * @param {Proibidos} proibidos
 */
function registrarDescricao (d, proibidos) {
  if (d.tipo === 'telefone') proibidos.telefones.add(d.nacional)
  if (d.tipo === 'email') proibidos.hosts.add(d.dominio)
  if (d.tipo === 'arroba') proibidos.arrobas.add(d.nome)
  if (d.tipo === 'contato') registrarDescricao(d.interno, proibidos)
  if (d.tipo !== 'endereco') return
  if (!publico(d.host)) proibidos.hosts.add(d.host)
  d.segmentos.forEach((segmento, i) => {
    const classe = classeDoSegmento(d.host, i, segmento)
    if (classe.tipo === 'telefone') proibidos.telefones.add(classe.nacional)
    if (classe.tipo === 'arroba') proibidos.arrobas.add(classe.nome)
  })
}

/**
 * @param {unknown} valor
 * @param {Set<string | number>} manter
 * @param {Proibidos} proibidos
 */
function coletar (valor, manter, proibidos) {
  if (Array.isArray(valor)) {
    for (const item of valor) coletar(item, manter, proibidos)
  } else if (valor !== null && typeof valor === 'object') {
    for (const item of Object.values(valor)) coletar(item, manter, proibidos)
  } else if (typeof valor === 'string' && !manter.has(valor)) {
    proibidos.textos.add(valor)
    registrarDescricao(descrever(valor), proibidos)
  } else if (typeof valor === 'number' && !manter.has(valor)) {
    proibidos.numeros.add(valor)
  }
}

/**
 * Os dígitos de um inteiro inventado, com a mesma quantidade de dígitos e sem zero na frente.
 * @param {number} digitos
 * @param {string} base
 */
function inteiroInventado (digitos, base) {
  const menor = digitos === 1 ? 1 : 10 ** (digitos - 1)
  const faixa = 10 ** digitos - menor
  return menor + Number(resumo(base) % BigInt(faixa))
}

/**
 * Casas decimais inventadas, com o último dígito diferente de zero para o
 * número não perder uma casa ao ser escrito de novo.
 * @param {number} casas
 * @param {string} base
 */
function fracaoInventada (casas, base) {
  const digitos = String(resumo(`${base}|fracao`) % 10n ** BigInt(casas)).padStart(casas, '0')
  const ultimo = Number(digitos.slice(-1))
  return digitos.slice(0, -1) + String((ultimo % 9) + 1)
}

/**
 * @param {Map<string, string>} mapa
 * @param {string} chave
 * @param {() => string} novo
 */
function lembrar (mapa, chave, novo) {
  let valor = mapa.get(chave)
  if (valor === undefined) {
    valor = novo()
    mapa.set(chave, valor)
  }
  return valor
}

/**
 * @param {{ semente: string, manter: Set<string | number>, proibidos: Proibidos }} opcoes
 */
function criarTrocador ({ semente, manter, proibidos }) {
  const contagem = { textos: 0, numeros: 0 }
  /** @type {Map<string, string>} */ const telefones = new Map()
  /** @type {Map<string, string>} */ const arrobas = new Map()
  /** @type {Map<string, string>} */ const hosts = new Map()
  /** @type {Map<string, string>} */ const textos = new Map()
  /** @type {Map<string, string>} */ const trechos = new Map()
  /** @type {Map<number, number>} */ const numeros = new Map()
  const telefonesDados = new Set()
  const arrobasDadas = new Set()
  const hostsDados = new Set()
  const textosDados = new Set()
  const numerosDados = new Set()

  /** @param {string} nacional */
  function telefoneNovo (nacional) {
    return lembrar(telefones, nacional, () => {
      const lista = nacional.length === 11 ? CELULARES : FIXOS_DIGITOS
      const comeco = Number(resumo(`${semente}|telefone|${lista.length}`) % BigInt(lista.length))
      for (let i = 0; i < lista.length; i += 1) {
        const candidato = lista[(comeco + i) % lista.length]
        if (proibidos.telefones.has(candidato) || telefonesDados.has(candidato)) continue
        telefonesDados.add(candidato)
        return candidato
      }
      throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'a resposta tem mais telefones do que a lista de inventados')
    })
  }

  /** @param {string} nome */
  function arrobaNova (nome) {
    return lembrar(arrobas, nome, () => {
      const comeco = Number(resumo(`${semente}|arroba`) % BigInt(ARROBAS.length))
      for (let i = comeco; ; i += 1) {
        const rodada = Math.floor(i / ARROBAS.length)
        const candidato = ARROBAS[i % ARROBAS.length] + (rodada > 0 ? `_${rodada}` : '')
        if (proibidos.arrobas.has(candidato) || arrobasDadas.has(candidato)) continue
        arrobasDadas.add(candidato)
        return candidato
      }
    })
  }

  /** @param {string} host */
  function hostNovo (host) {
    return lembrar(hosts, host, () => {
      for (let n = 1; ; n += 1) {
        const candidato = `exemplo-${n}.invalid`
        if (proibidos.hosts.has(candidato) || hostsDados.has(candidato)) continue
        hostsDados.add(candidato)
        return candidato
      }
    })
  }

  /** @param {string} texto */
  function textoNovo (texto) {
    return lembrar(textos, texto, () => {
      for (let n = 1; ; n += 1) {
        const candidato = `Texto inventado ${n}`
        if (proibidos.textos.has(candidato) || textosDados.has(candidato)) continue
        textosDados.add(candidato)
        return candidato
      }
    })
  }

  /** @param {string} segmento */
  const trechoNovo = (segmento) => lembrar(trechos, segmento, () => `trecho-${trechos.size + 1}`)

  /**
   * @param {{ nacional: string, forma: string }} telefone
   * @returns {string}
   */
  function escreverTelefone ({ nacional, forma }) {
    const novo = telefoneNovo(nacional)
    if (forma === 'e164') return `+55${novo}`
    if (forma === 'com55') return `55${novo}`
    if (forma === 'mascara') return `(${novo.slice(0, 2)}) ${novo.slice(2, -4)}-${novo.slice(-4)}`
    return novo
  }

  /**
   * @param {string} host
   * @param {number} indice
   * @param {string} segmento
   */
  function escreverSegmento (host, indice, segmento) {
    const classe = classeDoSegmento(host, indice, segmento)
    if (classe.tipo === 'estrutural') return segmento
    if (classe.tipo === 'arroba') return arrobaNova(classe.nome)
    if (classe.tipo === 'telefone') return escreverTelefone(classe)
    return trechoNovo(segmento)
  }

  /**
   * @param {Descricao & { tipo: 'endereco' }} d
   */
  function escreverEndereco (d) {
    const host = publico(d.host) ? d.host : hostNovo(d.host)
    const inicio = (d.esquema ? `${d.esquema}//` : '') + d.www + host
    if (d.segmentos.length === 0) return inicio + d.caminho
    const partes = d.segmentos.map((segmento, i) => escreverSegmento(d.host, i, segmento))
    return `${inicio}/${partes.join('/')}${d.caminho.endsWith('/') ? '/' : ''}`
  }

  /**
   * @param {Descricao} d
   * @param {string} original
   * @returns {string}
   */
  function escrever (d, original) {
    if (d.tipo === 'telefone') return escreverTelefone(d)
    if (d.tipo === 'email') return `contato@${hostNovo(d.dominio)}`
    if (d.tipo === 'arroba') return `@${arrobaNova(d.nome)}`
    if (d.tipo === 'contato') return `${d.esquema}:${escrever(d.interno, original)}`
    if (d.tipo === 'endereco') return escreverEndereco(d)
    return textoNovo(original)
  }

  /** @param {string} texto */
  function trocarTexto (texto) {
    if (manter.has(texto)) return texto
    const d = descrever(texto)
    if (d.tipo === 'vazio') return texto
    contagem.textos += 1
    return escrever(d, texto)
  }

  /** @param {number} n */
  function trocarNumero (n) {
    if (manter.has(n)) return n
    contagem.numeros += 1
    const existente = numeros.get(n)
    if (existente !== undefined) return existente
    const [inteira, casas = ''] = String(Math.abs(n)).split('.')
    let digitos = Math.min(MAX_DIGITOS, inteira.length)
    for (let tentativa = 0; tentativa < TENTATIVAS_POR_TAMANHO * MAX_DIGITOS; tentativa += 1) {
      if (tentativa > 0 && tentativa % TENTATIVAS_POR_TAMANHO === 0) digitos = Math.min(MAX_DIGITOS, digitos + 1)
      const base = `${semente}|${n}|${tentativa}`
      let valor = inteiroInventado(digitos, base)
      if (casas) valor = Number(`${valor}.${fracaoInventada(Math.min(casas.length, MAX_CASAS), base)}`)
      const candidato = n < 0 ? -valor : valor
      if (candidato === n || proibidos.numeros.has(candidato) || numerosDados.has(candidato)) continue
      numerosDados.add(candidato)
      numeros.set(n, candidato)
      return candidato
    }
    throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'não achei um número inventado livre para esta resposta')
  }

  /**
   * @param {unknown} valor
   * @returns {any}
   */
  function trocar (valor) {
    if (Array.isArray(valor)) return valor.map(trocar)
    if (valor !== null && typeof valor === 'object') {
      return Object.fromEntries(Object.entries(valor).map(([chave, item]) => [chave, trocar(item)]))
    }
    if (typeof valor === 'string') return trocarTexto(valor)
    if (typeof valor === 'number') return trocarNumero(valor)
    return valor
  }

  return { trocar, contagem }
}

/**
 * Anonimiza e conta o que trocou.
 * @param {unknown} entrada qualquer valor que o JSON carrega
 * @param {{ semente?: string, manter?: Array<string | number> }} [opcoes]
 *   `manter`: valores exatos que ficam (marcadores estruturais, enumerações)
 * @returns {{ saida: any, textos: number, numeros: number }}
 */
export function anonimizarContando (entrada, { semente = 'garimpo', manter = [] } = {}) {
  const guardar = new Set(manter)
  /** @type {Proibidos} */
  const proibidos = { telefones: new Set(), arrobas: new Set(), hosts: new Set(), textos: new Set(), numeros: new Set() }
  coletar(entrada, guardar, proibidos)
  const { trocar, contagem } = criarTrocador({ semente, manter: guardar, proibidos })
  const saida = trocar(entrada)
  return { saida, textos: contagem.textos, numeros: contagem.numeros }
}

/**
 * @param {unknown} entrada
 * @param {{ semente?: string, manter?: Array<string | number> }} [opcoes]
 * @returns {any}
 */
export function anonimizar (entrada, opcoes) {
  return anonimizarContando(entrada, opcoes).saida
}

const USO = 'uso: node scripts/anonimizar.mjs <entrada.json> <saida.json> [--manter A,B] [--semente S]'

/**
 * A resposta da busca do mapa começa com `)]}'` numa linha própria, antes do JSON. Devolve
 * esse começo (com a quebra de linha), ou texto vazio quando a captura é JSON puro.
 * @param {string} bruto
 */
function prefixoDoMapa (bruto) {
  if (!bruto.startsWith(")]}'")) return ''
  const fim = bruto.indexOf('\n')
  return fim === -1 ? ")]}'" : bruto.slice(0, fim + 1)
}

/**
 * @param {string[]} argumentos
 * @returns {{ entrada: string, saida: string, manter: Array<string | number>, semente?: string } | null}
 */
function lerArgumentos (argumentos) {
  /** @type {string[]} */
  const posicionais = []
  /** @type {Array<string | number>} */
  let manter = []
  /** @type {string | undefined} */
  let semente
  for (let i = 0; i < argumentos.length; i += 1) {
    const a = argumentos[i]
    if (a === '--manter' || a === '--semente') {
      const valor = argumentos[i + 1]
      if (valor === undefined) return null
      i += 1
      if (a === '--semente') semente = valor
      else manter = valor.split(',').flatMap((v) => (/^-?\d+(\.\d+)?$/.test(v) ? [v, Number(v)] : [v]))
    } else if (a.startsWith('--')) {
      return null
    } else {
      posicionais.push(a)
    }
  }
  if (posicionais.length !== 2) return null
  return { entrada: posicionais[0], saida: posicionais[1], manter, semente }
}

/**
 * A linha de comando. Devolve o código de saída: 0 ok, 1 falha de leitura ou de
 * conteúdo, 2 uso errado. Nunca imprime valor da captura: o que a tela mostra
 * vai para o histórico do terminal.
 * @param {string[]} argumentos
 * @returns {Promise<number>}
 */
export async function principal (argumentos) {
  const lidos = lerArgumentos(argumentos)
  if (!lidos) {
    process.stderr.write(`${USO}\n`)
    return 2
  }
  if (resolve(lidos.entrada) === resolve(lidos.saida)) {
    process.stderr.write('a saída não pode ser o arquivo de entrada: a captura original se perderia\n')
    return 2
  }
  let bruto
  try {
    bruto = await readFile(lidos.entrada, 'utf8')
  } catch (erro) {
    process.stderr.write(`não consegui ler ${lidos.entrada}: ${/** @type {any} */ (erro)?.code ?? 'erro'}\n`)
    return 1
  }
  const prefixo = prefixoDoMapa(bruto)
  let entrada
  try {
    entrada = JSON.parse(bruto.slice(prefixo.length))
  } catch {
    // a mensagem do analisador pode citar um pedaço do conteúdo: não se repete na tela
    process.stderr.write('o arquivo de entrada não é JSON válido\n')
    return 1
  }
  try {
    const { saida, textos, numeros } = anonimizarContando(entrada, { semente: lidos.semente, manter: lidos.manter })
    // a resposta do mapa volta como veio: o prefixo e o JSON numa linha só, que é o que o leitor espera
    await writeFile(lidos.saida, prefixo === '' ? `${JSON.stringify(saida, null, 2)}\n` : `${prefixo}${JSON.stringify(saida)}`)
    process.stdout.write(`${textos} textos e ${numeros} números trocados em ${lidos.saida}\n`)
    return 0
  } catch (erro) {
    process.stderr.write(`${/** @type {any} */ (erro)?.message ?? 'erro'}\n`)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await principal(process.argv.slice(2))
}
