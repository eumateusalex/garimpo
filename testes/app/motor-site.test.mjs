// A etapa do site no motor, de ponta a ponta e sem rede: o mapa e o site são falsos, o
// relógio é o falso, e o disco é de verdade (uma pasta temporária por teste). Cobre o que se
// espera da leitura do site: anda junto com o mapa, seis sites ao mesmo tempo e um pedido
// por vez em cada host, o diário por host e a retomada sem pedir de novo, o que se junta no
// negócio (o @ do mapa ganha), o evento, a etapa desligada, as contagens e o que o log e o
// diário nunca guardam. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { garimpar } from '../../src/app/motor.mjs'
import { juntarSite } from '../../src/app/motor-site.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo, consumir } from '../auxiliares/falsos.mjs'
import {
  CIDADE, UF, CONSULTA_DA_CIDADE, criarFetchDoMapa, lerFixtura, lugaresDaFixtura, paginaDeLista, variar
} from '../auxiliares/mapa-falso.mjs'
import { criarFetchDoSite } from '../auxiliares/site-falso.mjs'
import { ARROBAS, TELEFONES_DIGITOS, EMAILS } from '../fixturas/inventados.mjs'

const [LUGAR_BASE] = lugaresDaFixtura('lista-pequena.txt')
const RODAPE = { arquivo: 'inicial-rodape.html' }
const SO_CORPO = (/** @type {string} */ t) => `<html><body>${t}</body></html>`
const PADARIA = 'https://padaria.exemplo.invalid/'
const OFICINA = 'https://oficina.exemplo.invalid/'
const SALAO = 'https://salao.exemplo.invalid/'

/** @param {string} id @param {string} nome @param {string | null} site */
const lugarCom = (id, nome, site) => variar(LUGAR_BASE, { id, nome, site })

/**
 * O mapa e o site falsos no mesmo `fetch`, e a ordem em que os pedidos chegaram.
 * @param {string} pasta
 * @param {object} extra
 * @param {any[][]} extra.lugares o que o mapa devolve para a consulta
 * @param {Parameters<typeof criarFetchDoSite>[0]} [extra.paginas]
 * @param {(url: string, agora: number) => Promise<void>} [extra.aoPedirSite]
 * @param {object} [extra.opcoes]
 */
function montar (pasta, { lugares, paginas = {}, aoPedirSite, opcoes = {} }) {
  const relogio = criarRelogioFalso()
  /** @type {string[]} */
  const ordem = []
  /** @type {Array<{ url: string, em: number }>} */
  const pedidosDoSite = []
  const mapa = criarFetchDoMapa((url) => {
    if (url.pathname.startsWith('/maps/search/')) return { status: 200, texto: lerFixtura('pagina-busca.html'), cabecalhos: { 'content-type': 'text/html' } }
    const q = url.searchParams.get('q') ?? ''
    const deslocamento = Number(/!8i(\d+)/.exec(url.searchParams.get('pb') ?? '')?.[1] ?? 0)
    if (q === CONSULTA_DA_CIDADE) return { status: 200, texto: lerFixtura('unico-cidade.txt') }
    if (deslocamento > 0) return { status: 200, texto: lerFixtura('alem-do-fim.txt') }
    return { status: 200, texto: paginaDeLista(lugares, q) }
  })
  const site = criarFetchDoSite(paginas, {
    aoPedir: async (url) => {
      ordem.push('site')
      pedidosDoSite.push({ url, em: relogio.agora() })
      await aoPedirSite?.(url, relogio.agora())
    }
  })
  /** @param {string | URL | Request} url @param {RequestInit} [init] */
  const fetch = (url, init) => {
    const ehMapa = new URL(String(url)).hostname.endsWith('google.com')
    if (ehMapa) ordem.push('mapa')
    return ehMapa ? mapa.fetch(url, init) : site.fetch(url, init)
  }
  // aqui só se mede o site: o @ que ele mostra não vira pedido ao Instagram (isso é do motor-instagram)
  const base = { cidade: CIDADE, uf: UF, ramos: ['padaria'], saida: pasta, fetch, relogio, sorteio: sorteioFixo(0.5), instagram: false }
  return { relogio, ordem, pedidosDoSite, site, opcoes: { ...base, ...opcoes } }
}

/**
 * @param {ReturnType<typeof criarRelogioFalso>} relogio
 * @param {AsyncIterable<any>} iterador
 */

/** @param {string} pasta @param {string} arquivo */
const ler = (pasta, arquivo) => readFile(join(pasta, arquivo), 'utf8')
/** @param {string} texto */
const linhas = (texto) => texto.split('\n').filter(Boolean).map((l) => JSON.parse(l))
/** @param {any} fim @param {string} id */
const negocioDe = (fim, id) => fim.negocios.find((/** @type {any} */ n) => n.id === id)

describe('a etapa do site no motor', () => {
  it('anda junto com o mapa: o primeiro site se pede antes do último pedido do mapa', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ordem, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)], paginas: { [PADARIA]: RODAPE }
      })
      await consumir(relogio, garimpar(opcoes))
      assert.ok(ordem.includes('site'))
      assert.ok(ordem.indexOf('site') < ordem.lastIndexOf('mapa'), `a ordem foi ${ordem.join(' ')}`)
    })
  })

  it('está ligada por padrão: o site próprio é lido e o negócio sai com o que ele mostra', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)], paginas: { [PADARIA]: RODAPE }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const n = negocioDe(fim, 'l-1')
      assert.equal(n.siteLido.estado, 'no-ar')
      assert.deepEqual(n.siteLido.emails, ['contato@padaria.exemplo.invalid'])
      assert.deepEqual(n.arrobaApontada, { arroba: 'exemplo_padaria', origem: 'site' })
      assert.deepEqual(JSON.parse((await ler(pasta, 'negocios.jsonl')).trim()).arrobaApontada, n.arrobaApontada)
    })
  })

  it('só lê o site próprio: perfil de rede, página de links e negócio sem site não geram pedido nem leitura', async () => {
    await comPasta(async (pasta) => {
      const { relogio, site, opcoes } = montar(pasta, {
        lugares: [
          lugarCom('l-1', 'Texto inventado 1', 'https://www.instagram.com/exemplo_padaria/'),
          lugarCom('l-2', 'Texto inventado 2', 'https://linktr.ee/exemplo_padaria'),
          lugarCom('l-3', 'Texto inventado 3', null)
        ]
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(site.chamadas.length, 0)
      assert.equal(eventos.filter((e) => e.tipo === 'site').length, 0)
      assert.ok(fim.negocios.every((/** @type {any} */ n) => n.siteLido === undefined))
    })
  })

  it('emite o evento site por negócio lido, com o id e o que foi lido', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA), lugarCom('l-2', 'Oficina Exemplo 3', OFICINA)],
        paginas: { [PADARIA]: RODAPE, [OFICINA]: { status: 404, texto: SO_CORPO('x') } }
      })
      const { eventos } = await consumir(relogio, garimpar(opcoes))
      const sites = eventos.filter((e) => e.tipo === 'site')
      assert.deepEqual(sites.map((e) => [e.id, e.resultado.estado]).sort(), [['l-1', 'no-ar'], ['l-2', 'fora-do-ar']])
      assert.ok(eventos.findIndex((e) => e.tipo === 'site') < eventos.findIndex((e) => e.tipo === 'fim'))
      assert.equal(eventos.filter((e) => e.tipo === 'etapa').length, 0, 'o site não repete o evento genérico')
    })
  })

  it('site fora do ar, lento e com certificado inválido não derrubam a busca nem viram aviso', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', PADARIA), lugarCom('l-2', 'Texto inventado 2', OFICINA), lugarCom('l-3', 'Texto inventado 3', SALAO)],
        paginas: { [PADARIA]: { rede: true }, [OFICINA]: { pendurar: true }, [SALAO]: { causa: 'CERT_HAS_EXPIRED' } }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.equal(eventos.filter((e) => e.tipo === 'aviso').length, 0)
      assert.deepEqual(['l-1', 'l-2', 'l-3'].map((id) => negocioDe(fim, id).siteLido.estado), ['fora-do-ar', 'lento', 'certificado'])
    })
  })

  it('site que pede para voltar amanhã (503 com Retry-After de um dia) não segura a busca: sai fora do ar, e o log diz que foi a espera', async () => {
    await comPasta(async (pasta) => {
      const { relogio, pedidosDoSite, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', PADARIA)],
        paginas: { [PADARIA]: { status: 503, texto: SO_CORPO('volte amanhã'), cabecalhos: { 'retry-after': '86400' } } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.deepEqual([negocioDe(fim, 'l-1').siteLido.estado, negocioDe(fim, 'l-1').siteLido.motivo], ['fora-do-ar', 'http-503'])
      assert.equal(pedidosDoSite.length, 1, 'não pediu de novo')
      const maior = Math.max(...relogio.dormidas)
      assert.ok(maior <= 30000, `nenhuma espera passa do teto de 30 s (a maior foi ${maior} ms)`)
      const desistiu = linhas(await ler(pasta, 'log.jsonl')).find((o) => o.evento === 'http.espera_longa')
      assert.deepEqual([desistiu?.etapa, desistiu?.codigo, 'host' in (desistiu ?? {})], ['site', 'espera', false])
    })
  })

  it('dois negócios no mesmo host leem o site uma vez e os dois recebem o resultado', async () => {
    await comPasta(async (pasta) => {
      const { relogio, site, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA), lugarCom('l-2', 'Padaria Exemplo 2', 'https://www.padaria.exemplo.invalid/loja')],
        paginas: { [PADARIA]: RODAPE }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(site.chamadas.length, 1)
      assert.equal(negocioDe(fim, 'l-1').siteLido.estado, 'no-ar')
      assert.deepEqual(negocioDe(fim, 'l-2').siteLido, negocioDe(fim, 'l-1').siteLido)
    })
  })
})

describe('o ritmo da etapa do site', () => {
  it('seis sites ao mesmo tempo, não sete', async () => {
    await comPasta(async (pasta) => {
      const hosts = Array.from({ length: 10 }, (_, i) => `https://exemplo-${i + 1}.invalid/`)
      let ativos = 0
      let maximo = 0
      let agendado = false
      /** @type {() => void} */
      let soltar = () => {}
      const barreira = new Promise((resolver) => { soltar = () => resolver(undefined) })
      /** @type {Parameters<typeof criarFetchDoSite>[0]} */
      const paginas = {}
      for (const h of hosts) paginas[h] = { texto: SO_CORPO('<a href="https://instagram.com/exemplo_padaria">i</a>') }
      const montado = montar(pasta, {
        lugares: hosts.map((h, i) => lugarCom(`l-${i + 1}`, `Texto inventado ${i + 1}`, h)),
        paginas,
        // a barreira é de tempo real, não do relógio falso: o relógio andaria antes de o sexto chegar
        aoPedirSite: async () => {
          ativos += 1
          maximo = Math.max(maximo, ativos)
          if (!agendado && ativos >= 6) {
            agendado = true
            setTimeout(soltar, 30)
          }
          const reserva = setTimeout(soltar, 1500)
          await barreira
          clearTimeout(reserva)
          ativos -= 1
        }
      })
      await consumir(montado.relogio, garimpar(montado.opcoes))
      assert.equal(montado.site.chamadas.length, 10)
      assert.equal(maximo, 6)
    })
  })

  it('no mesmo host, um pedido por vez e um segundo entre eles', async () => {
    await comPasta(async (pasta) => {
      const { relogio, pedidosDoSite, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', SALAO)],
        paginas: {
          [SALAO]: { arquivo: 'inicial-contato.html' },
          [`${SALAO}contato`]: { texto: SO_CORPO('nada') },
          [`${SALAO}sobre-nos`]: { texto: SO_CORPO('nada') },
          [`${SALAO}loja/atendimento.html`]: { texto: SO_CORPO('nada') }
        }
      })
      await consumir(relogio, garimpar(opcoes))
      assert.equal(pedidosDoSite.length, 4)
      for (let i = 1; i < pedidosDoSite.length; i += 1) {
        assert.ok(pedidosDoSite[i].em - pedidosDoSite[i - 1].em >= 1000, `o pedido ${i + 1} veio cedo demais`)
      }
    })
  })
})

describe('o diário e a retomada do site', () => {
  it('o que o site mostrou mora em sites.jsonl, por host; o diário guarda só consulta e falha, sem endereço', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA), lugarCom('l-2', 'Oficina Exemplo 3', OFICINA)],
        paginas: { [PADARIA]: RODAPE, [OFICINA]: { status: 404, texto: SO_CORPO('x') } }
      })
      await consumir(relogio, garimpar(opcoes))
      const sites = linhas(await ler(pasta, 'sites.jsonl'))
      assert.deepEqual(sites.map((l) => l.site.estado).sort(), ['fora-do-ar', 'no-ar'])
      assert.equal(new Set(sites.map((l) => l.host)).size, 2)
      const texto = await ler(pasta, 'diario.jsonl')
      assert.ok(linhas(texto).every((l) => l.tipo === 'consulta' || l.tipo === 'falha'), 'o site não é marca do diário')
      assert.ok(!texto.includes('exemplo.invalid'), 'o diário guarda só ids e estados')
    })
  })

  it('retomada: o site já lido volta do disco, sem pedir de novo, com o mesmo resultado', async () => {
    await comPasta(async (pasta) => {
      const paginas = { [PADARIA]: RODAPE, [OFICINA]: { status: 404, texto: SO_CORPO('x') } }
      const lugares = [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA), lugarCom('l-2', 'Oficina Exemplo 3', OFICINA)]
      const um = montar(pasta, { lugares, paginas })
      const r1 = await consumir(um.relogio, garimpar(um.opcoes))
      assert.equal(linhas(await ler(pasta, 'sites.jsonl')).length, 2)
      await rm(join(pasta, '.cache'), { recursive: true, force: true })

      const dois = montar(pasta, { lugares, paginas })
      const r2 = await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.equal(dois.site.chamadas.length, 0)
      assert.equal(r2.eventos.filter((e) => e.tipo === 'site').length, 2)
      assert.deepEqual(negocioDe(r2.fim, 'l-1').siteLido, negocioDe(r1.fim, 'l-1').siteLido)
      assert.deepEqual(negocioDe(r2.fim, 'l-1').arrobaApontada, { arroba: 'exemplo_padaria', origem: 'site' })
      assert.equal(linhas(await ler(pasta, 'sites.jsonl')).length, 2, 'a retomada não regrava o que já tinha')
    })
  })

  it('diário que diz concluído sem o site no disco lê de novo: o dado manda, não a marca', async () => {
    await comPasta(async (pasta) => {
      const paginas = { [PADARIA]: RODAPE }
      const lugares = [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)]
      const um = montar(pasta, { lugares, paginas })
      await consumir(um.relogio, garimpar(um.opcoes))
      await rm(join(pasta, 'sites.jsonl'))
      await rm(join(pasta, '.cache'), { recursive: true, force: true })
      const dois = montar(pasta, { lugares, paginas })
      const { fim } = await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.equal(dois.site.chamadas.length, 1)
      assert.equal(negocioDe(fim, 'l-1').siteLido.estado, 'no-ar')
    })
  })

  it('doZero esquece os sites lidos e pede de novo', async () => {
    await comPasta(async (pasta) => {
      const paginas = { [PADARIA]: RODAPE }
      const lugares = [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)]
      const um = montar(pasta, { lugares, paginas })
      await consumir(um.relogio, garimpar(um.opcoes))
      const dois = montar(pasta, { lugares, paginas, opcoes: { doZero: true } })
      await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.equal(dois.site.chamadas.length, 1)
      assert.equal(linhas(await ler(pasta, 'sites.jsonl')).length, 1)
    })
  })
})

describe('a falha passageira do site', () => {
  it('servidor fora e recusa valem para esta busca e não se guardam: a retomada lê de novo; o 404 se guarda', async () => {
    await comPasta(async (pasta) => {
      const lugares = [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA), lugarCom('l-2', 'Oficina Exemplo 3', OFICINA), lugarCom('l-3', 'Salao Exemplo 4', SALAO)]
      const naoAchou = { status: 404, texto: SO_CORPO('x') }
      const um = montar(pasta, { lugares, paginas: { [PADARIA]: { status: 503, texto: SO_CORPO('x') }, [OFICINA]: naoAchou, [SALAO]: { status: 403, texto: 'não' } } })
      const r1 = await consumir(um.relogio, garimpar(um.opcoes))
      assert.deepEqual(['l-1', 'l-2', 'l-3'].map((id) => negocioDe(r1.fim, id).siteLido.estado), ['fora-do-ar', 'fora-do-ar', 'recusou'])
      assert.deepEqual(linhas(await ler(pasta, 'sites.jsonl')).map((l) => l.site.motivo), ['http-404'])

      const dois = montar(pasta, { lugares, paginas: { [PADARIA]: RODAPE, [OFICINA]: naoAchou, [SALAO]: RODAPE } })
      const r2 = await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.deepEqual(['l-1', 'l-2', 'l-3'].map((id) => negocioDe(r2.fim, id).siteLido.estado), ['no-ar', 'fora-do-ar', 'no-ar'])
      assert.ok(!dois.site.urls().some((u) => u.startsWith(OFICINA)), 'o 404 guardado não se pede de novo')
    })
  })
})

describe('desligar a etapa', () => {
  it('com lerSite falso nenhum site é pedido, o negócio sai sem siteLido e o relatório não fala de site', async () => {
    await comPasta(async (pasta) => {
      const { relogio, site, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)], paginas: { [PADARIA]: RODAPE }, opcoes: { lerSite: false }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(site.chamadas.length, 0)
      assert.equal(eventos.filter((e) => e.tipo === 'site').length, 0)
      const n = negocioDe(fim, 'l-1')
      assert.equal(n.siteLido, undefined)
      assert.equal(n.arrobaApontada, null)
      assert.equal(fim.relatorio.etapas.site, undefined)
      assert.equal(fim.relatorio.etapas.sitesLidos, undefined)
    })
  })

  it('lerSite precisa ser verdadeiro ou falso', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { lugares: [], opcoes: { lerSite: 'não' } })
      await assert.rejects(consumir(relogio, garimpar(opcoes)), /lerSite/)
    })
  })
})

describe('cancelar com a etapa do site andando', () => {
  it('fecha como cancelado, e o site que a parada interrompeu não vira aviso de etapa falhou', async () => {
    await comPasta(async (pasta) => {
      const controle = new AbortController()
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)],
        paginas: { [PADARIA]: { pendurar: true } },
        aoPedirSite: async () => { controle.abort() },
        opcoes: { sinal: controle.signal }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(fim.relatorio.veredito, 'abortado')
      assert.equal(fim.relatorio.motivo, 'cancelado')
      assert.equal(eventos.filter((e) => e.tipo === 'aviso' && e.codigo === 'etapa-falhou').length, 0)
    })
  })
})

describe('as contagens do relatório', () => {
  it('conta os sites lidos, por estado, e os @ que só o site achou', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [
          lugarCom('l-1', 'Padaria Exemplo 1', PADARIA),
          lugarCom('l-2', 'Oficina Exemplo 3', OFICINA),
          lugarCom('l-3', 'Salão Exemplo 6', SALAO),
          lugarCom('l-4', 'Texto inventado 4', null)
        ],
        paginas: { [PADARIA]: RODAPE, [OFICINA]: { status: 404, texto: SO_CORPO('x') }, [SALAO]: { causa: 'CERT_HAS_EXPIRED' } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const e = fim.relatorio.etapas
      assert.equal(e.site, 3)
      assert.equal(e.siteFalhas, 0)
      assert.deepEqual(
        [e.sitesLidos, e.sitesNoAr, e.sitesForaDoAr, e.sitesRedireciona, e.sitesLentos, e.sitesCertificado, e.arrobasDoSite],
        [3, 1, 1, 0, 0, 1, 1]
      )
      assert.equal(e.comArroba, 1, 'o @ do site entra na contagem de quem tem @ apontado')
    })
  })

})

describe('o que o log e o diário nunca guardam', () => {
  it('nenhum @, telefone nem e-mail do site vai para o log, o diário ou o relatório', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)], paginas: { [PADARIA]: RODAPE }
      })
      await consumir(relogio, garimpar(opcoes))
      for (const arquivo of ['log.jsonl', 'diario.jsonl', 'relatorio.json']) {
        const texto = await ler(pasta, arquivo)
        for (const arroba of ARROBAS) assert.ok(!texto.includes(arroba), `${arquivo} guarda @`)
        for (const email of [...EMAILS, 'contato@padaria.exemplo.invalid']) assert.ok(!texto.includes(email), `${arquivo} guarda e-mail`)
        for (const digitos of TELEFONES_DIGITOS) assert.ok(!texto.includes(digitos), `${arquivo} guarda telefone`)
        assert.ok(!texto.includes('Padaria Exemplo'), `${arquivo} guarda nome`)
      }
    })
  })
})

describe('juntarSite: o que o site soma ao negócio', () => {
  const site = /** @type {any} */ ({
    estado: 'no-ar', motivo: null, urlFinal: PADARIA, paginas: [PADARIA], emails: [], telefones: [], whatsapp: [], redes: [],
    arrobas: [{ arroba: 'exemplo_padaria', pagina: PADARIA, origem: 'link', semelhanca: 0.9 }]
  })
  const negocio = (/** @type {any} */ arrobaApontada) => /** @type {any} */ ({ id: 'l-1', nome: 'Padaria Exemplo 1', arrobaApontada, fontes: {} })

  it('guarda o siteLido e, sem @ do mapa, o @ do site com a origem site', () => {
    const antes = negocio(null)
    const depois = juntarSite(antes, site)
    assert.equal(depois.siteLido, site)
    assert.deepEqual(depois.arrobaApontada, { arroba: 'exemplo_padaria', origem: 'site' })
    assert.equal(antes.arrobaApontada, null, 'não muda o negócio de quem chamou')
  })

  it('o @ do mapa ganha, e o de quem chamou também', () => {
    assert.deepEqual(juntarSite(negocio({ arroba: 'exemplo_salao', origem: 'mapa' }), site).arrobaApontada, { arroba: 'exemplo_salao', origem: 'mapa' })
    assert.deepEqual(juntarSite(negocio({ arroba: 'exemplo_salao', origem: 'quem-chama' }), site).arrobaApontada, { arroba: 'exemplo_salao', origem: 'quem-chama' })
  })

  it('dois negócios no mesmo host: a semelhança de cada @ se refaz pelo nome de cada um', () => {
    const doHost = { ...site, arrobas: [{ arroba: 'exemplo_padaria', pagina: PADARIA, origem: 'texto', semelhanca: 0.9 }, { arroba: 'exemplo_oficina', pagina: PADARIA, origem: 'texto', semelhanca: 0.1 }] }
    const de = (/** @type {string} */ nome) => juntarSite(/** @type {any} */ ({ id: 'x', nome, site: { url: 'https://loja.exemplo.invalid/', tipo: 'proprio' }, arrobaApontada: null, fontes: {} }), doHost).siteLido?.arrobas ?? []
    assert.deepEqual(de('Padaria Exemplo').map((a) => a.arroba), ['exemplo_padaria', 'exemplo_oficina'])
    assert.deepEqual(de('Oficina Exemplo').map((a) => a.arroba), ['exemplo_oficina', 'exemplo_padaria'])
    assert.ok(de('Oficina Exemplo')[0].semelhanca > 0.5)
    assert.equal(doHost.arrobas[0].arroba, 'exemplo_padaria', 'não muda o site de quem chamou')
  })

  it('o @ que já veio do site é refeito pela leitura nova, inclusive para nenhum', () => {
    const vazio = { ...site, arrobas: [] }
    assert.deepEqual(juntarSite(negocio({ arroba: 'exemplo_antigo', origem: 'site' }), site).arrobaApontada, { arroba: 'exemplo_padaria', origem: 'site' })
    assert.equal(juntarSite(negocio({ arroba: 'exemplo_antigo', origem: 'site' }), vazio).arrobaApontada, null)
  })
})

describe('a rede interna pelo motor', () => {
  it('sem permitirRedeLocal, o site que aponta para a rede interna não se pede, e a opção torta é recusada', async () => {
    await comPasta(async (pasta) => {
      const INTERNO = 'http://127.0.0.1:8000/'
      const { relogio, pedidosDoSite, opcoes } = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', INTERNO)], paginas: { [INTERNO]: RODAPE } })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(pedidosDoSite, [])
      const lido = negocioDe(fim, 'l-1').siteLido
      assert.deepEqual([lido.estado, lido.motivo], ['fora-do-ar', 'destino'])
      await assert.rejects(consumir(relogio, garimpar(/** @type {any} */ ({ ...opcoes, permitirRedeLocal: 'sim' }))), { codigo: 'ENTRADA_INVALIDA' })
    })
  })
})
