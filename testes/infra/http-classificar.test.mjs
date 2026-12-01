// Como uma resposta vira ok, bloqueio, retentar ou formato. Quem chama passa os
// marcadores da fonte: o que precisa existir e o que denuncia página de
// verificação, de login ou casca.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { classificar } from '../../src/infra/http/classificar.mjs'

const MARCADORES = {
  positivo: '"resultados":',
  bloqueio: ['Verifique que você não é um robô', /entrar para continuar/i, 'id="casca-vazia"']
}

/** @param {number} status @param {string} [texto] @param {Record<string, string>} [cabecalhos] */
const resposta = (status, texto = '', cabecalhos = {}) => ({ status, texto, cabecalhos })

describe('pelo status', () => {
  for (const status of [429, 403]) {
    it(`${status} é bloqueio, com ou sem marcadores`, () => {
      assert.equal(classificar(resposta(status, '{"resultados": []}'), MARCADORES), 'bloqueio')
      assert.equal(classificar(resposta(status)), 'bloqueio')
    })
  }

  for (const status of [500, 502, 503, 504, 599, 408]) {
    it(`${status} é para tentar de novo`, () => {
      assert.equal(classificar(resposta(status, '{"resultados": []}'), MARCADORES), 'retentar')
      assert.equal(classificar(resposta(status)), 'retentar')
    })
  }

  it('falha de rede (sem resposta) é para tentar de novo', () => {
    assert.equal(classificar(resposta(0)), 'retentar')
    // @ts-expect-error resposta sem status, de propósito
    assert.equal(classificar({ texto: '' }), 'retentar')
  })

  it('sem marcadores, qualquer outro status é uma resposta como outra qualquer', () => {
    for (const status of [200, 204, 301, 404, 410]) {
      assert.equal(classificar(resposta(status, 'qualquer coisa')), 'ok', String(status))
    }
  })
})

describe('pelos marcadores', () => {
  it('com o marcador positivo e nada de bloqueio, é ok', () => {
    assert.equal(classificar(resposta(200, '{"resultados": [1]}'), MARCADORES), 'ok')
  })

  it('sem o marcador positivo, o formato mudou: nunca "não achei nada"', () => {
    assert.equal(classificar(resposta(200, '{"outra": []}'), MARCADORES), 'formato')
    assert.equal(classificar(resposta(200, ''), MARCADORES), 'formato')
  })

  it('o marcador positivo pode ser expressão regular', () => {
    assert.equal(classificar(resposta(200, 'perfil 123'), { positivo: /perfil \d+/ }), 'ok')
    assert.equal(classificar(resposta(200, 'perfil'), { positivo: /perfil \d+/ }), 'formato')
  })

  it('status fora do 2xx também precisa do marcador positivo quando ele é exigido', () => {
    assert.equal(classificar(resposta(404, 'não encontrado'), MARCADORES), 'formato')
    assert.equal(classificar(resposta(404, '{"resultados": []}'), MARCADORES), 'ok')
  })

  it('página de verificação com o marcador positivo junto ainda é bloqueio', () => {
    const texto = '{"resultados": []} Verifique que você não é um robô'
    assert.equal(classificar(resposta(200, texto), MARCADORES), 'bloqueio')
  })

  it('página de login (expressão regular) e casca vazia viram bloqueio', () => {
    assert.equal(classificar(resposta(200, 'Faça login. ENTRAR PARA CONTINUAR'), MARCADORES), 'bloqueio')
    assert.equal(classificar(resposta(200, '<div id="casca-vazia"></div>'), MARCADORES), 'bloqueio')
  })

  it('o bloqueio vale mesmo quando a fonte não exige marcador positivo', () => {
    assert.equal(classificar(resposta(200, 'Verifique que você não é um robô'), { bloqueio: ['robô'] }), 'bloqueio')
  })

  it('redirecionamento para a página de login é bloqueio', () => {
    const r = resposta(302, '', { location: 'https://www.exemplo.invalid/entrar para continuar' })
    assert.equal(classificar(r, MARCADORES), 'bloqueio')
    assert.equal(classificar(resposta(302, '', { location: 'https://www.exemplo.invalid/outra' }), { bloqueio: ['/entrar'] }), 'ok')
  })

  it('os cabeçalhos podem vir como Headers, e a chave não depende da caixa', () => {
    const headers = new Headers({ Location: 'https://www.exemplo.invalid/entrar-agora' })
    assert.equal(classificar({ status: 302, texto: '', cabecalhos: headers }, { bloqueio: ['/entrar'] }), 'bloqueio')
    assert.equal(classificar(resposta(302, '', { LOCATION: '/entrar-agora' }), { bloqueio: ['/entrar'] }), 'bloqueio')
  })

  it('sem texto nem cabeçalhos a resposta ainda se classifica', () => {
    assert.equal(classificar({ status: 200 }, MARCADORES), 'formato')
    assert.equal(classificar({ status: 200 }), 'ok')
  })
})
