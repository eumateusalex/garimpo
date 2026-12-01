// O leitor do mapa: a resposta da busca vira negócios com a fonte e o instante de cada
// campo, e a fonte pagina, acha o centro da cidade e para no bloqueio. A forma vem das
// fixturas (resposta real anonimizada); o que a captura não traz (várias páginas cheias,
// aviso de fechado, lugar fora da caixa) o teste monta a partir dela. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { lerResposta, criarFonteDoMapa } from '../../src/infra/fontes/maps.mjs'
import { MODELO_DE_RESERVA, alcanceDoZoom } from '../../src/infra/fontes/maps-visao.mjs'
import { criarCliente } from '../../src/infra/http/cliente.mjs'
import { NAVEGADOR } from '../../src/infra/http/navegador.mjs'
import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { criarLog } from '../../src/compartilhado/privacidade/log.mjs'
import {
  CIDADE, UF, PREFIXO, lerFixtura, jsonDaFixtura, lugaresDaFixtura, paginaDeLista, variar, criarFetchDoMapa, responderComoOMapa
} from '../auxiliares/mapa-falso.mjs'
import { criarRelogioFalso, sorteioFixo, erroGarimpo, INICIO } from '../auxiliares/falsos.mjs'

const EM = new Date(INICIO).toISOString()
const BASE = 'https://www.google.com'
const COMO_FOI_LIDO = { fonte: 'mapa', em: EM }

/** @param {any} item @param {...number} caminho */
const em = (item, ...caminho) => caminho.reduce((v, k) => (Array.isArray(v) ? v[k] : undefined), item)

describe('lerResposta: os campos de cada lugar', () => {
  const j = jsonDaFixtura('lista-cheia-1.txt')
  const brutos = j[64].map((/** @type {any[]} */ i) => i[1])
  const { lugares, eco, formato, pulados } = lerResposta(lerFixtura('lista-cheia-1.txt'), INICIO)

  it('lê os vinte lugares da página, com o eco da consulta e o formato de lista', () => {
    assert.equal(lugares.length, 20)
    assert.equal(pulados, 0)
    assert.equal(formato, 'lista')
    assert.equal(eco, 'restaurante em Curitiba, PR')
  })

  it('cada campo sai do caminho medido: id, nome, categorias, endereço, cidade, coordenadas, nota e avaliações', () => {
    lugares.forEach((l, i) => {
      const b = brutos[i]
      assert.equal(l.id, em(b, 78))
      assert.equal(l.nome, em(b, 11))
      assert.deepEqual(l.categorias, em(b, 13))
      assert.equal(l.endereco, em(b, 18))
      assert.equal(l.cidadeDoEndereco, em(b, 183, 1, 3))
      assert.deepEqual(l.coordenadas, { lat: em(b, 9, 2), lng: em(b, 9, 3) })
      assert.equal(l.nota, em(b, 4, 7) ?? null)
      assert.equal(l.avaliacoes, em(b, 4, 8) ?? null)
      assert.equal(l.esquema, 1)
    })
  })

  it('cada lugar nasce sem ramo, consulta nem distância: quem sabe disso é o motor', () => {
    for (const l of lugares) {
      assert.deepEqual(l.ramos, [])
      assert.deepEqual(l.consultas, [])
      assert.equal(l.distanciaKm, null)
    }
  })

  it('o telefone sai em E.164 com o cru ao lado', () => {
    const primeiro = lugares[0]
    assert.equal(primeiro.telefone?.cru, em(brutos[0], 178, 0, 0))
    assert.equal(primeiro.telefone?.normalizado, true)
    assert.match(primeiro.telefone?.e164 ?? '', /^\+55\d{10,11}$/)
  })

  it('o site sai normalizado com o tipo: próprio, Instagram, ou vazio quando o mapa não mostra', () => {
    const tipos = lugares.map((l) => l.site?.tipo ?? null)
    assert.equal(tipos.filter((t) => t === 'instagram').length, 5)
    assert.ok(tipos.includes('proprio'))
    assert.equal(lugares[4].site, null, 'o lugar sem site sai igual aos outros, com o site vazio')
    assert.equal(lugares[10].site?.url, 'https://www.instagram.com/exemplo_hortifruti/')
    assert.equal(lugares[10].site?.tipo, 'instagram')
    assert.equal(lugares[0].site?.url, 'http://www.exemplo-1.invalid/')
  })

  it('o @ do site do Instagram vira @ apontado, com a origem mapa; outro site não aponta @', () => {
    assert.deepEqual(lugares[10].arrobaApontada, { arroba: 'exemplo_hortifruti', origem: 'mapa' })
    assert.deepEqual(lugares[12].arrobaApontada, { arroba: 'exemplo_costura', origem: 'mapa' }, 'sem a barra final também')
    assert.equal(lugares[0].arrobaApontada, null)
    assert.equal(lugares[4].arrobaApontada, null)
    assert.equal(lugares.filter((l) => l.arrobaApontada !== null).length, 5)
  })

  it('o horário sai em texto, um dia depois do outro, na ordem em que o mapa deu', () => {
    const horario = lugares[0].horario ?? ''
    assert.ok(horario.startsWith('sábado: 13:15–16:45, 19:00–01:15; domingo: '), horario.slice(0, 80))
    assert.equal(horario.split('; ').length, 7)
  })

  it('cada campo que veio tem a fonte mapa e o instante da leitura; o que não veio não tem fonte', () => {
    const l = lugares[0]
    for (const campo of ['nome', 'categorias', 'endereco', 'cidadeDoEndereco', 'coordenadas', 'telefone', 'site', 'nota', 'avaliacoes', 'horario']) {
      assert.deepEqual(l.fontes[campo], COMO_FOI_LIDO, campo)
    }
    assert.equal(lugares[4].fontes.site, undefined)
    assert.equal(l.fontes.aviso, undefined)
  })

  it('o instante entra como número ou como texto ISO, e sai sempre como texto ISO', () => {
    const doTexto = lerResposta(lerFixtura('lista-pequena.txt'), EM)
    assert.equal(doTexto.lugares[0].fontes.nome.em, EM)
    assert.equal(lerResposta(lerFixtura('lista-pequena.txt'), INICIO).lugares[0].fontes.nome.em, EM)
  })

  it('o link do mapa leva o id do lugar', () => {
    assert.ok(lugares[0].linkDoMapa?.startsWith('https://www.google.com/maps/'))
    assert.ok(lugares[0].linkDoMapa?.includes(encodeURIComponent(lugares[0].id)))
  })
})

describe('lerResposta: o aviso de fechado', () => {
  const [base] = lugaresDaFixtura('lista-pequena.txt')
  /** @param {string | null} aviso */
  const avisoDe = (aviso) => lerResposta(paginaDeLista([variar(base, { aviso })]), INICIO).lugares[0]

  it('na captura real o aviso do mapa é uma descrição, e descrição não é aviso de fechado', () => {
    const real = lerResposta(lerFixtura('lista-cheia-1.txt'), INICIO).lugares
    assert.ok(em(jsonDaFixtura('lista-cheia-1.txt')[64][0][1], 88, 0), 'a fixtura traz uma descrição no caminho do aviso')
    assert.ok(real.every((l) => l.aviso === null))
  })

  it('sai só quando o texto diz fechado, sem ligar para caixa nem acento, e com o texto como veio', () => {
    for (const texto of ['FECHADO', 'Fechado temporariamente', 'Permanentemente fechado', 'fechado', 'FECHÁDO para reforma']) {
      assert.equal(avisoDe(texto).aviso, texto)
      assert.deepEqual(avisoDe(texto).fontes.aviso, COMO_FOI_LIDO)
    }
  })

  it('texto que não diz fechado, ou ausência de texto, não vira aviso', () => {
    for (const texto of ['Aberto agora', 'Restaurante italiano acolhedor', '', null]) {
      const l = avisoDe(texto)
      assert.equal(l.aviso, null, String(texto))
      assert.equal(l.fontes.aviso, undefined)
    }
  })
})

describe('lerResposta: telefone e site tortos', () => {
  const [base] = lugaresDaFixtura('lista-pequena.txt')
  /** @param {Parameters<typeof variar>[1]} troca */
  const ler = (troca) => lerResposta(paginaDeLista([variar(base, troca)]), INICIO).lugares[0]

  it('0800 e número sem DDD saem crus, marcados como não normalizados', () => {
    for (const cru of ['0800 123 4567', '3000-0001']) {
      const t = ler({ telefone: cru }).telefone
      assert.deepEqual(t, { e164: null, cru, normalizado: false }, cru)
    }
  })

  it('telefone vazio ou ausente sai nulo', () => {
    assert.equal(ler({ telefone: '' }).telefone, null)
    assert.equal(ler({ telefone: null }).telefone, null)
    assert.equal(ler({ telefone: '' }).fontes.telefone, undefined)
  })

  it('site sem esquema ganha https; esquema que não é web e texto solto saem vazios', () => {
    assert.equal(ler({ site: 'exemplo-3.invalid/menu' }).site?.url, 'https://exemplo-3.invalid/menu')
    assert.equal(ler({ site: 'exemplo-3.invalid' }).site?.tipo, 'proprio')
    assert.equal(ler({ site: 'ftp://exemplo-3.invalid' }).site, null)
    assert.equal(ler({ site: '' }).site, null)
    assert.equal(ler({ site: null }).site, null)
  })

  it('Facebook e WhatsApp saem com o tipo e sem @', () => {
    const fb = ler({ site: 'https://www.facebook.com/exemplo_padaria' })
    assert.equal(fb.site?.tipo, 'facebook')
    assert.equal(fb.arrobaApontada, null)
    assert.equal(ler({ site: 'https://wa.me/5511900000001' }).site?.tipo, 'whatsapp')
  })

  it('link do Instagram que não é perfil não vira @', () => {
    assert.equal(ler({ site: 'https://www.instagram.com/p/CexemploXYZ/' }).arrobaApontada, null)
    assert.equal(ler({ site: 'https://www.instagram.com/p/CexemploXYZ/' }).site?.tipo, 'instagram')
  })
})

describe('lerResposta: o resultado único e a página vazia', () => {
  it('a busca pelo nome da cidade vem como resultado único, com o centro nas coordenadas', () => {
    const r = lerResposta(lerFixtura('unico-cidade.txt'), INICIO)
    assert.equal(r.formato, 'unico')
    assert.equal(r.eco, `${CIDADE}, ${UF}`)
    assert.equal(r.lugares.length, 1)
    assert.equal(r.lugares[0].nome, CIDADE)
    assert.deepEqual(r.lugares[0].coordenadas, { lat: -24.473260999999997, lng: -49.0244413 })
    assert.deepEqual(r.lugares[0].categorias, [])
    assert.equal(r.lugares[0].telefone, null)
    assert.equal(r.lugares[0].nota, null)
  })

  it('o deslocamento além do fim devolve a página vazia: o eco está lá, e não há lugar', () => {
    const r = lerResposta(lerFixtura('alem-do-fim.txt'), INICIO)
    assert.equal(r.formato, 'vazio')
    assert.deepEqual(r.lugares, [])
    assert.equal(r.pulados, 0)
    assert.equal(r.eco, `padaria em ${CIDADE}, ${UF}`)
  })

  it('lista que veio como vetor vazio também é página vazia', () => {
    const j = jsonDaFixtura('lista-pequena.txt')
    j[64] = []
    assert.equal(lerResposta(PREFIXO + JSON.stringify(j), INICIO).formato, 'vazio')
  })
})

describe('lerResposta: sem o marcador positivo o formato mudou', () => {
  /** @param {string} texto */
  const mudou = (texto) => assert.throws(() => lerResposta(texto, INICIO), erroGarimpo('FORMATO_MUDOU'))

  it('sem o prefixo de proteção', () => {
    mudou('<html><body>outra coisa</body></html>')
    mudou(JSON.stringify(jsonDaFixtura('lista-pequena.txt')))
    mudou('')
  })

  it('com o prefixo e sem JSON', () => {
    mudou(PREFIXO + 'isto não é json')
    mudou(PREFIXO)
  })

  it('JSON sem o eco da consulta em [0][0], ou com o eco que não é texto', () => {
    const sem = jsonDaFixtura('lista-pequena.txt')
    sem[0][0] = null
    mudou(PREFIXO + JSON.stringify(sem))
    sem[0][0] = ''
    mudou(PREFIXO + JSON.stringify(sem))
    sem[0][0] = 42
    mudou(PREFIXO + JSON.stringify(sem))
    mudou(PREFIXO + JSON.stringify({ lista: [] }))
    mudou(PREFIXO + JSON.stringify([]))
    mudou(PREFIXO + JSON.stringify([null]))
  })

  it('lugares na lista e nenhum deles legível: a forma interna mudou, não é página vazia', () => {
    const j = jsonDaFixtura('lista-pequena.txt')
    j[64] = j[64].map((/** @type {any[]} */ item) => [null, item[1].slice(0, 20)])
    mudou(PREFIXO + JSON.stringify(j))
    j[64] = [[null, null], [null, 'texto']]
    mudou(PREFIXO + JSON.stringify(j))
  })
})

describe('lerResposta: lugar que não dá para identificar', () => {
  it('sem id do lugar ou sem nome se pula e se conta; os outros saem', () => {
    const [a, b, c] = lugaresDaFixtura('lista-pequena.txt')
    const semId = variar(b)
    semId[78] = null
    const semNome = variar(c)
    semNome[11] = ''
    const r = lerResposta(paginaDeLista([a, semId, semNome]), INICIO)
    assert.equal(r.lugares.length, 1)
    assert.equal(r.lugares[0].id, a[78])
    assert.equal(r.pulados, 2)
  })

  it('item que nem é vetor se pula e se conta', () => {
    const [a] = lugaresDaFixtura('lista-pequena.txt')
    const j = jsonDaFixtura('lista-pequena.txt')
    j[64] = [[null, a], null, [null, null], [null, 'x']]
    const r = lerResposta(PREFIXO + JSON.stringify(j), INICIO)
    assert.equal(r.lugares.length, 1)
    assert.equal(r.pulados, 3)
  })

  it('o resultado único sem id também se pula e se conta', () => {
    const j = jsonDaFixtura('unico-cidade.txt')
    j[0][1][0][14][78] = null
    assert.throws(() => lerResposta(PREFIXO + JSON.stringify(j), INICIO), erroGarimpo('FORMATO_MUDOU'))
  })
})

// --------------------------------------------------------------------- a fonte

/**
 * @param {object} [opcoes]
 * @param {Parameters<typeof criarFetchDoMapa>[0]} [opcoes.responder]
 * @param {import('../../src/infra/http/cliente.mjs').Cache} [opcoes.cache]
 * @param {Array<{ codigo: string, mensagem: string }>} [opcoes.avisos]
 * @param {string[]} [opcoes.linhas]
 */
function montar ({ responder, cache, avisos, linhas } = {}) {
  const relogio = criarRelogioFalso()
  const mapa = criarFetchDoMapa(responder)
  const ritmos = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
  const log = criarLog({ escrever: (linha) => linhas?.push(linha), execId: 'exec-teste', agora: relogio.agora })
  const cliente = criarCliente({ fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5), ritmos, cache, log })
  const fonte = criarFonteDoMapa({
    cliente, enderecos: { mapa: BASE }, log, aoAvisar: avisos ? (a) => avisos.push(a) : undefined
  })
  return { relogio, mapa, fonte }
}

/** @param {AsyncIterable<any>} iterador */
async function todos (iterador) {
  /** @type {any[]} */
  const eventos = []
  for await (const e of iterador) eventos.push(e)
  return eventos
}


describe('o modelo do pedido', () => {
  it('um GET da página de busca, uma vez por execução, com os cabeçalhos de navegador de mesa', async () => {
    const { fonte, mapa } = montar()
    const a = await fonte.obterModelo()
    const b = await fonte.obterModelo()
    assert.equal(a, b)
    assert.ok(a.startsWith('!4m8!1m3!1d') && a.includes('!7i20'))
    assert.equal(mapa.pedidos.length, 1)
    const [pedido] = mapa.pedidos
    assert.ok(pedido.caminho.startsWith('/maps/search/'))
    assert.ok(pedido.url.includes('hl=pt-BR'))
    assert.equal(pedido.cabecalhos.accept, 'text/html')
    assert.equal(pedido.cabecalhos['accept-language'], 'pt-BR,pt;q=0.9')
    assert.equal(pedido.cabecalhos['user-agent'], NAVEGADOR)
    assert.match(pedido.cabecalhos['user-agent'], /Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\)/)
  })

  it('dois pedidos juntos ao modelo fazem uma ida só à página', async () => {
    const { fonte, mapa } = montar()
    const [a, b] = await Promise.all([fonte.obterModelo(), fonte.obterModelo()])
    assert.equal(a, b)
    assert.equal(mapa.pedidos.length, 1)
  })

  it('a página entra no cache do tipo mapa', async () => {
    /** @type {string[]} */
    const tipos = []
    /** @type {import('../../src/infra/http/cliente.mjs').Cache} */
    const cache = { obter: async (tipo) => { tipos.push(tipo); return null }, gravar: async (tipo) => { tipos.push(`grava:${tipo}`) } }
    const { fonte } = montar({ cache })
    await fonte.obterModelo()
    assert.deepEqual(tipos, ['mapa', 'grava:mapa'])
  })

  it('sem o link na página, usa o modelo de reserva e avisa', async () => {
    /** @type {Array<{ codigo: string, mensagem: string }>} */
    const avisos = []
    /** @type {string[]} */
    const linhas = []
    const { fonte } = montar({ avisos, linhas, responder: () => ({ status: 200, texto: '<html><head><title>sem link</title></head></html>' }) })
    assert.equal(await fonte.obterModelo(), MODELO_DE_RESERVA)
    assert.equal(avisos.length, 1)
    assert.equal(avisos[0].codigo, 'modelo-de-reserva')
    assert.ok(linhas.some((l) => JSON.parse(l).evento === 'mapa.modelo_reserva'))
  })

  it('a página fora do ar não derruba: usa a reserva e avisa; o bloqueio, esse sim, passa', async () => {
    /** @type {Array<{ codigo: string, mensagem: string }>} */
    const avisos = []
    const queda = montar({ avisos, responder: () => ({ status: 404, texto: 'não achei' }) })
    assert.equal(await queda.fonte.obterModelo(), MODELO_DE_RESERVA)
    assert.equal(avisos.length, 1)

    const bloqueada = montar({ responder: () => ({ status: 429, texto: '' }) })
    await assert.rejects(bloqueada.fonte.obterModelo(), erroGarimpo('BLOQUEIO'))
  })

  it('a página de verificação no lugar da página de busca é bloqueio', async () => {
    const { fonte } = montar({ responder: () => ({ status: 200, texto: '<html>Nosso sistema detectou tráfego incomum da sua rede</html>' }) })
    await assert.rejects(fonte.obterModelo(), erroGarimpo('BLOQUEIO'))
  })
})

describe('o centro da cidade', () => {
  it('a busca já cancelada não sai: nem a página de busca nem o nome da cidade', async () => {
    const { fonte, mapa } = montar()
    const parar = new AbortController()
    parar.abort(new Error('cancelado'))
    await assert.rejects(fonte.centroDaCidade(CIDADE, UF, parar.signal), /cancelado/)
    assert.equal(mapa.pedidos.length, 0)
  })

  it('o modelo que caiu por cancelamento é buscado de novo na próxima vez', async () => {
    const { fonte, mapa } = montar()
    const parar = new AbortController()
    parar.abort(new Error('cancelado'))
    await assert.rejects(fonte.obterModelo(parar.signal), /cancelado/)
    assert.ok(await fonte.obterModelo())
    assert.equal(mapa.pedidos.length, 1)
  })

  it('a busca pelo nome devolve o centro, com a visão no Brasil inteiro', async () => {
    const { fonte, mapa } = montar()
    const centro = await fonte.centroDaCidade(CIDADE, UF)
    assert.deepEqual(centro, { lat: -24.473260999999997, lng: -49.0244413 })
    const [, pedido] = mapa.pedidos
    assert.equal(pedido.q, `${CIDADE}, ${UF}`)
    const visao = /!4m8!1m3!1d([^!]+)!2d([^!]+)!3d([^!]+)!3m2!1i1024!2i768!4f([^!]+)/.exec(pedido.pb ?? '')
    assert.deepEqual(visao?.slice(1), ['4000000', '-51.9', '-14.2', '4.9'])
  })

  it('confere o nome pela semelhança: sem acento ainda é a mesma cidade', async () => {
    const { fonte } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 200, texto: lerFixtura('unico-cidade.txt') } : responderComoOMapa(url)) })
    assert.deepEqual(await fonte.centroDaCidade('Barra do Chapeu', 'SP'), { lat: -24.473260999999997, lng: -49.0244413 })
  })

  it('o nome que o mapa devolveu não parece a cidade pedida: a cidade não foi achada', async () => {
    const { fonte } = montar()
    await assert.rejects(
      fonte.centroDaCidade('Curitiba', 'PR'),
      (/** @type {any} */ e) => e.codigo === 'ENTRADA_INVALIDA' && /cidade não foi achada/.test(e.message)
    )
  })

  it('em resposta de lista, usa o primeiro lugar que parece a cidade, e senão recusa', async () => {
    const [a, b] = lugaresDaFixtura('lista-pequena.txt')
    const lista = paginaDeLista([variar(a, { nome: 'Outro lugar', lat: -1, lng: -1 }), variar(b, { nome: 'Barra do Chapéu', lat: -24.5, lng: -49.1 })], `${CIDADE}, ${UF}`)
    const { fonte } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 200, texto: lista } : responderComoOMapa(url)) })
    assert.deepEqual(await fonte.centroDaCidade(CIDADE, UF), { lat: -24.5, lng: -49.1 })

    const semNenhum = montar({ responder: (url) => (url.pathname === '/search' ? { status: 200, texto: paginaDeLista([variar(a, { nome: 'Padaria' })], `${CIDADE}, ${UF}`) } : responderComoOMapa(url)) })
    await assert.rejects(semNenhum.fonte.centroDaCidade(CIDADE, UF), erroGarimpo('ENTRADA_INVALIDA'))
  })

  it('a busca que volta vazia também é cidade não achada', async () => {
    const { fonte } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 200, texto: lerFixtura('alem-do-fim.txt') } : responderComoOMapa(url)) })
    await assert.rejects(fonte.centroDaCidade(CIDADE, UF), erroGarimpo('ENTRADA_INVALIDA'))
  })

  it('o mapa que não responde à busca da cidade devolve null, sem lançar: o erro que sobe é só o que ninguém previu', async () => {
    const { fonte, relogio } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 503, texto: '' } : responderComoOMapa(url)) })
    assert.equal(await relogio.rodar(fonte.centroDaCidade(CIDADE, UF)), null)
  })
})

describe('buscarConsulta', () => {
  const consulta = `padaria em ${CIDADE}, ${UF}`
  const visao = { lat: -24.4733, lng: -49.0244, zoom: 14 }
  const [l1, l2, l3] = lugaresDaFixtura('lista-pequena.txt')

  /**
   * Uma página por deslocamento, na ordem; a última se repete.
   * @param {string[]} paginas
   * @returns {Parameters<typeof criarFetchDoMapa>[0]}
   */
  const emPaginas = (paginas) => (url, pedido) => {
    if (url.pathname.startsWith('/maps/search/')) return responderComoOMapa(url)
    return { status: 200, texto: paginas[Math.min(pedido.deslocamento / 20, paginas.length - 1)] }
  }

  it('a cidade pequena: uma página com três lugares e a seguinte vazia, e o fim diz por que parou', async () => {
    const { fonte, mapa } = montar()
    const eventos = await todos(fonte.buscarConsulta({ consulta, visao }))
    const lugares = eventos.filter((e) => e.tipo === 'lugar')
    assert.equal(lugares.length, 3)
    assert.deepEqual(eventos.at(-1), { tipo: 'fim', paginas: 2, motivo: 'vazia', lugares: 3 })
    const buscas = mapa.pedidos.filter((p) => p.caminho === '/search')
    assert.deepEqual(buscas.map((p) => p.deslocamento), [0, 20])
    assert.ok(buscas.every((p) => p.q === consulta))
    assert.ok(buscas.every((p) => p.cabecalhos.accept === '*/*'))
  })

  it('o pedido leva a visão pedida; com só o zoom, o alcance sai da relação', async () => {
    const { fonte, mapa } = montar()
    await todos(fonte.buscarConsulta({ consulta, visao: { lat: -24.4733, lng: -49.0244, zoom: 14 } }))
    const pb = mapa.pedidos.find((p) => p.caminho === '/search')?.pb ?? ''
    assert.ok(pb.includes(`!1d${alcanceDoZoom(14)}!2d-49.0244!3d-24.4733`), pb.slice(0, 80))
    await todos(fonte.buscarConsulta({ consulta: 'padaria', visao: { lat: -23.5, lng: -46.6, alcanceM: 9000 } }))
    const outro = mapa.pedidos.filter((p) => p.caminho === '/search').at(-1)?.pb ?? ''
    assert.ok(outro.includes('!1d9000!2d-46.6!3d-23.5'))
  })

  it('pagina de 20 em 20 até a página vir vazia, sem repetir lugar, e conta as páginas', async () => {
    const p1 = lerFixtura('lista-cheia-1.txt')
    const p2 = lerFixtura('lista-cheia-2.txt')
    const { fonte, mapa } = montar({ responder: emPaginas([p1, p2, lerFixtura('alem-do-fim.txt')]) })
    const eventos = await todos(fonte.buscarConsulta({ consulta: 'restaurante em Curitiba, PR', visao }))
    const lugares = eventos.filter((e) => e.tipo === 'lugar')
    assert.equal(lugares.length, 40)
    assert.equal(new Set(lugares.map((e) => e.lugar.id)).size, 40)
    assert.deepEqual(eventos.at(-1), { tipo: 'fim', paginas: 3, motivo: 'vazia', lugares: 40 })
    assert.deepEqual(mapa.pedidos.filter((p) => p.caminho === '/search').map((p) => p.deslocamento), [0, 20, 40])
  })

  it('para quando a página não traz lugar novo, e o lugar repetido não sai duas vezes', async () => {
    const p1 = lerFixtura('lista-cheia-1.txt')
    const { fonte, mapa } = montar({ responder: emPaginas([p1]) })
    const eventos = await todos(fonte.buscarConsulta({ consulta: 'restaurante em Curitiba, PR', visao }))
    assert.equal(eventos.filter((e) => e.tipo === 'lugar').length, 20)
    assert.deepEqual(eventos.at(-1), { tipo: 'fim', paginas: 2, motivo: 'sem-novos', lugares: 20 })
    assert.equal(mapa.pedidos.filter((p) => p.caminho === '/search').length, 2)
  })

  it('o teto é de doze páginas, mesmo que o mapa siga trazendo lugar novo', async () => {
    let n = 0
    const { fonte, mapa } = montar({
      responder: (url, pedido) => {
        if (url.pathname.startsWith('/maps/search/')) return responderComoOMapa(url)
        n += 1
        return { status: 200, texto: paginaDeLista([variar(l1, { id: `lugar-${pedido.deslocamento}-a` }), variar(l2, { id: `lugar-${pedido.deslocamento}-b` })]) }
      }
    })
    const eventos = await todos(fonte.buscarConsulta({ consulta, visao }))
    assert.equal(n, 12)
    assert.equal(mapa.pedidos.filter((p) => p.caminho === '/search').at(-1)?.deslocamento, 220)
    assert.deepEqual(eventos.at(-1), { tipo: 'fim', paginas: 12, motivo: 'teto', lugares: 24 })
  })

  it('com caixa, só o lugar novo dentro dela mantém a busca; o de fora sai, marcado como fora', async () => {
    const dentro = variar(l1, { id: 'dentro-1', lat: -24.47, lng: -49.02 })
    const fora = variar(l2, { id: 'fora-1', lat: -25.9, lng: -49.0 })
    const caixa = { minLat: -24.5, minLng: -49.05, maxLat: -24.45, maxLng: -49.0 }
    const { fonte, mapa } = montar({ responder: emPaginas([paginaDeLista([dentro]), paginaDeLista([fora, variar(l3, { id: 'fora-2', lat: -26, lng: -50 })]), paginaDeLista([variar(l1, { id: 'dentro-2', lat: -24.46, lng: -49.01 })])]) })
    const eventos = await todos(fonte.buscarConsulta({ consulta, visao, caixa }))
    const lugares = eventos.filter((e) => e.tipo === 'lugar')
    assert.deepEqual(lugares.map((e) => [e.lugar.id, e.dentroDaCaixa]), [['dentro-1', true], ['fora-1', false], ['fora-2', false]])
    assert.deepEqual(eventos.at(-1), { tipo: 'fim', paginas: 2, motivo: 'sem-novos', lugares: 3 })
    assert.equal(mapa.pedidos.filter((p) => p.caminho === '/search').length, 2)
  })

  it('sem caixa, o lugar longe também é novo e a busca segue', async () => {
    const longe = variar(l2, { id: 'longe-1', lat: -25.9, lng: -49.0 })
    const { fonte } = montar({ responder: emPaginas([paginaDeLista([variar(l1, { id: 'perto-1' })]), paginaDeLista([longe]), lerFixtura('alem-do-fim.txt')]) })
    const eventos = await todos(fonte.buscarConsulta({ consulta, visao }))
    assert.equal(eventos.filter((e) => e.tipo === 'lugar').length, 2)
    assert.equal(eventos.at(-1).paginas, 3)
  })

  it('o evento de lugar traz a leitura com a página de onde saiu', async () => {
    const { fonte } = montar()
    const [primeiro] = await todos(fonte.buscarConsulta({ consulta, visao }))
    assert.equal(primeiro.tipo, 'lugar')
    assert.equal(primeiro.pagina, 1)
    assert.equal(primeiro.lugar.id, l1[78])
    assert.equal(primeiro.dentroDaCaixa, true)
    assert.equal(primeiro.lugar.fontes.nome.fonte, 'mapa')
  })

  it('cada página entra no cache do tipo mapa', async () => {
    /** @type {string[]} */
    const tipos = []
    /** @type {import('../../src/infra/http/cliente.mjs').Cache} */
    const cache = { obter: async (tipo) => { tipos.push(tipo); return null }, gravar: async () => {} }
    const { fonte } = montar({ cache })
    await todos(fonte.buscarConsulta({ consulta, visao }))
    assert.equal(tipos.length, 3, 'a página de busca e as duas páginas da consulta')
    assert.ok(tipos.every((t) => t === 'mapa'))
  })

  it('429 é bloqueio, e a página de verificação com status 200 também', async () => {
    const e429 = montar({ responder: (url) => (url.pathname === '/search' ? { status: 429, texto: '' } : responderComoOMapa(url)) })
    await assert.rejects(todos(e429.fonte.buscarConsulta({ consulta, visao })), erroGarimpo('BLOQUEIO'))
    for (const texto of ['<html><a href="https://www.google.com/sorry/index?continue=x">x</a></html>', '<html>Please solve the CAPTCHA</html>', '<html>tráfego incomum</html>']) {
      const { fonte } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 200, texto } : responderComoOMapa(url)) })
      await assert.rejects(todos(fonte.buscarConsulta({ consulta, visao })), erroGarimpo('BLOQUEIO'), texto)
    }
  })

  it('o nome de negócio com a palavra captcha numa resposta boa não é bloqueio', async () => {
    const { fonte } = montar({ responder: emPaginas([paginaDeLista([variar(l1, { nome: 'Captcha Bar sorry' })]), lerFixtura('alem-do-fim.txt')]) })
    const eventos = await todos(fonte.buscarConsulta({ consulta, visao }))
    assert.equal(eventos.filter((e) => e.tipo === 'lugar').length, 1)
  })

  it('sem o prefixo, ou sem o eco, o formato mudou, e é isso que sai, nunca "não achei nada"', async () => {
    for (const texto of ['<html>uma página qualquer</html>', PREFIXO + JSON.stringify([[null]])]) {
      const { fonte } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 200, texto } : responderComoOMapa(url)) })
      await assert.rejects(todos(fonte.buscarConsulta({ consulta, visao })), erroGarimpo('FORMATO_MUDOU'))
    }
    const e404 = montar({ responder: (url) => (url.pathname === '/search' ? { status: 404, texto: 'nada' } : responderComoOMapa(url)) })
    await assert.rejects(todos(e404.fonte.buscarConsulta({ consulta, visao })), erroGarimpo('FORMATO_MUDOU'))
  })

  it('serviço fora do ar depois das tentativas vira o evento falha, e não derruba', async () => {
    const { fonte, relogio } = montar({ responder: (url) => (url.pathname === '/search' ? { status: 503, texto: '' } : responderComoOMapa(url)) })
    const eventos = await relogio.rodar(todos(fonte.buscarConsulta({ consulta, visao })))
    assert.deepEqual(eventos.map((e) => e.tipo), ['falha', 'fim'])
    assert.equal(eventos[0].motivo, 'http-503', 'o código HTTP vai no motivo')
    assert.deepEqual(eventos[1], { tipo: 'fim', paginas: 0, motivo: 'falha', lugares: 0 })
  })

  it('o cancelamento passa como a razão do sinal, entre uma página e outra', async () => {
    const controle = new AbortController()
    const razao = new Error('parou')
    const { fonte, mapa } = montar({ responder: emPaginas([lerFixtura('lista-cheia-1.txt'), lerFixtura('lista-cheia-2.txt')]) })
    await assert.rejects(async () => {
      for await (const e of fonte.buscarConsulta({ consulta, visao, sinal: controle.signal })) {
        if (e.tipo === 'lugar' && e.pagina === 1) controle.abort(razao)
      }
    }, (/** @type {unknown} */ e) => e === razao)
    assert.equal(mapa.pedidos.filter((p) => p.caminho === '/search').length, 1, 'a segunda página não saiu')
  })

  it('a consulta e a visão ruins são recusadas antes de qualquer pedido', async () => {
    const { fonte, mapa } = montar()
    await assert.rejects(todos(fonte.buscarConsulta({ consulta: '', visao })), erroGarimpo('ENTRADA_INVALIDA'))
    await assert.rejects(todos(fonte.buscarConsulta({ consulta, visao: { lat: 200, lng: 0, zoom: 14 } })), erroGarimpo('ENTRADA_INVALIDA'))
    assert.equal(mapa.pedidos.length, 0)
  })

  it('o log da consulta leva só contagens e códigos: nenhum nome, telefone nem endereço', async () => {
    /** @type {string[]} */
    const linhas = []
    const { fonte } = montar({ linhas })
    const eventos = await todos(fonte.buscarConsulta({ consulta, visao }))
    const nomes = eventos.filter((e) => e.tipo === 'lugar').flatMap((e) => [e.lugar.nome, e.lugar.endereco, e.lugar.telefone?.cru])
    const tudo = linhas.join('\n')
    for (const n of nomes) assert.equal(tudo.includes(String(n)), false)
    assert.ok(linhas.length > 0)
  })
})

describe('o cache só guarda o que o leitor aprova', () => {
  const consulta = `padaria em ${CIDADE}, ${UF}`
  const visao = { lat: -24.4733, lng: -49.0244, zoom: 14 }
  const l1 = lugaresDaFixtura('lista-pequena.txt')[0]

  /** @param {string[]} gravados */
  const cacheQueGrava = (gravados) => /** @type {import('../../src/infra/http/cliente.mjs').Cache} */ ({
    obter: async () => null,
    gravar: async (tipo, chave, valor) => { gravados.push(`${tipo}:${String(chave).includes('/maps/search') ? 'pagina' : 'busca'}:${String(valor?.texto ?? valor).slice(0, 12)}`) }
  })

  /** @param {(url: URL) => any} busca */
  const comABusca = (busca) => (/** @type {URL} */ url) => (url.pathname === '/search' ? busca(url) : responderComoOMapa(url))

  it('a resposta da busca sem o eco, ou com itens ilegíveis, não entra no cache e vira formato mudou', async () => {
    const semEco = PREFIXO + JSON.stringify([[null]])
    const ilegivel = jsonDaFixtura('lista-pequena.txt')
    ilegivel[64] = [[null, [null]]]
    for (const texto of [semEco, PREFIXO + JSON.stringify(ilegivel)]) {
      /** @type {string[]} */
      const gravados = []
      const { fonte } = montar({ cache: cacheQueGrava(gravados), responder: comABusca(() => ({ status: 200, texto })) })
      await assert.rejects(todos(fonte.buscarConsulta({ consulta, visao })), erroGarimpo('FORMATO_MUDOU'))
      assert.ok(!gravados.some((g) => g.includes(':busca:')), gravados.join(' | '))
    }
  })

  it('a resposta boa da busca entra no cache do tipo mapa', async () => {
    /** @type {string[]} */
    const gravados = []
    const { fonte } = montar({ cache: cacheQueGrava(gravados), responder: comABusca(() => ({ status: 200, texto: paginaDeLista([l1]) })) })
    await todos(fonte.buscarConsulta({ consulta, visao }))
    assert.ok(gravados.some((g) => g.startsWith('mapa:busca:')), gravados.join(' | '))
  })

  it('a página de busca sem o modelo não entra no cache; com o modelo, entra', async () => {
    /** @type {string[]} */
    const sem = []
    const a = montar({ cache: cacheQueGrava(sem), responder: () => ({ status: 200, texto: '<html><title>sem link</title></html>' }) })
    await a.fonte.obterModelo()
    assert.deepEqual(sem, [])
    /** @type {string[]} */
    const com = []
    const b = montar({ cache: cacheQueGrava(com) })
    await b.fonte.obterModelo()
    assert.equal(com.length, 1)
  })

  it('a busca também pede com o navegador único', async () => {
    const { fonte, mapa } = montar()
    await todos(fonte.buscarConsulta({ consulta, visao }))
    const busca = mapa.pedidos.find((p) => p.caminho === '/search')
    assert.equal(busca?.cabecalhos['user-agent'], NAVEGADOR)
  })
})
