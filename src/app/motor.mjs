// O motor: acha os negócios de uma cidade no mapa e entrega um a um, enquanto busca. É um gerador
// assíncrono: quem chama recebe os eventos na ordem (negócio, progresso, aviso, etapa, fim) e, se sair do
// laço, a busca para e a pasta é solta. A saída em disco, o diário e os lugares permitem retomar uma busca
// cortada sem repetir pedido. A área (docs/adr/0002): as bases de todos os ramos rodam primeiro, a caixa
// sai delas uma vez (ou vem de quem chama), e só então as células. Cada negócio sai com a marca naArea, e
// por isso, sem caixa dada, o negócio só sai depois das bases.
import { appendFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { criarLog } from '../compartilhado/privacidade/log.mjs'
import { caixaDosResultados, consultasDoRamo, dentroDaCaixa } from '../dominio/consultas.mjs'
import { filtrar, filtroDasEtapas } from '../dominio/filtro.mjs'
import { arrobaQueVale, distanciaKm, juntar } from '../dominio/negocio.mjs'
import { montarRelatorio } from '../dominio/relatorio.mjs'
import { criarCache } from '../infra/cache.mjs'
import { gravarCentro, lerCentro } from '../infra/centro.mjs'
import { abrirDiario, travar } from '../infra/diario.mjs'
import { criarFonteDoInstagram } from '../infra/fontes/instagram.mjs'
import { criarFonteDoMapa } from '../infra/fontes/maps.mjs'
import { criarFonteDoSite } from '../infra/fontes/site.mjs'
import { criarCliente } from '../infra/http/cliente.mjs'
import { criarRitmo, relogioReal } from '../infra/http/ritmo.mjs'
import { apagarFiltrado, gravarFiltrado, gravarSaida, lerLugares } from '../infra/saida.mjs'
import { contagensDoRelatorio, criarPiscinas } from './motor-etapas.mjs'
import { criarFila } from './motor-fila.mjs'
import { criarEtapaDoInstagram, marcarSemArroba } from './motor-instagram.mjs'
import { prepararPasta } from './motor-pastas.mjs'
import { criarEtapaDoSite } from './motor-site.mjs'
import { resolverOpcoes } from './motor-opcoes.mjs'
import { criarLeitorDoMapa, ehErro, Parada } from './motor-mapa.mjs'

const duasCasas = (/** @type {number} */ n) => Math.round(n * 100) / 100

/**
 * @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {import('./motor-fila.mjs').Etapa} Etapa
 */

/**
 * @param {ReturnType<typeof resolverOpcoes>} cfg
 * @param {{ etapas: Etapa[] }} interno
 * @param {ReturnType<typeof criarFila>} fila
 * @param {AbortSignal} sinal
 * @returns {Promise<unknown>} o erro que o consumidor deve ver, ou null
 */
async function executar (cfg, interno, fila, sinal) {
  const relogio = cfg.relogio ?? relogioReal()
  const agora = cfg.agora ?? relogio.agora
  const sorteio = cfg.sorteio ?? Math.random
  const inicio = agora()
  const execId = `e${inicio.toString(36)}`
  const { pasta } = cfg

  if (cfg.doZero) {
    for (const arquivo of ['diario.jsonl', 'lugares.jsonl', 'sites.jsonl', 'perfis.jsonl', 'centro.json']) await rm(join(pasta, arquivo), { force: true })
  }
  await prepararPasta(cfg.pastaDoCache)

  let escritaDoLog = Promise.resolve()
  const log = criarLog({
    execId,
    agora,
    escrever: (linha) => {
      escritaDoLog = escritaDoLog.then(() => appendFile(join(pasta, 'log.jsonl'), `${linha}\n`)).catch(() => { /* silêncio declarado: o log nunca derruba a busca, e o erro dele não tem a quem voltar */ })
    }
  })
  const diario = await abrirDiario(pasta, { execId, agora })
  const cache = criarCache({ pasta: cfg.pastaDoCache, agora, ligado: !cfg.doZero })
  const ritmos = criarRitmo({ relogio, sorteio, intervaloMs: cfg.intervaloPadraoMs, hosts: cfg.ritmo })
  const cliente = criarCliente({ fetch: cfg.fetch, relogio, sorteio, ritmos, log, cache, permitirRedeLocal: cfg.permitirRedeLocal })
  const aviso = (/** @type {string} */ codigo, /** @type {string} */ mensagem) => fila.empurrar({ tipo: 'aviso', codigo, mensagem })
  const fonte = criarFonteDoMapa({
    cliente, enderecos: cfg.enderecos, log, agora,
    aoAvisar: ({ codigo, mensagem }) => { void aviso(codigo, mensagem) }
  })

  /** @type {Map<string, Negocio>} */
  const lugares = new Map()
  const emitidos = new Set()
  const filtroDasEtapasDele = filtroDasEtapas(cfg.filtro)
  /** @type {import('../dominio/consultas.mjs').Caixa | null} */
  let caixa = cfg.caixa
  /** @type {{ lat: number, lng: number } | null} */
  let centro = null
  /** @type {import('../dominio/consultas.mjs').ConsultaDoRamo[]} */
  let bases = []

  // as etapas do site e do Instagram vêm depois das que quem chama trouxe, e só quando estão ligadas
  const etapas = [...interno.etapas]
  if (cfg.lerSite) etapas.push(await criarEtapaDoSite({ fonte: criarFonteDoSite({ cliente, log }), pasta, sinal }))
  if (cfg.instagram) {
    const instagram = criarFonteDoInstagram({ cliente, relogio: { agora }, posts: cfg.posts, controle: cfg.controleInstagram, endereco: cfg.enderecos.instagram, log })
    etapas.push(await criarEtapaDoInstagram({ fonte: instagram, pasta, aviso, sinal }))
  }
  const { piscinas, alimentar, drenar, parar: pararEtapas, motivo: motivoDasEtapas } = criarPiscinas({ etapas, lugares, fila, sinal, diario, log, aviso })

  /** Passa no filtro das etapas e não está fora da área (sem a caixa, a área é desconhecida), ou a área não importa. @param {Negocio} n */
  const atendido = (n) => filtrar([n], filtroDasEtapasDele).length === 1 && (cfg.lerForaDaArea || (caixa !== null && n.naArea !== false))

  /** A primeira vez que um lugar é visto: sai como evento e segue para as etapas. @param {Negocio} negocio */
  async function primeiraVez (negocio) {
    emitidos.add(negocio.id)
    await fila.empurrar({ tipo: 'negocio', negocio })
    if (atendido(negocio)) alimentar(negocio)
  }

  /** O negócio com a marca da área, quando a caixa já existe. @param {Negocio} n @returns {Negocio} */
  const marcar = (n) => {
    const dada = cfg.arrobas[n.id]
    const daqui = dada === undefined ? n : { ...n, arrobaApontada: arrobaQueVale(n.arrobaApontada, { arroba: dada, origem: /** @type {const} */ ('quem-chama') }) }
    return caixa === null ? daqui : { ...daqui, naArea: n.coordenadas === null ? null : dentroDaCaixa(caixa, n.coordenadas) }
  }

  /** Marca todos com a caixa de agora e solta os que ainda não saíram. @param {boolean} emitir */
  async function marcarTodos (emitir) {
    for (const [id, n] of lugares) {
      const marcado = marcar(n)
      lugares.set(id, marcado)
      if (emitir && !emitidos.has(id)) await primeiraVez(marcado)
    }
  }

  /** A caixa que sai dos resultados das bases: uma vez por execução. */
  function caixaDasBases () {
    if (caixa !== null || centro === null) return
    const dasBases = new Set(bases.map((b) => b.consulta))
    caixa = caixaDosResultados([...lugares.values()].filter((l) => l.consultas.some((q) => dasBases.has(q))), cfg.cidade, centro, cfg.uf)
  }

  /**
   * @param {Negocio} lugar
   * @param {{ ramo: string, consulta: string, centro: { lat: number, lng: number } }} de
   * @returns {Promise<Negocio>} a leitura desta vez, para guardar em disco
   */
  async function absorver (lugar, { ramo, consulta, centro }) {
    const distancia = lugar.coordenadas === null ? null : duasCasas(distanciaKm(centro, lugar.coordenadas))
    const leitura = { ...lugar, ramos: [ramo], consultas: [consulta], distanciaKm: distancia }
    const antigo = lugares.get(lugar.id)
    const junto = marcar(antigo ? juntar(antigo, leitura) : leitura)
    lugares.set(lugar.id, junto)
    if (caixa !== null && !emitidos.has(lugar.id)) await primeiraVez(junto)
    // achado de novo num ramo que o filtro aceita: o barrado antes entra agora (alimentar não repete)
    else if (emitidos.has(lugar.id) && atendido(junto)) alimentar(junto)
    return leitura
  }

  const mapa = criarLeitorDoMapa({
    fonte, lugares, absorver, diario, aviso, relogio, agora, pasta, sinal,
    total: cfg.ramos.length * (cfg.area ? 5 : 1),
    progresso: (evento) => fila.empurrar(evento)
  })
  const { fazer, entradas } = mapa

  // o fecho roda uma vez: se ele mesmo falhar, a falha sobe, sem um segundo fecho por cima do primeiro
  let concluiu = false

  /** @param {string | null} motivo */
  async function concluir (motivo) {
    concluiu = true
    caixaDasBases()
    await marcarTodos(!sinal.aborted)
    if (sinal.aborted || motivo === 'erro') pararEtapas()
    await drenar()
    const final = cfg.instagram ? marcarSemArroba([...lugares.values()], atendido, cfg.lerSite) : [...lugares.values()]
    const hosts = cliente.metricas()
    const etapas = contagensDoRelatorio({ final, ligadas: { lerSite: cfg.lerSite, instagram: cfg.instagram }, consultas: entradas.length, retomadas: mapa.retomadas(), piscinas, hosts })
    const relatorio = montarRelatorio({ execId, inicio, fim: agora(), motivo: motivo ?? motivoDasEtapas(), etapas, hosts, consultas: entradas })
    await gravarSaida(pasta, final, relatorio, { csv: cfg.csv })
    if (Object.keys(cfg.filtro).length > 0) await gravarFiltrado(pasta, filtrar(final, cfg.filtro), { csv: cfg.csv })
    else await apagarFiltrado(pasta)
    log.info('motor.fim', { contagem: final.length })
    await fila.empurrar({ tipo: 'fim', relatorio, pasta, negocios: final })
    return relatorio
  }

  /** @type {unknown} */
  let erroFinal = null
  try {
    sinal.throwIfAborted()
    for (const l of await lerLugares(pasta)) {
      const antigo = lugares.get(l.id)
      lugares.set(l.id, antigo ? juntar(antigo, l) : l)
    }
    if (caixa !== null) await marcarTodos(true)

    const guardado = cfg.centro ?? await lerCentro(pasta, cfg.cidade, cfg.uf)
    if (guardado) centro = guardado
    else {
      const achado = await fonte.centroDaCidade(cfg.cidade, cfg.uf, sinal)
      // o mapa mudo é parcial (o cancelamento no meio, o catch de baixo já trata); o que ele disse (bloqueio, formato, cidade) tem tratamento próprio
      if (achado === null) throw new Parada('mapa-sem-resposta')
      centro = achado
      await gravarCentro(pasta, cfg.cidade, cfg.uf, centro)
    }
    const daCidade = centro
    log.info('motor.inicio', { contagem: cfg.ramos.length })

    bases = cfg.ramos.map((ramo) => consultasDoRamo(ramo, cfg.cidade, cfg.uf, null, { area: false, centro: daCidade })[0])
    for (const base of bases) await fazer(base, undefined, daCidade)
    caixaDasBases()
    await marcarTodos(true)
    const area = /** @type {import('../dominio/consultas.mjs').Caixa} */ (caixa)
    if (cfg.area) {
      for (const ramo of cfg.ramos) {
        for (const celula of consultasDoRamo(ramo, cfg.cidade, cfg.uf, area, { area: true, centro: daCidade }).slice(1)) await fazer(celula, area, daCidade)
      }
    }
    await concluir(null)
  } catch (erro) {
    try {
      if (concluiu) erroFinal = erro
      else if (sinal.aborted) await concluir('cancelado')
      else if (erro instanceof Parada) await concluir(erro.motivo)
      else if (ehErro(erro, CODIGOS.BLOQUEIO)) await concluir('mapa-bloqueado')
      else if (ehErro(erro, CODIGOS.FORMATO_MUDOU)) {
        await aviso('formato-mudou', 'a página do mapa mudou de formato: a busca parou para não gravar leitura errada')
        const relatorio = await concluir('formato-mudou')
        const origem = /** @type {ErroGarimpo} */ (erro)
        erroFinal = new ErroGarimpo(CODIGOS.FORMATO_MUDOU, origem.message, { ...origem.detalhe, relatorio })
      } else { // erro que ninguém previu: fecha o que tem, sem etapa rodando, e o erro sobe
        await concluir('erro')
        erroFinal = erro
      }
    } catch (falhaAoFechar) {
      erroFinal = falhaAoFechar
    }
  } finally {
    await escritaDoLog
  }
  return erroFinal
}

/**
 * A busca com etapas injetadas: é o que os testes usam para ver o motor alimentar uma etapa
 * qualquer. A porta pública (`garimpar`) não tem este segundo parâmetro.
 * @param {import('./motor-opcoes.mjs').OpcoesDoMotor} opcoes
 * @param {{ etapas: Etapa[] }} interno etapas que o motor alimenta com cada negócio, além das do site e do Instagram
 * @returns {AsyncGenerator<any, void, undefined>}
 */
export async function * garimparComEtapas (opcoes, interno) {
  const cfg = resolverOpcoes(opcoes)
  await prepararPasta(cfg.pasta)
  const trava = await travar(cfg.pasta)
  const parar = new AbortController()
  const sinal = cfg.sinal ? AbortSignal.any([cfg.sinal, parar.signal]) : parar.signal
  const fila = criarFila()
  /** @type {Promise<unknown> | null} */
  let produtor = null
  try {
    produtor = executar(cfg, interno, fila, sinal).then(
      (erro) => fila.concluir(erro),
      (erro) => fila.concluir(erro)
    )
    for (let item = await fila.pegar(); item !== null; item = await fila.pegar()) {
      yield item.evento
      item.liberar()
    }
    if (fila.erro) throw fila.erro
  } finally {
    parar.abort()
    fila.abandonar()
    await produtor
    await trava.soltar()
  }
}

/**
 * A busca, evento a evento. Entrada torta e pasta ocupada falham antes do primeiro pedido.
 * @param {import('./motor-opcoes.mjs').OpcoesDoMotor} opcoes
 * @returns {AsyncGenerator<any, void, undefined>}
 */
export function garimpar (opcoes) {
  return garimparComEtapas(opcoes, { etapas: [] })
}

/**
 * A busca inteira de uma vez, com etapas injetadas (só para os testes).
 * @param {import('./motor-opcoes.mjs').OpcoesDoMotor} opcoes
 * @param {{ etapas: Etapa[] }} interno
 * @returns {Promise<{ negocios: Negocio[], relatorio: import('../compartilhado/tipos.mjs').Relatorio }>}
 */
export async function coletarComEtapas (opcoes, interno) {
  /** @type {any} */
  let fim = null
  for await (const evento of garimparComEtapas(opcoes, interno)) if (evento.tipo === 'fim') fim = evento
  if (fim === null) throw new Error('a busca terminou sem relatório')
  return { negocios: filtrar(fim.negocios, opcoes.filtro ?? {}), relatorio: fim.relatorio }
}

/**
 * A busca inteira de uma vez: os negócios que passam no filtro e o relatório.
 * @param {import('./motor-opcoes.mjs').OpcoesDoMotor} opcoes
 * @returns {Promise<{ negocios: Negocio[], relatorio: import('../compartilhado/tipos.mjs').Relatorio }>}
 */
export function coletar (opcoes) {
  return coletarComEtapas(opcoes, { etapas: [] })
}
