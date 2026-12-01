// As camadas de src/ e a direção em que a importação pode andar (docs/arquitetura.md):
//   app           importa dominio, infra e compartilhado
//   infra         importa dominio e compartilhado
//   dominio       importa compartilhado
//   compartilhado não importa nenhuma outra camada
// Código de src/ também não importa nada de fora de src/ (testes, scripts). A regra
// tem um caso com o defeito plantado, e a varredura diz quantos arquivos leu.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, posix, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))

/** @type {Record<string, string[]>} */
const PODE_IMPORTAR = {
  app: ['dominio', 'infra', 'compartilhado'],
  infra: ['dominio', 'compartilhado'],
  dominio: ['compartilhado'],
  compartilhado: []
}

// import/export estático (`from '...'`), import só de efeito (`import '...'`) e import() dinâmico.
const IMPORTACAO = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm

/**
 * A camada de um caminho relativo à raiz (com barras normais), ou null fora de src/.
 * @param {string} caminho
 */
function camadaDe (caminho) {
  const m = caminho.match(/^src\/([^/]+)\//)
  return m === null ? null : m[1]
}

/**
 * As importações que quebram a direção das camadas.
 * @param {Record<string, string>} arquivos caminho relativo à raiz → conteúdo
 * @returns {Array<{ arquivo: string, importa: string, motivo: string }>}
 */
function cruzamentos (arquivos) {
  /** @type {Array<{ arquivo: string, importa: string, motivo: string }>} */
  const achados = []
  for (const [arquivo, texto] of Object.entries(arquivos)) {
    const origem = camadaDe(arquivo)
    if (origem === null) continue
    for (const [, alvo] of texto.matchAll(IMPORTACAO)) {
      if (!alvo.startsWith('.')) continue // pacote do Node (node:...) não é camada
      const destino = posix.normalize(posix.join(posix.dirname(arquivo), alvo))
      const camada = camadaDe(destino)
      if (camada === null) {
        achados.push({ arquivo, importa: destino, motivo: 'importa de fora de src/' })
      } else if (!(camada in PODE_IMPORTAR)) {
        achados.push({ arquivo, importa: destino, motivo: `camada desconhecida: ${camada}` })
      } else if (camada !== origem && !(PODE_IMPORTAR[origem] ?? []).includes(camada)) {
        achados.push({ arquivo, importa: destino, motivo: `${origem} não importa ${camada}` })
      }
    }
  }
  return achados
}

/**
 * Todo .mjs de uma pasta, recursivo, com o caminho relativo à raiz e barras normais.
 * @param {string} pasta
 * @returns {Promise<string[]>}
 */
async function arquivosDe (pasta) {
  const entradas = await readdir(pasta, { recursive: true, withFileTypes: true })
  return entradas
    .filter((e) => e.isFile() && e.name.endsWith('.mjs'))
    .map((e) => relative(RAIZ, join(e.parentPath, e.name)).split(sep).join('/'))
}

describe('camadas: a regra com o defeito plantado', () => {
  it('acusa domínio importando infra, compartilhado importando domínio e src importando testes', () => {
    const achados = cruzamentos({
      'src/dominio/a.mjs': "import { x } from '../infra/b.mjs'\n",
      'src/compartilhado/c.mjs': "export { y } from '../dominio/a.mjs'\n",
      'src/app/d.mjs': "const z = await import('../../testes/auxiliares/e.mjs')\n"
    })
    assert.deepEqual(achados.map((a) => a.motivo), [
      'dominio não importa infra',
      'compartilhado não importa dominio',
      'importa de fora de src/'
    ])
  })

  it('aceita as direções permitidas, a mesma camada, import só de efeito e pacote do Node', () => {
    assert.deepEqual(cruzamentos({
      'src/app/a.mjs': "import { b } from '../infra/b.mjs'\nimport { c } from '../dominio/c.mjs'\nimport '../compartilhado/d.mjs'\n",
      'src/infra/b.mjs': "import { c } from '../dominio/c.mjs'\nimport { e } from './fontes/e.mjs'\n",
      'src/dominio/c.mjs': "import { join } from 'node:path'\nimport { d } from '../compartilhado/d.mjs'\n"
    }), [])
  })
})

describe('camadas: o projeto de verdade', () => {
  it('nenhuma importação de src/ quebra a direção, e a varredura diz quantos arquivos leu', async (/** @type {any} */ t) => {
    const caminhos = await arquivosDe(join(RAIZ, 'src'))
    /** @type {Record<string, string>} */
    const arquivos = {}
    for (const caminho of caminhos) arquivos[caminho] = await readFile(join(RAIZ, caminho), 'utf8')
    t.diagnostic(`arquivos varridos: ${caminhos.length}`)
    assert.ok(caminhos.length > 0, 'a varredura não olhou nenhum arquivo')
    assert.deepEqual(new Set(caminhos.map((c) => camadaDe(c))), new Set(Object.keys(PODE_IMPORTAR)), 'as camadas de src/ não são as quatro documentadas')
    assert.deepEqual(cruzamentos(arquivos), [])
  })
})
