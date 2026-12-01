// A falha de uma etapa do motor (o site, o Instagram) e o rastro que ela deixa. A etapa que falha
// num negócio não derruba a busca, e agora diz qual negócio e por quê: uma linha `falha` no
// diário (a fila morta, com dono: quem roda) e uma linha de log com o id do negócio (a mesma
// chave em hash do diário) e o código do erro, sem a mensagem, que pode carregar dado. Só dado
// inventado, sem rede.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { garimparComEtapas } from '../../src/app/motor.mjs'
import { chaveDoDiario } from '../../src/infra/diario.mjs'
import { ErroGarimpo, CODIGOS } from '../../src/compartilhado/erros.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { consumirComErro } from '../auxiliares/falsos.mjs'
import { TRES_IDS, montarComTresLugares } from '../auxiliares/mapa-falso.mjs'

const MENSAGEM_DO_ERRO = 'mensagem inventada que não pode sair no log'

/** A chave do diário de um negócio, calculada sem o código sob teste. @param {string} id */
const chaveEsperada = (id) => `l-${createHash('sha1').update(id).digest('hex').slice(0, 16)}`


/** @param {string} nome @param {(negocio: any) => unknown} processar */
const etapa = (nome, processar) => ({ nome, concorrencia: 1, aceita: () => true, processar: async (/** @type {any} */ n) => processar(n) })


/** @param {string} pasta @param {string} arquivo */
const linhas = async (pasta, arquivo) => (await readFile(join(pasta, arquivo), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l))

describe('a etapa que falha num negócio', () => {
  it('as chaves de teste são as que valem: o hash do id não tem oito algarismos seguidos, que o log descartaria', () => {
    for (const id of TRES_IDS) assert.doesNotMatch(chaveEsperada(id), /\d{8}/, `${id} cairia na regra do log`)
    assert.equal(chaveDoDiario('l', TRES_IDS[0]), chaveEsperada(TRES_IDS[0]))
  })

  it('vira uma linha falha no diário, com a chave do negócio em hash e o nome da etapa, e a busca segue', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa('site', () => { throw new Error(MENSAGEM_DO_ERRO) })] }))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.etapas.siteFalhas, 3)
      assert.equal(fim.relatorio.veredito, 'completo')
      const falhas = (await linhas(pasta, 'diario.jsonl')).filter((l) => l.tipo === 'falha' && l.estado === 'site')
      assert.deepEqual(falhas.map((l) => l.chave).sort(), TRES_IDS.map(chaveEsperada).sort())
      assert.ok(!(await readFile(join(pasta, 'diario.jsonl'), 'utf8')).includes(MENSAGEM_DO_ERRO), 'o diário guarda só ids e estados')
    })
  })

  it('vira uma linha de log com o id do negócio e o código do erro, e nunca a mensagem', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      const processar = (/** @type {any} */ n) => {
        if (n.id === TRES_IDS[0]) throw new ErroGarimpo(CODIGOS.FORMATO_MUDOU, MENSAGEM_DO_ERRO)
        throw new Error(MENSAGEM_DO_ERRO)
      }
      await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa('site', processar)] }))
      const log = await linhas(pasta, 'log.jsonl')
      const falhas = log.filter((l) => l.evento === 'motor.etapa_falhou')
      assert.equal(falhas.length, 3)
      assert.ok(falhas.every((l) => l.etapa === 'site'))
      assert.deepEqual(falhas.map((l) => [l.negocioId, l.codigo]).sort(), [
        [chaveEsperada(TRES_IDS[0]), 'formato_mudou'], [chaveEsperada(TRES_IDS[1]), 'inesperado'], [chaveEsperada(TRES_IDS[2]), 'inesperado']
      ].sort())
      assert.ok(!(await readFile(join(pasta, 'log.jsonl'), 'utf8')).includes(MENSAGEM_DO_ERRO), 'a mensagem do erro não vai para o log')
    })
  })

  it('o diário que não aceita a linha não derruba a busca: o log diz, e a busca termina', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montarComTresLugares(pasta)
      // o nome da etapa vira o estado da linha, e o diário só aceita rótulo
      const { erro, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa('Etapa Sem Rótulo', () => { throw new Error('x') })] }))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'completo')
      const log = await linhas(pasta, 'log.jsonl')
      assert.equal(log.filter((l) => l.evento === 'motor.diario_falhou').length, 3)
      assert.equal((await linhas(pasta, 'diario.jsonl')).filter((l) => l.tipo === 'falha' && l.estado === 'Etapa Sem Rótulo').length, 0)
    })
  })
})
