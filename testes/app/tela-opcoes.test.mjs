// O formulário da tela vira as opções do motor: só os campos que a tela oferece, cada um
// com o tipo certo. O resto (a UF que não existe, o filtro de chave desconhecida) quem
// confere é o motor. O que só os testes usam, ou o que muda para onde o motor vai, nunca
// entra pelo navegador.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { nomeDaPasta, nomeValido, opcoesDaTela } from '../../src/app/tela/opcoes.mjs'

const BASE = { cidade: 'Cidade Inventada', uf: 'SP', ramos: ['padaria'] }

describe('as opções da tela', () => {
  it('o formulário mínimo vira as opções do motor, com os padrões da tela', () => {
    assert.deepEqual(opcoesDaTela(BASE), { cidade: 'Cidade Inventada', uf: 'SP', ramos: ['padaria'], filtro: {} })
  })

  it('os filtros e as opções passam como vieram', () => {
    const corpo = {
      ...BASE,
      filtro: { semSite: true, notaMinima: 4, ramos: ['padaria'] },
      area: false,
      lerSite: false,
      lerForaDaArea: true,
      instagram: false,
      posts: 0,
      csv: true
    }
    assert.deepEqual(opcoesDaTela(corpo), corpo)
  })

  it('o filtro sem site próprio, que o formulário oferece, passa como veio', () => {
    const corpo = { ...BASE, filtro: { semSiteProprio: true } }
    assert.deepEqual(opcoesDaTela(corpo), corpo)
  })

  it('o que muda para onde o motor vai, ou o que só os testes usam, é recusado', () => {
    for (const chave of ['fetch', 'permitirRedeLocal', 'enderecos', 'ritmo', 'saida', 'raiz', 'sinal', 'caixa', 'centro', 'arrobas', 'controleInstagram', 'doZero', '__proto__', 'constructor']) {
      const corpo = JSON.parse(`{"cidade":"C","uf":"SP","ramos":["a"],${JSON.stringify(chave)}:1}`)
      assert.throws(() => opcoesDaTela(corpo), { codigo: 'ENTRADA_INVALIDA' }, chave)
    }
  })

  it('o tipo torto de cada campo é recusado antes do motor', () => {
    const tortos = [
      null, [], 'texto',
      { ...BASE, cidade: 3 },
      { ...BASE, uf: ['SP'] },
      { ...BASE, ramos: 'padaria' },
      { ...BASE, ramos: [1] },
      { ...BASE, ramos: Array.from({ length: 51 }, (_, i) => `r${i}`) },
      { ...BASE, filtro: [] },
      { ...BASE, filtro: 'sem-site' },
      { ...BASE, area: 'sim' },
      { ...BASE, posts: '3' },
      { ...BASE, csv: 1 }
    ]
    for (const corpo of tortos) assert.throws(() => opcoesDaTela(corpo), { codigo: 'ENTRADA_INVALIDA' }, JSON.stringify(corpo))
    for (const campo of ['cidade', 'uf', 'ramos']) {
      const sem = { ...BASE }
      delete sem[/** @type {keyof typeof sem} */ (campo)]
      assert.throws(() => opcoesDaTela(sem), { codigo: 'ENTRADA_INVALIDA', message: new RegExp(`"${campo}"`) }, campo)
    }
  })

  it('a pasta da busca da tela tem a UF, a cidade sem acento e o instante', () => {
    assert.equal(nomeDaPasta('São João d\'Aliança', 'go', new Date(Date.UTC(2026, 10, 25, 14, 32, 7))), 'go-sao-joao-d-alianca-20261125-143207')
    assert.equal(nomeDaPasta('  ', 'SP', new Date(Date.UTC(2026, 0, 2, 3, 4, 5))), 'sp-busca-20260102-030405')
  })

  it('o nome de pasta que vem do navegador não sai da pasta de saída', () => {
    for (const nome of ['sp-barra-do-chapeu', 'go-sao-joao-20261125-143207', 'Pasta_1.v2']) assert.equal(nomeValido(nome), true, nome)
    for (const nome of ['', '.', '..', '.cache', '../fora', 'a/b', 'a\\b', 'C:', '/abs', 'a'.repeat(121), 'nome com espaço', 'a\u0000b']) {
      assert.equal(nomeValido(nome), false, JSON.stringify(nome))
    }
  })
})
