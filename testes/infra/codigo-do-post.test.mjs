// A data do post tirada do código dele, sem pedido: o código é o id da mídia em base 64 (alfabeto
// A-Z a-z 0-9 - _), e o id leva o instante em milissegundos. Os códigos são inventados, com a
// forma dos de verdade: não abrem post nenhum.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { dataDoCodigo, instanteDoCodigo } from '../../src/infra/fontes/codigo-do-post.mjs'

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const ORIGEM = 1314220021721n

/**
 * O caminho inverso, só para o teste: monta o código de 11 letras de um instante.
 * @param {number} instante
 */
function codigoDe (instante) {
  let id = (BigInt(instante) - ORIGEM) << 23n
  let codigo = ''
  for (let i = 0; i < 11; i += 1) {
    codigo = ALFABETO[Number(id % 64n)] + codigo
    id /= 64n
  }
  return codigo
}

describe('o instante do código do post', () => {
  it('dá o instante exato, em milissegundos, dos códigos da fixtura', () => {
    assert.equal(dataDoCodigo('DfZiUnFDXsz'), '2026-11-06T11:48:50.659Z')
    assert.equal(dataDoCodigo('DfB_wAyOfxP'), '2026-10-28T08:24:13.117Z')
    assert.equal(dataDoCodigo('DfECTtf1EOX'), '2026-10-29T03:25:03.000Z')
    assert.equal(instanteDoCodigo('DfZiUnFDXsz'), Date.UTC(2026, 10, 6, 11, 48, 50, 659))
  })

  it('o código de um instante conhecido volta ao mesmo instante, em datas de antes e de depois', () => {
    for (const instante of [Date.UTC(2012, 3, 9, 3, 4, 5, 6), Date.UTC(2019, 11, 31, 23, 59, 59, 999), Date.UTC(2026, 10, 8, 12, 0, 0, 0), Date.UTC(2035, 0, 1)]) {
      assert.equal(instanteDoCodigo(codigoDe(instante)), instante)
    }
  })

  it('o hífen e o sublinhado são os dois últimos símbolos do alfabeto, depois dos dígitos', () => {
    const base = /** @type {number} */ (instanteDoCodigo('BAAAAAAAAAA'))
    const comBarra = /** @type {number} */ (instanteDoCodigo('B-AAAAAAAAA'))
    const comSublinhado = /** @type {number} */ (instanteDoCodigo('B_AAAAAAAAA'))
    assert.ok(base < comBarra && comBarra < comSublinhado)
  })

  it('maiúscula vem antes de minúscula, e minúscula antes de dígito', () => {
    // a segunda letra pesa o bastante para ordenar e pouco para não passar do ano 2100
    const letra = (/** @type {string} */ c) => /** @type {number} */ (instanteDoCodigo(`D${c}AAAAAAAAA`))
    assert.ok(letra('A') < letra('B') && letra('Z') < letra('a') && letra('z') < letra('0') && letra('0') < letra('9'))
  })

  it('o que não é código de post é null: vazio, longo demais, símbolo fora do alfabeto, espaço, outro tipo', () => {
    // 'AAAAAAAAAAAB' tem doze letras e decodifica para um instante válido: só o tamanho o recusa
    for (const ruim of ['', 'DfZiUnFDXszX', 'AAAAAAAAAAAB', 'DfZi UnFDXs', 'DfZi+UnFDXs', 'DfZi/UnFDXs', 'DfZiUnFDXs=', 'ação1234567']) {
      assert.equal(instanteDoCodigo(ruim), null, `"${ruim}" devia ser null`)
      assert.equal(dataDoCodigo(ruim), null)
    }
    assert.equal(instanteDoCodigo(/** @type {any} */ (null)), null)
    assert.equal(instanteDoCodigo(/** @type {any} */ (12345)), null)
  })

  it('o id zero e o instante depois do ano 2100 não são de post', () => {
    assert.equal(instanteDoCodigo('AAAAAAAAAAA'), null)
    assert.equal(instanteDoCodigo(codigoDe(Date.UTC(2100, 0, 2))), null)
    assert.notEqual(instanteDoCodigo(codigoDe(Date.UTC(2099, 11, 31))), null)
  })

  it('um código curto também vale (id menor, instante logo depois da origem)', () => {
    const curto = instanteDoCodigo('BAAAA')
    assert.ok(curto !== null && curto >= Number(ORIGEM) && curto < Date.UTC(2012, 0, 1))
  })
})
