// O pedido de busca do mapa: o modelo vem do cabeçalho da página de busca do próprio
// Maps (fixtura com o link real, sem a sessão), e o motor troca nele só a visão e o
// deslocamento. Sem o trecho de visão o formato mudou, e o pedido não sai.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  lerModeloDaPagina, MODELO_DE_RESERVA, montarPedido, alcanceDoZoom, zoomDoAlcance
} from '../../src/infra/fontes/maps-visao.mjs'
import { lerFixtura } from '../auxiliares/mapa-falso.mjs'

const VISAO = /!4m8!1m3!1d([^!]+)!2d([^!]+)!3d([^!]+)!3m2!1i(\d+)!2i(\d+)!4f([^!]+)/
const BASE = 'https://www.google.com'

/** @param {string} url */
const pbDe = (url) => /** @type {string} */ (new URL(url).searchParams.get('pb'))

describe('o modelo da página de busca', () => {
  const modelo = /** @type {string} */ (lerModeloDaPagina(lerFixtura('pagina-busca.html')))

  it('sai do link do cabeçalho: começa na visão, traz o tamanho da página e não traz a consulta nem a sessão', () => {
    assert.ok(modelo.startsWith('!4m8!1m3!1d'), 'a consulta (!1s) saiu da frente')
    assert.ok(modelo.includes('!7i20'), 'o tamanho da página')
    assert.equal(modelo.includes('!1spadaria'), false)
    assert.equal(modelo.includes('!22m5'), false, 'o trecho de sessão saiu')
    assert.equal(modelo.includes('SessaoInventada'), false)
    assert.ok(VISAO.test(modelo))
  })

  it('decodifica o endereço: o link vem com &amp; e com o ! escrito como %21', () => {
    assert.equal(modelo.includes('%21'), false)
    assert.equal(modelo.includes('&amp;'), false)
  })

  it('acha o link com os atributos em outra ordem e com aspas dentro do texto da página', () => {
    const pagina = `<html><head><title>x "y"</title><link rel="preload" href="${'/search?tbm=map&amp;q=a&amp;pb=' + encodeURIComponent('!1sa' + MODELO_DE_RESERVA)}" as="fetch"></head></html>`
    assert.equal(lerModeloDaPagina(pagina), MODELO_DE_RESERVA)
  })

  it('devolve null quando a página não traz o link, ou o link não traz o pb', () => {
    assert.equal(lerModeloDaPagina('<html><head><title>só isto</title></head></html>'), null)
    assert.equal(lerModeloDaPagina(''), null)
    assert.equal(lerModeloDaPagina('<link href="/search?tbm=map&amp;q=padaria">'), null)
  })

  it('devolve null quando o pb não tem o trecho de visão ou o tamanho da página', () => {
    const semVisao = `<link href="/search?tbm=map&amp;q=a&amp;pb=${encodeURIComponent('!1sa!7i20!10b1')}">`
    assert.equal(lerModeloDaPagina(semVisao), null)
    const semTamanho = `<link href="/search?tbm=map&amp;q=a&amp;pb=${encodeURIComponent('!1sa!4m8!1m3!1d100!2d-49!3d-24!3m2!1i1024!2i768!4f14!10b1')}">`
    assert.equal(lerModeloDaPagina(semTamanho), null)
  })

  it('não confunde com um link de outra coisa', () => {
    assert.equal(lerModeloDaPagina('<link href="/outra?tbm=map&amp;pb=!4m8">'), null)
    const pb = encodeURIComponent(MODELO_DE_RESERVA)
    assert.equal(lerModeloDaPagina(`<link href="/outra?tbm=map&amp;pb=${pb}">`), null, 'outro caminho')
    assert.equal(lerModeloDaPagina(`<link href="/search?q=a&amp;pb=${pb}">`), null, 'sem tbm=map')
    assert.equal(lerModeloDaPagina(`<link href="/search?tbm=map&amp;pb=${pb}">`), MODELO_DE_RESERVA, 'o controle: o certo passa')
  })
})

describe('o modelo de reserva', () => {
  it('tem a visão, o tamanho da página e nenhuma consulta nem sessão', () => {
    assert.ok(MODELO_DE_RESERVA.startsWith('!4m8!1m3!1d'))
    assert.ok(VISAO.test(MODELO_DE_RESERVA))
    assert.ok(MODELO_DE_RESERVA.includes('!7i20'))
    assert.equal(MODELO_DE_RESERVA.includes('!22m5'), false)
    assert.equal(/^!1s/.test(MODELO_DE_RESERVA), false)
  })
})

describe('montarPedido', () => {
  const modelo = /** @type {string} */ (lerModeloDaPagina(lerFixtura('pagina-busca.html')))
  const visao = { lat: -24.4733, lng: -49.0244, alcanceM: 14000, zoom: 14 }

  it('monta a URL com os seis parâmetros, a consulta em q e a visão no pb', () => {
    const url = new URL(montarPedido(modelo, { consulta: 'padaria em Barra do Chapéu, SP', ...visao }))
    assert.equal(url.origin + url.pathname, `${BASE}/search`)
    assert.deepEqual([...url.searchParams.keys()], ['tbm', 'authuser', 'hl', 'gl', 'q', 'pb'])
    assert.equal(url.searchParams.get('tbm'), 'map')
    assert.equal(url.searchParams.get('authuser'), '0')
    assert.equal(url.searchParams.get('hl'), 'pt-BR')
    assert.equal(url.searchParams.get('gl'), 'br')
    assert.equal(url.searchParams.get('q'), 'padaria em Barra do Chapéu, SP')
    const m = VISAO.exec(pbDe(url.href))
    assert.ok(m)
    assert.deepEqual(m.slice(1), ['14000', '-49.0244', '-24.4733', '1024', '768', '14'])
  })

  it('troca só a visão: o resto do modelo chega igual', () => {
    const pb = pbDe(montarPedido(modelo, { consulta: 'a', ...visao }))
    assert.equal(pb.replace(VISAO, '@'), modelo.replace(VISAO, '@'))
  })

  it('o deslocamento entra logo depois do !7i20 só quando passa de 0', () => {
    assert.equal(pbDe(montarPedido(modelo, { consulta: 'a', ...visao })).includes('!8i'), false)
    assert.equal(pbDe(montarPedido(modelo, { consulta: 'a', ...visao, deslocamento: 0 })).includes('!8i'), false)
    const pb20 = pbDe(montarPedido(modelo, { consulta: 'a', ...visao, deslocamento: 20 }))
    assert.ok(pb20.includes('!7i20!8i20!'), pb20.slice(pb20.indexOf('!7i20'), pb20.indexOf('!7i20') + 20))
    const pb40 = pbDe(montarPedido(modelo, { consulta: 'a', ...visao, deslocamento: 40 }))
    assert.equal(pb40.split('!8i').length, 2, 'um deslocamento só')
    assert.ok(pb40.includes('!7i20!8i40!'))
  })

  it('um modelo que já traz deslocamento não acumula', () => {
    const comDeslocamento = modelo.replace('!7i20', '!7i20!8i60')
    const pb = pbDe(montarPedido(comDeslocamento, { consulta: 'a', ...visao, deslocamento: 20 }))
    assert.equal(pb.split('!8i').length, 2)
    assert.ok(pb.includes('!7i20!8i20!'))
    assert.equal(pbDe(montarPedido(comDeslocamento, { consulta: 'a', ...visao })).includes('!8i'), false)
  })

  it('com só o zoom, o alcance sai da relação medida; com só o alcance, é o zoom que sai', () => {
    const [, alcance, , , , , zoom] = /** @type {string[]} */ (VISAO.exec(pbDe(montarPedido(modelo, { consulta: 'a', lat: -24, lng: -49, zoom: 14 }))))
    assert.equal(Number(alcance), alcanceDoZoom(14))
    assert.equal(zoom, '14')
    const m = /** @type {string[]} */ (VISAO.exec(pbDe(montarPedido(modelo, { consulta: 'a', lat: -24, lng: -49, alcanceM: 57651 }))))
    assert.equal(m[1], '57651')
    assert.equal(m[6], '13.1')
  })

  it('o endereço-base se troca, para o teste apontar para um servidor local', () => {
    const url = new URL(montarPedido(modelo, { consulta: 'a', ...visao, base: 'http://127.0.0.1:4567' }))
    assert.equal(url.origin, 'http://127.0.0.1:4567')
    assert.equal(url.pathname, '/search')
  })

  it('o pedido é o mesmo toda vez para a mesma entrada', () => {
    const a = montarPedido(modelo, { consulta: 'padaria', ...visao, deslocamento: 20 })
    assert.equal(montarPedido(modelo, { consulta: 'padaria', ...visao, deslocamento: 20 }), a)
  })

  it('recusa modelo sem o trecho de visão: o formato mudou', () => {
    assert.throws(
      () => montarPedido('!7i20!10b1', { consulta: 'a', ...visao }),
      (/** @type {any} */ e) => e.name === 'ErroGarimpo' && e.codigo === 'FORMATO_MUDOU'
    )
  })

  it('recusa modelo sem o !7i20 quando pede outra página: o formato mudou', () => {
    const semTamanho = modelo.replace('!7i20', '')
    assert.throws(
      () => montarPedido(semTamanho, { consulta: 'a', ...visao, deslocamento: 20 }),
      (/** @type {any} */ e) => e.codigo === 'FORMATO_MUDOU'
    )
    assert.ok(montarPedido(semTamanho, { consulta: 'a', ...visao }), 'a primeira página não precisa dele')
  })

  it('recusa entrada ruim antes de montar: consulta vazia, coordenada fora do mundo, deslocamento torto', () => {
    const ruim = [
      { consulta: '', ...visao },
      { consulta: '   ', ...visao },
      { consulta: 'a', ...visao, lat: 91 },
      { consulta: 'a', ...visao, lng: -181 },
      { consulta: 'a', ...visao, lat: Number.NaN },
      { consulta: 'a', ...visao, deslocamento: -20 },
      { consulta: 'a', ...visao, deslocamento: 1.5 },
      { consulta: 'a', lat: -24, lng: -49 },
      { consulta: 'a', ...visao, alcanceM: 0, zoom: undefined },
      { consulta: 'a', ...visao, alcanceM: undefined, zoom: 99 }
    ]
    for (const entrada of ruim) {
      assert.throws(() => montarPedido(modelo, entrada), (/** @type {any} */ e) => e.codigo === 'ENTRADA_INVALIDA', JSON.stringify(entrada))
    }
  })
})

describe('a relação entre alcance e zoom', () => {
  it('bate com os dois pontos medidos: 57.651 m no zoom 13,1 e 8.000 m perto do 15,9', () => {
    assert.equal(alcanceDoZoom(13.1), 57651)
    assert.ok(Math.abs(alcanceDoZoom(15.9) - 8000) / 8000 < 0.05, String(alcanceDoZoom(15.9)))
    assert.equal(zoomDoAlcance(57651), 13.1)
    assert.ok(Math.abs(zoomDoAlcance(8000) - 15.9) < 0.1, String(zoomDoAlcance(8000)))
  })

  it('cada zoom a mais divide o alcance por dois', () => {
    assert.ok(Math.abs(alcanceDoZoom(14.1) * 2 - alcanceDoZoom(13.1)) <= 1)
    assert.ok(alcanceDoZoom(10) > alcanceDoZoom(11))
  })

  it('é a inversa de si mesma, com uma casa no zoom', () => {
    for (const zoom of [4.9, 10, 13.1, 14, 15.9]) {
      assert.equal(zoomDoAlcance(alcanceDoZoom(zoom)), zoom)
    }
  })
})
