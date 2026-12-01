// Dois casos que uma busca real achou, cada um reduzido ao mínimo com dado inventado:
// 1. A cidade homônima de outro estado: a busca "ramo em Cidade, UF" trouxe também negócios
//    da cidade de mesmo nome noutro estado, a ~400 km, e a caixa derivada se esticou até lá,
//    levando as células a varrer tudo no meio. No Brasil o nome do município não se repete
//    dentro do mesmo estado, então o estado do endereço separa os dois.
// 2. A chave da falha de um lugar no diário é o começo do hash do id; quando esse começo sai só
//    com algarismos, o diário o toma por telefone e recusa, e a busca inteira caía.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { garimpar, garimparComEtapas } from '../../src/app/motor.mjs'
import { caixaDosResultados } from '../../src/dominio/consultas.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo, consumirComErro } from '../auxiliares/falsos.mjs'
import {
  CIDADE, UF, CONSULTA_DA_CIDADE, criarFetchDoMapa, responderComoOMapa, lugaresDaFixtura, paginaDeLista, variar
} from '../auxiliares/mapa-falso.mjs'

const CENTRO = { lat: -24.473261, lng: -49.024441 }
const [MOLDE] = lugaresDaFixtura('lista-pequena.txt')

/**
 * Um lugar inventado com endereço completo.
 * @param {string} id
 * @param {{ lat: number, lng: number, uf: string | null }} onde
 */
function lugar (id, { lat, lng, uf }) {
  const novo = variar(MOLDE, { id, lat, lng, cidade: CIDADE })
  novo[18] = uf === null ? 'Rua Exemplo, 10 - Centro' : `Rua Exemplo, 10 - Centro, ${CIDADE} - ${uf}, 00000-000`
  return novo
}

const DAQUI = [
  lugar('n1', { lat: CENTRO.lat - 0.004, lng: CENTRO.lng - 0.003, uf: UF }),
  lugar('n2', { lat: CENTRO.lat, lng: CENTRO.lng, uf: UF }),
  lugar('n3', { lat: CENTRO.lat + 0.004, lng: CENTRO.lng + 0.003, uf: UF })
]
// a homônima, noutro estado, a uns 400 km
const DE_LA = [
  lugar('h1', { lat: -22.80, lng: -43.40, uf: 'RJ' }),
  lugar('h2', { lat: -22.79, lng: -43.41, uf: 'RJ' }),
  lugar('h3', { lat: -22.81, lng: -43.39, uf: 'RJ' })
]

/** @param {any[][]} base @param {string} pasta */
function montar (pasta, base) {
  const relogio = criarRelogioFalso()
  const mapa = criarFetchDoMapa((/** @type {URL} */ url) => {
    const q = url.searchParams.get('q') ?? ''
    if (url.pathname !== '/search' || q === CONSULTA_DA_CIDADE) return responderComoOMapa(url)
    const pagina = Number(/!8i(\d+)/.exec(url.searchParams.get('pb') ?? '')?.[1] ?? 0) / 20
    return { status: 200, texto: paginaDeLista(q.includes(' em ') && pagina === 0 ? base : [], q) }
  })
  const opcoes = { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, saida: pasta, fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5) }
  return { relogio, mapa, opcoes }
}


describe('a cidade homônima de outro estado', () => {
  it('não estica a caixa: os dela saem fora da área, e as células olham só a cidade pedida', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, [...DAQUI, ...DE_LA])
      const { erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      const marca = Object.fromEntries(fim.negocios.map((/** @type {any} */ n) => [n.id, n.naArea]))
      assert.deepEqual(marca, { n1: true, n2: true, n3: true, h1: false, h2: false, h3: false })
      const celulas = mapa.pedidos.filter((p) => p.caminho === '/search' && p.q === 'padaria')
      assert.equal(celulas.length, 4)
      for (const p of celulas) {
        const [, lng, lat] = /!2d([^!]+)!3d([^!]+)/.exec(p.pb ?? '') ?? []
        assert.ok(Math.abs(Number(lat) - CENTRO.lat) < 0.05 && Math.abs(Number(lng) - CENTRO.lng) < 0.05, 'a célula fica perto da cidade pedida')
      }
    })
  })

  it('na caixa, o estado do endereço manda; o endereço sem estado vale pelo nome da cidade', () => {
    const negocio = (/** @type {string} */ id, /** @type {number} */ lat, /** @type {number} */ lng, /** @type {string} */ endereco) => /** @type {any} */ ({
      id, coordenadas: { lat, lng }, cidadeDoEndereco: 'Cidade Exemplo', endereco
    })
    const centro = { lat: -23.5, lng: -46.6 }
    const lugares = [
      negocio('a', -23.50, -46.60, 'Rua Exemplo, 1 - Centro, Cidade Exemplo - SP, 00000-000'),
      negocio('b', -23.52, -46.64, 'Rua Exemplo, 2 - Centro, Cidade Exemplo - SP'),
      negocio('c', -23.48, -46.58, 'Rua Exemplo, 3'),
      negocio('d', -5.0, -40.0, 'Rua Exemplo, 4 - Centro, Cidade Exemplo - CE, 00000-000')
    ]
    const caixa = caixaDosResultados(lugares, 'Cidade Exemplo', centro, 'SP')
    assert.ok(caixa.minLat > -23.6 && caixa.maxLat < -23.4 && caixa.minLng > -46.7 && caixa.maxLng < -46.5, 'a do outro estado fica fora')
    const semEstado = caixaDosResultados(lugares, 'Cidade Exemplo', centro)
    assert.ok(semEstado.maxLat > -23.4, 'sem o estado pedido, todos os do nome contam, como antes')
  })
})

describe('a chave da falha de um lugar no diário', () => {
  it('o lugar cujo hash começa só com algarismos não derruba a busca, e a falha entra com o prefixo', async () => {
    const id = 'lugar-inventado-1093'
    const hash = createHash('sha1').update(id).digest('hex').slice(0, 16)
    assert.match(hash, /^\d+$/, 'o caso precisa continuar sendo o de algarismos')
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, [...DAQUI, lugar(id, { lat: CENTRO.lat, lng: CENTRO.lng + 0.001, uf: UF })])
      const quebra = { nome: 'site', concorrencia: 1, aceita: () => true, processar: async (/** @type {any} */ n) => { if (n.id === id) throw new Error('falha inventada') } }
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [quebra] }))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.ok(fim.negocios.some((/** @type {any} */ n) => n.id === id))
      const diario = (await readFile(join(pasta, 'diario.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l))
      assert.deepEqual(diario.filter((l) => l.tipo === 'falha').map((l) => l.chave), [`l-${hash}`])
    })
  })
})
