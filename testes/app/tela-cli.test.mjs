// O `garimpo tela` pela linha de comando: abre a tela numa porta livre do 127.0.0.1, diz o
// endereço com o token, abre o navegador (ou não, com --nao-abrir) e fecha quando o sinal
// chega. Porta inválida ou opção da busca no comando da tela dão 2; porta ocupada dá 1.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'

import { principal, USO } from '../../src/app/cli.mjs'
import { abrirNavegador } from '../../src/app/tela/terminal.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { pedir } from '../auxiliares/tela.mjs'

/**
 * Roda o `garimpo tela` até o endereço sair no terminal e devolve o que precisa para fechar.
 * @param {string[]} args
 * @param {string} cwd
 */
async function abrir (args, cwd) {
  const parar = new AbortController()
  /** @type {string[]} */
  const abertos = []
  let saida = ''
  let erro = ''
  /** @type {(valor?: unknown) => void} */
  let disse = () => {}
  const endereco = new Promise((resolver) => { disse = resolver })
  const codigo = principal(['tela', ...args], {
    cwd,
    sinal: parar.signal,
    abrir: (url) => { abertos.push(url) },
    saida: (t) => {
      saida += t
      if (/http:\/\/127\.0\.0\.1:\d+\/\?t=/.test(saida)) disse()
    },
    erro: (t) => {
      erro += t
      disse()
    }
  })
  await Promise.race([endereco, codigo])
  return { parar, codigo, abertos, saida: () => saida, erro: () => erro }
}

describe('o garimpo tela', () => {
  it('abre no 127.0.0.1, diz o endereço com o token, abre o navegador e fecha com o sinal', async () => {
    await comPasta(async (cwd) => {
      const t = await abrir([], cwd)
      const endereco = /** @type {RegExpMatchArray} */ (t.saida().match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=[\w-]+/))
      assert.ok(endereco, t.saida())
      assert.deepEqual(t.abertos, [endereco[0]])
      const base = `http://127.0.0.1:${endereco[1]}`
      const r = await pedir(base, `/?t=${new URL(endereco[0]).searchParams.get('t')}`)
      assert.equal(r.status, 303)
      t.parar.abort()
      assert.equal(await t.codigo, 0)
      await assert.rejects(pedir(base, '/'))
      assert.match(t.saida(), /fechada/)
    })
  })

  it('com --nao-abrir e --porta, não abre o navegador e usa a porta pedida', async () => {
    await comPasta(async (cwd) => {
      const livre = await portaLivre()
      const t = await abrir(['--nao-abrir', '--porta', String(livre)], cwd)
      assert.match(t.saida(), new RegExp(`http://127\\.0\\.0\\.1:${livre}/\\?t=`))
      assert.deepEqual(t.abertos, [])
      t.parar.abort()
      assert.equal(await t.codigo, 0)
    })
  })

  it('a porta inválida e a opção da busca dão 2; a porta ocupada dá 1', async () => {
    await comPasta(async (cwd) => {
      for (const args of [['--porta', 'abc'], ['--porta', '70000'], ['--porta', '-1'], ['--cidade', 'X'], ['--csv']]) {
        const t = await abrir(args, cwd)
        assert.equal(await t.codigo, 2, args.join(' '))
        assert.match(t.erro(), /garimpo:/)
      }
      const ocupada = createServer()
      await new Promise((resolver) => ocupada.listen(0, '127.0.0.1', () => resolver(undefined)))
      const porta = /** @type {import('node:net').AddressInfo} */ (ocupada.address()).port
      try {
        const t = await abrir(['--nao-abrir', '--porta', String(porta)], cwd)
        assert.equal(await t.codigo, 1)
        assert.match(t.erro(), /porta/)
      } finally {
        await new Promise((resolver) => ocupada.close(() => resolver(undefined)))
      }
    })
  })

  it('a busca recusa as opções da tela', async () => {
    let erro = ''
    const codigo = await principal(['buscar', '--cidade', 'X', '--uf', 'SP', '--ramos', 'a', '--porta', '1'], { saida: () => {}, erro: (t) => { erro += t } })
    assert.equal(codigo, 2)
    assert.match(erro, /são da tela/)
  })

  it('o navegador abre pelo comando de cada sistema, solto, e a falha dele não derruba nada', () => {
    /** @type {Array<{ comando: string, args: string[], opcoes: any }>} */
    const chamadas = []
    let solto = 0
    const executar = /** @type {any} */ ((/** @type {string} */ comando, /** @type {string[]} */ args, /** @type {any} */ opcoes) => {
      chamadas.push({ comando, args, opcoes })
      return { on: () => {}, unref: () => { solto++ } }
    })
    for (const plataforma of ['win32', 'darwin', 'linux']) abrirNavegador('http://127.0.0.1:1/?t=x', { plataforma, executar })
    assert.deepEqual(chamadas.map((c) => c.comando), ['explorer.exe', 'open', 'xdg-open'])
    assert.ok(chamadas.every((c) => c.args[0] === 'http://127.0.0.1:1/?t=x' && c.opcoes.detached === true && c.opcoes.stdio === 'ignore'))
    assert.equal(solto, 3)
    abrirNavegador('http://127.0.0.1:1/', { executar: /** @type {any} */ (() => { throw new Error('sem abridor') }) })
  })

  it('a ajuda cita o comando e as opções dele', () => {
    for (const trecho of ['garimpo tela', '--porta', '--nao-abrir']) assert.ok(USO.includes(trecho), trecho)
  })
})

/** Uma porta que estava livre agora há pouco. */
async function portaLivre () {
  const s = createServer()
  await new Promise((resolver) => s.listen(0, '127.0.0.1', () => resolver(undefined)))
  const porta = /** @type {import('node:net').AddressInfo} */ (s.address()).port
  await new Promise((resolver) => s.close(() => resolver(undefined)))
  return porta
}
