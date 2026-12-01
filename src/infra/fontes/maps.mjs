// O mapa como fonte: lê a resposta da busca do Maps (lista de lugares ou um resultado
// único), acha o centro de uma cidade e percorre as páginas de uma consulta. A forma da
// resposta é a que o navegador recebe; se ela mudar, o erro é FORMATO_MUDOU, nunca
// "não achei nada". Os caminhos dentro de cada lugar são os medidos na captura.
import { ErroGarimpo, CODIGOS } from '../../compartilhado/erros.mjs'
import { normalizarTelefone } from '../../compartilhado/telefone.mjs'
import { normalizarArroba } from '../../compartilhado/arroba.mjs'
import { normalizarUrl, tipoDeSite } from '../../compartilhado/url.mjs'
import { semAcento, semelhanca } from '../../compartilhado/texto.mjs'
import { dentroDaCaixa } from '../../dominio/consultas.mjs'
import { NAVEGADOR } from '../http/navegador.mjs'
import { lerModeloDaPagina, montarPedido, MODELO_DE_RESERVA } from './maps-visao.mjs'

const ORIGEM_PADRAO = 'https://www.google.com'
const PAGINA = 20
const TETO_DE_PAGINAS = 12
const SEMELHANCA_DA_CIDADE = 0.6
// O Brasil inteiro numa janela só: o mapa acha a cidade pelo nome, de onde estiver.
const VISAO_DO_BRASIL = { lat: -14.2, lng: -51.9, alcanceM: 4000000, zoom: 4.9 }
const PAGINA_DE_BUSCA = '/maps/search/restaurante/@-23.55,-46.63,13z?hl=pt-BR'

const CABECALHOS_DA_PAGINA = {
  accept: 'text/html',
  'accept-language': 'pt-BR,pt;q=0.9',
  'user-agent': NAVEGADOR
}
const CABECALHOS_DA_BUSCA = { ...CABECALHOS_DA_PAGINA, accept: '*/*' }

// A resposta boa começa com o prefixo de proteção. A página de verificação não, e só
// nela se procuram as marcas de bloqueio: o nome de um negócio com a palavra "captcha"
// numa resposta boa não é bloqueio.
const PREFIXO = /^\)\]\}'/
const MARCADORES_DA_BUSCA = {
  positivo: PREFIXO,
  bloqueio: [/^(?!\)\]\}')[\s\S]*(?:\/sorry\/|captcha|tr[aá]fego incomum)/i]
}
const MARCADORES_DA_PAGINA = { bloqueio: [/\/sorry\//i, /captcha/i, /tr[aá]fego incomum/i] }

/**
 * @typedef {import('../../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {{ minLat: number, minLng: number, maxLat: number, maxLng: number }} Caixa
 * @typedef {{ lat: number, lng: number, alcanceM?: number, zoom?: number }} Visao
 */

/** @param {string} mensagem */
const mudou = (mensagem) => new ErroGarimpo(CODIGOS.FORMATO_MUDOU, mensagem)

/**
 * O valor no fim do caminho, ou undefined se algum degrau não existe.
 * @param {unknown} item
 * @param {...number} caminho
 * @returns {any}
 */
function em (item, ...caminho) {
  let v = item
  for (const k of caminho) {
    if (!Array.isArray(v)) return undefined
    v = v[k]
  }
  return v
}

/** @param {unknown} v */
const texto = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null)
/** @param {unknown} v */
const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Os horários dos sete dias em uma linha, na ordem em que o mapa deu.
 * @param {unknown} dias
 */
function horarioDe (dias) {
  if (!Array.isArray(dias)) return null
  const linhas = []
  for (const dia of dias) {
    const nome = texto(em(dia, 0))
    if (nome === null) continue
    const faixas = (Array.isArray(em(dia, 3)) ? em(dia, 3) : []).map((/** @type {unknown} */ f) => texto(em(f, 0))).filter(Boolean)
    linhas.push(`${nome}: ${faixas.length > 0 ? faixas.join(', ') : 'sem horário'}`)
  }
  return linhas.length > 0 ? linhas.join('; ') : null
}

/**
 * Um lugar do mapa como negócio, ou null quando não dá para identificar (sem id ou sem nome).
 * @param {unknown} item o vetor do lugar (a posição 1 do item da lista)
 * @param {string} instante ISO
 * @returns {Negocio | null}
 */
function lerLugar (item, instante) {
  const id = texto(em(item, 78))
  const nome = texto(em(item, 11))
  if (!Array.isArray(item) || id === null || nome === null) return null

  const lido = { fonte: 'mapa', em: instante }
  /** @type {Record<string, { fonte: string, em: string }>} */
  const fontes = { nome: lido }
  /**
   * O valor, e a fonte do campo quando ele veio.
   * @template T
   * @param {string} chave
   * @param {T} valor
   * @param {boolean} veio
   */
  const campo = (chave, valor, veio) => {
    if (veio) fontes[chave] = lido
    return valor
  }

  const categorias = (Array.isArray(item[13]) ? item[13] : []).filter((/** @type {unknown} */ c) => texto(c) !== null)
  const endereco = texto(item[18]) ?? ''
  const cidadeDoEndereco = texto(em(item, 183, 1, 3)) ?? ''
  const lat = numero(em(item, 9, 2))
  const lng = numero(em(item, 9, 3))
  const cruTelefone = texto(em(item, 178, 0, 0))
  const bruto = texto(em(item, 7, 0))
  const urlDoSite = bruto === null ? null : normalizarUrl(bruto)
  const tipo = urlDoSite === null ? null : (tipoDeSite(urlDoSite) ?? 'outro')
  const arroba = urlDoSite !== null && tipo === 'instagram' ? normalizarArroba(urlDoSite) : null
  const nota = numero(em(item, 4, 7))
  const avaliacoes = numero(em(item, 4, 8))
  const horario = horarioDe(em(item, 203, 0))
  const textoDoAviso = texto(em(item, 88, 0))
  // Só é aviso de fechado o texto que diz fechado; a captura real traz ali uma descrição.
  const aviso = textoDoAviso !== null && semAcento(textoDoAviso).toLowerCase().includes('fechad') ? textoDoAviso : null

  return {
    esquema: 1,
    id,
    nome,
    ramos: [],
    consultas: [],
    categorias: campo('categorias', categorias, categorias.length > 0),
    endereco: campo('endereco', endereco, endereco !== ''),
    cidadeDoEndereco: campo('cidadeDoEndereco', cidadeDoEndereco, cidadeDoEndereco !== ''),
    coordenadas: campo('coordenadas', lat !== null && lng !== null ? { lat, lng } : null, lat !== null && lng !== null),
    distanciaKm: null,
    naArea: null,
    telefone: campo('telefone', cruTelefone === null ? null : normalizarTelefone(cruTelefone), cruTelefone !== null),
    site: campo('site', urlDoSite === null ? null : { url: urlDoSite, tipo: /** @type {any} */ (tipo) }, urlDoSite !== null),
    nota: campo('nota', nota, nota !== null),
    avaliacoes: campo('avaliacoes', avaliacoes, avaliacoes !== null),
    horario: campo('horario', horario, horario !== null),
    aviso: campo('aviso', aviso, aviso !== null),
    linkDoMapa: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nome)}&query_place_id=${encodeURIComponent(id)}`,
    arrobaApontada: arroba === null ? null : { arroba, origem: 'mapa' },
    fontes
  }
}

/**
 * A resposta da busca como lugares. Exige o prefixo de proteção e o eco da consulta em
 * [0][0]; sem eles a forma mudou. Lê a lista (posição 64) e o resultado único (em
 * [0][1][0][14]); a página além do fim vem com o eco e sem lugar.
 * @param {string} resposta
 * @param {number | string} instante quando a resposta foi lida
 * @returns {{ eco: string, lugares: Negocio[], pulados: number, formato: 'lista' | 'unico' | 'vazio' }}
 */
export function lerResposta (resposta, instante) {
  if (typeof resposta !== 'string' || !PREFIXO.test(resposta)) throw mudou('a resposta do mapa não vem com o prefixo esperado')
  let json
  try {
    json = JSON.parse(resposta.slice(resposta.indexOf('\n') + 1))
  } catch {
    throw mudou('a resposta do mapa não é JSON')
  }
  const eco = Array.isArray(json) && Array.isArray(json[0]) ? json[0][0] : undefined
  if (typeof eco !== 'string' || eco === '') throw mudou('a resposta do mapa não repete a consulta')

  const quando = new Date(typeof instante === 'number' ? instante : Date.parse(instante)).toISOString()
  const lista = json[64]
  /** @type {unknown[]} */
  let itens
  /** @type {'lista' | 'unico'} */
  let formato
  if (Array.isArray(lista) && lista.length > 0) {
    itens = lista.map((i) => em(i, 1))
    formato = 'lista'
  } else if (Array.isArray(em(json, 0, 1, 0, 14))) {
    itens = [em(json, 0, 1, 0, 14)]
    formato = 'unico'
  } else {
    return { eco, lugares: [], pulados: 0, formato: 'vazio' }
  }

  const lugares = itens.map((i) => lerLugar(i, quando)).filter((l) => l !== null)
  // Itens e nenhum legível: a forma interna mudou, e isso não é página vazia.
  if (lugares.length === 0) throw mudou('nenhum lugar da resposta do mapa pôde ser lido')
  return { eco, lugares: /** @type {Negocio[]} */ (lugares), pulados: itens.length - lugares.length, formato }
}

/**
 * @param {object} opcoes
 * @param {Pick<ReturnType<typeof import('../http/cliente.mjs').criarCliente>, 'pedir'>} opcoes.cliente
 * @param {{ mapa?: string }} [opcoes.enderecos]
 * @param {import('../../compartilhado/privacidade/log.mjs').Log} [opcoes.log]
 * @param {(aviso: { codigo: string, mensagem: string }) => void} [opcoes.aoAvisar]
 * @param {() => number} [opcoes.agora]
 */
export function criarFonteDoMapa ({ cliente, enderecos = {}, log, aoAvisar, agora = Date.now }) {
  const base = enderecos.mapa ?? ORIGEM_PADRAO
  /** @type {Promise<string> | null} */
  let modelo = null

  /** @param {AbortSignal} [sinal] */
  async function buscarModelo (sinal) {
    const r = await cliente.pedir(`${base}${PAGINA_DE_BUSCA}`, {
      cabecalhos: CABECALHOS_DA_PAGINA, tipoDeCache: 'mapa', marcadores: MARCADORES_DA_PAGINA, sinal,
      validar: (resposta) => lerModeloDaPagina(resposta.texto) !== null
    })
    const lido = r.classe === 'ok' ? lerModeloDaPagina(r.texto) : null
    if (lido !== null) return lido
    log?.aviso('mapa.modelo_reserva', { etapa: 'mapa' })
    aoAvisar?.({
      codigo: 'modelo-de-reserva',
      mensagem: 'a página de busca do mapa não trouxe o modelo do pedido; usando o modelo de reserva, que pode estar velho'
    })
    return MODELO_DE_RESERVA
  }

  /**
   * O modelo do pedido: uma ida à página de busca por execução. A ida que falhou (ou foi
   * cancelada) não fica guardada: a próxima vez busca de novo.
   * @param {AbortSignal} [sinal]
   */
  function obterModelo (sinal) {
    modelo ??= buscarModelo(sinal).catch((erro) => {
      modelo = null
      throw erro
    })
    return modelo
  }

  /**
   * @param {string} consulta
   * @param {Visao} visao
   * @param {number} deslocamento
   * @param {AbortSignal} [sinal]
   * @param {boolean} [semCache] a consulta de controle nunca passa pelo cache
   */
  async function lerPagina (consulta, visao, deslocamento, sinal, semCache = false) {
    const url = montarPedido(await obterModelo(sinal), { consulta, ...visao, deslocamento, base })
    /** @type {ReturnType<typeof lerResposta> | undefined} */
    let lida
    const r = await cliente.pedir(url, {
      cabecalhos: CABECALHOS_DA_BUSCA,
      ...(semCache ? {} : { tipoDeCache: 'mapa' }),
      marcadores: MARCADORES_DA_BUSCA,
      sinal,
      // Só fica no cache a resposta que o leitor entende: forma quebrada não se repete.
      validar: (resposta) => {
        try {
          lida = lerResposta(resposta.texto, agora())
          return true
        } catch {
          return false
        }
      }
    })
    if (r.classe === 'formato') throw mudou('a resposta do mapa não vem com o prefixo esperado')
    // o erro do servidor leva o código HTTP no motivo, como no Instagram
    if (r.classe !== 'ok') return { falha: r.status > 0 ? `http-${r.status}` : (r.motivo ?? 'rede') }
    return { leitura: lida ?? lerResposta(r.texto, agora()) }
  }

  /**
   * O centro da cidade, achado pela busca do nome dela. O mapa que não responde (depois das
   * tentativas) dá null, e quem chama decide o que isso é; o bloqueio, o formato que mudou e a
   * cidade que não existe saem como ErroGarimpo, e o resto é defeito que sobe como está.
   * @param {string} cidade
   * @param {string} uf
   * @param {AbortSignal} [sinal]
   * @returns {Promise<{ lat: number, lng: number } | null>}
   */
  async function centroDaCidade (cidade, uf, sinal) {
    const pagina = await lerPagina(`${cidade}, ${uf}`, VISAO_DO_BRASIL, 0, sinal)
    if (pagina.leitura === undefined) return null
    const achado = pagina.leitura.lugares.find((l) => l.coordenadas !== null && semelhanca(l.nome, cidade) >= SEMELHANCA_DA_CIDADE)
    if (!achado?.coordenadas) throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, `a cidade não foi achada no mapa (${cidade}, ${uf})`)
    return achado.coordenadas
  }

  /**
   * Percorre as páginas de uma consulta: de 20 em 20, até a página vir vazia ou sem
   * lugar novo (dentro da caixa, quando há, e que a execução ainda não conhecia), com
   * teto de doze páginas.
   * @param {object} entrada
   * @param {string} entrada.consulta
   * @param {Visao} entrada.visao
   * @param {Caixa} [entrada.caixa]
   * @param {AbortSignal} [entrada.sinal]
   * @param {(id: string) => boolean} [entrada.conhecido] o lugar que a execução já viu não conta como novo
   * @param {boolean} [entrada.semCache] sempre à rede: o controle contra bloqueio silencioso não pode ler resposta velha
   */
  async function * buscarConsulta ({ consulta, visao, caixa, sinal, semCache, conhecido = () => false }) {
    // Entrada ruim cai antes de qualquer pedido: montar com o modelo de reserva só valida.
    montarPedido(MODELO_DE_RESERVA, { consulta, ...visao })
    const vistos = new Set()
    let paginas = 0
    let motivo = 'teto'
    for (let n = 1; n <= TETO_DE_PAGINAS; n += 1) {
      sinal?.throwIfAborted()
      const pagina = await lerPagina(consulta, visao, (n - 1) * PAGINA, sinal, semCache === true)
      if (pagina.leitura === undefined) {
        yield { tipo: 'falha', motivo: pagina.falha }
        motivo = 'falha'
        break
      }
      paginas = n
      const { lugares } = pagina.leitura
      let novos = 0
      for (const lugar of lugares) {
        if (vistos.has(lugar.id)) continue
        vistos.add(lugar.id)
        const naCaixa = caixa === undefined || dentroDaCaixa(caixa, lugar.coordenadas)
        // Com caixa, só o lugar dentro dela que a execução não conhecia mantém a busca andando.
        if (naCaixa && !conhecido(lugar.id)) novos += 1
        yield { tipo: 'lugar', lugar, pagina: n, dentroDaCaixa: naCaixa }
      }
      log?.info('mapa.pagina', { etapa: 'mapa', contagem: lugares.length })
      if (lugares.length === 0) { motivo = 'vazia'; break }
      if (novos === 0) { motivo = 'sem-novos'; break }
    }
    yield { tipo: 'fim', paginas, motivo, lugares: vistos.size }
  }

  return { obterModelo, centroDaCidade, buscarConsulta }
}
