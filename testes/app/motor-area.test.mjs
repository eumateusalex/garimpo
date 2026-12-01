// A área da cidade no motor (docs/adr/0002): as consultas base de todos os ramos
// rodam antes de qualquer célula, a caixa sai uma vez de todos os resultados delas (ou
// vem de quem chama), a célula pagina só enquanto trouxer lugar dentro da caixa que a
// execução ainda não conhecia, o que a célula traz de fora da caixa não se guarda, e
// cada negócio sai com a marca naArea. As etapas (o site, e depois o Instagram) leem
// por padrão só os da área. Sem rede: o mapa falso responde página a página. Só dado
// inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { garimpar, garimparComEtapas } from '../../src/app/motor.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo, consumir } from '../auxiliares/falsos.mjs'
import {
  CIDADE, UF, CONSULTA_DA_CIDADE, criarFetchDoMapa, responderComoOMapa, lugaresDaFixtura, paginaDeLista, variar
} from '../auxiliares/mapa-falso.mjs'

// o centro que a fixtura da cidade devolve
const CENTRO = { lat: -24.473261, lng: -49.024441 }
const KM_POR_GRAU = 111.195
const [MOLDE] = lugaresDaFixtura('lista-pequena.txt')

/** Um lugar inventado no meio da cidade, deslocado um pouco a cada índice. @param {string} id @param {number} i */
const naCidade = (id, i) => variar(MOLDE, { id, lat: CENTRO.lat + 0.004 * (i - 1), lng: CENTRO.lng + 0.003 * (i - 1), cidade: CIDADE })
/** Um lugar de outra cidade, a tantos km ao sul do centro. @param {string} id @param {number} km */
const aoSul = (id, km) => variar(MOLDE, { id, lat: CENTRO.lat - km / KM_POR_GRAU, lng: CENTRO.lng, cidade: 'Outra Cidade' })

const TRES = [naCidade('n1', 0), naCidade('n2', 1), naCidade('n3', 2)]

/**
 * O mapa falso por página: a base de cada ramo e as células de cada ramo têm a sua lista
 * de páginas; a página que falta vem vazia, como o mapa responde além do fim.
 * @param {{ bases?: Record<string, any[][][]>, celulas?: Record<string, any[][][]> }} roteiro
 */
function mapaDe ({ bases = {}, celulas = {} }) {
  return (/** @type {URL} */ url) => {
    const q = url.searchParams.get('q') ?? ''
    if (url.pathname !== '/search' || q === CONSULTA_DA_CIDADE) return responderComoOMapa(url)
    const pagina = Number(/!8i(\d+)/.exec(url.searchParams.get('pb') ?? '')?.[1] ?? 0) / 20
    const ehBase = q.includes(' em ')
    const ramo = ehBase ? q.split(' em ')[0] : q
    const paginas = (ehBase ? bases[ramo] : celulas[ramo]) ?? []
    return { status: 200, texto: paginaDeLista(paginas[pagina] ?? [], q) }
  }
}

/**
 * @param {string} pasta
 * @param {Parameters<typeof mapaDe>[0]} roteiro
 * @param {object} [opcoes]
 */
function montar (pasta, roteiro, opcoes = {}) {
  const relogio = criarRelogioFalso()
  const mapa = criarFetchDoMapa(mapaDe(roteiro))
  return {
    relogio,
    mapa,
    opcoes: { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, saida: pasta, fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5), ...opcoes }
  }
}

/**
 * @param {ReturnType<typeof criarRelogioFalso>} relogio
 * @param {AsyncIterable<any>} iterador
 */

/** @param {{ pedidos: any[] }} mapa @param {string} ramo */
const pedidosDaCelula = (mapa, ramo) => mapa.pedidos.filter((p) => p.caminho === '/search' && p.q === ramo)
/** O centro da visão de um pedido, sem o deslocamento. @param {{ pb: string | null }} p */
const visaoDe = (p) => /!2d[^!]+!3d[^!]+/.exec(p.pb ?? '')?.[0]
/**
 * Uma linha de CSV em campos, com as aspas: o endereço inventado leva vírgula.
 * @param {string} linha
 */
function campos (linha) {
  /** @type {string[]} */
  const saida = []
  let atual = ''
  let aspas = false
  for (let i = 0; i < linha.length; i += 1) {
    const c = linha[i]
    if (aspas && c === '"' && linha[i + 1] === '"') { atual += '"'; i += 1 } else if (c === '"') aspas = !aspas
    else if (c === ',' && !aspas) { saida.push(atual); atual = '' } else atual += c
  }
  saida.push(atual)
  return saida
}
/** @param {any[]} negocios */
const marcaPorId = (negocios) => Object.fromEntries(negocios.map((n) => [n.id, n.naArea]))

describe('as bases antes das células, e a caixa de todas elas', () => {
  it('roda a base de cada ramo antes de qualquer célula, e todas as células olham a mesma caixa', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { bases: { padaria: [TRES], mercado: [[aoSul('m1', 5)]] } }, { ramos: ['padaria', 'mercado'] })
      const { eventos } = await consumir(relogio, garimpar(opcoes))
      const progressos = eventos.filter((e) => e.tipo === 'progresso').map((p) => `${p.ramo}:${p.consulta}`)
      assert.deepEqual(progressos.slice(0, 2), ['padaria:base', 'mercado:base'])
      assert.equal(progressos.length, 10)
      assert.ok(progressos.slice(2).every((p) => !p.endsWith(':base')))
      const daPadaria = pedidosDaCelula(mapa, 'padaria').map(visaoDe)
      const doMercado = pedidosDaCelula(mapa, 'mercado').map(visaoDe)
      assert.equal(new Set(daPadaria).size, 4)
      assert.deepEqual([...new Set(doMercado)], [...new Set(daPadaria)], 'a base do mercado, toda fora da cidade, não muda a caixa')
    })
  })

  it('a caixa sai dos resultados que citam a cidade: o de outra cidade fica fora dela, mas se guarda', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { bases: { padaria: [TRES], mercado: [[aoSul('m1', 5)]] } }, { ramos: ['padaria', 'mercado'] })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(marcaPorId(fim.negocios), { n1: true, n2: true, n3: true, m1: false })
    })
  })
})

describe('a célula', () => {
  it('não pagina quando a primeira página só traz o que a execução já conhecia', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { bases: { padaria: [TRES] }, celulas: { padaria: [TRES, TRES] } })
      await consumir(relogio, garimpar(opcoes))
      assert.equal(pedidosDaCelula(mapa, 'padaria').length, 4, 'uma página por célula')
    })
  })

  it('pagina enquanto trouxer lugar novo para a execução dentro da caixa, e o lugar visto numa célula conta como conhecido na seguinte', async () => {
    await comPasta(async (pasta) => {
      const novo = naCidade('c1', 1.5)
      const { relogio, mapa, opcoes } = montar(pasta, { bases: { padaria: [TRES] }, celulas: { padaria: [[TRES[0], novo], [TRES[1]]] } })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      // a primeira célula lê duas páginas (a primeira trouxe c1); as outras três, uma cada
      assert.equal(pedidosDaCelula(mapa, 'padaria').length, 5)
      assert.equal(marcaPorId(fim.negocios).c1, true)
    })
  })

  it('a célula repetida depois de um bloqueio lê as páginas que faltavam: a página que ela mesma já tinha lido não conta como "sem novos"', async () => {
    await comPasta(async (pasta) => {
      const [c1, c2] = [naCidade('c1', 1.5), naCidade('c2', 0.5)]
      const roteiro = mapaDe({ bases: { padaria: [TRES] }, celulas: { padaria: [[c1], [c2]] } })
      let bloqueou = false
      const relogio = criarRelogioFalso()
      const mapa = criarFetchDoMapa((url, pedido) => {
        const segunda = url.searchParams.get('q') === 'padaria' && pedido.deslocamento === 20
        if (segunda && !bloqueou) {
          bloqueou = true
          return { status: 429, texto: '' }
        }
        return roteiro(url)
      })
      const opcoes = { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, saida: pasta, fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5) }
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(bloqueou, true, 'o bloqueio aconteceu')
      assert.equal(marcaPorId(fim.negocios).c2, true, 'a segunda página da célula foi lida na repetição')
      assert.equal(fim.relatorio.veredito, 'completo')
    })
  })

  it('o lugar novo de fora da caixa não faz paginar', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { bases: { padaria: [TRES] }, celulas: { padaria: [[TRES[0], aoSul('f1', 30)], [aoSul('f2', 31)]] } })
      await consumir(relogio, garimpar(opcoes))
      assert.equal(pedidosDaCelula(mapa, 'padaria').length, 4)
    })
  })

  it('o que ela traz de fora da caixa não se guarda nem sai como evento; o de dentro sim', async () => {
    await comPasta(async (pasta) => {
      const dentro = naCidade('c1', 1.5)
      const { relogio, opcoes } = montar(pasta, { bases: { padaria: [TRES] }, celulas: { padaria: [[dentro, aoSul('f1', 30)]] } })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      const ids = fim.negocios.map((/** @type {any} */ n) => n.id).sort()
      assert.deepEqual(ids, ['c1', 'n1', 'n2', 'n3'])
      assert.ok(!eventos.some((e) => e.tipo === 'negocio' && e.negocio.id === 'f1'))
      const emDisco = (await readFile(join(pasta, 'lugares.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l).id)
      assert.ok(!emDisco.includes('f1'))
      assert.ok(emDisco.includes('c1'))
    })
  })
})

describe('a marca naArea', () => {
  it('vai em cada evento de negócio, no negocios.jsonl, no CSV e nas contagens do relatório', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { bases: { padaria: [[...TRES, aoSul('f2', 30)]] } }, { csv: true })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      const dosEventos = eventos.filter((e) => e.tipo === 'negocio').map((e) => e.negocio)
      assert.equal(dosEventos.length, 4)
      assert.deepEqual(marcaPorId(dosEventos), { n1: true, n2: true, n3: true, f2: false })
      const emDisco = (await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l))
      assert.deepEqual(marcaPorId(emDisco), { n1: true, n2: true, n3: true, f2: false })
      const [cabecalho, ...linhasDoCsv] = (await readFile(join(pasta, 'negocios.csv'), 'utf8')).split(/\r?\n/).filter(Boolean)
      const coluna = campos(cabecalho).indexOf('naArea')
      assert.ok(coluna >= 0, 'o CSV tem a coluna naArea')
      const valores = linhasDoCsv.map((l) => campos(l)[coluna]).sort()
      assert.deepEqual(valores, ['false', 'true', 'true', 'true'])
      assert.equal(fim.relatorio.etapas.naArea, 3)
      assert.equal(fim.relatorio.etapas.foraDaArea, 1)
    })
  })

  it('sem a passada pela área, a caixa ainda sai das bases e a marca vale', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { bases: { padaria: [[...TRES, aoSul('f2', 30)]] } }, { area: false })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(pedidosDaCelula(mapa, 'padaria').length, 0)
      assert.deepEqual(marcaPorId(fim.negocios), { n1: true, n2: true, n3: true, f2: false })
    })
  })

  it('a caixa de quem chama vale no lugar da derivada, e as células olham dentro dela', async () => {
    await comPasta(async (pasta) => {
      const caixa = { minLat: CENTRO.lat - 0.002, maxLat: CENTRO.lat + 0.002, minLng: CENTRO.lng - 0.002, maxLng: CENTRO.lng + 0.002 }
      const { relogio, mapa, opcoes } = montar(pasta, { bases: { padaria: [TRES] } }, { caixa })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(marcaPorId(fim.negocios), { n1: false, n2: true, n3: false })
      for (const p of pedidosDaCelula(mapa, 'padaria')) {
        const [, lng, lat] = /!2d([^!]+)!3d([^!]+)/.exec(p.pb ?? '') ?? []
        assert.ok(Number(lat) > caixa.minLat && Number(lat) < caixa.maxLat && Number(lng) > caixa.minLng && Number(lng) < caixa.maxLng)
      }
      // com a caixa já dada, a marca não espera as bases: o negócio sai antes do primeiro progresso
      const tipos = eventos.map((e) => e.tipo)
      assert.ok(tipos.indexOf('negocio') < tipos.indexOf('progresso'))
    })
  })

  it('a retomada chega à mesma marca, sem pedir de novo as consultas', async () => {
    await comPasta(async (pasta) => {
      const roteiro = { bases: { padaria: [[...TRES, aoSul('f2', 30)]] }, celulas: { padaria: [[naCidade('c1', 1.5)]] } }
      const primeira = montar(pasta, roteiro)
      const { fim: antes } = await consumir(primeira.relogio, garimpar(primeira.opcoes))
      const segunda = montar(pasta, roteiro)
      const { fim: depois } = await consumir(segunda.relogio, garimpar(segunda.opcoes))
      assert.equal(segunda.mapa.pedidos.filter((p) => p.caminho === '/search' && p.q !== CONSULTA_DA_CIDADE).length, 0)
      assert.deepEqual(marcaPorId(depois.negocios), marcaPorId(antes.negocios))
      assert.deepEqual(marcaPorId(depois.negocios), { n1: true, n2: true, n3: true, f2: false, c1: true })
    })
  })
})

describe('as etapas leem só os da área', () => {
  function etapaQueAnota () {
    const recebidos = /** @type {string[]} */ ([])
    return {
      recebidos,
      etapa: {
        nome: 'anota',
        concorrencia: 1,
        aceita: () => true,
        processar: async (/** @type {any} */ n) => { recebidos.push(n.id); return { lido: true } }
      }
    }
  }

  it('por padrão, o de fora da área não passa pela etapa, mas continua na saída', async () => {
    await comPasta(async (pasta) => {
      const { recebidos, etapa } = etapaQueAnota()
      const { relogio, opcoes } = montar(pasta, { bases: { padaria: [[...TRES, aoSul('f2', 30)]] } }, { area: false })
      const { fim } = await consumir(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
      assert.deepEqual(recebidos.sort(), ['n1', 'n2', 'n3'])
      assert.equal(fim.negocios.length, 4)
    })
  })

  it('com lerForaDaArea, todos passam', async () => {
    await comPasta(async (pasta) => {
      const { recebidos, etapa } = etapaQueAnota()
      const { relogio, opcoes } = montar(pasta, { bases: { padaria: [[...TRES, aoSul('f2', 30)]] } }, { area: false, lerForaDaArea: true })
      await consumir(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
      assert.deepEqual(recebidos.sort(), ['f2', 'n1', 'n2', 'n3'])
    })
  })

  it('lerForaDaArea que não é sim nem não é entrada inválida', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { bases: {} }, { lerForaDaArea: 'sim' })
      await assert.rejects(consumir(relogio, garimpar(opcoes)), (/** @type {any} */ e) => e.codigo === 'ENTRADA_INVALIDA')
      assert.equal(mapa.pedidos.length, 0)
    })
  })
})
