// O ritmo por host: intervalo mínimo com variação de ±30%, concorrência por host
// e global, e o atraso que só cresce em erro. Relógio e sorteio falsos.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { criarRelogioFalso, sorteioFixo, comRazao, INICIO } from '../auxiliares/falsos.mjs'

const A = 'a.exemplo.invalid'
const B = 'b.exemplo.invalid'

/**
 * Pede `vezes` vezes seguidas num host e devolve o instante de início de cada uma.
 * @param {ReturnType<typeof criarRitmo>} ritmo
 * @param {ReturnType<typeof criarRelogioFalso>} relogio
 * @param {string} host
 * @param {Array<'ok' | 'falha'>} resultados
 */
async function sequencia (ritmo, relogio, host, resultados) {
  /** @type {number[]} */
  const inicios = []
  await relogio.rodar((async () => {
    for (const resultado of resultados) {
      const liberar = await ritmo.esperar(host)
      inicios.push(relogio.agora() - INICIO)
      liberar(resultado)
    }
  })())
  return inicios
}

describe('intervalo mínimo por host', () => {
  it('o primeiro pedido sai na hora e os seguintes esperam o intervalo', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    assert.deepEqual(await sequencia(ritmo, relogio, A, ['ok', 'ok', 'ok']), [0, 1000, 2000])
  })

  it('a variação vai de menos 30% a mais 30%, sorteada a cada pedido', async () => {
    const relogio = criarRelogioFalso()
    // o sorteio de cada pedido define o intervalo que vem DEPOIS dele
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0, 1, 0.5), intervaloMs: 1000 })
    assert.deepEqual(await sequencia(ritmo, relogio, A, ['ok', 'ok', 'ok', 'ok']), [0, 700, 2000, 3000])
  })

  it('cada host tem o seu relógio de intervalo', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    await relogio.rodar(ritmo.esperar(A).then((liberar) => liberar('ok')))
    const inicioDeB = await relogio.rodar(ritmo.esperar(B).then((liberar) => { liberar('ok'); return relogio.agora() - INICIO }))
    assert.equal(inicioDeB, 0)
  })

  it('um host pode ter intervalo e concorrência próprios', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({
      relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000, hosts: { [B]: { intervaloMs: 5000 } }
    })
    assert.deepEqual(await sequencia(ritmo, relogio, B, ['ok', 'ok']), [0, 5000])
    assert.equal(ritmo.intervaloAtual(A), 1000)
    assert.equal(ritmo.intervaloAtual(B), 5000)
  })

  it('o pedido que chega depois do intervalo não espera mais nada', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    await relogio.rodar(ritmo.esperar(A).then((liberar) => liberar('ok')))
    relogio.avancar(5000)
    const antes = relogio.dormidas.length
    await relogio.rodar(ritmo.esperar(A).then((liberar) => liberar('ok')))
    assert.equal(relogio.agora() - INICIO, 5000)
    assert.ok(relogio.dormidas.slice(antes).every((ms) => ms === 0), 'não deveria ter dormido')
  })
})

describe('concorrência', () => {
  it('por host: um por vez por padrão, e o seguinte entra quando o primeiro libera', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
    const primeiro = await relogio.rodar(ritmo.esperar(A))
    let segundoEntrou = false
    const segundo = ritmo.esperar(A).then((liberar) => { segundoEntrou = true; return liberar })
    await relogio.soltar()
    assert.equal(segundoEntrou, false)
    primeiro('ok')
    await relogio.soltar()
    assert.equal(segundoEntrou, true)
    ;(await segundo)('ok')
  })

  it('por host, com concorrência 2 entram dois juntos e o terceiro espera', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0, concorrenciaPorHost: 2 })
    const p1 = await relogio.rodar(ritmo.esperar(A))
    await relogio.rodar(ritmo.esperar(A))
    let terceiro = false
    ritmo.esperar(A).then(() => { terceiro = true })
    await relogio.soltar()
    assert.equal(terceiro, false)
    p1('ok')
    await relogio.soltar()
    assert.equal(terceiro, true)
  })

  it('global: o teto vale para todos os hosts juntos', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0, concorrenciaGlobal: 2 })
    const a = await relogio.rodar(ritmo.esperar(A))
    await relogio.rodar(ritmo.esperar(B))
    let terceiro = false
    ritmo.esperar('c.exemplo.invalid').then(() => { terceiro = true })
    await relogio.soltar()
    assert.equal(terceiro, false)
    a('ok')
    await relogio.soltar()
    assert.equal(terceiro, true)
  })

  it('liberar duas vezes não devolve duas vagas', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
    const liberar = await relogio.rodar(ritmo.esperar(A))
    liberar('ok')
    liberar('ok')
    await relogio.rodar(ritmo.esperar(A))
    let segundo = false
    ritmo.esperar(A).then(() => { segundo = true })
    await relogio.soltar()
    assert.equal(segundo, false)
  })
})

describe('cancelamento', () => {
  it('sinal já abortado recusa na hora', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    const razao = new Error('parou')
    await assert.rejects(relogio.rodar(ritmo.esperar(A, AbortSignal.abort(razao))), comRazao(razao))
  })

  it('cancelar na fila do host não segura a vaga de ninguém', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
    const primeiro = await relogio.rodar(ritmo.esperar(A))
    const controle = new AbortController()
    const espera = ritmo.esperar(A, controle.signal)
    const razao = new Error('cancelado')
    controle.abort(razao)
    await assert.rejects(espera, comRazao(razao))
    primeiro('ok')
    const terceiro = await relogio.rodar(ritmo.esperar(A))
    terceiro('ok')
  })

  it('cancelar durante a espera do intervalo devolve a vaga do host', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    await relogio.rodar(ritmo.esperar(A).then((liberar) => liberar('ok')))
    const controle = new AbortController()
    const espera = ritmo.esperar(A, controle.signal)
    await relogio.soltar()
    const razao = new Error('cancelado')
    controle.abort(razao)
    await assert.rejects(espera, comRazao(razao))
    const depois = await relogio.rodar(ritmo.esperar(A))
    depois('ok')
  })

  it('cancelar na fila global também limpa a fila', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0, concorrenciaGlobal: 1 })
    const dono = await relogio.rodar(ritmo.esperar(A))
    const controle = new AbortController()
    const espera = ritmo.esperar(B, controle.signal)
    await relogio.soltar()
    controle.abort(new Error('cancelado'))
    await assert.rejects(espera)
    dono('ok')
    const proximo = await relogio.rodar(ritmo.esperar(B))
    proximo('ok')
  })
})

describe('o atraso adaptativo', () => {
  it('em erro o intervalo dobra, até oito vezes o base', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    const vistos = [ritmo.intervaloAtual(A)]
    for (let i = 0; i < 5; i += 1) {
      await relogio.rodar(ritmo.esperar(A).then((liberar) => liberar('falha')))
      vistos.push(ritmo.intervaloAtual(A))
    }
    assert.deepEqual(vistos, [1000, 2000, 4000, 8000, 8000, 8000])
  })

  it('o pedido seguinte a um erro já espera o intervalo novo', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    assert.deepEqual(await sequencia(ritmo, relogio, A, ['falha', 'falha', 'ok']), [0, 2000, 6000])
  })

  it('dez sucessos seguidos fazem o intervalo voltar um degrau, não de uma vez', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    await sequencia(ritmo, relogio, A, ['falha', 'falha', 'falha'])
    assert.equal(ritmo.intervaloAtual(A), 8000)
    await sequencia(ritmo, relogio, A, Array(9).fill('ok'))
    assert.equal(ritmo.intervaloAtual(A), 8000)
    await sequencia(ritmo, relogio, A, ['ok'])
    assert.equal(ritmo.intervaloAtual(A), 4000)
    await sequencia(ritmo, relogio, A, Array(20).fill('ok'))
    assert.equal(ritmo.intervaloAtual(A), 1000)
    await sequencia(ritmo, relogio, A, Array(10).fill('ok'))
    assert.equal(ritmo.intervaloAtual(A), 1000)
  })

  it('um erro no meio zera a contagem dos sucessos', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    await sequencia(ritmo, relogio, A, ['falha', 'falha'])
    assert.equal(ritmo.intervaloAtual(A), 4000)
    await sequencia(ritmo, relogio, A, [...Array(9).fill('ok'), 'falha', ...Array(9).fill('ok')])
    assert.equal(ritmo.intervaloAtual(A), 8000)
    await sequencia(ritmo, relogio, A, ['ok'])
    assert.equal(ritmo.intervaloAtual(A), 4000)
  })

  it('o atraso de um host não muda o de outro', async () => {
    const relogio = criarRelogioFalso()
    const ritmo = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 1000 })
    await sequencia(ritmo, relogio, A, ['falha'])
    assert.equal(ritmo.intervaloAtual(A), 2000)
    assert.equal(ritmo.intervaloAtual(B), 1000)
  })
})
