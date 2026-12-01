// O que o motor faz quando algo dá errado de um jeito que ninguém previu, e quando o mapa não
// responde nem para achar o centro da cidade. Nos dois casos a busca fecha o que tem: o relatório
// e os negócios já lidos ficam gravados, e nada segue rodando depois que a trava da pasta sai.
// Só dado inventado, sem rede.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { garimparComEtapas } from '../../src/app/motor.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { consumirComErro } from '../auxiliares/falsos.mjs'
import { TRES_IDS, montarComTresLugares } from '../auxiliares/mapa-falso.mjs'




/** @param {string} pasta @param {string} arquivo */
const ler = (pasta, arquivo) => readFile(join(pasta, arquivo), 'utf8')
/** @param {string} texto */
const linhas = (texto) => texto.split('\n').filter(Boolean).map((l) => JSON.parse(l))
const vezes = (/** @type {number} */ n) => new Promise((resolver) => { let i = 0; const passo = () => (++i >= n ? resolver(undefined) : setImmediate(passo)); setImmediate(passo) })

describe('o erro inesperado no meio da busca', () => {
  it('fecha o que tem: relatório com o motivo erro, os negócios lidos gravados, e o erro sobe a quem chamou', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      /** @type {string[]} */
      const chamadas = []
      const conta = { nome: 'conta', concorrencia: 1, aceita: () => true, processar: async (/** @type {any} */ n) => { chamadas.push(n.id); await vezes(3) } }
      const quebra = { nome: 'quebra', concorrencia: 1, aceita: (/** @type {any} */ n) => { if (n.id === TRES_IDS[1]) throw new Error('defeito inventado'); return true }, processar: async () => null }
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [conta, quebra] }))
      assert.equal(erro?.message, 'defeito inventado')
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['abortado', 'erro'], 'o fim sai com o relatório, e depois o erro sobe')
      const relatorio = JSON.parse(await ler(pasta, 'relatorio.json'))
      assert.deepEqual([relatorio.veredito, relatorio.motivo], ['abortado', 'erro'])
      assert.deepEqual(linhas(await ler(pasta, 'negocios.jsonl')).map((n) => n.id).sort(), TRES_IDS)
      assert.deepEqual(chamadas, [TRES_IDS[0]], 'a fila do que ainda esperava foi cancelada')
    })
  })

  it('o que estava em voo termina sem alimentar a etapa seguinte', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      /** @type {string[]} */
      const seguinte = []
      const conta = { nome: 'conta', concorrencia: 1, aceita: () => true, processar: async () => { await vezes(3); return null } }
      const depois = { nome: 'depois', depoisDe: 'conta', concorrencia: 1, aceita: () => true, processar: async (/** @type {any} */ n) => { seguinte.push(n.id); return null } }
      const quebra = { nome: 'quebra', concorrencia: 1, aceita: (/** @type {any} */ n) => { if (n.id === TRES_IDS[1]) throw new Error('defeito inventado'); return true }, processar: async () => null }
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [conta, depois, quebra] }))
      assert.equal(erro?.message, 'defeito inventado')
      assert.equal(fim.relatorio.motivo, 'erro')
      assert.deepEqual(seguinte, [], 'depois do erro, nada segue para a etapa seguinte')
    })
  })

  it('nada roda depois que a trava da pasta sai', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      /** @type {string[]} */
      const semTrava = []
      let chamadas = 0
      const conta = {
        nome: 'conta', concorrencia: 1, aceita: () => true,
        processar: async () => { chamadas += 1; await vezes(5); if (!existsSync(join(pasta, '.trava'))) semTrava.push('terminou sem trava') }
      }
      const quebra = { nome: 'quebra', concorrencia: 1, aceita: (/** @type {any} */ n) => { if (n.id === TRES_IDS[2]) throw new Error('defeito inventado'); return true }, processar: async () => null }
      const { erro } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [conta, quebra] }))
      assert.equal(erro?.message, 'defeito inventado')
      assert.equal(existsSync(join(pasta, '.trava')), false, 'a trava saiu')
      const antes = chamadas
      await vezes(20)
      assert.equal(chamadas, antes, 'depois da trava nada novo começou')
      assert.deepEqual(semTrava, [], 'o que estava em voo terminou antes da trava sair')
    })
  })

  it('o fecho que falha roda uma vez só: a falha sobe, sem um segundo fecho por cima', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      let motivos = 0
      const torta = { nome: 'torta', concorrencia: 1, aceita: () => true, processar: async () => null, motivo: () => { motivos += 1; throw new Error('fecho inventado') } }
      const { erro, eventos } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [torta] }))
      assert.equal(erro?.message, 'fecho inventado')
      assert.equal(motivos, 1)
      assert.deepEqual(eventos.filter((e) => e.tipo === 'fim'), [], 'nenhum fim com motivo erro sai de um segundo fecho')
      assert.equal(existsSync(join(pasta, 'relatorio.json')), false, 'o segundo fecho não gravou relatório por cima')
    })
  })
})

describe('o mapa que não responde para achar o centro da cidade', () => {
  it('sai parcial com o motivo, o relatório gravado, e sem lançar erro', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta, { centroFalha: true })
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [] }))
      assert.equal(erro, null)
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['parcial', 'mapa-sem-resposta'])
      assert.equal(fim.negocios.length, 0)
      const gravado = JSON.parse(await ler(pasta, 'relatorio.json'))
      assert.deepEqual([gravado.veredito, gravado.motivo], ['parcial', 'mapa-sem-resposta'])
    })
  })

  it('o defeito que ninguém previu na busca do centro sobe como erro, e não vira mapa sem resposta', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      const sorteio = () => { throw new TypeError('defeito inventado') }
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas({ ...opcoes, sorteio }, { etapas: [] }))
      assert.equal(erro?.message, 'defeito inventado')
      assert.equal(fim?.relatorio.motivo, 'erro')
    })
  })
})

describe('a cidade que o mapa não conhece', () => {
  it('é entrada inválida de quem chamou: o erro sobe, e não é um mapa sem resposta', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas({ ...opcoes, cidade: 'Cidade Que Não Existe' }, { etapas: [] }))
      assert.equal(erro?.codigo, 'ENTRADA_INVALIDA')
      assert.notEqual(fim?.relatorio.motivo, 'mapa-sem-resposta')
    })
  })
})
