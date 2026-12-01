// O servidor da tela: `node:http` em 127.0.0.1, numa porta livre. Serve a página (uma lista
// fechada de arquivos, sem montar caminho com o que vem do pedido), a API da busca e os
// eventos por SSE. Todo pedido passa antes pela sessão (Host, Origin e token). A função de
// busca vem de fora: a linha de comando entrega a porta pública do motor.
import { createServer } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ErroGarimpo } from '../../compartilhado/erros.mjs'
import { anotar, pedidoDeAnotacao } from './anotacoes.mjs'
import { abrirBusca, exportar, lerBusca, listarBuscas } from './anteriores.mjs'
import { BuscaOcupada, criarBuscas } from './busca.mjs'
import { nomeValido, opcoesDaTela } from './opcoes.mjs'
import { criarSessao } from './sessao.mjs'

const PAGINA = fileURLToPath(new URL('./pagina/', import.meta.url))
const MARCA = fileURLToPath(new URL('../../../marca/', import.meta.url))
const DOMINIO = fileURLToPath(new URL('../../dominio/', import.meta.url))
const TETO_DO_CORPO = 16 * 1024
const PULSO_MS = 15_000

/** @type {Record<string, string>} */
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
}

const MARCA_SERVIDA = ['marca.css', 'icone-pequeno.svg', 'icone.svg', 'simbolo.svg', 'fontes/manrope-variavel-latin.woff2', 'fontes/manrope-variavel-latin-ext.woff2', 'fontes/geist-mono-variavel-latin.woff2', 'fontes/geist-mono-variavel-latin-ext.woff2']

// O que a página importa do domínio, para contar e achar o WhatsApp como a linha de comando.
const DOMINIO_SERVIDO = ['contagens.mjs', 'whatsapp.mjs']

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/** @type {Record<string, string>} */
const SEGURANCA = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-frame-options': 'DENY'
}

/**
 * A lista fechada do que se serve: o caminho do pedido e o arquivo em disco. A página entra
 * com o que a pasta dela tem quando a tela abre; a marca e o domínio, só o que a tela usa.
 */
async function arquivosServidos () {
  /** @type {Map<string, string>} */
  const mapa = new Map([['/', join(PAGINA, 'index.html')]])
  for (const nome of await readdir(PAGINA)) if (TIPOS[extname(nome)] && nome !== 'index.html') mapa.set(`/pagina/${nome}`, join(PAGINA, nome))
  for (const nome of MARCA_SERVIDA) mapa.set(`/marca/${nome}`, join(MARCA, nome))
  for (const nome of DOMINIO_SERVIDO) mapa.set(`/dominio/${nome}`, join(DOMINIO, nome))
  return mapa
}

/**
 * O logo dentro da página, sem o estilo próprio do arquivo: a cor vem das variáveis do tema
 * que a pessoa escolheu, não só do tema do sistema.
 */
async function logoEmLinha () {
  const svg = await readFile(join(MARCA, 'logo.svg'), 'utf8')
  return svg.trim().replace(/<style>.*?<\/style>/s, '').replace(/ width="\d+" height="\d+"/, ' class="logo"')
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} corpo
 */
function json (res, status, corpo) {
  res.writeHead(status, { ...SEGURANCA, 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(corpo))
}

/** O trecho do caminho decodificado; o torto vira vazio, que nenhum nome aceita. @param {string} trecho */
function decodificar (trecho) {
  try {
    return decodeURIComponent(trecho)
  } catch {
    return ''
  }
}

/**
 * O corpo JSON do POST, com teto. Devolve o status do erro quando não serve.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<{ corpo: unknown } | { status: number, erro: string }>}
 */
async function lerCorpo (req) {
  if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) return { status: 415, erro: 'o corpo precisa ser JSON' }
  /** @type {Buffer[]} */
  const partes = []
  let tamanho = 0
  for await (const parte of req) {
    tamanho += parte.length
    if (tamanho > TETO_DO_CORPO) return { status: 413, erro: 'o corpo passa de 16 KB' }
    partes.push(parte)
  }
  try {
    return { corpo: JSON.parse(Buffer.concat(partes).toString('utf8') || '{}') }
  } catch {
    return { status: 400, erro: 'o corpo não é um JSON' }
  }
}

/**
 * Abre a tela.
 * @param {object} opcoes
 * @param {import('./busca.mjs').Garimpar} opcoes.garimpar a busca: a porta pública do motor
 * @param {string} [opcoes.raiz] onde fica a pasta de saída; padrão: a pasta de trabalho
 * @param {number} [opcoes.porta] padrão: uma livre
 * @param {(texto: string) => void} [opcoes.dizer] o terminal
 */
export async function abrirTela ({ garimpar, raiz = process.cwd(), porta = 0, dizer = () => {} }) {
  const saida = join(raiz, 'saida')
  const arquivos = await arquivosServidos()
  const logo = await logoEmLinha()
  const buscas = criarBuscas({ garimpar, saida, dizer })
  /** @type {ReturnType<typeof criarSessao>} */
  let sessao

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url */
  async function servirArquivo (req, res, url) {
    const arquivo = arquivos.get(url.pathname)
    if (arquivo === undefined) return json(res, 404, { erro: 'não existe' })
    let conteudo = await readFile(arquivo)
    if (url.pathname === '/') conteudo = Buffer.from(conteudo.toString('utf8').replace('<!--logo-->', logo))
    res.writeHead(200, { ...SEGURANCA, 'content-type': TIPOS[extname(arquivo)] })
    res.end(conteudo)
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  function servirEventos (req, res) {
    const desde = Number(req.headers['last-event-id'])
    res.writeHead(200, { ...SEGURANCA, 'content-type': 'text/event-stream; charset=utf-8', connection: 'keep-alive' })
    res.write('retry: 2000\n\n')
    const parar = buscas.ouvir(Number.isInteger(desde) && desde > 0 ? desde : 0, (e) => res.write(`id: ${e.id}\ndata: ${JSON.stringify(e.dados)}\n\n`))
    const pulso = setInterval(() => res.write(': pulso\n\n'), PULSO_MS)
    pulso.unref()
    req.on('close', () => {
      clearInterval(pulso)
      parar()
    })
  }

  /**
   * @param {import('node:http').ServerResponse} res
   * @param {() => string} iniciar
   */
  function comecar (res, iniciar) {
    try {
      return json(res, 202, { nome: iniciar() })
    } catch (erro) {
      if (erro instanceof BuscaOcupada) return json(res, 409, { erro: erro.message })
      throw erro
    }
  }

  /**
   * Grava a situação ou a nota de um negócio da busca. O negócio precisa ser dela: o id que
   * não está na lista não ganha anotação.
   * @param {import('node:http').ServerResponse} res @param {string} nome @param {unknown} corpo
   */
  async function servirAnotacao (res, nome, corpo) {
    let pedido
    try {
      pedido = pedidoDeAnotacao(corpo)
    } catch (erro) {
      if (erro instanceof ErroGarimpo) return json(res, 400, { erro: erro.message })
      throw erro
    }
    const aberta = await abrirBusca(saida, nome)
    if (aberta === null) return json(res, 404, { erro: 'essa busca não existe' })
    if (!aberta.negocios.some((n) => n.id === pedido.id)) return json(res, 404, { erro: 'esse negócio não é desta busca' })
    return json(res, 200, { id: pedido.id, anotacao: await anotar(join(saida, nome), pedido) })
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url */
  async function servirApi (req, res, url) {
    const metodo = req.method
    const caminho = url.pathname
    if (caminho === '/api/eventos' && metodo === 'GET') return servirEventos(req, res)
    if (caminho === '/api/buscas' && metodo === 'GET') return json(res, 200, { rodando: buscas.rodando, buscas: await listarBuscas(saida) })
    /** @type {unknown} */
    let corpo
    if (metodo === 'POST') {
      const lido = await lerCorpo(req)
      if ('status' in lido) return json(res, lido.status, { erro: lido.erro })
      corpo = lido.corpo
      if (caminho === '/api/buscas') {
        let opcoes
        try {
          opcoes = opcoesDaTela(lido.corpo)
        } catch (erro) {
          if (erro instanceof ErroGarimpo) return json(res, 400, { erro: erro.message })
          throw erro
        }
        return comecar(res, () => buscas.iniciar(opcoes))
      }
      if (caminho === '/api/cancelar') return buscas.cancelar() ? json(res, 202, {}) : json(res, 409, { erro: 'não há busca rodando' })
    }
    const m = /^\/api\/buscas\/([^/]+)(\/retomar|\/exportar|\/anotar)?$/.exec(caminho)
    const nome = m === null ? '' : decodificar(m[1])
    if (m === null || !nomeValido(nome)) return json(res, 404, { erro: 'não existe' })
    if (m[2] === undefined && metodo === 'GET') {
      const aberta = await abrirBusca(saida, nome)
      return aberta === null ? json(res, 404, { erro: 'essa busca não existe' }) : json(res, 200, aberta)
    }
    if (m[2] === '/retomar' && metodo === 'POST') {
      const guardada = await lerBusca(join(saida, nome))
      if (guardada === null) return json(res, 404, { erro: 'só a busca feita pela tela se retoma' })
      return comecar(res, () => buscas.iniciar(guardada.opcoes, nome))
    }
    if (m[2] === '/anotar' && metodo === 'POST') return servirAnotacao(res, nome, corpo)
    if (m[2] === '/exportar' && metodo === 'GET') {
      const formato = url.searchParams.get('formato')
      if (formato !== 'csv' && formato !== 'jsonl') return json(res, 400, { erro: 'o formato é csv ou jsonl' })
      const arquivo = await exportar(saida, nome, formato, url.searchParams.get('so') === 'filtrados')
      if (arquivo === null) return json(res, 404, { erro: 'essa busca não existe' })
      res.writeHead(200, { ...SEGURANCA, 'content-type': arquivo.tipo, 'content-disposition': `attachment; filename="${arquivo.arquivo}"` })
      return res.end(arquivo.conteudo)
    }
    return json(res, 405, { erro: 'método não aceito' })
  }

  const servidor = createServer(async (req, res) => {
    try {
      const veredito = sessao.conferir(req)
      if (veredito.status === 303) {
        res.writeHead(303, { ...SEGURANCA, location: veredito.local, 'set-cookie': veredito.cookie })
        return res.end()
      }
      if (veredito.status !== 200) return json(res, veredito.status, { erro: veredito.status === 403 ? 'pedido de fora da tela' : 'abra a tela pelo endereço que o comando mostrou' })
      const url = new URL(req.url ?? '/', 'http://tela')
      if (url.pathname.startsWith('/api/')) return await servirApi(req, res, url)
      if (req.method !== 'GET') return json(res, 405, { erro: 'método não aceito' })
      return await servirArquivo(req, res, url)
    } catch (erro) {
      // a mensagem pode trazer caminho da máquina: o terminal leva só o tipo do erro
      dizer(`a tela falhou num pedido (${erro instanceof Error ? erro.name : 'erro'})`)
      if (!res.headersSent) json(res, 500, { erro: 'a tela falhou neste pedido' })
      else res.end()
    }
  })

  await new Promise((resolver, rejeitar) => {
    servidor.once('error', rejeitar)
    servidor.listen(porta, '127.0.0.1', () => resolver(undefined))
  })
  const endereco = /** @type {import('node:net').AddressInfo} */ (servidor.address())
  sessao = criarSessao(endereco.port)

  return {
    porta: endereco.port,
    ouvindo: endereco.address,
    token: sessao.token,
    endereco: sessao.endereco,
    /** Cancela a busca que roda, espera o motor gravar e fecha o servidor. */
    async fechar () {
      await buscas.fechar()
      servidor.closeAllConnections()
      await new Promise((resolver) => servidor.close(() => resolver(undefined)))
    }
  }
}
