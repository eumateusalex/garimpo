// A etapa do Instagram no motor, de ponta a ponta e sem rede: o mapa, o site e o Instagram são
// falsos, o relógio é o falso, e o disco é de verdade. Cobre o comportamento esperado: o perfil do @ que
// o mapa, o site ou quem chama aponta (o do site só depois de o site dele terminar), o negócio
// sem @ que sai com perfil null, o N de posts, o bloqueio que vale só para o Instagram e deixa o
// veredito parcial, o formato que mudou, o "não existe" só com o controle, o ritmo, o diário e a
// retomada, a leitura desligável e o que o log e o diário nunca guardam. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { garimpar, coletar } from '../../src/app/motor.mjs'
import { criarEtapaDoInstagram, juntarPerfil, marcarSemArroba } from '../../src/app/motor-instagram.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo, consumir } from '../auxiliares/falsos.mjs'
import { CODIGOS, criarInstagramFalso } from '../auxiliares/instagram-falso.mjs'
import {
  CIDADE, UF, CONSULTA_DA_CIDADE, criarFetchDoMapa, lerFixtura, lugaresDaFixtura, paginaDeLista, variar
} from '../auxiliares/mapa-falso.mjs'
import { criarFetchDoSite } from '../auxiliares/site-falso.mjs'
import { ARROBAS } from '../fixturas/inventados.mjs'

const [LUGAR_BASE] = lugaresDaFixtura('lista-pequena.txt')
const RODAPE = { arquivo: 'inicial-rodape.html' }
const SO_CORPO = (/** @type {string} */ t) => `<html><body>${t}</body></html>`
const PADARIA = 'https://padaria.exemplo.invalid/'
const CONTROLE = 'exemplo_controle'
const PERFIL = {
  usuario: {
    full_name: 'Padaria Exemplo 1', biography: 'Pães inventados', follower_count: 1200, following_count: 80,
    all_media_count: 310, is_private: false, is_verified: false, bio_links: []
  }
}

/** @param {string} id @param {string} nome @param {string | null} site @param {string | null} [telefone] */
const lugarCom = (id, nome, site, telefone) => variar(LUGAR_BASE, telefone === undefined ? { id, nome, site } : { id, nome, site, telefone })
/** O link do perfil no mapa: o @ que o mapa aponta. @param {string} arroba */
const doMapa = (arroba) => `https://www.instagram.com/${arroba}/`

/**
 * O mapa, o site e o Instagram falsos no mesmo `fetch`, e a ordem em que os pedidos chegaram.
 * @param {string} pasta
 * @param {object} extra
 * @param {any[][]} extra.lugares
 * @param {Parameters<typeof criarFetchDoSite>[0]} [extra.paginas]
 * @param {Parameters<typeof criarInstagramFalso>[0]} [extra.instagram]
 * @param {object} [extra.opcoes]
 */
function montar (pasta, { lugares, paginas = {}, instagram = { perfis: { [CONTROLE]: {} } }, opcoes = {} }) {
  const relogio = criarRelogioFalso()
  /** @type {string[]} */
  const ordem = []
  /** @type {number[]} */
  const instantesDoInstagram = []
  const mapa = criarFetchDoMapa((url) => {
    if (url.pathname.startsWith('/maps/search/')) return { status: 200, texto: lerFixtura('pagina-busca.html'), cabecalhos: { 'content-type': 'text/html' } }
    const q = url.searchParams.get('q') ?? ''
    const deslocamento = Number(/!8i(\d+)/.exec(url.searchParams.get('pb') ?? '')?.[1] ?? 0)
    if (q === CONSULTA_DA_CIDADE) return { status: 200, texto: lerFixtura('unico-cidade.txt') }
    if (deslocamento > 0) return { status: 200, texto: lerFixtura('alem-do-fim.txt') }
    return { status: 200, texto: paginaDeLista(lugares, q) }
  })
  const site = criarFetchDoSite(paginas, { aoPedir: async () => { ordem.push('site') } })
  const ig = criarInstagramFalso(instagram)
  /** @param {string | URL | Request} url @param {RequestInit} [init] */
  const fetch = (url, init) => {
    const host = new URL(String(url)).hostname
    if (host.endsWith('google.com')) {
      ordem.push('mapa')
      return mapa.fetch(url, init)
    }
    if (host.endsWith('instagram.com')) {
      ordem.push('instagram')
      instantesDoInstagram.push(relogio.agora())
      return ig.fetch(url, init)
    }
    return site.fetch(url, init)
  }
  const base = {
    cidade: CIDADE, uf: UF, ramos: ['padaria'], saida: pasta, fetch, relogio, sorteio: sorteioFixo(0.5), controleInstagram: CONTROLE
  }
  return { relogio, ordem, instantesDoInstagram, site, ig, opcoes: { ...base, ...opcoes } }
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
/** @param {ReturnType<typeof montar>['ig']} ig as páginas de perfil pedidas */
const paginasPedidas = (ig) => ig.urls().filter((u) => u.startsWith('GET') && !u.endsWith('instagram.com/'))

describe('o perfil do @ apontado', () => {
  it('lê o @ que o mapa aponta: o negócio sai com o perfil, a origem, as médias e a prova', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', doMapa('exemplo_padaria'), '(11) 90000-0001')],
        instagram: { perfis: { exemplo_padaria: { usuario: { ...PERFIL.usuario, biography: 'Peça: (11) 90000-0001' } }, [CONTROLE]: {} } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const p = negocioDe(fim, 'l-1').perfil
      assert.deepEqual([p.arroba, p.origem, p.estado, p.motivo, p.seguidores, p.recentes.length], ['exemplo_padaria', 'mapa', 'lido', null, 1200, 3])
      assert.deepEqual(p.media.comTodos, { curtidas: 10, comentarios: 2 })
      assert.deepEqual(p.prova, ['telefone', 'nome'])
    })
  })

  it('emite o evento perfil por negócio lido, com o id, e não o evento genérico', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))], instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } } })
      const { eventos } = await consumir(relogio, garimpar(opcoes))
      const perfis = eventos.filter((e) => e.tipo === 'perfil')
      assert.deepEqual(perfis.map((e) => [e.id, e.resultado.estado]), [['l-1', 'lido']])
      assert.equal(eventos.filter((e) => e.tipo === 'etapa').length, 0)
    })
  })

  it('o filtro de seguidores do coletar vale pelo perfil lido: passa quem tem o número, sai quem tem menos ou não tem @', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [
          lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')),
          lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_mercado')),
          lugarCom('l-3', 'Texto inventado 3', null)
        ],
        instagram: { perfis: { exemplo_padaria: PERFIL, exemplo_mercado: { usuario: { ...PERFIL.usuario, follower_count: 50 } }, [CONTROLE]: {} } }
      })
      const { negocios } = await relogio.rodar(coletar({ ...opcoes, filtro: { seguidoresMinimos: 1000 } }))
      assert.deepEqual(negocios.map((n) => n.id), ['l-1'])
    })
  })

  it('o @ achado só pelo site é lido, e só depois de a etapa do site terminar', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ordem, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', PADARIA)],
        paginas: { [PADARIA]: RODAPE },
        instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const n = negocioDe(fim, 'l-1')
      assert.deepEqual(n.arrobaApontada, { arroba: 'exemplo_padaria', origem: 'site' })
      assert.deepEqual([n.perfil.arroba, n.perfil.origem, n.perfil.estado], ['exemplo_padaria', 'site', 'lido'])
      assert.ok(ordem.indexOf('instagram') > ordem.lastIndexOf('site'), `a ordem foi ${ordem.join(' ')}`)
    })
  })

  it('o negócio com site próprio cujo site não deu @ sai com perfil null, e nenhum pedido ao Instagram', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ig, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', PADARIA)], paginas: { [PADARIA]: { texto: SO_CORPO('nada') } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(negocioDe(fim, 'l-1').perfil, null)
      assert.equal(ig.chamadas.length, 0)
    })
  })

  it('o site que caiu não trava a etapa do Instagram: o negócio sai com perfil null', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', PADARIA)], paginas: { [PADARIA]: { rede: true } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(negocioDe(fim, 'l-1').perfil, null)
      assert.equal(fim.relatorio.veredito, 'completo')
    })
  })

  it('o negócio da área sem site e sem @ sai com perfil null, e não gera pedido', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ig, opcoes } = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', null)] })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(negocioDe(fim, 'l-1').perfil, null)
      assert.equal(fim.relatorio.etapas.perfisSemArroba, 1)
      assert.equal(ig.chamadas.length, 0)
    })
  })

  it('o de fora da área e o que o filtro tira não ganham perfil nenhum: só quem a busca atenderia', async () => {
    await comPasta(async (pasta) => {
      const longe = variar(LUGAR_BASE, { id: 'longe-1', nome: 'Texto inventado 2', site: null, lat: -25.4, lng: -49.3, cidade: 'Outra Cidade' })
      const { relogio, opcoes } = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', null), longe] })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(negocioDe(fim, 'longe-1').naArea, false, 'o caso precisa ser o de fora da área')
      assert.equal(negocioDe(fim, 'longe-1').perfil, undefined)
      assert.equal(negocioDe(fim, 'l-1').perfil, null)
      assert.equal(fim.relatorio.etapas.perfisSemArroba, 1)
    })
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', null)], opcoes: { filtro: { notaMinima: 5 } } })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(negocioDe(fim, 'l-1').perfil, undefined, 'o filtro tirou o negócio das etapas')
      assert.equal(fim.relatorio.etapas.perfisSemArroba, 0)
    })
  })

  it('o @ de quem chama é lido com a origem quem-chama, e ganha do que o mapa aponta', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', null), lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_mercado'))],
        instagram: { perfis: { exemplo_oficina: PERFIL, exemplo_salao: PERFIL, exemplo_mercado: PERFIL, [CONTROLE]: {} } },
        opcoes: { arrobas: { 'l-1': '@Exemplo_Oficina', 'l-2': 'exemplo_salao' } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(negocioDe(fim, 'l-1').arrobaApontada, { arroba: 'exemplo_oficina', origem: 'quem-chama' })
      assert.deepEqual(negocioDe(fim, 'l-1').perfil.origem, 'quem-chama')
      assert.deepEqual(negocioDe(fim, 'l-2').arrobaApontada, { arroba: 'exemplo_salao', origem: 'quem-chama' })
      assert.equal(negocioDe(fim, 'l-2').perfil.arroba, 'exemplo_salao')
    })
  })

  it('o mesmo @ em dois negócios é lido uma vez, e os dois recebem o perfil', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ig, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')), lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_padaria'))],
        instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(paginasPedidas(ig).length, 1)
      assert.equal(negocioDe(fim, 'l-1').perfil.estado, 'lido')
      assert.deepEqual(negocioDe(fim, 'l-2').perfil.seguidores, 1200)
    })
  })

  it('o negócio de fora da área não é lido, a menos que lerForaDaArea esteja ligado', async () => {
    await comPasta(async (pasta) => {
      const longe = variar(lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')), { lat: -1, lng: -1 })
      const caixa = { minLat: -24, maxLat: -23, minLng: -47, maxLng: -46 }
      const fechado = montar(pasta, { lugares: [longe], opcoes: { caixa } })
      await consumir(fechado.relogio, garimpar(fechado.opcoes))
      assert.equal(fechado.ig.chamadas.length, 0)
      const aberto = montar(pasta, { lugares: [longe], instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }, opcoes: { caixa, lerForaDaArea: true, doZero: true } })
      await consumir(aberto.relogio, garimpar(aberto.opcoes))
      assert.equal(paginasPedidas(aberto.ig).length, 1)
    })
  })
})

describe('quem sai sem @ apontado', () => {
  const proprio = { url: 'https://padaria.exemplo.invalid/', tipo: 'proprio' }
  const n = (/** @type {object} */ extra) => /** @type {any} */ ({ id: 'x', arrobaApontada: null, site: null, ...extra })
  const sim = () => true

  it('o site próprio que a busca não chegou a ler não sai como sem @: ele ainda podia dar um', () => {
    const [semLeitura, lido, semSite] = marcarSemArroba([n({ site: proprio }), n({ site: proprio, siteLido: null }), n({})], sim)
    assert.deepEqual([semLeitura.perfil, lido.perfil, semSite.perfil], [undefined, null, null])
  })

  it('com a etapa do site desligada, o site próprio sem @ sai como sem @', () => {
    assert.equal(marcarSemArroba([n({ site: proprio })], sim, false)[0].perfil, null)
  })

  it('quem tem @, já tem perfil ou a busca não atenderia fica como está', () => {
    const com = n({ arrobaApontada: { arroba: 'exemplo_padaria', origem: 'mapa' } })
    assert.equal(marcarSemArroba([com], sim)[0], com)
    assert.equal(marcarSemArroba([n({})], () => false)[0].perfil, undefined)
  })
})

describe('os posts lidos', () => {
  it('são 3 por padrão, e a opção posts manda: um, e nenhum (sem consulta e sem sessão)', async () => {
    for (const [posts, consultas, homes] of [[undefined, 3, 1], [1, 1, 1], [0, 0, 0]]) {
      await comPasta(async (pasta) => {
        const { relogio, ig, opcoes } = montar(pasta, {
          lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))],
          instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } },
          opcoes: posts === undefined ? {} : { posts }
        })
        const { fim } = await consumir(relogio, garimpar(opcoes))
        assert.equal(negocioDe(fim, 'l-1').perfil.recentes.length, posts ?? 3)
        assert.equal(ig.urls().filter((u) => u.startsWith('POST')).length, consultas, `consultas com ${posts}`)
        assert.equal(ig.urls().filter((u) => u === 'GET https://www.instagram.com/').length, homes, `sessões com ${posts}`)
      })
    }
  })

  it('a curtida oculta sai como oculto no perfil do negócio, nunca zero', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))],
        instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} }, posts: { [CODIGOS[0]]: { like_and_view_counts_disabled: true, like_count: 0, comment_count: 1 } } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const p = negocioDe(fim, 'l-1').perfil
      assert.equal(p.recentes[0].curtidas, 'oculto')
      assert.equal(p.media.curtidasOcultas, 1)
      assert.equal(p.media.comTodos.curtidas, 10)
    })
  })
})

describe('o bloqueio e o formato que mudou, só do Instagram', () => {
  const tres = [
    () => lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')),
    () => lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_mercado')),
    () => lugarCom('l-3', 'Texto inventado 3', doMapa('exemplo_salao'))
  ].map((f) => f())

  it('429 no Instagram: os perfis ficam não lidos com o motivo, o resto da busca segue e o veredito sai parcial', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ig, opcoes } = montar(pasta, {
        lugares: tres,
        instagram: { perfis: { exemplo_padaria: { status: 429 }, exemplo_mercado: PERFIL, exemplo_salao: PERFIL, [CONTROLE]: {} } }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(fim.negocios.length, 3, 'os três negócios saem')
      assert.deepEqual(fim.negocios.map((/** @type {any} */ n) => [n.perfil.estado, n.perfil.motivo, n.perfil.prova]), Array(3).fill(['bloqueio', 'bloqueio', 'nao-lido']))
      assert.equal(paginasPedidas(ig).length, 1, 'depois do bloqueio nenhum pedido novo')
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['parcial', 'instagram-bloqueado'])
      assert.equal(fim.relatorio.consultas.every((/** @type {any} */ c) => c.motivo !== 'falha'), true, 'o mapa não foi tocado')
      assert.equal(eventos.filter((e) => e.tipo === 'perfil').length, 3)
    })
  })

  it('o bloqueio vira um aviso, uma vez, mesmo com vários perfis na fila; a página casca vira o aviso do formato', async () => {
    for (const [perfil, codigo] of /** @type {const} */ ([[{ status: 429 }, 'instagram-bloqueado'], [{ pagina: 'casca' }, 'instagram-formato-mudou']])) {
      await comPasta(async (pasta) => {
        const { relogio, opcoes } = montar(pasta, { lugares: tres, instagram: { perfis: { exemplo_padaria: perfil, exemplo_mercado: perfil, exemplo_salao: perfil, [CONTROLE]: {} } } })
        const { eventos } = await consumir(relogio, garimpar(opcoes))
        assert.equal(eventos.filter((e) => e.tipo === 'aviso' && e.codigo === codigo).length, 1, codigo)
      })
    }
  })

  it('o perfil restrito vale só para ele: os outros se leem, a busca sai completa, o relatório conta o restrito e ele não fica guardado', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: tres,
        instagram: { perfis: { exemplo_padaria: { pagina: 'restrita' }, exemplo_mercado: PERFIL, exemplo_salao: PERFIL, [CONTROLE]: {} } }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(fim.negocios.map((/** @type {any} */ n) => [n.perfil.estado, n.perfil.motivo]), [['nao-verificado', 'restrito'], ['lido', null], ['lido', null]])
      const e = fim.relatorio.etapas
      assert.deepEqual([e.perfisLidos, e.perfisRestritos, e.perfisNaoLidos, e.perfisBloqueados], [2, 1, 1, 0])
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['completo', null])
      assert.equal(eventos.filter((ev) => ev.tipo === 'aviso').length, 0)
      const guardados = linhas(await ler(pasta, 'perfis.jsonl'))
      assert.deepEqual(guardados.map((l) => l.perfil.estado), ['lido', 'lido'], 'o restrito volta a ser pedido na retomada')
    })
  })

  it('cinco restritos seguidos param o Instagram como bloqueio, com o aviso do bloqueio', async () => {
    await comPasta(async (pasta) => {
      const arrobas = ARROBAS.slice(0, 6)
      const { relogio, opcoes } = montar(pasta, {
        lugares: arrobas.map((a, i) => lugarCom(`l-${i + 1}`, `Texto inventado ${i + 1}`, doMapa(a))),
        instagram: { perfis: { ...Object.fromEntries(arrobas.map((a) => [a, { pagina: 'restrita' }])), [CONTROLE]: {} } }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(fim.negocios.map((/** @type {any} */ n) => n.perfil.motivo), ['restrito', 'restrito', 'restrito', 'restrito', 'bloqueio', 'bloqueio'])
      assert.equal(eventos.filter((ev) => ev.tipo === 'aviso' && ev.codigo === 'instagram-bloqueado').length, 1)
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['parcial', 'instagram-bloqueado'])
    })
  })

  it('o Instagram sem bloqueio não avisa nada', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { lugares: tres, instagram: { perfis: { exemplo_padaria: PERFIL, exemplo_mercado: PERFIL, exemplo_salao: PERFIL, [CONTROLE]: {} } } })
      const { eventos } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(eventos.filter((e) => e.tipo === 'aviso' && /^instagram-/.test(e.codigo)), [])
    })
  })

  it('a volta ao login conta como bloqueio, e a página casca como formato que mudou', async () => {
    for (const [pagina, estado, motivo] of /** @type {const} */ ([['login', 'bloqueio', 'instagram-bloqueado'], ['casca', 'formato-mudou', 'instagram-formato-mudou']])) {
      await comPasta(async (pasta) => {
        const { relogio, opcoes } = montar(pasta, { lugares: tres, instagram: { perfis: { exemplo_padaria: { pagina }, exemplo_mercado: { pagina }, exemplo_salao: { pagina }, [CONTROLE]: {} } } })
        const { fim } = await consumir(relogio, garimpar(opcoes))
        assert.ok(fim.negocios.every((/** @type {any} */ n) => n.perfil.estado === estado), pagina)
        assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['parcial', motivo], pagina)
      })
    }
  })

  it('o bloqueio na consulta de um post para o Instagram, e o perfil já lido fica', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: tres,
        instagram: { perfis: { exemplo_padaria: PERFIL, exemplo_mercado: PERFIL, exemplo_salao: PERFIL, [CONTROLE]: {} }, posts: { [CODIGOS[0]]: { status: 429 } } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const lidos = fim.negocios.filter((/** @type {any} */ n) => n.perfil.estado === 'lido')
      assert.equal(lidos.length, 1, 'o que já estava lido fica')
      assert.equal(lidos[0].perfil.seguidores, 1200)
      assert.equal(lidos[0].perfil.motivo, 'bloqueio')
      assert.equal(fim.negocios.filter((/** @type {any} */ n) => n.perfil.estado === 'bloqueio').length, 2)
      assert.equal(fim.relatorio.motivo, 'instagram-bloqueado')
    })
  })

  it('o bloqueio do mapa continua mandando no motivo do relatório', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: tres, instagram: { perfis: { exemplo_padaria: { status: 429 }, exemplo_mercado: PERFIL, exemplo_salao: PERFIL, [CONTROLE]: {} } }
      })
      let buscas = 0
      const antes = opcoes.fetch
      opcoes.fetch = (url, init) => {
        const u = new URL(String(url))
        if (u.pathname === '/search' && u.searchParams.get('q') !== CONSULTA_DA_CIDADE && ++buscas >= 2) return Promise.resolve(new Response('', { status: 429 }))
        return antes(url, init)
      }
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.ok(fim.relatorio.etapas.perfisBloqueados > 0, 'o Instagram também bloqueou')
      assert.equal(fim.relatorio.motivo, 'mapa-bloqueado')
      assert.equal(fim.relatorio.veredito, 'parcial')
    })
  })

  it('a consulta que volta como página é formato que mudou: o perfil fica lido, com os números dos posts null', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [tres[0]],
        instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} }, posts: { [CODIGOS[0]]: { resposta: 'html' } } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const p = negocioDe(fim, 'l-1').perfil
      assert.deepEqual([p.estado, p.motivo, p.recentes[0].curtidas, p.recentes[0].comentarios], ['lido', 'formato-mudou', null, null])
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['parcial', 'instagram-consulta-formato-mudou'])
    })
  })

  it('o limite da consulta de posts não para os perfis: todos saem lidos pela página, sem números, com o motivo, um aviso e o veredito parcial', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ig, opcoes } = montar(pasta, {
        lugares: tres,
        instagram: { perfis: { exemplo_padaria: PERFIL, exemplo_mercado: PERFIL, exemplo_salao: PERFIL, [CONTROLE]: {} }, posts: { [CODIGOS[0]]: { resposta: 'limite' } } }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(fim.negocios.map((/** @type {any} */ n) => [n.perfil.estado, n.perfil.motivo, n.perfil.seguidores]), Array(3).fill(['lido', 'limite', 1200]))
      assert.ok(fim.negocios.every((/** @type {any} */ n) => n.perfil.recentes.every((/** @type {any} */ r) => r.curtidas === null && r.comentarios === null)))
      assert.equal(paginasPedidas(ig).length, 3, 'as três páginas se leem')
      assert.equal(ig.consultasDe(CODIGOS[0]), 1, 'a consulta não sai de novo depois do limite')
      assert.equal(eventos.filter((e) => e.tipo === 'aviso' && e.codigo === 'instagram-consulta-limite').length, 1)
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo, fim.relatorio.etapas.perfisLidos], ['parcial', 'instagram-consulta-limite', 3])
    })
  })

  it('perfil sem leitura nenhuma não conta como lido no relatório', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { lugares: tres, instagram: { perfis: { exemplo_padaria: { status: 429 }, [CONTROLE]: {} } } })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      assert.deepEqual(
        [fim.relatorio.etapas.perfisLidos, fim.relatorio.etapas.perfisBloqueados, fim.relatorio.etapas.perfisNaoLidos],
        [0, 3, 3]
      )
    })
  })
})

describe('o perfil que não existe', () => {
  it('só se diz "não existe" com o controle respondendo certo; sem ele, não verificado', async () => {
    await comPasta(async (pasta) => {
      const com = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_fantasma'))] })
      const r = await consumir(com.relogio, garimpar(com.opcoes))
      assert.deepEqual([negocioDe(r.fim, 'l-1').perfil.estado, negocioDe(r.fim, 'l-1').perfil.motivo], ['nao-existe', null])
      assert.equal(r.fim.relatorio.veredito, 'completo')
      assert.equal(r.fim.relatorio.etapas.perfisNaoExistem, 1)
    })
    await comPasta(async (pasta) => {
      const sem = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_fantasma'))], instagram: { perfis: {} } })
      const r = await consumir(sem.relogio, garimpar(sem.opcoes))
      assert.deepEqual([negocioDe(r.fim, 'l-1').perfil.estado, negocioDe(r.fim, 'l-1').perfil.motivo], ['nao-verificado', 'sem-controle'])
    })
    await comPasta(async (pasta) => {
      const nenhum = montar(pasta, { lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_fantasma'))], opcoes: { controleInstagram: null } })
      const r = await consumir(nenhum.relogio, garimpar(nenhum.opcoes))
      assert.equal(negocioDe(r.fim, 'l-1').perfil.estado, 'nao-verificado')
    })
  })
})

describe('o ritmo do Instagram', () => {
  it('um pedido por vez, a cada 8 s com variação de 30%, a página e a consulta dividindo o ritmo', async () => {
    await comPasta(async (pasta) => {
      const { relogio, instantesDoInstagram, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')), lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_mercado'))],
        instagram: { perfis: { exemplo_padaria: PERFIL, exemplo_mercado: PERFIL, [CONTROLE]: {} } }
      })
      await consumir(relogio, garimpar(opcoes))
      assert.ok(instantesDoInstagram.length >= 9, `pedidos: ${instantesDoInstagram.length}`)
      for (let i = 1; i < instantesDoInstagram.length; i += 1) {
        assert.ok(instantesDoInstagram[i] - instantesDoInstagram[i - 1] >= 8000 * 0.7, `o pedido ${i + 1} veio cedo demais`)
      }
    })
  })
})

describe('o diário e a retomada do Instagram', () => {
  it('o perfil lido mora em perfis.jsonl, por @; o diário guarda só consulta e falha, sem @', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')), lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_fantasma'))],
        instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }
      })
      await consumir(relogio, garimpar(opcoes))
      const perfis = linhas(await ler(pasta, 'perfis.jsonl'))
      assert.deepEqual(perfis.map((l) => l.perfil.estado).sort(), ['lido', 'nao-existe'])
      const diario = await ler(pasta, 'diario.jsonl')
      assert.ok(linhas(diario).every((l) => l.tipo === 'consulta' || l.tipo === 'falha'), 'o perfil não é marca do diário')
      assert.ok(!diario.includes('exemplo_'), 'o diário não guarda @')
    })
  })

  it('retomada: o perfil lido volta do disco sem pedir de novo, com o mesmo resultado', async () => {
    await comPasta(async (pasta) => {
      const lugares = [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))]
      const instagram = { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }
      const um = montar(pasta, { lugares, instagram })
      const r1 = await consumir(um.relogio, garimpar(um.opcoes))
      await rm(join(pasta, '.cache'), { recursive: true, force: true })
      const dois = montar(pasta, { lugares, instagram })
      const r2 = await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.equal(dois.ig.chamadas.length, 0)
      assert.deepEqual(negocioDe(r2.fim, 'l-1').perfil, negocioDe(r1.fim, 'l-1').perfil)
      assert.equal(linhas(await ler(pasta, 'perfis.jsonl')).length, 1, 'a retomada não regrava o que já tinha')
    })
  })

  it('o perfil que não se leu (bloqueio) não é guardado: a próxima execução pede de novo', async () => {
    await comPasta(async (pasta) => {
      const lugares = [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))]
      const um = montar(pasta, { lugares, instagram: { perfis: { exemplo_padaria: { status: 429 }, [CONTROLE]: {} } } })
      await consumir(um.relogio, garimpar(um.opcoes))
      await rm(join(pasta, '.cache'), { recursive: true, force: true })
      const dois = montar(pasta, { lugares, instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } } })
      const { fim } = await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.equal(negocioDe(fim, 'l-1').perfil.estado, 'lido')
    })
  })

  it('doZero esquece os perfis lidos e pede de novo', async () => {
    await comPasta(async (pasta) => {
      const lugares = [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))]
      const instagram = { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }
      const um = montar(pasta, { lugares, instagram })
      await consumir(um.relogio, garimpar(um.opcoes))
      const dois = montar(pasta, { lugares, instagram, opcoes: { doZero: true } })
      await consumir(dois.relogio, garimpar(dois.opcoes))
      assert.equal(paginasPedidas(dois.ig).length, 1)
      assert.equal(linhas(await ler(pasta, 'perfis.jsonl')).length, 1)
    })
  })
})

describe('desligar a leitura', () => {
  it('com instagram falso nenhum pedido sai, o negócio sai sem perfil e o relatório não fala de perfil', async () => {
    await comPasta(async (pasta) => {
      const { relogio, ig, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria'))],
        instagram: { perfis: { exemplo_padaria: PERFIL } }, opcoes: { instagram: false }
      })
      const { eventos, fim } = await consumir(relogio, garimpar(opcoes))
      assert.equal(ig.chamadas.length, 0)
      assert.equal(eventos.filter((e) => e.tipo === 'perfil').length, 0)
      assert.equal(negocioDe(fim, 'l-1').perfil, undefined)
      assert.equal(fim.relatorio.etapas.instagram, undefined)
      assert.equal(fim.relatorio.etapas.perfisLidos, undefined)
    })
  })

  it('as opções do Instagram são conferidas antes de qualquer pedido', async () => {
    const tortas = [{ instagram: 'sim' }, { posts: 13 }, { posts: -1 }, { arrobas: 'x' }, { arrobas: { 'l-1': 'dois nomes' } }, { controleInstagram: 'dois nomes' }]
    for (const torta of tortas) {
      await comPasta(async (pasta) => {
        const { relogio, ig, opcoes } = montar(pasta, { lugares: [], opcoes: torta })
        await assert.rejects(consumir(relogio, garimpar(opcoes)), { codigo: 'ENTRADA_INVALIDA' }, JSON.stringify(torta))
        assert.equal(ig.chamadas.length, 0)
      })
    }
  })
})

describe('as contagens do relatório', () => {
  it('conta os perfis por estado e os sem @ apontado', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [
          lugarCom('l-1', 'Texto inventado 1', doMapa('exemplo_padaria')),
          lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_fantasma')),
          lugarCom('l-3', 'Texto inventado 3', PADARIA),
          lugarCom('l-4', 'Texto inventado 4', null)
        ],
        paginas: { [PADARIA]: { texto: SO_CORPO('nada') } },
        instagram: { perfis: { exemplo_padaria: PERFIL, [CONTROLE]: {} } }
      })
      const { fim } = await consumir(relogio, garimpar(opcoes))
      const e = fim.relatorio.etapas
      assert.deepEqual([e.instagram, e.perfisLidos, e.perfisNaoExistem, e.perfisNaoLidos, e.perfisSemArroba], [3, 1, 1, 0, 2])
    })
  })

  it('o motivo de parada da consulta vem da fonte: um motivo que o motor não conhece chega ao relatório, com um aviso só', async () => {
    await comPasta(async (pasta) => {
      /** @type {string | null} */
      let parada = null
      const lido = /** @type {any} */ ({
        arroba: 'exemplo_padaria', estado: 'lido', motivo: 'motivo-novo', nome: 'Padaria Exemplo 1', privado: false, verificado: false,
        seguidores: 1200, seguindo: 80, posts: 310, bio: null, linksDaBio: [], ultimoPost: null, recentes: [], lidoEm: '2026-11-25T00:00:00.000Z'
      })
      const fonte = {
        lerPerfil: async (/** @type {string} */ arroba) => {
          parada = 'motivo-novo'
          return { ...lido, arroba }
        },
        consultaParou: () => parada
      }
      /** @type {string[]} */
      const avisos = []
      const etapa = await criarEtapaDoInstagram({ fonte, pasta, aviso: async (codigo) => { avisos.push(codigo) } })
      assert.equal(etapa.motivo?.(), null)
      for (const arroba of ['exemplo_padaria', 'exemplo_mercado']) {
        await etapa.processar(/** @type {any} */ ({ id: arroba, nome: 'Texto inventado 1', arrobaApontada: { arroba, origem: 'mapa' } }))
      }
      assert.equal(etapa.motivo?.(), 'instagram-consulta-motivo-novo')
      assert.deepEqual(avisos, ['instagram-consulta-motivo-novo'])
    })
  })

  it('juntarPerfil soma o perfil ao negócio sem mudar o de quem chamou, e null é sem @', () => {
    const antes = /** @type {any} */ ({ id: 'l-1', nome: 'Texto inventado 1' })
    const perfil = /** @type {any} */ ({ arroba: 'exemplo_padaria' })
    const depois = juntarPerfil(antes, perfil)
    assert.equal(depois.perfil, perfil)
    assert.equal(antes.perfil, undefined)
    assert.equal(juntarPerfil(antes, null).perfil, null)
  })
})

describe('o que o log e o diário nunca guardam', () => {
  it('nenhum @, nome, bio nem link da bio chega ao log, ao diário nem ao relatório', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, {
        lugares: [lugarCom('l-1', 'Padaria Exemplo 1', doMapa('exemplo_padaria')), lugarCom('l-2', 'Texto inventado 2', doMapa('exemplo_fantasma'))],
        instagram: { perfis: { exemplo_padaria: { usuario: { ...PERFIL.usuario, biography: 'Pães inventados', bio_links: [{ url: 'https://exemplo-1.invalid/x', title: '' }] } }, [CONTROLE]: {} } }
      })
      await consumir(relogio, garimpar(opcoes))
      for (const arquivo of ['log.jsonl', 'diario.jsonl', 'relatorio.json']) {
        const texto = await ler(pasta, arquivo)
        for (const arroba of [...ARROBAS, CONTROLE]) assert.ok(!texto.includes(arroba), `${arquivo} guarda @`)
        for (const trecho of ['Padaria Exemplo', 'Pães inventados', 'exemplo-1.invalid']) assert.ok(!texto.includes(trecho), `${arquivo} guarda ${trecho}`)
      }
    })
  })
})
