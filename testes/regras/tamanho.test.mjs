// Arquivo de src/ cabe numa leitura: até 400 linhas. O lint cobra isso no JavaScript; este
// teste cobra em todo arquivo de texto de src/ (o CSS e o HTML da tela também). A regra tem
// um caso com o defeito plantado, e a varredura diz quantos arquivos leu.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../../src/', import.meta.url))
const MAXIMO = 400
const DE_TEXTO = new Set(['.mjs', '.css', '.html'])

/** @param {string} texto */
export const linhas = (texto) => texto.replace(/\n$/, '').split('\n').length

/**
 * Os arquivos de texto acima do máximo, com o número de linhas.
 * @param {Array<[string, string]>} arquivos [caminho, conteúdo]
 */
export const acima = (arquivos) => arquivos.filter(([, texto]) => linhas(texto) > MAXIMO).map(([caminho, texto]) => `${caminho}: ${linhas(texto)}`)

describe('tamanho dos arquivos de src/', () => {
  it('a regra reprova o arquivo de 401 linhas e aceita o de 400', () => {
    assert.deepEqual(acima([['a.css', 'x\n'.repeat(401)], ['b.css', 'x\n'.repeat(400)]]), ['a.css: 401'])
  })

  it(`nenhum arquivo de texto de src/ passa de ${MAXIMO} linhas`, async () => {
    const nomes = (await readdir(SRC, { recursive: true })).filter((n) => DE_TEXTO.has(extname(n)))
    const arquivos = await Promise.all(nomes.map(async (n) => /** @type {[string, string]} */ ([relative(SRC, join(SRC, n)), await readFile(join(SRC, n), 'utf8')])))
    assert.ok(arquivos.some(([n]) => n.endsWith('.css')), 'a varredura não achou o CSS da tela')
    assert.ok(arquivos.length > 20, `a varredura leu só ${arquivos.length} arquivos`)
    assert.deepEqual(acima(arquivos), [])
  })
})
