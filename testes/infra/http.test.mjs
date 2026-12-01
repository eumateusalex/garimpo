// O cliente HTTP: ritmo por host, novas tentativas com espera crescente,
// Retry-After, orçamento por host, prazo, bloqueio, pausa do host e cache.
// Relógio, sorteio e fetch falsos; nenhum pedido sai de verdade.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { criarCliente, guardarLatencia, LATENCIAS_TETO } from '../../src/infra/http/cliente.mjs'
import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { criarLog } from '../../src/compartilhado/privacidade/log.mjs'
import {
  criarRelogioFalso, criarFetchFalso, sorteioFixo, comRazao, erroGarimpo, INICIO
} from '../auxiliares/falsos.mjs'

const URL_A = 'https://maps.exemplo.invalid/busca'
const HOST_A = 'maps.exemplo.invalid'
const URL_B = 'https://site.exemplo.invalid/contato'
// Um prazo que nenhuma outra espera do teste usa, para separar o temporizador do prazo.
const PRAZO = 777777

/**
 * @param {import('../auxiliares/falsos.mjs').RespostaFalsa[]} roteiro
 * @param {{ intervaloMs?: number, sorteio?: () => number, cache?: any, log?: any, opcoes?: object }} [extra]
 */
function montar (roteiro, { intervaloMs = 0, sorteio = sorteioFixo(0.5), cache, log, opcoes = {} } = {}) {
  const relogio = criarRelogioFalso()
  const falso = criarFetchFalso(roteiro)
  const ritmos = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs })
  const cliente = criarCliente({ fetch: falso.fetch, relogio, sorteio, ritmos, cache, log, ...opcoes })
  const esperas = () => relogio.dormidas.filter((ms) => ms !== PRAZO)
  return { relogio, falso, ritmos, cliente, esperas }
}

describe('um pedido que dá certo', () => {
  it('leva o método, os cabeçalhos, o corpo e o sinal, e devolve a resposta classificada', async () => {
    const { relogio, falso, cliente } = montar([{ status: 200, texto: 'olá', cabecalhos: { 'x-a': '1' } }])
    const r = await relogio.rodar(cliente.pedir(`${URL_A}?q=1`, {
      metodo: 'POST', cabecalhos: { accept: 'text/html' }, corpo: 'k=v', prazoMs: PRAZO
    }))
    assert.equal(r.status, 200)
    assert.equal(r.texto, 'olá')
    assert.equal(r.cabecalhos.get('x-a'), '1')
    assert.equal(r.classe, 'ok')
    assert.equal(r.tentativas, 1)
    assert.equal(r.deCache, false)
    const [c] = falso.chamadas
    assert.deepEqual(
      { url: c.url, metodo: c.metodo, cabecalhos: c.cabecalhos, corpo: c.corpo },
      { url: `${URL_A}?q=1`, metodo: 'POST', cabecalhos: { accept: 'text/html' }, corpo: 'k=v' }
    )
    assert.ok(c.sinal instanceof AbortSignal)
  })

  it('o método padrão é GET', async () => {
    const { relogio, falso, cliente } = montar([{ status: 200 }])
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(falso.chamadas[0].metodo, 'GET')
  })

  it('endereço que não vale falha antes de qualquer pedido', async () => {
    const { relogio, falso, cliente } = montar([{ status: 200 }])
    for (const url of ['ftp://x.exemplo.invalid', '', 'sem-ponto', 'https://u:s@x.exemplo.invalid']) {
      await assert.rejects(relogio.rodar(cliente.pedir(url)), erroGarimpo('ENTRADA_INVALIDA'))
    }
    assert.equal(falso.chamadas.length, 0)
  })

  it('o intervalo do host vale entre dois pedidos a ele, e não entre hosts', async () => {
    const relogio = criarRelogioFalso()
    const falso = criarFetchFalso([{ status: 200 }])
    const momentos = /** @type {number[]} */ ([])
    const cliente = criarCliente({
      fetch: (u, i) => { momentos.push(relogio.agora() - INICIO); return falso.fetch(u, i) },
      relogio,
      sorteio: sorteioFixo(0.5),
      ritmos: criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    })
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
    assert.deepEqual(momentos, [0, 1000, 1000])
  })
})

describe('novas tentativas', () => {
  it('tenta de novo no 5xx e espera com variação total, base de 1 s e dobrando', async () => {
    const { relogio, falso, cliente, esperas } = montar([{ status: 503 }, { status: 502 }, { status: 200 }])
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(r.classe, 'ok')
    assert.equal(r.tentativas, 3)
    assert.equal(falso.chamadas.length, 3)
    assert.deepEqual(esperas(), [500, 1000])
  })

  it('a variação é total: o sorteio vai de zero ao teto da tentativa', async () => {
    const roteiro = [{ status: 503 }, { status: 503 }, { status: 200 }]
    const zero = montar(roteiro, { sorteio: sorteioFixo(0) })
    await zero.relogio.rodar(zero.cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual(zero.esperas().filter((ms) => ms > 0), [])
    const teto = montar(roteiro, { sorteio: sorteioFixo(1) })
    await teto.relogio.rodar(teto.cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual(teto.esperas(), [1000, 2000])
  })

  it('a espera tem teto de 30 s', async () => {
    const { relogio, cliente, esperas } = montar(
      [{ status: 503 }, { status: 503 }, { status: 200 }],
      { sorteio: sorteioFixo(1), opcoes: { esperaBaseMs: 100000 } }
    )
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual(esperas(), [30000, 30000])
  })

  it('no máximo três tentativas, e o que esgota volta como "retentar" com o último status', async () => {
    const { relogio, falso, cliente } = montar([{ status: 503 }])
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(falso.chamadas.length, 3)
    assert.deepEqual([r.classe, r.status, r.tentativas, r.motivo], ['retentar', 503, 3, 'http'])
  })

  it('queda de conexão conta como falha passageira', async () => {
    const { relogio, cliente } = montar([{ rede: true }, { status: 200, texto: 'voltou' }])
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual([r.classe, r.texto, r.tentativas], ['ok', 'voltou', 2])
    const { relogio: r2, cliente: c2 } = montar([{ rede: true }])
    const fim = await r2.rodar(c2.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual([fim.classe, fim.status, fim.motivo, fim.tentativas], ['retentar', 0, 'rede', 3])
  })

  it('respeita o Retry-After em segundos e em data, quando é maior que a espera sorteada', async () => {
    const data = new Date(INICIO + 5000).toUTCString()
    /** @type {Array<[string, number]>} */
    const casos = [['7', 7000], [data, 5000], ['0', 0], ['lixo', 0]]
    for (const [valor, esperado] of casos) {
      const { relogio, cliente, esperas } = montar(
        [{ status: 503, cabecalhos: { 'retry-after': String(valor) } }, { status: 200 }], { sorteio: sorteioFixo(0) }
      )
      await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
      assert.deepEqual(esperas().filter((ms) => ms > 0), esperado > 0 ? [esperado] : [], String(valor))
    }
    const { relogio, cliente, esperas } = montar(
      [{ status: 503, cabecalhos: { 'retry-after': '0' } }, { status: 200 }]
    )
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual(esperas(), [500])
  })

  it('o Retry-After acima do teto da espera não se dorme: o pedido desiste na hora, com o motivo espera no log', async () => {
    const longe = new Date(INICIO + 86400000).toUTCString()
    for (const valor of ['86400', '31', longe]) {
      const linhas = /** @type {any[]} */ ([])
      const log = criarLog({ escrever: (l) => { linhas.push(JSON.parse(l)) }, execId: 'exec-1', agora: () => INICIO })
      const { relogio, falso, cliente, esperas } = montar(
        [{ status: 503, cabecalhos: { 'retry-after': valor } }, { status: 200 }], { log }
      )
      const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
      assert.deepEqual([r.classe, r.status, r.motivo, r.tentativas], ['retentar', 503, 'espera', 1], valor)
      assert.equal(falso.chamadas.length, 1, valor)
      assert.deepEqual(esperas(), [], valor)
      const desistiu = linhas.find((o) => o.evento === 'http.espera_longa')
      assert.deepEqual([desistiu?.nivel, desistiu?.host, desistiu?.codigo], ['aviso', HOST_A, 'espera'], valor)
    }
  })

  it('o Retry-After do tamanho do teto da espera ainda se espera', async () => {
    const { relogio, cliente, esperas } = montar(
      [{ status: 503, cabecalhos: { 'retry-after': '30' } }, { status: 200 }], { sorteio: sorteioFixo(0) }
    )
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual([r.classe, r.tentativas], ['ok', 2])
    assert.deepEqual(esperas(), [30000])
  })

  it('formato mudou não se repete nem se grava: é resposta, não falha passageira', async () => {
    const gravados = /** @type {unknown[]} */ ([])
    const cache = { obter: async () => null, gravar: async () => { gravados.push(1) } }
    const { relogio, falso, cliente } = montar([{ status: 200, texto: '{}' }], { cache })
    const r = await relogio.rodar(cliente.pedir(URL_A, {
      prazoMs: PRAZO, tipoDeCache: 'mapa', marcadores: { positivo: '"resultados":' }
    }))
    assert.deepEqual([r.classe, r.status, r.tentativas], ['formato', 200, 1])
    assert.equal(falso.chamadas.length, 1)
    assert.equal(gravados.length, 0)
  })
})

describe('o orçamento de novas tentativas por host', () => {
  it('nos dez primeiros pedidos de um host a nova tentativa é livre', async () => {
    const { relogio, falso, cliente } = montar([{ status: 503 }, { status: 503 }, { status: 200 }])
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(r.tentativas, 3)
    assert.equal(falso.chamadas.length, 3)
  })

  it('depois deles, as novas tentativas não passam de 10% dos pedidos, por host', async () => {
    const dez = Array.from({ length: 10 }, () => ({ status: 200 }))
    const { relogio, falso, cliente } = montar([...dez, { status: 503 }, { status: 200 }, { status: 503 }, { status: 503 }, { status: 200 }])
    for (let i = 0; i < 10; i += 1) await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    const onze = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual([onze.classe, onze.tentativas], ['ok', 2])
    const doze = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.deepEqual([doze.classe, doze.tentativas, doze.motivo], ['retentar', 1, 'orcamento'])
    assert.deepEqual(
      [cliente.estadoDoHost(HOST_A).pedidos, cliente.estadoDoHost(HOST_A).novasTentativas],
      [12, 1]
    )
    const outroHost = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
    assert.deepEqual([outroHost.classe, outroHost.tentativas], ['ok', 2])
    assert.equal(falso.chamadas.length, 15)
  })
})

describe('o prazo', () => {
  it('estourou, aborta o pedido, conta como falha passageira e tenta de novo', async () => {
    const { relogio, falso, cliente } = montar([{ pendurar: true }], { sorteio: sorteioFixo(0) })
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: 5000 }))
    assert.deepEqual([r.classe, r.status, r.motivo, r.tentativas], ['retentar', 0, 'prazo', 3])
    assert.equal(falso.chamadas.length, 3)
    assert.ok(falso.chamadas.every((c) => c.sinal?.aborted))
    assert.equal(relogio.dormidas.filter((ms) => ms === 5000).length, 3)
    assert.equal(relogio.agora() - INICIO, 15000)
  })

  it('o prazo padrão é de 15 s', async () => {
    const { relogio, cliente } = montar([{ status: 200 }])
    await relogio.rodar(cliente.pedir(URL_A))
    assert.ok(relogio.dormidas.includes(15000))
  })

  it('o prazo não sobra pendente depois que o pedido acaba', async () => {
    const { relogio, cliente } = montar([{ status: 200 }])
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(relogio.pendentes(), 0)
  })

  it('o sinal de quem chama cancela o pedido em curso na hora, sem nova tentativa', async () => {
    const { relogio, falso, ritmos, cliente } = montar([{ pendurar: true }], { intervaloMs: 1000 })
    const controle = new AbortController()
    const pedido = cliente.pedir(URL_A, { sinal: controle.signal, prazoMs: PRAZO })
    await relogio.soltar()
    assert.equal(falso.chamadas[0].sinal?.aborted, false)
    const razao = new Error('Ctrl+C')
    controle.abort(razao)
    let acabou = false
    pedido.then(() => { acabou = true }, () => { acabou = true })
    await relogio.soltar()
    assert.equal(acabou, true, 'o cancelamento não deve esperar o prazo')
    assert.equal(relogio.agora(), INICIO)
    await assert.rejects(pedido, comRazao(razao))
    assert.equal(falso.chamadas.length, 1)
    assert.equal(falso.chamadas[0].sinal?.aborted, true)
    assert.equal(ritmos.intervaloAtual(HOST_A), 1000, 'cancelar não é erro do host')
  })

  it('sinal já abortado vale antes do cache e antes da pausa do host', async () => {
    const razao = new Error('já parou')
    let consultas = 0
    const cache = { obter: async () => { consultas += 1; return { status: 200, cabecalhos: {}, texto: 'x' } }, gravar: async () => {} }
    const { relogio, falso, cliente } = montar([{ status: 429 }], { cache })
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    await assert.rejects(
      relogio.rodar(cliente.pedir(URL_A, { sinal: AbortSignal.abort(razao), tipoDeCache: 'mapa' })),
      comRazao(razao)
    )
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { sinal: AbortSignal.abort(razao) })), comRazao(razao))
    assert.equal(consultas, 0)
    assert.equal(falso.chamadas.length, 1)
  })

  it('sinal já abortado não faz pedido nenhum', async () => {
    const { relogio, falso, cliente } = montar([{ status: 200 }])
    const razao = new Error('já parou')
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { sinal: AbortSignal.abort(razao) })), comRazao(razao))
    assert.equal(falso.chamadas.length, 0)
  })
})

describe('o bloqueio', () => {
  const marcadores = { positivo: 'resultados', bloqueio: ['Verifique que você não é um robô', 'casca-vazia'] }

  it('429 não se repete: marca o host como pausado e devolve BLOQUEIO', async () => {
    const { relogio, falso, cliente } = montar([{ status: 429 }])
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })), (/** @type {any} */ e) => {
      assert.ok(erroGarimpo('BLOQUEIO')(e))
      assert.equal(e.detalhe.host, HOST_A)
      assert.equal(e.detalhe.status, 429)
      assert.equal(e.detalhe.bloqueiosSeguidos, 1)
      assert.equal(e.detalhe.pausaAte, new Date(INICIO + 60000).toISOString())
      assert.doesNotMatch(e.message, /exemplo|busca/)
      return true
    })
    assert.equal(falso.chamadas.length, 1)
    assert.equal(cliente.estadoDoHost(HOST_A).pausaAte, INICIO + 60000)
  })

  it('403, página de verificação e casca também são bloqueio', async () => {
    for (const item of [
      { status: 403 },
      { status: 200, texto: 'resultados Verifique que você não é um robô' },
      { status: 200, texto: '<div id="casca-vazia"></div>' }
    ]) {
      const { relogio, falso, cliente } = montar([item])
      await assert.rejects(
        relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, marcadores })),
        erroGarimpo('BLOQUEIO')
      )
      assert.equal(falso.chamadas.length, 1)
    }
  })

  it('o Retry-After maior que a pausa padrão manda na pausa', async () => {
    const { relogio, cliente } = montar([{ status: 429, cabecalhos: { 'retry-after': '120' } }])
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    assert.equal(cliente.estadoDoHost(HOST_A).pausaAte, INICIO + 120000)
  })

  it('o bloqueio avisa o ritmo: o intervalo do host dobra', async () => {
    const { relogio, ritmos, cliente } = montar([{ status: 429 }], { intervaloMs: 1000 })
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    assert.equal(ritmos.intervaloAtual(HOST_A), 2000)
  })

  it('pedido a host pausado falha na hora, sem rede e sem esperar; outro host segue', async () => {
    const { relogio, falso, cliente } = montar([{ status: 429 }, { status: 200 }])
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    const antes = relogio.dormidas.length
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })), erroGarimpo('BLOQUEIO'))
    assert.equal(falso.chamadas.length, 1)
    assert.equal(relogio.dormidas.length, antes)
    const outro = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
    assert.equal(outro.classe, 'ok')
  })

  it('passada a pausa o host volta a ser tentado, e um sucesso zera a contagem', async () => {
    const { relogio, falso, cliente } = montar([{ status: 429 }, { status: 200 }])
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    relogio.avancar(59999)
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    assert.equal(falso.chamadas.length, 1)
    relogio.avancar(1)
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(r.classe, 'ok')
    assert.deepEqual(
      [cliente.estadoDoHost(HOST_A).bloqueiosSeguidos, cliente.estadoDoHost(HOST_A).pausaAte],
      [0, null]
    )
  })

  it('o segundo bloqueio seguido dobra a pausa, até o teto', async () => {
    const { relogio, cliente } = montar([{ status: 429 }], { opcoes: { pausaTetoMs: 200000 } })
    /** @type {Array<[number, string]>} */
    const pausas = []
    for (let i = 0; i < 4; i += 1) {
      await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })), (/** @type {any} */ e) => {
        pausas.push([e.detalhe.bloqueiosSeguidos, e.detalhe.pausaAte])
        return true
      })
      relogio.avancar(200000)
    }
    const duracoes = pausas.map(([, ate], i) => Date.parse(ate) - (INICIO + i * 200000))
    assert.deepEqual(pausas.map(([n]) => n), [1, 2, 3, 4])
    assert.deepEqual(duracoes, [60000, 120000, 200000, 200000])
  })

  it('o cache responde mesmo com o host pausado, porque não usa a rede', async () => {
    const guardado = { status: 200, cabecalhos: {}, texto: 'do cache' }
    const cache = { obter: async () => guardado, gravar: async () => {} }
    const { relogio, falso, cliente } = montar([{ status: 429 }], { cache })
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    const r = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, tipoDeCache: 'mapa' }))
    assert.deepEqual([r.texto, r.deCache], ['do cache', true])
    assert.equal(falso.chamadas.length, 1)
  })
})

describe('o cache', () => {
  /** @param {Map<string, any>} memoria @param {string[]} chaves */
  const cacheEmMemoria = (memoria, chaves) => ({
    obter: async (/** @type {string} */ tipo, /** @type {string} */ pedido) => memoria.get(`${tipo}|${pedido}`) ?? null,
    gravar: async (/** @type {string} */ tipo, /** @type {string} */ pedido, /** @type {any} */ resposta) => {
      chaves.push(pedido)
      memoria.set(`${tipo}|${pedido}`, resposta)
    }
  })

  it('consulta antes de pedir, grava a resposta ok e serve a repetição sem rede', async () => {
    const memoria = new Map()
    const chaves = /** @type {string[]} */ ([])
    const { relogio, falso, cliente } = montar([{ status: 200, texto: 'novo', cabecalhos: { 'x-a': '1' } }], { cache: cacheEmMemoria(memoria, chaves) })
    const primeiro = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, tipoDeCache: 'mapa' }))
    assert.deepEqual([primeiro.texto, primeiro.deCache], ['novo', false])
    assert.equal(memoria.size, 1)
    const segundo = await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, tipoDeCache: 'mapa' }))
    assert.deepEqual([segundo.texto, segundo.deCache, segundo.classe, segundo.status], ['novo', true, 'ok', 200])
    assert.equal(segundo.cabecalhos.get('x-a'), '1')
    assert.equal(falso.chamadas.length, 1)
  })

  it('o pedido da chave inclui o método, o endereço e o corpo', async () => {
    const chaves = /** @type {string[]} */ ([])
    const { relogio, cliente } = montar([{ status: 200 }], { cache: cacheEmMemoria(new Map(), chaves) })
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, tipoDeCache: 'mapa', metodo: 'POST', corpo: 'a=1' }))
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, tipoDeCache: 'mapa', metodo: 'POST', corpo: 'a=2' }))
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO, tipoDeCache: 'mapa' }))
    assert.equal(new Set(chaves).size, 3)
  })

  it('só grava quando a resposta é ok: bloqueio, esgotada e formato mudou ficam de fora', async () => {
    const marcadores = { positivo: 'resultados' }
    for (const [item, usaMarcador] of /** @type {const} */ ([[{ status: 429 }, false], [{ status: 503 }, false], [{ status: 200, texto: '{}' }, true]])) {
      const chaves = /** @type {string[]} */ ([])
      const { relogio, cliente } = montar([item], { cache: cacheEmMemoria(new Map(), chaves) })
      await relogio.rodar(cliente.pedir(URL_A, {
        prazoMs: PRAZO, tipoDeCache: 'mapa', marcadores: usaMarcador ? marcadores : undefined
      }).catch(() => null))
      assert.equal(chaves.length, 0, JSON.stringify(item))
    }
  })

  it('sem tipo de cache, o cache nem é consultado', async () => {
    let chamadas = 0
    const cache = { obter: async () => { chamadas += 1; return null }, gravar: async () => { chamadas += 1 } }
    const { relogio, cliente } = montar([{ status: 200 }], { cache })
    await relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO }))
    assert.equal(chamadas, 0)
  })
})

describe('o log do cliente', () => {
  it('leva o host, o status, o tempo e a tentativa, e nunca o endereço nem o que há nele', async () => {
    const linhas = /** @type {string[]} */ ([])
    const log = criarLog({ escrever: (l) => { linhas.push(l) }, execId: 'exec-1', agora: () => INICIO })
    const { relogio, cliente } = montar(
      [{ status: 503 }, { rede: true }, { status: 200 }], { log }
    )
    const url = `${URL_A}/Padaria%20Pao%20Doce?u=%40exemplo_loja&tel=11900000001`
    await relogio.rodar(cliente.pedir(url, { prazoMs: PRAZO }))
    const objetos = linhas.map((l) => JSON.parse(l))
    assert.equal(objetos.length, 3)
    assert.deepEqual(objetos.map((o) => o.tentativa), [1, 2, 3])
    assert.ok(objetos.every((o) => o.host === HOST_A))
    assert.deepEqual(objetos.map((o) => o.status), [503, undefined, 200])
    assert.deepEqual(objetos.map((o) => o.codigo), [undefined, 'rede', undefined])
    assert.ok(objetos.every((o) => typeof o.ms === 'number'))
    assert.ok(objetos.every((o) => !('descartados' in o)), 'o cliente só passa o que o log aceita')
    const saida = linhas.join('\n')
    for (const denuncia of ['Padaria', 'exemplo_loja', '90000', '/busca', 'tel=']) {
      assert.equal(saida.includes(denuncia), false, denuncia)
    }
  })

  it('o bloqueio entra no log com o host, o status e o fim da pausa', async () => {
    const linhas = /** @type {string[]} */ ([])
    const log = criarLog({ escrever: (l) => { linhas.push(l) }, execId: 'exec-1', agora: () => INICIO })
    const { relogio, cliente } = montar([{ status: 429 }], { log })
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A, { prazoMs: PRAZO })))
    const bloqueio = linhas.map((l) => JSON.parse(l)).find((o) => o.nivel === 'aviso')
    assert.equal(bloqueio.host, HOST_A)
    assert.equal(bloqueio.status, 429)
    assert.equal(bloqueio.pausaAte, new Date(INICIO + 60000).toISOString())
    assert.equal(bloqueio.contagem, 1)
    assert.equal('descartados' in bloqueio, false)
  })
})

describe('o estado do host', () => {
  it('host que nunca foi pedido começa zerado', () => {
    const { cliente } = montar([{ status: 200 }])
    assert.deepEqual(cliente.estadoDoHost('nunca.exemplo.invalid'), {
      pedidos: 0, novasTentativas: 0, bloqueiosSeguidos: 0, pausaAte: null
    })
  })
})

describe('o endereço final', () => {
  it('a resposta diz o endereço depois dos redirecionamentos', async () => {
    const { relogio, cliente } = montar([{ status: 200, texto: 'x', url: 'https://novo.exemplo.invalid/inicio' }])
    const r = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
    assert.equal(r.url, 'https://novo.exemplo.invalid/inicio')
  })

  it('o cache guarda o endereço final e o devolve na repetição', async () => {
    const memoria = new Map()
    const cache = {
      obter: async (/** @type {string} */ tipo, /** @type {string} */ pedido) => memoria.get(`${tipo}|${pedido}`) ?? null,
      gravar: async (/** @type {string} */ tipo, /** @type {string} */ pedido, /** @type {any} */ resposta) => { memoria.set(`${tipo}|${pedido}`, resposta) }
    }
    const { relogio, falso, cliente } = montar([{ status: 200, texto: 'x', url: 'https://novo.exemplo.invalid/inicio' }], { cache })
    await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO, tipoDeCache: 'site' }))
    const segundo = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO, tipoDeCache: 'site' }))
    assert.equal(falso.chamadas.length, 1)
    assert.equal(segundo.url, 'https://novo.exemplo.invalid/inicio')
  })

  it('sem redirecionamento o endereço final é o do pedido', async () => {
    const { relogio, cliente } = montar([{ status: 200, texto: 'x' }])
    const r = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
    assert.equal(r.url, URL_B)
  })
})

describe('o certificado inválido', () => {
  it('erro de certificado não se repete: uma tentativa só, com o motivo certificado', async () => {
    for (const causa of ['CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE']) {
      const { relogio, falso, cliente } = montar([{ causa }])
      const r = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
      assert.equal(falso.chamadas.length, 1, causa)
      assert.deepEqual([r.status, r.classe, r.motivo], [0, 'retentar', 'certificado'], causa)
    }
  })

  it('outro erro de sistema segue sendo queda de rede, com as três tentativas', async () => {
    const { relogio, falso, cliente } = montar([{ causa: 'ECONNRESET' }])
    const r = await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO }))
    assert.equal(falso.chamadas.length, 3)
    assert.equal(r.motivo, 'rede')
  })
})

describe('o número de tentativas por pedido', () => {
  it('quem chama pode pedir menos tentativas, nunca mais que três', async () => {
    for (const [pedidas, feitas] of [[1, 1], [2, 2], [3, 3], [9, 3]]) {
      const { relogio, falso, cliente } = montar([{ status: 503 }])
      await relogio.rodar(cliente.pedir(URL_B, { prazoMs: PRAZO, tentativas: pedidas }))
      assert.equal(falso.chamadas.length, feitas, `pedidas ${pedidas}`)
    }
  })
})

describe('as latências guardadas', () => {
  it('crescem até o teto e, dali em diante, a mais nova toma o lugar da mais antiga', () => {
    /** @type {number[]} */
    const latencias = []
    for (let vista = 0; vista < 5; vista++) guardarLatencia(latencias, vista, vista * 10, 3)
    assert.deepEqual(latencias, [30, 40, 20])
    assert.ok(LATENCIAS_TETO >= 1000, 'o teto padrão ainda dá um percentil que vale')
  })
})
