// A página da tela nunca monta HTML a partir de texto: o lint recusa innerHTML, outerHTML e
// insertAdjacentHTML nos arquivos dela. Este teste confere que a regra está ligada e pega as
// três formas, e que fora da página ela não vale.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))

/**
 * As regras que o lint acusa num trecho, como se ele morasse no arquivo dado.
 * @param {string} codigo
 * @param {string} arquivo
 */
async function acusadas (codigo, arquivo) {
  const [resultado] = await new ESLint({ cwd: RAIZ }).lintText(codigo, { filePath: `${RAIZ}${arquivo}` })
  return resultado.messages.map((m) => m.ruleId)
}

describe('a página da tela não monta HTML de texto', () => {
  it('innerHTML, outerHTML e insertAdjacentHTML são erro de lint na página', async () => {
    const codigo = [
      'export function a (n, t) { n.innerHTML = t }',
      'export function b (n) { return n.outerHTML }',
      "export function c (n, t) { n.insertAdjacentHTML('beforeend', t) }"
    ].join('\n')
    assert.deepEqual(await acusadas(codigo, 'src/app/tela/pagina/plantado.mjs'), Array(3).fill('no-restricted-properties'))
  })

  it('o texto pelo textContent passa, e fora da página a regra não vale', async () => {
    assert.deepEqual(await acusadas('export function a (n, t) { n.textContent = t }', 'src/app/tela/pagina/plantado.mjs'), [])
    assert.deepEqual(await acusadas('export function a (n, t) { n.innerHTML = t }', 'src/app/tela/plantado.mjs'), [])
  })
})
