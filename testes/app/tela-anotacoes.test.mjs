// As anotações da tela: a situação e a nota de cada negócio moram no anotacoes.json da busca,
// voltam quando a busca abre, entram no CSV e no JSONL exportados e saem do arquivo quando
// ficam vazias. O pedido torto dá 400, o negócio de fora da busca dá 404, e o arquivo torto
// deixa a busca abrir sem anotações. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { SITUACOES, TETO_DA_NOTA, anotar, lerAnotacoes, pedidoDeAnotacao } from '../../src/app/tela/anotacoes.mjs'
import { abrirTela } from '../../src/app/tela/servidor.mjs'
import { comoCsv } from '../../src/infra/saida.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { CIDADE, UF, servirOMapa } from '../auxiliares/mapa-falso.mjs'
import { buscaContraOsFalsos, ouvir, pedir } from '../auxiliares/tela.mjs'

const BUSCA = { cidade: CIDADE, uf: UF, ramos: ['padaria'], area: false, lerSite: false, instagram: false }
const QUANDO = new Date('2026-11-30T12:00:00Z')

describe('anotações: o arquivo', () => {
  it('grava, junta o que falta com o que havia e tira a anotação que fica vazia', async () => {
    await comPasta(async (pasta) => {
      assert.deepEqual(await anotar(pasta, { id: 'a', situacao: 'contatado' }, QUANDO), { situacao: 'contatado', nota: '', em: QUANDO.toISOString() })
      assert.deepEqual(await anotar(pasta, { id: 'a', nota: '  ligar depois das 14h  ' }, QUANDO), { situacao: 'contatado', nota: 'ligar depois das 14h', em: QUANDO.toISOString() })
      await anotar(pasta, { id: 'b', situacao: 'descartado' }, QUANDO)
      const mapa = await lerAnotacoes(pasta)
      assert.deepEqual([...mapa.keys()].sort(), ['a', 'b'])
      assert.equal(await anotar(pasta, { id: 'b', situacao: null }, QUANDO), null)
      assert.deepEqual([...(await lerAnotacoes(pasta)).keys()], ['a'])
      const disco = JSON.parse(await readFile(join(pasta, 'anotacoes.json'), 'utf8'))
      assert.equal(disco.versao, 1)
      assert.deepEqual(Object.keys(disco.negocios), ['a'])
    })
  })

  it('a gravação que falha chega a quem pediu, e a fila da pasta segue para a próxima', async () => {
    await comPasta(async (raiz) => {
      const arquivo = join(raiz, 'nao-e-pasta')
      await writeFile(arquivo, 'x')
      await assert.rejects(anotar(arquivo, { id: 'a', nota: 'x' }, QUANDO))
      await assert.rejects(anotar(arquivo, { id: 'b', nota: 'y' }, QUANDO))
      assert.deepEqual(await anotar(raiz, { id: 'a', nota: 'x' }, QUANDO), { situacao: null, nota: 'x', em: QUANDO.toISOString() })
    })
  })

  it('gravações seguidas na mesma pasta não se perdem', async () => {
    await comPasta(async (pasta) => {
      await Promise.all(Array.from({ length: 12 }, (_, i) => anotar(pasta, { id: `n${i}`, nota: `nota ${i}` }, QUANDO)))
      assert.equal((await lerAnotacoes(pasta)).size, 12)
    })
  })

  it('arquivo torto, de outra versão ou com anotação de forma errada não derruba a leitura', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'anotacoes.json')
      assert.equal((await lerAnotacoes(pasta)).size, 0)
      await writeFile(arquivo, '{ torto')
      assert.equal((await lerAnotacoes(pasta)).size, 0)
      await writeFile(arquivo, JSON.stringify({ versao: 2, negocios: { a: { situacao: null, nota: 'x' } } }))
      assert.equal((await lerAnotacoes(pasta)).size, 0)
      await writeFile(arquivo, JSON.stringify({
        versao: 1,
        negocios: {
          boa: { situacao: 'fechado', nota: '', em: 'x' },
          'sem-em': { situacao: null, nota: 'só a nota' },
          situacaoInventada: { situacao: 'ganho', nota: '' },
          notaQueNaoETexto: { situacao: null, nota: 3 },
          notaLonga: { situacao: null, nota: 'x'.repeat(TETO_DA_NOTA + 1) },
          nula: null
        }
      }))
      const mapa = await lerAnotacoes(pasta)
      assert.deepEqual([...mapa.keys()].sort(), ['boa', 'sem-em'])
      assert.equal(mapa.get('sem-em')?.em, '')
    })
  })

  it('o pedido do navegador: só id, situação e nota, cada um na forma certa', () => {
    assert.deepEqual(pedidoDeAnotacao({ id: 'a', situacao: SITUACOES[0] }), { id: 'a', situacao: SITUACOES[0] })
    assert.deepEqual(pedidoDeAnotacao({ id: 'a', situacao: null, nota: '' }), { id: 'a', situacao: null, nota: '' })
    for (const torto of [null, [], 'a', { situacao: 'contatado' }, { id: '', nota: 'x' }, { id: 'a\nb', nota: 'x' }, { id: 'x'.repeat(201), nota: 'x' },
      { id: 'a' }, { id: 'a', situacao: 'ganho' }, { id: 'a', nota: 7 }, { id: 'a', nota: 'x'.repeat(TETO_DA_NOTA + 1) }, { id: 'a', nota: 'x', dono: 'y' }]) {
      assert.throws(() => pedidoDeAnotacao(torto), { codigo: 'ENTRADA_INVALIDA' }, JSON.stringify(torto)?.slice(0, 60))
    }
  })
})

describe('anotações: pela tela', () => {
  it('a rota grava, a busca aberta traz, e o CSV e o JSONL levam; o resto dá 400, 404 e 405', async () => {
    const mapa = await servirOMapa()
    try {
      await comPasta(async (raiz) => {
        const tela = await abrirTela({ garimpar: buscaContraOsFalsos({ mapa: mapa.endereco }), raiz })
        const base = `http://127.0.0.1:${tela.porta}`
        const cookie = tela.token
        try {
          const { json } = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: BUSCA, cookie })
          await ouvir(base, cookie, (e) => e.tipo === 'encerrada')
          const pasta = join(raiz, 'saida', json.nome)
          const negocios = (await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l))
          const [um, dois] = negocios.map((n) => n.id)
          const rota = `/api/buscas/${json.nome}/anotar`

          const gravou = await pedir(base, rota, { metodo: 'POST', corpo: { id: um, situacao: 'conversando', nota: 'pediu orçamento' }, cookie })
          assert.equal(gravou.status, 200)
          assert.equal(gravou.json.id, um)
          assert.equal(gravou.json.anotacao.situacao, 'conversando')

          const aberta = await pedir(base, `/api/buscas/${json.nome}`, { cookie })
          assert.deepEqual(Object.keys(aberta.json.anotacoes), [um])
          assert.equal(aberta.json.anotacoes[um].nota, 'pediu orçamento')

          const csv = await pedir(base, `/api/buscas/${json.nome}/exportar?formato=csv`, { cookie })
          const anotacoes = new Map([[um, aberta.json.anotacoes[um]]])
          assert.equal(csv.texto, comoCsv(negocios, anotacoes))
          assert.match(csv.texto.split('\r\n')[0], /,situacao,anotacao$/)
          const jsonl = (await pedir(base, `/api/buscas/${json.nome}/exportar?formato=jsonl`, { cookie })).texto.split('\n').filter(Boolean).map((l) => JSON.parse(l))
          assert.equal(jsonl.find((n) => n.id === um).anotacao.situacao, 'conversando')
          assert.equal(jsonl.find((n) => n.id === dois).anotacao, undefined)

          assert.equal((await pedir(base, rota, { metodo: 'POST', corpo: { id: um, situacao: 'ganho' }, cookie })).status, 400)
          assert.equal((await pedir(base, rota, { metodo: 'POST', corpo: { id: 'nao-e-daqui', nota: 'x' }, cookie })).status, 404)
          assert.equal((await pedir(base, '/api/buscas/sp-nada-20260101-000000/anotar', { metodo: 'POST', corpo: { id: um, nota: 'x' }, cookie })).status, 404)
          assert.equal((await pedir(base, rota, { cookie })).status, 405)

          // sem anotação nenhuma, o CSV volta a ser o da linha de comando
          await pedir(base, rota, { metodo: 'POST', corpo: { id: um, situacao: null, nota: '' }, cookie })
          assert.equal((await pedir(base, `/api/buscas/${json.nome}/exportar?formato=csv`, { cookie })).texto, comoCsv(negocios))
        } finally {
          await tela.fechar()
        }
      })
    } finally {
      await mapa.fechar()
    }
  })
})
