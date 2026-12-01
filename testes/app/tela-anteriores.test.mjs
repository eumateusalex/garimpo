// As buscas anteriores: a lista da pasta de saída (da mais nova para a mais velha, com a
// interrompida e a ilegível sem derrubar nada, e a pasta que não é de busca de fora), a busca
// aberta inteira, o nome torto que nunca vira caminho, e a retomada da busca da tela, com o
// motor de verdade contra o mapa falso. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { abrirBusca, exportar, gravarBusca, idsNoFiltro, lerBusca, listarBuscas } from '../../src/app/tela/anteriores.mjs'
import { abrirTela } from '../../src/app/tela/servidor.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { CIDADE, UF, TRES_IDS, servirOMapa } from '../auxiliares/mapa-falso.mjs'
import { buscaContraOsFalsos, ouvir, pedir } from '../auxiliares/tela.mjs'

const OPCOES = { cidade: CIDADE, uf: UF, ramos: ['padaria'], filtro: {} }

/** @param {string} pasta @param {string} arquivo @param {unknown} dados */
async function gravar (pasta, arquivo, dados) {
  await mkdir(pasta, { recursive: true })
  await writeFile(join(pasta, arquivo), typeof dados === 'string' ? dados : JSON.stringify(dados))
}

describe('as buscas anteriores', () => {
  it('a lista: a mais nova primeiro, a interrompida, a ilegível, a da linha de comando, e o resto de fora', async () => {
    await comPasta(async (raiz) => {
      const saida = join(raiz, 'saida')
      assert.deepEqual(await listarBuscas(saida), [])
      await gravar(join(saida, 'sp-a-1'), 'relatorio.json', { veredito: 'completo', inicio: '2026-11-20T10:00:00.000Z', motivo: null, etapas: { negocios: 4 } })
      await gravarBusca(join(saida, 'sp-a-1'), OPCOES, new Date('2026-11-20T09:59:00.000Z'))
      await gravarBusca(join(saida, 'sp-b-2'), OPCOES, new Date('2026-11-22T10:00:00.000Z'))
      await gravar(join(saida, 'sp-c-3'), 'relatorio.json', '{ torto')
      await gravar(join(saida, 'sp-d-4'), 'relatorio.json', { veredito: 'parcial', inicio: '2026-11-21T10:00:00.000Z', motivo: 'mapa-bloqueado', etapas: { negocios: 2 } })
      await gravar(join(saida, 'sp-e-5'), 'relatorio.json', [1, 2])
      await gravar(join(saida, 'sp-f-6'), 'relatorio.json', { veredito: 7 })
      // o busca.json recusado (com o endereço que a tela não oferece), com e sem relatório
      const plantada = { versao: 1, opcoes: { ...OPCOES, enderecos: { mapa: 'http://exemplo-1.invalid' } }, criadaEm: 'x' }
      await gravar(join(saida, 'sp-g-7'), 'busca.json', plantada)
      await gravar(join(saida, 'sp-h-8'), 'busca.json', plantada)
      await gravar(join(saida, 'sp-h-8'), 'relatorio.json', { veredito: 'parcial', inicio: '2026-11-19T10:00:00.000Z', etapas: {} })
      await mkdir(join(saida, 'cache'))
      await mkdir(join(saida, '.oculta'))
      await gravar(saida, 'solto.json', {})

      const lista = await listarBuscas(saida)
      assert.deepEqual(lista.map((b) => b.nome), ['sp-b-2', 'sp-d-4', 'sp-a-1', 'sp-h-8', 'sp-g-7', 'sp-f-6', 'sp-e-5', 'sp-c-3'])
      const [b, d, a, f] = lista
      assert.deepEqual(b, { nome: 'sp-b-2', cidade: CIDADE, uf: UF, ramos: ['padaria'], quando: '2026-11-22T10:00:00.000Z', veredito: 'interrompida', motivo: null, negocios: null, retomavel: true })
      assert.deepEqual(d, { nome: 'sp-d-4', cidade: null, uf: null, ramos: [], quando: '2026-11-21T10:00:00.000Z', veredito: 'parcial', motivo: 'mapa-bloqueado', negocios: 2, retomavel: false })
      assert.equal(a.veredito, 'completo')
      assert.equal(a.quando, '2026-11-20T10:00:00.000Z')
      assert.equal(a.negocios, 4)
      assert.equal(a.retomavel, false)
      for (const ilegivel of lista.slice(3)) {
        assert.equal(ilegivel.veredito, 'ilegivel')
        assert.equal(ilegivel.retomavel, false)
        assert.equal(ilegivel.quando, null)
      }
      assert.equal(f.nome, 'sp-h-8')
    })
  })

  it('as opções guardadas e o filtrado: o arquivo torto vira nada, nunca erro', async () => {
    await comPasta(async (raiz) => {
      assert.equal(await lerBusca(raiz), null)
      const plantadas = [{ ...OPCOES, enderecos: { mapa: 'http://exemplo-1.invalid' } }, { ...OPCOES, ritmo: {} }, { ...OPCOES, permitirRedeLocal: true }, { cidade: CIDADE, uf: UF }]
      for (const torto of ['{', '[]', '{"versao":2,"opcoes":{}}', '{"versao":1,"opcoes":null}', '{"versao":1}', ...plantadas.map((opcoes) => JSON.stringify({ versao: 1, opcoes, criadaEm: 'x' }))]) {
        await gravar(raiz, 'busca.json', torto)
        assert.equal(await lerBusca(raiz), null, torto)
      }
      await gravar(raiz, 'busca.json', { versao: 2, opcoes: OPCOES, criadaEm: 'x' })
      assert.equal(await lerBusca(raiz), null, 'a versão que a tela não conhece não se retoma')
      await gravar(raiz, 'busca.json', { versao: 1, opcoes: OPCOES, criadaEm: 'x' })
      assert.deepEqual((await lerBusca(raiz))?.opcoes, OPCOES)
      assert.equal(await idsNoFiltro(raiz), null)
      await gravar(raiz, 'filtrado.jsonl', `${JSON.stringify({ id: 'a' })}\n{ cortad\n\n${JSON.stringify({ id: 3 })}\n${JSON.stringify({ id: 'b' })}\n`)
      assert.deepEqual(await idsNoFiltro(raiz), ['a', 'b'])
    })
  })

  it('a busca aberta: o nome torto e a pasta que não é de busca dão nada; a que caiu mostra os lugares', async () => {
    await comPasta(async (raiz) => {
      const saida = join(raiz, 'saida')
      // uma busca de verdade fora da pasta de saída e uma dentro de uma subpasta: o nome torto
      // que chegasse ao caminho as abriria
      const relatorio = { veredito: 'completo', inicio: '2026-11-20T10:00:00.000Z', etapas: { negocios: 0 } }
      await gravar(raiz, 'relatorio.json', relatorio)
      await gravar(join(raiz, 'x'), 'relatorio.json', relatorio)
      await gravar(join(saida, 'a', 'b'), 'relatorio.json', relatorio)
      for (const torto of ['..', '.', '../x', 'a/b', 'a\\b', '', '-a', 'x'.repeat(121)]) {
        assert.equal(await abrirBusca(saida, torto), null, torto)
        assert.equal(await exportar(saida, torto, 'csv', false), null, torto)
      }
      await mkdir(join(saida, 'vazia'), { recursive: true })
      assert.equal(await abrirBusca(saida, 'vazia'), null)
      await gravarBusca(join(saida, 'caiu'), OPCOES, new Date('2026-11-22T10:00:00.000Z'))
      await gravar(join(saida, 'caiu'), 'lugares.jsonl', `${JSON.stringify({ id: TRES_IDS[0], nome: 'Texto inventado 1' })}\n`)
      const caiu = await abrirBusca(saida, 'caiu')
      assert.deepEqual(caiu?.negocios.map((n) => n.id), [TRES_IDS[0]])
      assert.equal(caiu?.relatorio, null)
      assert.deepEqual(caiu?.opcoes, OPCOES)
      assert.equal(caiu?.noFiltro, null)
      await gravar(join(saida, 'caiu'), 'relatorio.json', '{ torto')
      assert.equal((await abrirBusca(saida, 'caiu'))?.relatorio, null)
    })
  })

  it('pela tela: a lista, a busca aberta, o 404 do nome torto, e a retomada só da busca da tela', async () => {
    const mapa = await servirOMapa()
    try {
      await comPasta(async (raiz) => {
        const tela = await abrirTela({ garimpar: buscaContraOsFalsos({ mapa: mapa.endereco }), raiz })
        const base = `http://127.0.0.1:${tela.porta}`
        const cookie = tela.token
        try {
          const corpo = { cidade: CIDADE, uf: UF, ramos: ['padaria'], area: false, lerSite: false, instagram: false }
          const { json } = await pedir(base, '/api/buscas', { metodo: 'POST', corpo, cookie })
          await ouvir(base, cookie, (e) => e.tipo === 'encerrada')
          const pasta = join(raiz, 'saida', json.nome)
          const guardada = await readFile(join(pasta, 'busca.json'), 'utf8')

          const lista = await pedir(base, '/api/buscas', { cookie })
          assert.equal(lista.json.rodando, null)
          assert.deepEqual(lista.json.buscas.map((/** @type {any} */ b) => [b.nome, b.veredito, b.retomavel]), [[json.nome, 'completo', false]])
          const aberta = await pedir(base, `/api/buscas/${json.nome}`, { cookie })
          assert.equal(aberta.status, 200)
          const gravados = (await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l).id)
          assert.equal(gravados.length, 3)
          assert.deepEqual(aberta.json.negocios.map((/** @type {any} */ n) => n.id).sort(), gravados.sort())
          assert.equal(aberta.json.relatorio.veredito, 'completo')
          assert.equal(aberta.json.opcoes.cidade, CIDADE)

          // as opções de uma busca guardadas fora da pasta de saída: a retomada por um nome torto as acharia
          await gravarBusca(raiz, corpo, new Date())
          for (const torto of ['..', '%2e%2e', '%2e%2e%2f', '..%2F', '%2e%2e%2fpackage.json', 'a%2fb', '%E0%A4%A']) {
            assert.equal((await pedir(base, `/api/buscas/${torto}`, { cookie })).status, 404, torto)
            assert.equal((await pedir(base, `/api/buscas/${torto}/retomar`, { metodo: 'POST', corpo: {}, cookie })).status, 404, torto)
          }
          assert.equal((await pedir(base, '/api/buscas/sp-nada-1', { cookie })).status, 404)
          assert.equal((await pedir(base, `/api/buscas/${json.nome}/nada`, { cookie })).status, 404)

          // a busca cai antes do fim: some o relatório, e ela fica retomável
          await rm(join(pasta, 'relatorio.json'))
          assert.equal((await pedir(base, '/api/buscas', { cookie })).json.buscas[0].retomavel, true)
          const retomada = await pedir(base, `/api/buscas/${json.nome}/retomar`, { metodo: 'POST', corpo: {}, cookie })
          assert.equal(retomada.status, 202)
          assert.equal(retomada.json.nome, json.nome)
          const eventos = await ouvir(base, cookie, (e) => e.tipo === 'encerrada')
          const inicio = eventos.find((e) => e.dados.tipo === 'inicio')?.dados
          assert.equal(inicio.retomada, true)
          assert.equal(inicio.nome, json.nome)
          assert.equal(eventos.find((e) => e.dados.tipo === 'fim')?.dados.relatorio.veredito, 'completo')
          assert.equal(await readFile(join(pasta, 'busca.json'), 'utf8'), guardada, 'a retomada regravou as opções')

          // as opções plantadas com o que a tela não oferece: não se retoma, e o motor nem é chamado
          await gravar(join(raiz, 'saida', 'sp-plantada-1'), 'busca.json', { versao: 1, opcoes: { ...corpo, enderecos: { mapa: 'http://exemplo-1.invalid' } }, criadaEm: 'x' })
          assert.equal((await pedir(base, '/api/buscas/sp-plantada-1/retomar', { metodo: 'POST', corpo: {}, cookie })).status, 404)
          assert.equal((await pedir(base, '/api/buscas', { cookie })).json.rodando, null)

          // a pasta da linha de comando não tem as opções: não se retoma
          await gravar(join(raiz, 'saida', 'sp-cli-1'), 'relatorio.json', { veredito: 'parcial', etapas: {} })
          assert.equal((await pedir(base, '/api/buscas/sp-cli-1/retomar', { metodo: 'POST', corpo: {}, cookie })).status, 404)
        } finally {
          await tela.fechar()
        }
      })
    } finally {
      await mapa.fechar()
    }
  })
})
