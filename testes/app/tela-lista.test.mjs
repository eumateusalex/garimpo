// A lista da tela, sem navegador: cada ordem na direção que serve a quem procura cliente, quem
// não tem o valor no fim, o empate na ordem de chegada; e a busca dentro da lista, sem acento,
// sem caixa e pelo telefone de qualquer jeito que se digite.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { ORDENS, casa, dizerListaVazia, dizerNadaAchado, normalizar, ordenar } from '../../src/app/tela/pagina/lista.mjs'
import { ARROBAS, DOMINIOS, NOMES, TELEFONES } from '../fixturas/inventados.mjs'

const lista = [
  { id: 'a', nome: 'Água Exemplo', nota: 4.5, avaliacoes: 10, distanciaKm: 3, perfil: { estado: 'lido', arroba: ARROBAS[0], seguidores: 900 } },
  { id: 'b', nome: 'banca Exemplo', nota: 4.9, avaliacoes: 2, distanciaKm: null, perfil: { estado: 'nao-existe', arroba: ARROBAS[1] } },
  { id: 'c', nome: 'Casa Exemplo 10', nota: 4.5, avaliacoes: 80, distanciaKm: 0.4 },
  { id: 'd', nome: 'Casa Exemplo 9', avaliacoes: 0, distanciaKm: 1.2, perfil: { estado: 'lido', arroba: ARROBAS[3], seguidores: 15_000 } }
]
const ids = lista.map((n) => n.id)
const negocios = new Map(lista.map((n) => [n.id, n]))

describe('a ordem da lista', () => {
  it('a de chegada e a desconhecida devolvem a mesma ordem, numa lista nova', () => {
    const chegada = ordenar(ids, negocios, 'chegada')
    assert.deepEqual(chegada, ids)
    assert.notEqual(chegada, ids)
    assert.deepEqual(ordenar(ids, negocios, 'inventada'), ids)
  })

  it('a nota: maior primeiro, o empate desfeito por mais avaliações, sem nota no fim', () => {
    assert.deepEqual(ordenar(ids, negocios, 'nota'), ['b', 'c', 'a', 'd'])
  })

  it('as avaliações e os seguidores: maior primeiro; o perfil que não foi lido não tem seguidores', () => {
    assert.deepEqual(ordenar(ids, negocios, 'avaliacoes'), ['c', 'a', 'b', 'd'])
    assert.deepEqual(ordenar(ids, negocios, 'seguidores'), ['d', 'a', 'b', 'c'])
  })

  it('a distância: menor primeiro, sem distância no fim', () => {
    assert.deepEqual(ordenar(ids, negocios, 'distancia'), ['c', 'd', 'a', 'b'])
  })

  it('o nome: de A a Z sem olhar acento nem caixa, e o número como número', () => {
    assert.deepEqual(ordenar(ids, negocios, 'nome'), ['a', 'b', 'd', 'c'])
  })

  it('o empate e os que não têm valor ficam na ordem de chegada', () => {
    const iguais = new Map([['x', { nota: 4 }], ['y', { nota: 4 }], ['z', {}], ['w', {}]])
    assert.deepEqual(ordenar(['x', 'y', 'z', 'w'], iguais, 'nota'), ['x', 'y', 'z', 'w'])
    assert.deepEqual(ordenar(['z', 'x', 'w', 'y'], iguais, 'distancia'), ['z', 'x', 'w', 'y'])
    const mesmoNome = new Map([['p', { nome: 'Igual' }], ['q', { nome: 'igual' }]])
    assert.deepEqual(ordenar(['p', 'q'], mesmoNome, 'nome'), ['p', 'q'])
  })

  it('toda ordem tem rótulo e direção', () => {
    for (const [chave, ordem] of Object.entries(ORDENS)) {
      assert.ok(ordem.rotulo.length > 0, chave)
      assert.ok(ordem.direcao === 1 || ordem.direcao === -1, chave)
    }
  })
})

describe('a busca dentro da lista', () => {
  const n = {
    nome: NOMES[2],
    ramos: ['padaria'],
    categorias: ['Confeitaria artesanal'],
    endereco: 'Rua Inventada, 10',
    telefone: { cru: TELEFONES[7] },
    site: { url: `https://${DOMINIOS[0]}` },
    arrobaApontada: { arroba: ARROBAS[4] }
  }

  it('o vazio casa com todos', () => {
    assert.equal(casa(n, ''), true)
    assert.equal(casa(n, '   '), true)
  })

  it('casa no nome, no ramo, na categoria, no endereço, no @ e no site, sem acento e sem caixa', () => {
    assert.equal(casa(n, NOMES[2].toUpperCase()), true)
    assert.equal(casa(n, 'PADARIA'), true)
    assert.equal(casa(n, 'confeitaria  ARTESANAL'), true)
    assert.equal(casa(n, 'rua inventada'), true)
    assert.equal(casa(n, `@${ARROBAS[4]}`), true)
    assert.equal(casa(n, DOMINIOS[0]), true)
    assert.equal(casa({ nome: 'Pão de Açúcar Exemplo' }, 'pao de acucar'), true)
    assert.equal(casa(n, 'marcenaria'), false)
  })

  it('casa no telefone pelos dígitos, com ou sem a pontuação, a partir de três', () => {
    const digitos = TELEFONES[7].replace(/\D/g, '')
    assert.equal(casa(n, digitos.slice(-4)), true)
    assert.equal(casa(n, TELEFONES[7]), true)
    assert.equal(casa(n, '(11) 90000'), true)
    assert.equal(casa(n, '11'), false, 'dois dígitos é pouco: casaria com quase todo telefone')
    assert.equal(casa(n, 'inventada, 10'), true, 'o texto com número casa pelo texto')
    assert.equal(casa(n, 'padaria 0007'), false, 'texto e número juntos não viram busca de telefone')
    assert.equal(casa({ nome: 'Sem Telefone' }, '9000'), false)
  })

  it('a normalização tira acento, caixa e espaço sobrando', () => {
    assert.equal(normalizar('  Ação   Ótima '), 'acao otima')
    assert.equal(normalizar(null), '')
  })
})

describe('a mensagem de nada achado', () => {
  it('diz quem esconde: a procura, o filtro, ou o filtro com casamentos fora dele', () => {
    assert.equal(dizerNadaAchado({ termo: '', soFiltro: true, foraDoFiltro: 0 }), 'Nenhum negócio passou no filtro.')
    assert.equal(dizerNadaAchado({ termo: ' Salao ', soFiltro: false, foraDoFiltro: 0 }), 'Nada na lista casa com “Salao”.')
    assert.equal(dizerNadaAchado({ termo: 'Salao', soFiltro: true, foraDoFiltro: 0 }), 'Nada na lista casa com “Salao”.')
    assert.equal(dizerNadaAchado({ termo: 'Salao', soFiltro: true, foraDoFiltro: 1 }), 'Nenhum no filtro casa com “Salao”. Fora dele, 1 casa.')
    assert.equal(dizerNadaAchado({ termo: 'Salao', soFiltro: true, foraDoFiltro: 1200 }), 'Nenhum no filtro casa com “Salao”. Fora dele, 1.200 casam.')
  })
})

describe('a lista vazia', () => {
  it('com a busca rodando, diz que procura, sem botão', () => {
    assert.deepEqual(dizerListaVazia({ rodando: true, relatorio: null }), { texto: 'Procurando no mapa. Cada negócio entra aqui assim que aparece.', novaBusca: false })
  })

  it('a busca completa sem negócio diz isso e oferece uma busca nova', () => {
    assert.deepEqual(dizerListaVazia({ rodando: false, relatorio: { veredito: 'completo' } }), { texto: 'A busca terminou sem nenhum negócio. Tente outros ramos ou uma cidade vizinha.', novaBusca: true })
  })

  it('a busca que parou antes, ou sem relatório, diz que parou e também oferece uma busca nova', () => {
    const esperado = { texto: 'A busca parou antes de achar um negócio.', novaBusca: true }
    assert.deepEqual(dizerListaVazia({ rodando: false, relatorio: { veredito: 'abortado', motivo: 'cancelado' } }), esperado)
    assert.deepEqual(dizerListaVazia({ rodando: false, relatorio: null }), esperado)
  })

  it('o fim que chegou antes do encerramento já diz o resultado', () => {
    assert.equal(dizerListaVazia({ rodando: true, relatorio: { veredito: 'completo' } }).texto, 'A busca terminou sem nenhum negócio. Tente outros ramos ou uma cidade vizinha.')
  })
})
