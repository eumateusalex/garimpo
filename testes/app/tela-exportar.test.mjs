// Exportar pela tela: o CSV é o mesmo da linha de comando, o JSONL é uma linha por negócio, e
// "só os filtrados" leva só quem está no filtrado.jsonl. O arquivo vem como anexo, com o nome
// da busca. Formato desconhecido dá 400, e busca que não existe dá 404. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { abrirTela } from '../../src/app/tela/servidor.mjs'
import { comoCsv } from '../../src/infra/saida.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { CIDADE, UF, servirOMapa } from '../auxiliares/mapa-falso.mjs'
import { buscaContraOsFalsos, ouvir, pedir } from '../auxiliares/tela.mjs'

const BUSCA = { cidade: CIDADE, uf: UF, ramos: ['padaria'], area: false, lerSite: false, instagram: false }

describe('exportar pela tela', () => {
  it('o CSV, o JSONL e só os filtrados, como anexo; 400 e 404 para o que não existe', async () => {
    const mapa = await servirOMapa()
    try {
      await comPasta(async (raiz) => {
        const tela = await abrirTela({ garimpar: buscaContraOsFalsos({ mapa: mapa.endereco }), raiz })
        const base = `http://127.0.0.1:${tela.porta}`
        const cookie = tela.token
        try {
          const { json } = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: { ...BUSCA, filtro: { ramos: ['padaria'] } }, cookie })
          await ouvir(base, cookie, (e) => e.tipo === 'encerrada')
          const pasta = join(raiz, 'saida', json.nome)
          const negocios = (await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l))
          assert.equal(negocios.length, 3)
          const ids = negocios.map((n) => n.id)

          const csv = await pedir(base, `/api/buscas/${json.nome}/exportar?formato=csv`, { cookie })
          assert.equal(csv.status, 200)
          assert.match(String(csv.cabecalhos['content-type']), /^text\/csv; charset=utf-8/)
          assert.equal(csv.cabecalhos['content-disposition'], `attachment; filename="${json.nome}.csv"`)
          assert.equal(csv.texto, comoCsv(negocios))

          const jsonl = await pedir(base, `/api/buscas/${json.nome}/exportar?formato=jsonl`, { cookie })
          assert.equal(jsonl.cabecalhos['content-disposition'], `attachment; filename="${json.nome}.jsonl"`)
          assert.deepEqual(jsonl.texto.split('\n').filter(Boolean).map((l) => JSON.parse(l).id).sort(), [...ids].sort())

          // o filtro deixa só um: o arquivo filtrado manda
          await writeFile(join(pasta, 'filtrado.jsonl'), `${JSON.stringify({ id: ids[1] })}\n`)
          const so = await pedir(base, `/api/buscas/${json.nome}/exportar?formato=jsonl&so=filtrados`, { cookie })
          assert.equal(so.cabecalhos['content-disposition'], `attachment; filename="${json.nome}-filtrado.jsonl"`)
          assert.deepEqual(so.texto.split('\n').filter(Boolean).map((l) => JSON.parse(l).id), [ids[1]])
          const soCsv = await pedir(base, `/api/buscas/${json.nome}/exportar?formato=csv&so=filtrados`, { cookie })
          assert.equal(soCsv.texto, comoCsv(negocios.filter((n) => n.id === ids[1])))

          assert.equal((await pedir(base, `/api/buscas/${json.nome}/exportar?formato=xlsx`, { cookie })).status, 400)
          assert.equal((await pedir(base, `/api/buscas/${json.nome}/exportar`, { cookie })).status, 400)
          assert.equal((await pedir(base, '/api/buscas/sp-nada-20260101-000000/exportar?formato=csv', { cookie })).status, 404)
          assert.equal((await pedir(base, `/api/buscas/${json.nome}/exportar?formato=csv`, { metodo: 'POST', corpo: {}, cookie })).status, 405)
        } finally {
          await tela.fechar()
        }
      })
    } finally {
      await mapa.fechar()
    }
  })

  it('sem filtro na busca, "só os filtrados" leva todos', async () => {
    const mapa = await servirOMapa()
    try {
      await comPasta(async (raiz) => {
        const tela = await abrirTela({ garimpar: buscaContraOsFalsos({ mapa: mapa.endereco }), raiz })
        const base = `http://127.0.0.1:${tela.porta}`
        try {
          const { json } = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: BUSCA, cookie: tela.token })
          await ouvir(base, tela.token, (e) => e.tipo === 'encerrada')
          const so = await pedir(base, `/api/buscas/${json.nome}/exportar?formato=jsonl&so=filtrados`, { cookie: tela.token })
          assert.equal(so.cabecalhos['content-disposition'], `attachment; filename="${json.nome}.jsonl"`)
          assert.equal(so.texto.split('\n').filter(Boolean).length, 3)
        } finally {
          await tela.fechar()
        }
      })
    } finally {
      await mapa.fechar()
    }
  })
})
