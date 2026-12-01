#!/usr/bin/env node
// A linha de comando do garimpo. O terminal mostra só contagem e o caminho da pasta: nome,
// telefone e @ de negócio ficam nos arquivos da pasta de saída, nunca na tela nem no log.
// Códigos de saída: 0 completo; 1 outro erro; 2 entrada inválida; 3 parcial ou cancelado (no
// conferir, uma fonte bloqueada); 4 o mapa mudou de formato (no conferir, qualquer fonte); 5 a
// pasta está em uso por outra execução.
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { hostDe } from '../compartilhado/url.mjs'
import { filtrar } from '../dominio/filtro.mjs'
import { conferir } from './conferir.mjs'
import { garimpar } from './motor.mjs'
import { rodarTela } from './tela/terminal.mjs'

export const USO = `uso:
  garimpo buscar --cidade <nome> --uf <UF> (--ramos a,b | --ramos-arquivo <arquivo>) [opções]
  garimpo conferir
  garimpo tela [--porta <N>] [--nao-abrir]
  garimpo --ajuda      (também -h e --help)
  garimpo --versao     (também --version)

o conferir pergunta ao mapa e ao Instagram se ainda respondem como o garimpo espera, cada um com a
sua consulta de controle, e diz o estado de cada fonte: ok, formato mudou, bloqueado ou sem resposta.
Não lê negócio nem perfil de ninguém e não tem opções.

a tela abre no navegador uma página local para montar a busca, acompanhar o andamento, ver os
negócios, exportar e abrir as buscas anteriores. Ela só atende no 127.0.0.1, e o endereço que o
terminal mostra leva a chave da sessão. Ctrl+C fecha.
  --porta <N>                  a porta (padrão: uma livre)
  --nao-abrir                  não abre o navegador, só mostra o endereço

a busca:
  --cidade <nome>              a cidade (obrigatória)
  --uf <UF>                    o estado, com a sigla de duas letras (obrigatório)
  --ramos <a,b>                os ramos, separados por vírgula
  --ramos-arquivo <arquivo>    um arquivo com um ramo por linha (soma com --ramos)
  --saida <pasta>              onde gravar (padrão: saida/<uf>-<cidade>)
  --csv                        grava também o CSV
  --sem-area                   só a consulta pelo nome da cidade, sem as quatro células da área
  --nao-ler-site               não lê o site de cada negócio (fica só o que o mapa mostra)
  --ler-fora-da-area           lê o site e o Instagram também dos de fora da área da cidade
  --sem-instagram              não lê o perfil do @ que cada negócio aponta
  --posts <N>                  posts recentes por perfil, de 0 a 12 (padrão 3); 0 não faz consulta de post
  --do-zero                    esquece o que a pasta guardou, não usa o cache e pede tudo de novo

os filtros (o resultado filtrado vai para filtrado.jsonl; a saída completa segue inteira, e só quem
passa no filtro tem o site e o Instagram lidos, menos no --com-arroba e no --sem-arroba):
  --sem-site | --com-site      sem site ou com site no mapa (perfil de rede conta como site)
  --sem-site-proprio           sem site próprio: sem site, ou só um perfil de rede ou uma página de links
  --so-ramos <a,b>             só os negócios desses ramos
  --so-categorias <a,b>        só os negócios dessas categorias do mapa
  --nota-minima <0 a 5>
  --avaliacoes-minimas <N>
  --distancia-maxima-km <km>   da distância ao centro da cidade
  --com-arroba | --sem-arroba  tem ou não um @ do Instagram apontado (pelo mapa ou pelo site)

saída: 0 completo, 1 outro erro, 2 entrada inválida, 3 parcial ou cancelado,
       4 o mapa mudou de formato, 5 pasta em uso por outra execução
       (no conferir: 0 tudo ok, 1 alguma sem resposta, 2 entrada inválida, 3 alguma bloqueada,
       4 algum formato mudou)
`

const OPCOES = /** @type {const} */ ({
  cidade: { type: 'string' },
  uf: { type: 'string' },
  ramos: { type: 'string' },
  'ramos-arquivo': { type: 'string' },
  saida: { type: 'string' },
  csv: { type: 'boolean' },
  'sem-area': { type: 'boolean' },
  'nao-ler-site': { type: 'boolean' },
  'ler-fora-da-area': { type: 'boolean' },
  'sem-instagram': { type: 'boolean' },
  posts: { type: 'string' },
  'do-zero': { type: 'boolean' },
  'sem-site': { type: 'boolean' },
  'com-site': { type: 'boolean' },
  'sem-site-proprio': { type: 'boolean' },
  'so-ramos': { type: 'string' },
  'so-categorias': { type: 'string' },
  'nota-minima': { type: 'string' },
  'avaliacoes-minimas': { type: 'string' },
  'distancia-maxima-km': { type: 'string' },
  'com-arroba': { type: 'boolean' },
  'sem-arroba': { type: 'boolean' },
  porta: { type: 'string' },
  'nao-abrir': { type: 'boolean' },
  ajuda: { type: 'boolean', short: 'h' },
  help: { type: 'boolean' },
  versao: { type: 'boolean' },
  version: { type: 'boolean' }
})

/** A versão instalada, lida do package.json que vai junto no pacote. */
function versao () {
  return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
}

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

/**
 * A opção da linha de comando de cada chave do filtro, para a mensagem falar a língua de quem digitou.
 * @type {Record<string, string>}
 */
const OPCAO_DO_FILTRO = {
  notaMinima: '--nota-minima',
  avaliacoesMinimas: '--avaliacoes-minimas',
  distanciaMaximaKm: '--distancia-maxima-km',
  ramos: '--so-ramos',
  categorias: '--so-categorias'
}

/**
 * A falha do leitor de argumentos do Node, dita em português.
 * @param {unknown} falha
 */
function falhaDeLeitura (falha) {
  const texto = falha instanceof Error ? falha.message : String(falha)
  const opcao = /'(-{1,2}[^'\s]+)/.exec(texto)?.[1] ?? 'a opção'
  if (/** @type {{ code?: unknown }} */ (falha)?.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') return `a opção ${opcao} não existe`
  if (/does not take an argument/.test(texto)) return `${opcao} não leva valor`
  if (/ambiguous/.test(texto)) return `o valor de ${opcao} não pode começar com "-"`
  if (/argument missing/.test(texto)) return `${opcao} precisa de um valor`
  return `não entendi os argumentos (${texto})`
}

/** @param {string | undefined} valor @param {string} nome */
function numeroDe (valor, nome) {
  if (valor === undefined || !/^\d+(\.\d+)?$/.test(valor.trim())) throw invalida(`${nome} precisa ser um número (sem sinal)`)
  return Number(valor)
}

/** @param {string} texto */
const lista = (texto) => texto.split(/[,\n]/).map((t) => t.trim()).filter(Boolean)

/** @param {string} caminho */
function lerArquivoDeRamos (caminho) {
  try {
    return lista(readFileSync(caminho, 'utf8'))
  } catch {
    throw invalida(`não consegui ler o arquivo de ramos (${caminho})`)
  }
}

/**
 * Os endereços de teste: um JSON com o endereço do mapa e o intervalo entre pedidos. Só os
 * testes usam; no uso de verdade a variável não existe e vale o endereço e o ritmo padrão.
 * @param {string | undefined} bruto
 */
function enderecosDeTeste (bruto) {
  if (bruto === undefined) return {}
  /** @type {any} */
  let lido
  try {
    lido = JSON.parse(bruto)
  } catch {
    throw invalida('GARIMPO_ENDERECOS não é um JSON')
  }
  if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) throw invalida('GARIMPO_ENDERECOS precisa ser um objeto')
  if (lido.mapa !== undefined && typeof lido.mapa !== 'string') throw invalida('GARIMPO_ENDERECOS: o mapa precisa ser um texto')
  if (lido.instagram !== undefined && typeof lido.instagram !== 'string') throw invalida('GARIMPO_ENDERECOS: o Instagram precisa ser um texto')
  if (lido.ritmoMs !== undefined && !(Number.isFinite(lido.ritmoMs) && lido.ritmoMs >= 0)) throw invalida('GARIMPO_ENDERECOS: ritmoMs precisa ser um número de 0 para cima')
  const hosts = [hostDe(lido.mapa ?? 'https://www.google.com'), hostDe(lido.instagram ?? 'https://www.instagram.com')].filter((h) => h !== null)
  const enderecos = { ...(lido.mapa === undefined ? {} : { mapa: lido.mapa }), ...(lido.instagram === undefined ? {} : { instagram: lido.instagram }) }
  // a rede local não se abre por aqui: a variável chega a quem roda o programa publicado
  return {
    ...(Object.keys(enderecos).length === 0 ? {} : { enderecos }),
    ...(lido.ritmoMs === undefined ? {} : { ritmo: Object.fromEntries(hosts.map((h) => [h, { intervaloMs: lido.ritmoMs }])) })
  }
}

/** @param {Record<string, any>} v */
function filtroDe (v) {
  /** @type {Record<string, unknown>} */
  const filtro = {}
  if (v['sem-site'] && v['com-site']) throw invalida('--sem-site e --com-site se contradizem')
  if (v['com-arroba'] && v['sem-arroba']) throw invalida('--com-arroba e --sem-arroba se contradizem')
  if (v['sem-site']) filtro.semSite = true
  if (v['com-site']) filtro.comSite = true
  if (v['sem-site-proprio']) filtro.semSiteProprio = true
  if (v['com-arroba']) filtro.comArroba = true
  if (v['sem-arroba']) filtro.comArroba = false
  if (v['so-ramos'] !== undefined) filtro.ramos = lista(v['so-ramos'])
  if (v['so-categorias'] !== undefined) filtro.categorias = lista(v['so-categorias'])
  if (v['nota-minima'] !== undefined) filtro.notaMinima = numeroDe(v['nota-minima'], '--nota-minima')
  if (v['avaliacoes-minimas'] !== undefined) filtro.avaliacoesMinimas = numeroDe(v['avaliacoes-minimas'], '--avaliacoes-minimas')
  if (v['distancia-maxima-km'] !== undefined) filtro.distanciaMaximaKm = numeroDe(v['distancia-maxima-km'], '--distancia-maxima-km')
  return filtro
}

/**
 * As opções do motor, a partir da linha de comando.
 * @param {Record<string, any>} v
 * @param {Record<string, string | undefined>} env
 * @returns {import('./motor-opcoes.mjs').OpcoesDoMotor}
 */
function opcoesDe (v, env) {
  const ramos = [...(v.ramos === undefined ? [] : lista(v.ramos)), ...(v['ramos-arquivo'] === undefined ? [] : lerArquivoDeRamos(v['ramos-arquivo']))]
  return {
    cidade: v.cidade,
    uf: v.uf,
    ramos,
    filtro: filtroDe(v),
    area: !v['sem-area'],
    csv: v.csv === true,
    doZero: v['do-zero'] === true,
    lerSite: !v['nao-ler-site'],
    lerForaDaArea: v['ler-fora-da-area'] === true,
    instagram: !v['sem-instagram'],
    ...(v.saida === undefined ? {} : { saida: v.saida }),
    ...(v.posts === undefined ? {} : { posts: numeroDe(v.posts, '--posts') }),
    ...enderecosDeTeste(env.GARIMPO_ENDERECOS)
  }
}

/** @param {number} ms */
const segundos = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`

/**
 * O resumo: só contagens, o veredito, o motivo (quando há) e a pasta.
 * @param {any} fim o evento final
 * @param {number | null} noFiltro quantos passaram no filtro, quando há filtro
 */
function resumo ({ relatorio, pasta }, noFiltro) {
  const e = relatorio.etapas
  const tempo = Date.parse(relatorio.fim) - Date.parse(relatorio.inicio)
  const dentro = (/** @type {string} */ linha) => `  ${linha}`
  // sem nenhum negócio localizado na área nem fora dela, a área não foi medida e não se diz
  const temArea = e.naArea + e.foraDaArea > 0
  return [
    `negócios: ${e.negocios}`,
    ...(temArea
      ? [`na área: ${e.naArea}`, `fora da área: ${e.foraDaArea}`, ...(e.semLocalizacao > 0 ? [`sem localização: ${e.semLocalizacao}`] : [])].map(dentro)
      : []),
    `com site: ${e.comSite}`,
    ...[`próprio: ${e.comSiteProprio}`, `rede social ou página de links: ${e.comRedeNoSite}`].map(dentro),
    `sem site: ${e.semSite}`,
    ...(e.sitesLidos === undefined ? [] : [
      `sites lidos: ${e.sitesLidos}`,
      ...[`no ar: ${e.sitesNoAr}`, `fora do ar: ${e.sitesForaDoAr}`, `redireciona: ${e.sitesRedireciona}`, `lento: ${e.sitesLentos}`,
        `certificado inválido: ${e.sitesCertificado}`, `recusou a leitura: ${e.sitesRecusaram}`].map(dentro)
    ]),
    `com @ apontado: ${e.comArroba}${e.arrobasDoSite === undefined ? '' : ` (${e.arrobasDoSite} achados no site)`}`,
    ...(e.perfisLidos === undefined ? [] : [
      'perfis do Instagram:',
      ...[`lidos: ${e.perfisLidos}`, `não existem: ${e.perfisNaoExistem}`,
        `não lidos: ${e.perfisNaoLidos} (restritos ${e.perfisRestritos}, bloqueados ${e.perfisBloqueados})`,
        `sem @ apontado: ${e.perfisSemArroba}`, `fora da etapa: ${e.perfisForaDaEtapa}`].map(dentro)
    ]),
    ...(noFiltro === null ? [] : [`no filtro: ${noFiltro}`]),
    `consultas: ${e.consultas}`,
    `pedidos: ${e.pedidos}`,
    `tempo: ${segundos(tempo)}`,
    `veredito: ${relatorio.veredito}`,
    ...(relatorio.motivo === null ? [] : [`motivo: ${relatorio.motivo}`]),
    `pasta: ${pasta}`
  ].join('\n') + '\n'
}

/** @type {Record<string, number>} */
const SAIDA_POR_CODIGO = {
  [CODIGOS.ENTRADA_INVALIDA]: 2,
  [CODIGOS.BLOQUEIO]: 3,
  [CODIGOS.FORMATO_MUDOU]: 4,
  [CODIGOS.TRAVADO]: 5
}

/**
 * @param {unknown} erro
 * @returns {{ codigo: number, mensagem: string }}
 */
export function dizerErro (erro) {
  if (!(erro instanceof ErroGarimpo)) {
    // a mensagem de um erro que ninguém previu pode levar dado de negócio (um nome, um endereço): sai só o tipo
    const tipo = erro instanceof Error ? erro.name : typeof erro
    return { codigo: 1, mensagem: `garimpo: erro inesperado (${tipo})` }
  }
  const codigo = SAIDA_POR_CODIGO[erro.codigo] ?? 1
  if (erro.codigo === CODIGOS.FORMATO_MUDOU) {
    return { codigo, mensagem: `garimpo: a página do mapa mudou de formato (${erro.message}); a busca parou e o que deu para colher ficou na pasta` }
  }
  if (erro.codigo === CODIGOS.ENTRADA_INVALIDA) {
    const mensagem = erro.message.replace(/o filtro "(\w+)"/, (trecho, chave) => OPCAO_DO_FILTRO[chave] ?? trecho)
    return { codigo, mensagem: `garimpo: ${mensagem} (garimpo --ajuda mostra o uso)` }
  }
  return { codigo, mensagem: `garimpo: ${erro.message}` }
}

const ESTADO_DITO = { ok: 'ok', 'formato-mudou': 'formato mudou', bloqueado: 'bloqueado', 'sem-resposta': 'sem resposta' }

/**
 * O `garimpo conferir`: uma linha por fonte, só estado e motivo.
 * @param {Record<string, any>} v
 * @param {{ env: Record<string, string | undefined>, saida: (texto: string) => void, erro: (texto: string) => void, sinal?: AbortSignal }} ambiente
 * @returns {Promise<number>}
 */
async function conferirFontes (v, { env, saida, erro, sinal }) {
  try {
    if (Object.keys(v).length > 0) throw invalida('o conferir não tem opções')
    const { fontes, saida: codigo } = await conferir({ ...enderecosDeTeste(env.GARIMPO_ENDERECOS), sinal })
    saida(fontes.map((f) => `${f.fonte}: ${ESTADO_DITO[f.estado]}${f.motivo === null ? '' : ` (${f.motivo})`}\n`).join(''))
    return codigo
  } catch (falha) {
    const dito = dizerErro(falha)
    erro(`${dito.mensagem}\n`)
    return dito.codigo
  }
}

/**
 * @param {string[]} argv
 * @param {object} [ambiente]
 * @param {Record<string, string | undefined>} [ambiente.env]
 * @param {(texto: string) => void} [ambiente.saida]
 * @param {(texto: string) => void} [ambiente.erro]
 * @param {AbortSignal} [ambiente.sinal]
 * @param {boolean} [ambiente.progresso] mostra o andamento no erro padrão
 * @param {boolean} [ambiente.permitirRedeLocal] deixa o site alcançar a rede local; só os testes que chamam esta função ligam
 * @param {string} [ambiente.cwd] onde a tela procura a pasta saida/
 * @param {(url: string) => void} [ambiente.abrir] abre o endereço da tela no navegador
 * @returns {Promise<number>} o código de saída
 */
export async function principal (argv, { env = process.env, saida = (t) => process.stdout.write(t), erro = (t) => process.stderr.write(t), sinal, progresso = false, permitirRedeLocal = false, cwd = process.cwd(), abrir } = {}) {
  /** @type {ReturnType<typeof parseArgs<{ options: typeof OPCOES, allowPositionals: true }>>} */
  let lido
  try {
    lido = parseArgs({ args: argv, options: OPCOES, allowPositionals: true, strict: true })
  } catch (falha) {
    erro(`garimpo: ${falhaDeLeitura(falha)} (garimpo --ajuda mostra o uso)\n`)
    return 2
  }
  const { values, positionals } = lido
  if (values.ajuda || values.help) {
    saida(USO)
    return 0
  }
  if (values.versao || values.version) {
    saida(`garimpo ${versao()}\n`)
    return 0
  }
  if (positionals[0] === 'conferir' && positionals.length === 1) return conferirFontes(values, { env, saida, erro, sinal })
  if (positionals[0] === 'tela' && positionals.length === 1) return rodarTela(values, { cwd, saida, erro, sinal, abrir })
  if (positionals[0] !== 'buscar' || positionals.length !== 1) {
    if (positionals.length === 0) erro(`garimpo: faltou o comando\n\n${USO}`)
    else erro(`garimpo: o comando "${positionals.join(' ')}" não existe (garimpo --ajuda mostra o uso)\n`)
    return 2
  }
  if (values.porta !== undefined || values['nao-abrir'] === true) {
    erro('garimpo: --porta e --nao-abrir são da tela (garimpo --ajuda mostra o uso)\n')
    return 2
  }

  /** @type {any} */
  let fim = null
  let opcoes
  try {
    opcoes = opcoesDe(values, env)
    for await (const e of garimpar({ ...opcoes, sinal, permitirRedeLocal })) {
      if (e.tipo === 'fim') fim = e
      else if (e.tipo === 'aviso') erro(`aviso: ${e.mensagem}\n`)
      else if (e.tipo === 'progresso' && progresso) erro(`consulta ${e.feitas}/${e.total} (${e.negocios} negócios)\n`)
    }
  } catch (falha) {
    if (fim !== null) saida(resumo(fim, null))
    const dito = dizerErro(falha)
    erro(`${dito.mensagem}\n`)
    return dito.codigo
  }
  const temFiltro = Object.keys(opcoes.filtro ?? {}).length > 0
  saida(resumo(fim, temFiltro ? filtrar(fim.negocios, opcoes.filtro).length : null))
  return fim.relatorio.veredito === 'completo' ? 0 : 3
}

const sou = process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
if (sou) {
  const parar = new AbortController()
  // o fim pedido pelo terminal, pelo gerenciador de processos ou pelo fechamento da sessão
  // para igual: a trava sai e o diário fica pronto para a retomada
  for (const sinalDoSistema of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sinalDoSistema, () => parar.abort())
  process.exitCode = await principal(process.argv.slice(2), { sinal: parar.signal, progresso: process.stderr.isTTY })
}
