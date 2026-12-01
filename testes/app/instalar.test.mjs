// A instalação de ponta a ponta: empacota o projeto, instala numa pasta vazia sem rede, e usa o
// que foi instalado como o usuário usaria (o comando e a biblioteca). O pacote não leva a pasta
// de testes nem dependência de produção: "um comando e funciona" tem de valer sem baixar nada.
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { exec, execFile, spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CIDADE, UF, servirOMapa } from '../auxiliares/mapa-falso.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const NO_WINDOWS = process.platform === 'win32'
const NPM = NO_WINDOWS ? 'npm.cmd' : 'npm'

/**
 * A linha de comando inteira, para o shell do Windows (o .cmd só roda por ele): o que tem espaço
 * ou aspas vai entre aspas. Uma linha só, porque argumentos soltos com shell o Node desaconselha.
 * @param {string} programa
 * @param {string[]} args
 */
function linhaDeComando (programa, args) {
  return [programa, ...args].map((a) => (/[\s"]/.test(a) ? `"${a}"` : a)).join(' ')
}

/**
 * @param {string[]} args
 * @param {string} cwd
 */
function npm (args, cwd) {
  const ambiente = { ...process.env }
  delete ambiente.NODE_TEST_CONTEXT
  const opcoes = { cwd, env: ambiente, encoding: /** @type {const} */ ('utf8') }
  const r = NO_WINDOWS
    ? spawnSync(linhaDeComando(NPM, args), { ...opcoes, shell: true })
    : spawnSync(NPM, args, opcoes)
  assert.equal(r.status, 0, `npm ${args.join(' ')} saiu com ${r.status}: ${r.stderr}`)
  return r.stdout
}

describe('o pacote instalado', () => {
  /** @type {string} */
  let area
  /** @type {string} */
  let instalado
  /** @type {any} */
  let conteudo
  /** @type {Awaited<ReturnType<typeof servirOMapa>>} */
  let mapa

  before(async () => {
    area = await mkdtemp(join(tmpdir(), 'garimpo-instalar-'))
    const destino = join(area, 'pacote')
    instalado = join(area, 'usuario')
    await mkdir(destino)
    await mkdir(instalado)
    const saida = npm(['pack', '--json', '--pack-destination', destino], RAIZ)
    conteudo = JSON.parse(saida)[0]
    await writeFile(join(instalado, 'package.json'), '{"name":"quem-usa","version":"1.0.0","private":true}\n')
    npm(['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', join(destino, conteudo.filename)], instalado)
    mapa = await servirOMapa()
  })

  after(async () => {
    await mapa?.fechar()
    await rm(area, { recursive: true, force: true })
  })

  it('o pacote leva só o código (com a página da tela), a marca, os documentos, o README, a licença e o package.json', () => {
    /** @type {string[]} */
    const caminhos = conteudo.files.map((/** @type {{ path: string }} */ f) => f.path)
    for (const quer of ['package.json', 'README.md', 'LICENSE', 'docs/uso-responsavel.md', 'docs/adr/README.md', 'src/app/cli.mjs', 'src/app/index.mjs', 'src/app/motor.mjs', 'src/infra/fontes/maps.mjs', 'src/app/tela/pagina/index.html', 'src/app/tela/pagina/tela.css', 'src/app/tela/pagina/resultado.css', 'marca/marca.css', 'marca/fontes/manrope-variavel-latin.woff2', 'marca/fontes/geist-mono-variavel-latin.woff2', 'marca/fontes/LICENCA-MANROPE.txt', 'marca/fontes/LICENCA-GEIST-MONO.txt']) {
      assert.ok(caminhos.includes(quer), `o pacote não leva ${quer}`)
    }
    const raiz = new Set(['package.json', 'README.md', 'LICENSE'])
    const sobra = caminhos.filter((c) => !raiz.has(c) && !(c.startsWith('src/') && c.endsWith('.mjs')) && !(c.startsWith('src/app/tela/pagina/') && /\.(html|css)$/.test(c)) && !(c.startsWith('docs/') && c.endsWith('.md')) && !(c.startsWith('marca/') && /\.(css|svg|json|woff2|txt)$/.test(c)))
    assert.deepEqual(sobra, [], 'o pacote leva algo além do código, da marca, dos documentos, do README, da licença e do package.json')
  })

  it('o pacote não tem dependência de produção, e declara o comando e a porta da biblioteca', async () => {
    const pacote = JSON.parse(await readFile(join(instalado, 'node_modules', 'garimpo', 'package.json'), 'utf8'))
    for (const campo of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      assert.deepEqual(Object.keys(pacote[campo] ?? {}), [], campo)
    }
    assert.equal(pacote.bin.garimpo, 'src/app/cli.mjs')
    assert.equal(pacote.exports['.'], './src/app/index.mjs')
    assert.equal(pacote.type, 'module')
    assert.match(pacote.engines.node, /24/)
  })

  it('o comando instalado mostra a ajuda e a versão do pacote', async () => {
    const r = await rodar(['--ajuda'])
    assert.equal(r.codigo, 0, r.erro)
    assert.match(r.saida, /garimpo buscar/)
    const { version } = JSON.parse(await readFile(join(RAIZ, 'package.json'), 'utf8'))
    const v = await rodar(['--versao'])
    assert.equal(v.codigo, 0, v.erro)
    assert.equal(v.saida.trim(), `garimpo ${version}`)
  })

  it('o comando instalado faz uma busca contra o mapa local e conta o que achou', async () => {
    const pasta = join(area, 'resultado')
    const r = await rodar(['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', 'padaria', '--sem-area', '--nao-ler-site', '--saida', pasta], {
      GARIMPO_ENDERECOS: JSON.stringify({ mapa: mapa.endereco, ritmoMs: 0 })
    })
    assert.equal(r.codigo, 0, r.erro)
    assert.match(r.saida, /^negócios: 3$/m)
    assert.match(r.saida, /^veredito: completo$/m)
    assert.equal((await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).split('\n').filter(Boolean).length, 3)
  })

  it('a biblioteca instalada exporta a busca, o filtro e os erros', async () => {
    const codigo = "import('garimpo').then((m) => { console.log(JSON.stringify([typeof m.garimpar, typeof m.coletar, typeof m.filtrar, typeof m.ErroGarimpo, Object.keys(m.CODIGOS).length])) })"
    const ambiente = { ...process.env }
    delete ambiente.NODE_TEST_CONTEXT
    const r = spawnSync(process.execPath, ['-e', codigo], { cwd: instalado, env: ambiente, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(JSON.parse(r.stdout), ['function', 'function', 'function', 'function', 4])
  })

  /**
   * @param {string[]} args
   * @param {Record<string, string>} [env]
   * @returns {Promise<{ codigo: number, saida: string, erro: string }>}
   */
  function rodar (args, env = {}) {
    const ambiente = { ...process.env, ...env }
    delete ambiente.NODE_TEST_CONTEXT
    const binario = join(instalado, 'node_modules', '.bin', NO_WINDOWS ? 'garimpo.cmd' : 'garimpo')
    return new Promise((resolver) => {
      const opcoes = { cwd: instalado, env: ambiente, encoding: /** @type {const} */ ('utf8') }
      /** @type {(falha: Error | null, saida: string, erro: string) => void} */
      const terminar = (falha, saida, erro) => {
        const codigo = falha === null ? 0 : typeof (/** @type {any} */ (falha)).code === 'number' ? /** @type {any} */ (falha).code : 1
        resolver({ codigo, saida, erro })
      }
      if (NO_WINDOWS) exec(linhaDeComando(binario, args), opcoes, terminar)
      else execFile(binario, args, opcoes, terminar)
    })
  }
})
