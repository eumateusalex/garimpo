// O site como fonte: lê a página inicial do site próprio do negócio e até três páginas de
// contato do mesmo endereço, e devolve o que ele mostra (os @, os e-mails, os telefones, o
// WhatsApp, as outras redes) e em que estado ele está. Site fora do ar, lento, com certificado
// inválido ou que recusa a leitura não é erro da busca: é um dado do negócio, e a leitura segue.
import { normalizarArroba } from '../../compartilhado/arroba.mjs'
import { CODIGOS, ErroGarimpo } from '../../compartilhado/erros.mjs'
import { hostDe, tipoDeSite } from '../../compartilhado/url.mjs'
import { ORDEM_DA_ORIGEM, ordenarArrobas, parecencaDoArroba } from '../../dominio/arroba-do-site.mjs'
import { NAVEGADOR } from '../http/navegador.mjs'
import { extrairDaPagina } from './site-extrair.mjs'
import { lerHtml } from './html.mjs'

/**
 * @typedef {import('../../compartilhado/tipos.mjs').SiteLido} SiteLido
 * @typedef {import('../../compartilhado/tipos.mjs').ArrobaDoSite} ArrobaDoSite
 * @typedef {import('../../compartilhado/tipos.mjs').EstadoDoSite} EstadoDoSite
 * @typedef {{ nome: string, site: import('../../compartilhado/tipos.mjs').Negocio['site'], id?: string }} NegocioParaLer
 */

const PRAZO_MS = 10000
const TENTATIVAS = 2
const MAXIMO_DE_CONTATOS = 3
// Quando a inicial não aponta nenhuma página de contato, estes caminhos (a partir da raiz do endereço
// final) se tentam, dentro do mesmo teto de páginas de contato.
const CAMINHOS_COMUNS_DE_CONTATO = ['/contato', '/fale-conosco', '/contact']
// Página de site com mais que isto é recusada: o fetch descompacta, e o prazo só limita o tempo.
const TETO_DO_CORPO_EM_BYTES = 2 * 1024 * 1024
// Só página de verdade serve: sem html nem body o formato não é de site, e a razão se diz.
const MARCADORES = { positivo: /<html|<body/i }
const CABECALHOS = {
  accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'accept-language': 'pt-BR,pt;q=0.9,en;q=0.5',
  'user-agent': NAVEGADOR,
  'upgrade-insecure-requests': '1',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1'
}

/**
 * @param {string} motivo
 * @returns {{ estado: EstadoDoSite, motivo: string }}
 */
function estadoDaFalha (motivo) {
  if (motivo === 'prazo') return { estado: 'lento', motivo }
  if (motivo === 'certificado') return { estado: 'certificado', motivo }
  return { estado: 'fora-do-ar', motivo }
}

/**
 * @param {EstadoDoSite} estado
 * @param {string | null} motivo
 * @param {string | null} urlFinal
 * @returns {SiteLido}
 */
function semLeitura (estado, motivo, urlFinal) {
  return { estado, motivo, urlFinal, paginas: [], arrobas: [], emails: [], telefones: [], whatsapp: [], redes: [] }
}

/**
 * @param {{ cliente: Pick<ReturnType<typeof import('../http/cliente.mjs').criarCliente>, 'pedir'>, log?: import('../../compartilhado/privacidade/log.mjs').Log }} opcoes
 */
export function criarFonteDoSite ({ cliente, log }) {
  /**
   * Um pedido de página. Bloqueio do site vira uma resposta com o motivo, não um erro.
   * @param {string} url
   * @param {Record<string, string>} cabecalhos
   * @param {AbortSignal | undefined} sinal
   */
  async function pedirPagina (url, cabecalhos, sinal) {
    try {
      return await cliente.pedir(url, {
        cabecalhos, prazoMs: PRAZO_MS, tentativas: TENTATIVAS, tipoDeCache: 'site', marcadores: MARCADORES, sinal,
        fonte: 'site', tetoDeBytes: TETO_DO_CORPO_EM_BYTES
      })
    } catch (erro) {
      if (erro instanceof ErroGarimpo && erro.codigo === CODIGOS.BLOQUEIO) return null
      throw erro
    }
  }

  /**
   * Por que a resposta não serve como página, ou null quando serve.
   * @param {NonNullable<Awaited<ReturnType<typeof pedirPagina>>>} r
   */
  function motivoDeNaoServir (r) {
    if (r.status === 0) return r.motivo ?? 'rede'
    if (r.status >= 400) return `http-${r.status}`
    const tipo = r.cabecalhos.get('content-type') ?? ''
    if (tipo !== '' && !tipo.toLowerCase().includes('html')) return 'nao-e-html'
    if (r.classe === 'formato') return 'formato'
    return r.classe === 'ok' ? null : (r.motivo ?? 'rede')
  }

  /**
   * @param {NegocioParaLer} negocio
   * @param {{ sinal?: AbortSignal }} [opcoes]
   * @returns {Promise<SiteLido | null>}
   */
  async function lerSite (negocio, { sinal } = {}) {
    if (negocio.site === null || negocio.site === undefined || negocio.site.tipo !== 'proprio') return null
    const inicial = await pedirPagina(negocio.site.url, CABECALHOS, sinal)
    // o site respondeu e recusou a leitura (403 ou limite): não está fora do ar
    if (inicial === null) return semLeitura('recusou', 'bloqueio', null)
    const falha = motivoDeNaoServir(inicial)
    if (falha !== null) {
      const { estado, motivo } = estadoDaFalha(falha)
      log?.info('site.lido', { etapa: 'site', contagem: 0 })
      return semLeitura(estado, motivo, inicial.url)
    }

    const urlFinal = inicial.url
    const urlDoSite = negocio.site.url
    const hostDoSite = hostDe(urlDoSite)
    const redireciona = hostDe(urlFinal) !== hostDoSite
    if (tipoDeSite(urlFinal) !== 'proprio') {
      // o endereço do site leva ao perfil de uma rede: o @ está no próprio endereço, e a página de lá não é site
      const arroba = normalizarArroba(urlFinal)
      const leitura = semLeitura('redireciona', null, urlFinal)
      if (arroba !== null) leitura.arrobas.push({ arroba, pagina: urlFinal, semelhanca: parecencaDoArroba(negocio.nome, urlDoSite, arroba, urlFinal), origem: 'link' })
      return leitura
    }

    /** @type {SiteLido} */
    const site = semLeitura(redireciona ? 'redireciona' : 'no-ar', null, urlFinal)
    /** @type {Map<string, ArrobaDoSite>} */
    const arrobas = new Map()
    const vistos = { emails: new Set(), telefones: new Set(), whatsapp: new Set(), redes: new Set() }
    /** @param {string} pagina @param {ReturnType<typeof extrairDaPagina>} achado */
    const juntar = (pagina, achado) => {
      site.paginas.push(pagina)
      for (const campo of /** @type {const} */ (['emails', 'telefones', 'whatsapp', 'redes'])) {
        for (const novo of achado[campo]) {
          if (vistos[campo].has(novo)) continue
          vistos[campo].add(novo)
          site[campo].push(novo)
        }
      }
      for (const { arroba, origem } of achado.arrobas) {
        const antes = arrobas.get(arroba)
        if (antes === undefined || ORDEM_DA_ORIGEM[origem] < ORDEM_DA_ORIGEM[antes.origem]) {
          arrobas.set(arroba, { arroba, pagina, semelhanca: parecencaDoArroba(negocio.nome, urlDoSite, arroba, urlFinal), origem })
        }
      }
    }
    const apontado = () => [...arrobas.values()].some((a) => a.origem !== 'texto')

    const daInicial = extrairDaPagina(lerHtml(inicial.texto), urlFinal)
    juntar(urlFinal, daInicial)
    const cabecalhosDeContato = { ...CABECALHOS, 'sec-fetch-site': 'same-origin', referer: urlFinal }
    const candidatos = daInicial.contatos.length > 0
      ? daInicial.contatos
      : CAMINHOS_COMUNS_DE_CONTATO.map((caminho) => new URL(caminho, urlFinal).href)
    for (const contato of candidatos.slice(0, MAXIMO_DE_CONTATOS)) {
      if (apontado()) break
      const r = await pedirPagina(contato, cabecalhosDeContato, sinal)
      if (r === null || motivoDeNaoServir(r) !== null || hostDe(r.url) !== hostDe(urlFinal)) continue
      juntar(r.url, extrairDaPagina(lerHtml(r.texto), r.url))
    }

    site.arrobas = ordenarArrobas([...arrobas.values()])
    log?.info('site.lido', { etapa: 'site', contagem: site.paginas.length })
    return site
  }

  return { lerSite }
}
