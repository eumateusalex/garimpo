// O domínio da busca: juntar duas leituras do mesmo lugar, a distância, as consultas de um
// ramo (a base e as quatro células da área), a caixa que sai dos resultados, o filtro puro e
// o veredito do relatório. Sem rede, sem disco, sem relógio. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { juntar, distanciaKm, arrobaQueVale, arrobaDoSite, arrobaAposSite } from '../../src/dominio/negocio.mjs'
import { consultasDoRamo, caixaDosResultados } from '../../src/dominio/consultas.mjs'
import { filtrar, validarFiltro, filtroDasEtapas } from '../../src/dominio/filtro.mjs'
import { montarRelatorio } from '../../src/dominio/relatorio.mjs'
import { erroGarimpo } from '../auxiliares/falsos.mjs'
import { NOMES, TELEFONES, DOMINIOS, ARROBAS } from '../fixturas/inventados.mjs'

const T1 = '2026-11-08T12:00:00.000Z'
const T2 = '2026-11-08T13:00:00.000Z'

/**
 * @param {number} i
 * @param {Partial<import('../../src/compartilhado/tipos.mjs').Negocio>} [troca]
 * @returns {import('../../src/compartilhado/tipos.mjs').Negocio}
 */
function negocio (i, troca = {}) {
  return {
    esquema: 1, id: `lugar-${i}`, nome: NOMES[i], ramos: [], consultas: [], categorias: ['Padaria'],
    endereco: `Rua Exemplo, ${i}`, cidadeDoEndereco: 'Cidade Exemplo', coordenadas: { lat: -23.5, lng: -46.6 },
    distanciaKm: null, naArea: null, telefone: { e164: `+55${TELEFONES[i].replace(/\D/g, '')}`, cru: TELEFONES[i], normalizado: true },
    site: { url: `https://${DOMINIOS[i]}/`, tipo: 'proprio' }, nota: 4.5, avaliacoes: 120, horario: null, aviso: null,
    linkDoMapa: null, arrobaApontada: null,
    fontes: { nome: { fonte: 'mapa', em: T1 }, site: { fonte: 'mapa', em: T1 } },
    ...troca
  }
}

describe('juntar duas leituras do mesmo lugar', () => {
  it('é o mesmo lugar ou nada: id diferente é entrada inválida', () => {
    assert.throws(() => juntar(negocio(0), negocio(1)), erroGarimpo('ENTRADA_INVALIDA'))
  })

  it('o campo que a leitura nova não trouxe fica com o da antiga, com a fonte e o instante dela', () => {
    const antiga = negocio(0, { fontes: { nome: { fonte: 'mapa', em: T1 }, telefone: { fonte: 'mapa', em: T1 } } })
    const nova = negocio(0, { telefone: null, fontes: { nome: { fonte: 'mapa', em: T2 } } })
    const junto = juntar(antiga, nova)
    assert.deepEqual(junto.telefone, antiga.telefone)
    assert.deepEqual(junto.fontes.telefone, { fonte: 'mapa', em: T1 })
    assert.deepEqual(junto.fontes.nome, { fonte: 'mapa', em: T2 })
  })

  it('quando as duas trazem o campo, vale o da leitura mais nova, e a fonte vai junto', () => {
    const antiga = negocio(0, { nota: 4.1, avaliacoes: 10, fontes: { nome: { fonte: 'mapa', em: T1 }, nota: { fonte: 'mapa', em: T1 } } })
    const nova = negocio(0, { nota: 4.7, avaliacoes: 12, fontes: { nome: { fonte: 'mapa', em: T2 }, nota: { fonte: 'mapa', em: T2 } } })
    assert.equal(juntar(antiga, nova).nota, 4.7)
    assert.equal(juntar(nova, antiga).nota, 4.7, 'a ordem dos argumentos não muda quem é mais novo')
    assert.deepEqual(juntar(antiga, nova).fontes.nota, { fonte: 'mapa', em: T2 })
  })

  it('no empate de instante, vale a segunda', () => {
    const a = negocio(0, { nota: 3 })
    const b = negocio(0, { nota: 5 })
    assert.equal(juntar(a, b).nota, 5)
  })

  it('ramos, consultas e categorias se somam, sem repetir, na ordem em que apareceram', () => {
    const a = negocio(0, { ramos: ['padaria'], consultas: ['padaria em Cidade, SP'], categorias: ['Padaria'] })
    const b = negocio(0, { ramos: ['mercado', 'padaria'], consultas: ['mercado'], categorias: ['Mercado', 'Padaria'] })
    const j = juntar(a, b)
    assert.deepEqual(j.ramos, ['padaria', 'mercado'])
    assert.deepEqual(j.consultas, ['padaria em Cidade, SP', 'mercado'])
    assert.deepEqual(j.categorias, ['Padaria', 'Mercado'])
  })

  it('o aviso de fechado segue a leitura mais nova, até quando ela não traz aviso: reabriu', () => {
    const fechado = negocio(0, { aviso: 'Fechado temporariamente', fontes: { nome: { fonte: 'mapa', em: T1 }, aviso: { fonte: 'mapa', em: T1 } } })
    const aberto = negocio(0, { aviso: null, fontes: { nome: { fonte: 'mapa', em: T2 } } })
    assert.equal(juntar(fechado, aberto).aviso, null)
    assert.equal(juntar(fechado, aberto).fontes.aviso, undefined)
    assert.equal(juntar(aberto, fechado).aviso, null, 'o aviso velho não volta por vir como segundo argumento')
  })

  it('o @ apontado e a distância que só uma das leituras tem ficam', () => {
    const a = negocio(0, { arrobaApontada: { arroba: ARROBAS[0], origem: 'mapa' } })
    const b = negocio(0, { distanciaKm: 2.5 })
    const j = juntar(a, b)
    assert.deepEqual(j.arrobaApontada, { arroba: ARROBAS[0], origem: 'mapa' })
    assert.equal(j.distanciaKm, 2.5)
  })

  it('texto vazio e lista vazia contam como ausência', () => {
    const a = negocio(0, { endereco: 'Rua Exemplo, 0' })
    const b = negocio(0, { endereco: '', categorias: [] })
    const j = juntar(a, b)
    assert.equal(j.endereco, 'Rua Exemplo, 0')
    assert.deepEqual(j.categorias, ['Padaria'])
  })

  it('não muda nenhuma das duas entradas', () => {
    const a = negocio(0, { ramos: ['padaria'] })
    const b = negocio(0, { ramos: ['mercado'] })
    const antes = JSON.stringify([a, b])
    juntar(a, b)
    assert.equal(JSON.stringify([a, b]), antes)
  })

  it('juntar com o próprio lugar é o próprio lugar', () => {
    const a = negocio(0, { ramos: ['padaria'] })
    assert.deepEqual(juntar(a, structuredClone(a)), a)
  })
})

describe('a distância', () => {
  it('um grau de latitude são uns 111,2 km, e o mesmo ponto é zero', () => {
    assert.ok(Math.abs(distanciaKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111.19) < 0.1)
    assert.equal(distanciaKm({ lat: -23.5, lng: -46.6 }, { lat: -23.5, lng: -46.6 }), 0)
  })

  it('um grau de longitude encolhe com a latitude', () => {
    const noEquador = distanciaKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })
    const aos60 = distanciaKm({ lat: 60, lng: 0 }, { lat: 60, lng: 1 })
    assert.ok(Math.abs(aos60 - noEquador / 2) < 0.2)
  })

  it('é simétrica', () => {
    const a = { lat: -23.5, lng: -46.6 }
    const b = { lat: -25.4, lng: -49.3 }
    assert.equal(distanciaKm(a, b), distanciaKm(b, a))
    assert.ok(Math.abs(distanciaKm(a, b) - 340) < 15, 'São Paulo a Curitiba, mais ou menos')
  })
})

const CAIXA = { minLat: -24.52, minLng: -49.08, maxLat: -24.42, maxLng: -48.98 }
const CENTRO = { lat: -24.47, lng: -49.03 }

describe('as consultas de um ramo', () => {
  it('a base é o ramo na cidade, com o centro e o zoom 14, e nada mais sem a área', () => {
    const [base, ...resto] = consultasDoRamo('padaria', 'Barra do Chapéu', 'SP', null, { area: false, centro: CENTRO })
    assert.deepEqual(base, { ramo: 'padaria', tipo: 'base', consulta: 'padaria em Barra do Chapéu, SP', visao: { lat: -24.47, lng: -49.03, zoom: 14 } })
    assert.deepEqual(resto, [])
  })

  it('com a área saem quatro células só com o ramo, cada uma com o seu centro e o alcance do lado maior', () => {
    const lista = consultasDoRamo('padaria', 'Barra do Chapéu', 'SP', CAIXA, { area: true, centro: CENTRO })
    assert.deepEqual(lista.map((c) => c.tipo), ['base', 'celula-1', 'celula-2', 'celula-3', 'celula-4'])
    const celulas = lista.slice(1)
    assert.ok(celulas.every((c) => c.consulta === 'padaria' && c.ramo === 'padaria'))
    const centros = celulas.map((c) => [c.visao.lat, c.visao.lng])
    assert.deepEqual(centros.map(([la]) => Number(la.toFixed(3))), [-24.495, -24.495, -24.445, -24.445])
    assert.deepEqual(centros.map(([, ln]) => Number(ln.toFixed(3))), [-49.055, -49.005, -49.055, -49.005])
    for (const c of celulas) {
      assert.equal(c.visao.zoom, undefined)
      // a célula tem 0,05 grau de lado: uns 5,5 km na vertical, um pouco menos na horizontal
      const alcance = /** @type {number} */ (c.visao.alcanceM)
      assert.ok(alcance > 5000 && alcance < 5700, String(alcance))
      assert.equal(alcance, Math.round(alcance))
    }
  })

  it('o alcance não cai abaixo de 1000 m, por menor que seja a caixa', () => {
    const pequena = { minLat: -24.4701, minLng: -49.0301, maxLat: -24.4699, maxLng: -49.0299 }
    const lista = consultasDoRamo('padaria', 'Cidade Exemplo', 'SP', pequena, { area: true, centro: CENTRO })
    assert.ok(lista.slice(1).every((c) => c.visao.alcanceM === 1000))
  })

  it('a base de cada ramo é a mesma entre uma chamada e outra', () => {
    const a = consultasDoRamo('mercado', 'Cidade Exemplo', 'SP', CAIXA, { area: true, centro: CENTRO })
    assert.deepEqual(consultasDoRamo('mercado', 'Cidade Exemplo', 'SP', CAIXA, { area: true, centro: CENTRO }), a)
  })

  it('o espaço sobrando no ramo sai, e o ramo vazio é entrada inválida', () => {
    assert.equal(consultasDoRamo('  padaria  ', 'Cidade Exemplo', 'SP', null, { area: false, centro: CENTRO })[0].consulta, 'padaria em Cidade Exemplo, SP')
    for (const ramo of ['', '   ']) {
      assert.throws(() => consultasDoRamo(ramo, 'Cidade Exemplo', 'SP', null, { area: false, centro: CENTRO }), erroGarimpo('ENTRADA_INVALIDA'))
    }
  })

  it('com a área e sem caixa, ou sem o centro, é entrada inválida', () => {
    assert.throws(() => consultasDoRamo('padaria', 'Cidade Exemplo', 'SP', null, { area: true, centro: CENTRO }), erroGarimpo('ENTRADA_INVALIDA'))
    assert.throws(() => consultasDoRamo('padaria', 'Cidade Exemplo', 'SP', CAIXA, { area: false, centro: /** @type {any} */ (null) }), erroGarimpo('ENTRADA_INVALIDA'))
  })
})

describe('a caixa dos resultados', () => {
  /** @param {number} i @param {number} lat @param {number} lng @param {string} [cidade] */
  const em = (i, lat, lng, cidade = 'Cidade Exemplo') => negocio(i, { coordenadas: { lat, lng }, cidadeDoEndereco: cidade })

  it('com três pontos ou mais da cidade, é o menor retângulo deles com uma margem de 1 km', () => {
    const caixa = caixaDosResultados([em(0, -23.50, -46.60), em(1, -23.52, -46.64), em(2, -23.48, -46.58)], 'Cidade Exemplo', { lat: -23.5, lng: -46.6 })
    const grauDeLat = 1 / 111.195
    assert.ok(Math.abs(caixa.minLat - (-23.52 - grauDeLat)) < 1e-4)
    assert.ok(Math.abs(caixa.maxLat - (-23.48 + grauDeLat)) < 1e-4)
    const grauDeLng = grauDeLat / Math.cos((23.5 * Math.PI) / 180)
    assert.ok(Math.abs(caixa.minLng - (-46.64 - grauDeLng)) < 1e-4)
    assert.ok(Math.abs(caixa.maxLng - (-46.58 + grauDeLng)) < 1e-4)
  })

  it('só conta quem tem o campo de cidade igual ao da cidade pedida, sem ligar para acento nem caixa', () => {
    const lugares = [
      em(0, -23.50, -46.60, 'cidade exemplo'), em(1, -23.52, -46.64, 'Cídade Exemplo'), em(2, -23.48, -46.58),
      em(3, -10, -10, 'Outra Cidade'), em(4, -30, -50, '')
    ]
    const caixa = caixaDosResultados(lugares, 'Cidade Exemplo', { lat: -23.5, lng: -46.6 })
    assert.ok(caixa.minLat > -23.6 && caixa.maxLat < -23.4, 'os de outras cidades não esticam a caixa')
  })

  it('com menos de três pontos da cidade, é um quadrado de 8 km de raio em volta do centro', () => {
    const centro = { lat: -23.5, lng: -46.6 }
    for (const lugares of [[], [em(0, -23.50, -46.60)], [em(0, -23.5, -46.6), em(1, -23.51, -46.61), em(2, -10, -10, 'Outra Cidade')]]) {
      const caixa = caixaDosResultados(lugares, 'Cidade Exemplo', centro)
      assert.ok(Math.abs(caixa.maxLat - centro.lat - 8 / 111.195) < 1e-3)
      assert.ok(Math.abs(centro.lat - caixa.minLat - 8 / 111.195) < 1e-3)
      assert.ok(Math.abs((caixa.maxLng - caixa.minLng) / 2 - 8 / (111.195 * Math.cos((23.5 * Math.PI) / 180))) < 1e-3)
    }
  })

  it('lugar sem coordenadas não conta ponto', () => {
    const sem = negocio(5, { coordenadas: null })
    const caixa = caixaDosResultados([em(0, -23.5, -46.6), em(1, -23.51, -46.61), sem], 'Cidade Exemplo', { lat: -23.5, lng: -46.6 })
    assert.ok(Math.abs(caixa.maxLat - (-23.5 + 8 / 111.195)) < 1e-3, 'dois pontos só: cai no quadrado')
  })
})

describe('qual @ vale', () => {
  const quem = { arroba: ARROBAS[0], origem: /** @type {const} */ ('quem-chama') }
  const mapa = { arroba: ARROBAS[1], origem: /** @type {const} */ ('mapa') }
  const doSite = { arroba: ARROBAS[2], origem: /** @type {const} */ ('site') }
  const outroSite = { arroba: ARROBAS[3], origem: /** @type {const} */ ('site') }

  it('quem chama ganha do mapa, o mapa ganha do site, em qualquer ordem', () => {
    assert.deepEqual(arrobaQueVale(doSite, mapa, quem), quem)
    assert.deepEqual(arrobaQueVale(quem, mapa, doSite), quem)
    assert.deepEqual(arrobaQueVale(mapa, doSite), mapa)
    assert.deepEqual(arrobaQueVale(doSite, mapa), mapa)
    assert.deepEqual(arrobaQueVale(mapa, quem), quem)
  })

  it('entre dois da mesma origem vale o último, e sem candidato não há @', () => {
    assert.deepEqual(arrobaQueVale(doSite, outroSite), outroSite)
    assert.deepEqual(arrobaQueVale(null, undefined, mapa, null), mapa)
    assert.equal(arrobaQueVale(), null)
    assert.equal(arrobaQueVale(null, undefined), null)
  })

  const endereco = 'https://padaria.exemplo.invalid/'
  /** @param {Array<[string, 'link' | 'sameAs' | 'texto', number]>} lista */
  const siteCom = (lista) => /** @type {any} */ ({
    estado: 'no-ar', motivo: null, urlFinal: endereco, paginas: [endereco], emails: [], telefones: [], whatsapp: [], redes: [],
    arrobas: lista.map(([arroba, origem, semelhanca]) => ({ arroba, pagina: endereco, origem, semelhanca }))
  })

  it('o site aponta o primeiro de link ou de dados estruturados, com a origem site', () => {
    assert.deepEqual(arrobaDoSite(siteCom([['exemplo_padaria', 'sameAs', 0.9], ['exemplo_estudio', 'link', 0.1]])), { arroba: 'exemplo_padaria', origem: 'site' })
    assert.deepEqual(arrobaDoSite(siteCom([['exemplo_estudio', 'link', 0.1]])), { arroba: 'exemplo_estudio', origem: 'site' })
  })

  it('o @ de link ganha do solto no texto, mesmo o texto se parecendo mais com o nome', () => {
    assert.deepEqual(arrobaDoSite(siteCom([['exemplo_padaria', 'texto', 0.95], ['exemplo_estudio', 'link', 0.1]])), { arroba: 'exemplo_estudio', origem: 'site' })
  })

  it('o solto no texto só vale com semelhança de 0,5 para cima', () => {
    assert.equal(arrobaDoSite(siteCom([['exemplo_padaria', 'texto', 0.49]])), null)
    assert.deepEqual(arrobaDoSite(siteCom([['exemplo_padaria', 'texto', 0.5]])), { arroba: 'exemplo_padaria', origem: 'site' })
  })

  it('sem @ ou sem site lido não há @ do site', () => {
    assert.equal(arrobaDoSite(siteCom([])), null)
    assert.equal(arrobaDoSite(null), null)
  })

  it('soma o site ao @ de agora: o de quem chama e o do mapa ficam, o que veio do site é refeito, inclusive para nenhum', () => {
    const lido = siteCom([['exemplo_padaria', 'link', 0.9]])
    assert.deepEqual(arrobaAposSite(null, lido), { arroba: 'exemplo_padaria', origem: 'site' })
    assert.deepEqual(arrobaAposSite(quem, lido), quem)
    assert.deepEqual(arrobaAposSite(mapa, lido), mapa)
    assert.deepEqual(arrobaAposSite(doSite, lido), { arroba: 'exemplo_padaria', origem: 'site' })
    assert.equal(arrobaAposSite(doSite, siteCom([])), null)
    assert.equal(arrobaAposSite(null, siteCom([])), null)
  })
})

describe('o filtro', () => {
  const lista = [
    negocio(0, { ramos: ['padaria'], categorias: ['Padaria'], distanciaKm: 1, nota: 4.8, avaliacoes: 200 }),
    negocio(1, { ramos: ['mercado'], categorias: ['Mercado', 'Hortifruti'], distanciaKm: 5, site: null, nota: 4.0, avaliacoes: 20 }),
    negocio(2, { ramos: ['padaria', 'mercado'], categorias: ['Confeitaria'], distanciaKm: null, site: { url: 'https://www.instagram.com/exemplo_padaria/', tipo: 'instagram' }, nota: null, avaliacoes: null, arrobaApontada: { arroba: 'exemplo_padaria', origem: 'mapa' } })
  ]
  /** @param {object} filtro */
  const ids = (filtro) => filtrar(lista, filtro).map((n) => n.id)

  it('filtro vazio deixa passar tudo, na mesma ordem, sem mexer na lista', () => {
    assert.deepEqual(ids({}), ['lugar-0', 'lugar-1', 'lugar-2'])
    assert.equal(lista.length, 3)
  })

  it('semSite e comSite: o perfil de rede conta como site', () => {
    assert.deepEqual(ids({ semSite: true }), ['lugar-1'])
    assert.deepEqual(ids({ comSite: true }), ['lugar-0', 'lugar-2'])
    assert.deepEqual(ids({ semSite: false }), ['lugar-0', 'lugar-2'])
  })

  it('semSiteProprio: o perfil de rede no campo do site não conta como site próprio', () => {
    assert.equal(lista[0].site?.tipo, 'proprio')
    assert.deepEqual(ids({ semSiteProprio: true }), ['lugar-1', 'lugar-2'])
    assert.deepEqual(ids({ semSiteProprio: false }), ['lugar-0'])
    assert.deepEqual(ids({ semSiteProprio: true, comSite: true }), ['lugar-2'])
    assert.deepEqual(ids({ semSiteProprio: true, semSite: true }), ['lugar-1'])
  })

  it('notaMinima e avaliacoesMinimas: quem não tem o número não passa', () => {
    assert.deepEqual(ids({ notaMinima: 4.5 }), ['lugar-0'])
    assert.deepEqual(ids({ notaMinima: 4 }), ['lugar-0', 'lugar-1'])
    assert.deepEqual(ids({ avaliacoesMinimas: 100 }), ['lugar-0'])
    assert.deepEqual(ids({ avaliacoesMinimas: 0 }), ['lugar-0', 'lugar-1'])
  })

  it('ramos: passa quem veio de algum dos ramos', () => {
    assert.deepEqual(ids({ ramos: ['mercado'] }), ['lugar-1', 'lugar-2'])
    assert.deepEqual(ids({ ramos: ['MERCADO', 'padaria'] }), ['lugar-0', 'lugar-1', 'lugar-2'])
  })

  it('categorias: passa quem tem alguma categoria igual, sem ligar para caixa nem acento', () => {
    assert.deepEqual(ids({ categorias: ['hortifruti'] }), ['lugar-1'])
    assert.deepEqual(ids({ categorias: ['CONFEITARIA', 'padaria'] }), ['lugar-0', 'lugar-2'])
  })

  it('distanciaMaximaKm: quem não tem distância não passa', () => {
    assert.deepEqual(ids({ distanciaMaximaKm: 5 }), ['lugar-0', 'lugar-1'])
    assert.deepEqual(ids({ distanciaMaximaKm: 2 }), ['lugar-0'])
  })

  it('comArroba: o @ apontado pelo mapa', () => {
    assert.deepEqual(ids({ comArroba: true }), ['lugar-2'])
    assert.deepEqual(ids({ comArroba: false }), ['lugar-0', 'lugar-1'])
  })

  it('seguidoresMinimos lê o perfil que o próprio negócio carrega: sem perfil ninguém passa, com ele vale o número', () => {
    assert.deepEqual(ids({ seguidoresMinimos: 100 }), [])
    const seguidores = [50, null, 500]
    const comPerfil = lista.map((n, i) => /** @type {any} */ ({ ...n, perfil: { arroba: ARROBAS[i], seguidores: seguidores[i] } }))
    assert.deepEqual(filtrar(comPerfil, { seguidoresMinimos: 100 }).map((n) => n.id), ['lugar-2'])
    assert.deepEqual(filtrar(comPerfil, { seguidoresMinimos: 50 }).map((n) => n.id), ['lugar-0', 'lugar-2'])
    const semArroba = lista.map((n) => /** @type {any} */ ({ ...n, perfil: null }))
    assert.deepEqual(filtrar(semArroba, { seguidoresMinimos: 0 }), [], 'o negócio sem @ apontado não tem seguidores a medir')
  })

  it('as chaves juntas valem todas ao mesmo tempo', () => {
    assert.deepEqual(ids({ ramos: ['mercado'], semSite: true, notaMinima: 4 }), ['lugar-1'])
    assert.deepEqual(ids({ ramos: ['mercado'], comSite: true, notaMinima: 4 }), [])
  })

  it('chave desconhecida, valor torto e o par que se contradiz são entrada inválida', () => {
    /** @type {any[]} */
    const ruins = [
      { semSiti: true }, { notaMinima: '4' }, { notaMinima: 6 }, { notaMinima: -1 }, { avaliacoesMinimas: 1.5 }, { avaliacoesMinimas: -1 },
      { distanciaMaximaKm: 0 }, { distanciaMaximaKm: Number.NaN }, { ramos: 'padaria' }, { ramos: [] }, { ramos: [''] },
      { categorias: [1] }, { semSite: 'sim' }, { comArroba: 1 }, { seguidoresMinimos: -5 }, { semSite: true, comSite: true },
      { semSiteProprio: 'sim' }, { semSiteProprio: false, semSite: true }, { semSiteProprio: false, comSite: false }
    ]
    for (const filtro of ruins) {
      assert.throws(() => filtrar(lista, filtro), erroGarimpo('ENTRADA_INVALIDA'), JSON.stringify(filtro))
      assert.throws(() => validarFiltro(filtro), erroGarimpo('ENTRADA_INVALIDA'), JSON.stringify(filtro))
    }
    assert.throws(() => filtrar(lista, /** @type {any} */ (null)), erroGarimpo('ENTRADA_INVALIDA'))
  })

  it('validar não muda nada e o filtro nulo ou ausente é o vazio', () => {
    assert.doesNotThrow(() => validarFiltro({ semSite: true, notaMinima: 4 }))
    assert.deepEqual(filtrar(lista, undefined).length, 3)
  })

  it('o filtro das etapas deixa de fora o que só se sabe depois da etapa', () => {
    assert.deepEqual(filtroDasEtapas({ semSite: true, seguidoresMinimos: 100, comArroba: true, notaMinima: 4 }), { semSite: true, notaMinima: 4 })
    assert.deepEqual(filtroDasEtapas({}), {})
  })
})

describe('o relatório', () => {
  const base = {
    execId: 'exec-1', inicio: Date.UTC(2026, 10, 8, 12, 0, 0), fim: Date.UTC(2026, 10, 8, 12, 5, 0),
    etapas: { lugares: 10, comSite: 4 }, hosts: {},
    consultas: [
      { ramo: 'padaria', tipo: 'base', paginas: 2, motivo: 'vazia', lugares: 10, vazia: false },
      { ramo: 'padaria', tipo: 'celula-1', paginas: 1, motivo: 'vazia', lugares: 0, vazia: true }
    ]
  }

  it('execução inteira é completo, sem motivo, com os instantes em ISO e as vazias contadas', () => {
    const r = montarRelatorio(base)
    assert.equal(r.veredito, 'completo')
    assert.equal(r.motivo, null)
    assert.equal(r.inicio, '2026-11-08T12:00:00.000Z')
    assert.equal(r.fim, '2026-11-08T12:05:00.000Z')
    assert.equal(r.consultasVazias, 1)
    assert.deepEqual(r.etapas, { lugares: 10, comSite: 4 })
    assert.equal(r.execId, 'exec-1')
    assert.equal(r.consultas.length, 2)
  })

  it('bloqueio do mapa e falha de consulta deixam parcial', () => {
    assert.equal(montarRelatorio({ ...base, motivo: 'mapa-bloqueado' }).veredito, 'parcial')
    assert.equal(montarRelatorio({ ...base, motivo: 'mapa-bloqueado' }).motivo, 'mapa-bloqueado')
    const comFalha = montarRelatorio({ ...base, consultas: [...base.consultas, { ramo: 'padaria', tipo: 'celula-2', paginas: 0, motivo: 'falha', lugares: 0, vazia: false }] })
    assert.equal(comFalha.veredito, 'parcial')
    assert.equal(comFalha.motivo, 'consulta-falhou')
  })

  it('cancelamento e formato que mudou abortam', () => {
    assert.equal(montarRelatorio({ ...base, motivo: 'cancelado' }).veredito, 'abortado')
    assert.equal(montarRelatorio({ ...base, motivo: 'formato-mudou' }).veredito, 'abortado')
  })

  it('o motivo dado vale mais que a falha de consulta, e o fim ausente fica nulo', () => {
    const r = montarRelatorio({ ...base, fim: null, motivo: 'cancelado', consultas: [{ ramo: 'padaria', tipo: 'base', paginas: 0, motivo: 'falha', lugares: 0, vazia: false }] })
    assert.equal(r.motivo, 'cancelado')
    assert.equal(r.fim, null)
  })

  it('leva as métricas por host como vieram do cliente, e o instante em texto também serve', () => {
    const hosts = { 'google.com': { pedidos: 3, porStatus: { 200: 3 }, novasTentativas: 0, bloqueios: 0, pausas: 0, latenciaP50: 120, latenciaP95: 300 } }
    const r = montarRelatorio({ ...base, hosts, inicio: '2026-11-08T12:00:00.000Z' })
    assert.deepEqual(r.hosts, hosts)
    assert.equal(r.inicio, '2026-11-08T12:00:00.000Z')
  })

  it('não leva dado pessoal: nenhum nome, telefone nem @ nos campos', () => {
    const texto = JSON.stringify(montarRelatorio(base))
    for (const dado of [...NOMES, ...TELEFONES, ...ARROBAS]) assert.equal(texto.includes(dado), false)
  })
})

describe('juntar com o que o site mostrou', () => {
  const site = /** @type {any} */ ({ estado: 'no-ar', motivo: null, urlFinal: null, paginas: [], arrobas: [], emails: [], telefones: [], whatsapp: [], redes: [] })

  it('uma nova leitura do mapa não apaga o site lido, em qualquer ordem', () => {
    const lida = negocio(0, { siteLido: site, arrobaApontada: { arroba: ARROBAS[0], origem: 'site' } })
    const doMapa = negocio(0, { fontes: { nome: { fonte: 'mapa', em: T2 } } })
    for (const junto of [juntar(lida, doMapa), juntar(doMapa, lida)]) {
      assert.deepEqual(junto.siteLido, site)
      assert.deepEqual(junto.arrobaApontada, { arroba: ARROBAS[0], origem: 'site' })
    }
  })

  it('uma nova leitura do mapa não apaga o perfil lido, em qualquer ordem', () => {
    const perfil = /** @type {any} */ ({ arroba: ARROBAS[0], estado: 'lido' })
    const lida = negocio(0, { perfil })
    const doMapa = negocio(0, { fontes: { nome: { fonte: 'mapa', em: T2 } } })
    for (const junto of [juntar(lida, doMapa), juntar(doMapa, lida)]) assert.deepEqual(junto.perfil, perfil)
    assert.equal('perfil' in juntar(negocio(0), negocio(0)), false)
  })

  it('com dois perfis vale o da leitura mais nova', () => {
    const velho = /** @type {any} */ ({ arroba: ARROBAS[0], estado: 'nao-verificado' })
    const novo = /** @type {any} */ ({ arroba: ARROBAS[0], estado: 'lido' })
    const antes = negocio(0, { perfil: velho })
    const depois = negocio(0, { perfil: novo, fontes: { nome: { fonte: 'mapa', em: T2 } } })
    for (const junto of [juntar(antes, depois), juntar(depois, antes)]) assert.equal(junto.perfil?.estado, 'lido')
  })

  it('sem site lido o negócio não ganha o campo', () => {
    assert.equal('siteLido' in juntar(negocio(0), negocio(0)), false)
  })

  it('o @ do mapa ganha do que veio do site, qualquer que seja a leitura mais nova', () => {
    const doSite = negocio(0, { arrobaApontada: { arroba: ARROBAS[1], origem: 'site' }, fontes: { nome: { fonte: 'mapa', em: T2 } } })
    const doMapa = negocio(0, { arrobaApontada: { arroba: ARROBAS[0], origem: 'mapa' } })
    assert.deepEqual(juntar(doMapa, doSite).arrobaApontada, { arroba: ARROBAS[0], origem: 'mapa' })
    assert.deepEqual(juntar(doSite, doMapa).arrobaApontada, { arroba: ARROBAS[0], origem: 'mapa' })
  })

  it('o @ de quem chama ganha do mapa, qualquer que seja a leitura mais nova', () => {
    const dele = negocio(0, { arrobaApontada: { arroba: ARROBAS[0], origem: 'quem-chama' } })
    const doMapa = negocio(0, { arrobaApontada: { arroba: ARROBAS[1], origem: 'mapa' }, fontes: { nome: { fonte: 'mapa', em: T2 } } })
    assert.deepEqual(juntar(dele, doMapa).arrobaApontada, { arroba: ARROBAS[0], origem: 'quem-chama' })
    assert.deepEqual(juntar(doMapa, dele).arrobaApontada, { arroba: ARROBAS[0], origem: 'quem-chama' })
  })

  it('entre dois @ do mapa vale o da leitura mais nova', () => {
    const velho = negocio(0, { arrobaApontada: { arroba: ARROBAS[0], origem: 'mapa' } })
    const novo = negocio(0, { arrobaApontada: { arroba: ARROBAS[1], origem: 'mapa' }, fontes: { nome: { fonte: 'mapa', em: T2 } } })
    assert.deepEqual(juntar(velho, novo).arrobaApontada, { arroba: ARROBAS[1], origem: 'mapa' })
  })
})
