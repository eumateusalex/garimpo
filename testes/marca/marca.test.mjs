// A identidade: os arquivos gerados batem com os tokens, os dois temas têm os
// mesmos papéis, e cada par de texto e fundo passa no contraste mínimo (4,5:1
// para texto, o achado incluído, e 3:1 para borda de controle, foco e o verde
// vivo do acento sobre o cartão escuro).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { coresDoTema, desatualizados, gerarCss, gerarTudo, primitiva } from '../../scripts/marca.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'

const executar = promisify(execFile)
const MARCA = new URL('../../marca/', import.meta.url)
const SCRIPT = fileURLToPath(new URL('../../scripts/marca.mjs', import.meta.url))
const tokens = JSON.parse(await readFile(new URL('tokens.json', MARCA), 'utf8'))

/** @param {string} hex */
function luminancia (hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** @param {string} a @param {string} b */
export function contraste (a, b) {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (claro + 0.05) / (escuro + 0.05)
}

// [frente, fundo, mínimo]
const PARES = [
  ['texto', 'fundo', 4.5], ['texto', 'cartao', 4.5], ['texto', 'superficie', 4.5], ['texto', 'elevado', 4.5],
  ['apagado', 'fundo', 4.5], ['apagado', 'cartao', 4.5], ['apagado', 'superficie', 4.5], ['apagado', 'elevado', 4.5],
  ['sobre-acao', 'acao', 4.5], ['acao', 'fundo', 3], ['acao', 'cartao', 3], ['acao', 'superficie', 3],
  ['borda-controle', 'fundo', 3], ['borda-controle', 'cartao', 3], ['borda-controle', 'superficie', 3],
  ['foco', 'fundo', 3], ['foco', 'cartao', 3], ['foco', 'superficie', 3],
  ['achado', 'fundo', 4.5], ['achado', 'cartao', 4.5], ['achado', 'superficie', 4.5], ['achado', 'achado-fundo', 4.5],
  ['sobre-acento', 'acento', 4.5], ['acento', 'inverso', 3],
  ['sobre-inverso', 'inverso', 4.5], ['apagado-inverso', 'inverso', 4.5],
  ['certo', 'certo-fundo', 4.5], ['aviso', 'aviso-fundo', 4.5], ['erro', 'erro-fundo', 4.5],
  ['certo', 'fundo', 4.5], ['aviso', 'fundo', 4.5], ['erro', 'fundo', 4.5]
]

describe('marca', () => {
  it('o contraste se mede como o WCAG manda', () => {
    assert.equal(contraste('#000000', '#FFFFFF'), 21)
    assert.equal(contraste('#FFFFFF', '#FFFFFF'), 1)
    assert.equal(contraste('#6E6E73', '#FFFFFF').toFixed(2), '5.07')
  })

  for (const tema of /** @type {const} */ (['claro', 'escuro'])) {
    for (const [frente, fundo, minimo] of PARES) {
      it(`${tema}: ${frente} sobre ${fundo} passa de ${minimo}:1`, () => {
        const cores = coresDoTema(tokens, tema)
        assert.ok(cores[frente] && cores[fundo], `papel ausente em ${tema}`)
        const medido = contraste(cores[frente], cores[fundo])
        assert.ok(medido >= Number(minimo), `${tema} ${frente} ${cores[frente]} sobre ${fundo} ${cores[fundo]}: ${medido.toFixed(2)}:1`)
      })
    }
  }

  it('os dois temas têm os mesmos papéis', () => {
    assert.deepEqual(Object.keys(coresDoTema(tokens, 'claro')).sort(), Object.keys(coresDoTema(tokens, 'escuro')).sort())
  })

  it('o papel que aponta para uma primitiva que não existe é erro', () => {
    const quebrado = structuredClone(tokens)
    quebrado.cor.claro.texto = 'cinza-que-nao-existe'
    assert.throws(() => coresDoTema(quebrado, 'claro'), /cinza-que-nao-existe/)
  })

  it('nenhum arquivo gerado sai com cor vazia', async () => {
    for (const [nome, conteudo] of Object.entries(await gerarTudo())) {
      assert.doesNotMatch(conteudo, /undefined|NaN/, nome)
      for (const cor of conteudo.match(/(?:fill|--cor-[a-z-]+):\s*[^;}"]+/g) ?? []) assert.match(cor, /#[0-9A-Fa-f]{6}/, `${nome}: ${cor}`)
    }
  })

  it('a primitiva que não existe é erro, não cor vazia', () => {
    assert.throws(() => primitiva(tokens, 'cor-que-nao-existe'), /cor-que-nao-existe/)
    assert.equal(primitiva(tokens, 'branco'), '#FFFFFF')
  })

  it('o movimento reduzido zera toda duração', () => {
    const css = gerarCss(tokens)
    const reduzido = css.slice(css.indexOf('prefers-reduced-motion'))
    for (const nome of Object.keys(tokens.movimento.duracao)) assert.match(reduzido, new RegExp(`--dur-${nome}: 0ms;`))
  })

  it('o CSS, o símbolo, o logo e o ícone em disco são os que o gerador escreve', async () => {
    assert.deepEqual(await desatualizados(), [])
  })

  it('o arquivo gerado editado à mão, ou ausente, aparece como desatualizado', async () => {
    await comPasta(async (pasta) => {
      const destino = join(pasta, 'marca')
      await mkdir(destino)
      for (const nome of ['tokens.json', 'desenho.json', 'marca.css', 'simbolo.svg', 'logo.svg']) {
        await copyFile(new URL(nome, MARCA), join(destino, nome))
      }
      await writeFile(join(destino, 'marca.css'), '/* editado à mão */\n')
      assert.deepEqual(await desatualizados(pathToFileURL(destino + '/')), ['marca.css', 'icone.svg', 'icone-pequeno.svg'])
    })
  })

  it('o --conferir sai 0 com a marca em dia', async () => {
    const { stdout } = await executar(process.execPath, [SCRIPT, '--conferir'])
    assert.match(stdout, /marca em dia/)
  })
})
