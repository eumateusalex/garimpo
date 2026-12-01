// A linha de comando de ponta a ponta: um processo de verdade contra o mapa falso num servidor
// local (o endereço entra pela variável de teste GARIMPO_ENDERECOS). Confere os códigos de saída
// (0, 2, 3, 4 e 5), a ajuda, os filtros, o CSV e que o terminal só mostra contagem, nunca dado de
// negócio. Só dado inventado das fixturas.
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { comPasta } from '../auxiliares/pasta.mjs'
import { servirOInstagram } from '../auxiliares/instagram-falso.mjs'
import { CIDADE, UF, servirOMapa, responderComoOMapa, lugaresDaFixtura, paginaDeLista, variar } from '../auxiliares/mapa-falso.mjs'

const CLI = fileURLToPath(new URL('../../src/app/cli.mjs', import.meta.url))
const { principal, dizerErro } = await import('../../src/app/cli.mjs')

/**
 * @param {string[]} args
 * @param {{ cwd: string, endereco?: string, instagram?: string, env?: Record<string, string> }} onde
 * @returns {Promise<{ codigo: number, saida: string, erro: string }>}
 */
function rodar (args, { cwd, endereco, instagram, env = {} }) {
  const ambiente = { ...process.env, ...env }
  delete ambiente.NODE_TEST_CONTEXT
  // o Instagram nunca é o de verdade: sem um servidor falso, o endereço é uma porta que ninguém atende
  if (endereco !== undefined) ambiente.GARIMPO_ENDERECOS = JSON.stringify({ mapa: endereco, instagram: instagram ?? 'http://127.0.0.1:1', ritmoMs: 0 })
  return new Promise((resolver) => {
    execFile(process.execPath, [CLI, ...args], { cwd, env: ambiente, encoding: 'utf8' }, (falha, saida, erro) => {
      const codigo = falha === null ? 0 : typeof (/** @type {any} */ (falha)).code === 'number' ? /** @type {any} */ (falha).code : 1
      resolver({ codigo, saida, erro })
    })
  })
}

/** @param {string} pasta @param {string} arquivo */
const linhas = async (pasta, arquivo) => (await readFile(join(pasta, arquivo), 'utf8')).split('\n').filter(Boolean)
/**
 * Confere que o resumo fecha a conta: as linhas recuadas de cada grupo somam a linha que as
 * abre (e, quando ela não tem número, os negócios), e com site mais sem site são os negócios.
 * @param {string} saida
 */
function conferirParticao (saida) {
  const numero = (/** @type {string} */ linha) => { const m = /: (\d+)/.exec(linha); return m === null ? null : Number(m[1]) }
  const todas = saida.split('\n')
  const negocios = numero(todas.find((l) => l.startsWith('negócios: ')) ?? '')
  assert.notEqual(negocios, null)
  const valor = (/** @type {string} */ rotulo) => numero(todas.find((l) => l.startsWith(`${rotulo}: `)) ?? '')
  assert.equal(Number(valor('com site')) + Number(valor('sem site')), negocios)
  let grupos = 0
  for (let i = 0; i < todas.length; i++) {
    if (todas[i].startsWith(' ') || !todas[i + 1]?.startsWith('  ')) continue
    let soma = 0
    for (let j = i + 1; todas[j]?.startsWith('  '); j++) soma += Number(numero(todas[j]))
    assert.equal(soma, numero(todas[i]) ?? negocios, todas[i])
    grupos++
  }
  return grupos
}
/** @param {string} caminho */
const existe = (caminho) => stat(caminho).then(() => true, () => false)
// o mapa falso não tem site: o teste fica hermético e a leitura do site tem o teste dela no motor-site
const BASE = ['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', 'padaria', '--nao-ler-site']

describe('a linha de comando garimpo', () => {
  /** @type {Awaited<ReturnType<typeof servirOMapa>>} */
  let mapa
  before(async () => { mapa = await servirOMapa() })
  after(async () => { await mapa.fechar() })

  it('a ajuda diz o uso e sai com 0, pelo comando ou pela chave; sem nada, mostra o uso e sai com 2', async () => {
    await comPasta(async (cwd) => {
      for (const args of [['--ajuda'], ['buscar', '--ajuda'], ['-h'], ['--help']]) {
        const r = await rodar(args, { cwd })
        assert.equal(r.codigo, 0)
        assert.match(r.saida, /garimpo buscar/)
        for (const chave of ['--cidade', '--uf', '--ramos', '--ramos-arquivo', '--saida', '--csv', '--sem-area', '--do-zero', '--sem-site', '--sem-site-proprio', '--nao-ler-site', '--ler-fora-da-area', '--nota-minima']) {
          assert.ok(r.saida.includes(chave), `a ajuda não cita ${chave}`)
        }
      }
      const vazio = await rodar([], { cwd })
      assert.equal(vazio.codigo, 2)
      assert.match(vazio.erro, /garimpo buscar/)
    })
  })

  it('a versão é a do package.json, numa linha só, e sai com 0, por --versao ou --version', async () => {
    const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'))
    await comPasta(async (cwd) => {
      for (const args of [['--versao'], ['--version'], ['buscar', '--versao']]) {
        const r = await rodar(args, { cwd })
        assert.equal(r.codigo, 0, r.erro)
        assert.equal(r.saida, `garimpo ${version}\n`)
        assert.equal(r.erro, '')
      }
      const ajuda = await rodar(['--ajuda'], { cwd })
      assert.match(ajuda.saida, /garimpo --versao/)
    })
  })

  it('uma busca completa sai com 0, mostra só contagens e grava a saída na pasta dada', async () => {
    await comPasta(async (cwd) => {
      const pasta = join(cwd, 'resultado')
      const antes = mapa.pedidos.length
      const r = await rodar([...BASE, '--saida', pasta], { cwd, endereco: mapa.endereco })
      assert.equal(r.codigo, 0, r.erro)
      assert.match(r.saida, /^negócios: 3$/m)
      assert.match(r.saida, /^sem site: 3$/m)
      assert.match(r.saida, /^com site: 0$/m)
      assert.match(r.saida, /^com @ apontado: 0$/m)
      assert.match(r.saida, /^ {2}na área: 3$/m)
      assert.match(r.saida, /^ {2}fora da área: 0$/m)
      assert.doesNotMatch(r.saida, /sem localização/)
      assert.equal(conferirParticao(r.saida), 3)
      assert.match(r.saida, /^consultas: 5$/m)
      assert.match(r.saida, /^pedidos: 8$/m)
      assert.match(r.saida, /^veredito: completo$/m)
      assert.ok(r.saida.includes(pasta))
      assert.match(r.saida, /^tempo: /m)
      assert.equal(mapa.pedidos.length - antes, 8)
      assert.equal((await linhas(pasta, 'negocios.jsonl')).length, 3)
      assert.equal(await existe(join(pasta, 'negocios.csv')), false)
      assert.equal(await existe(join(pasta, 'filtrado.jsonl')), false)
      // o terminal não leva nada de negócio: nem nome, nem endereço, nem id
      for (const linha of await linhas(pasta, 'negocios.jsonl')) {
        const n = JSON.parse(linha)
        for (const dado of [n.nome, n.endereco, n.id]) assert.equal((r.saida + r.erro).includes(dado), false)
      }
    })
  })

  it('com a etapa do site ligada o resumo conta os sites lidos e os @ que o site apontou; com --nao-ler-site some', async () => {
    await comPasta(async (cwd) => {
      const ligada = await rodar(['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', 'padaria', '--sem-area', '--saida', join(cwd, 'a')], { cwd, endereco: mapa.endereco })
      assert.equal(ligada.codigo, 0, ligada.erro)
      assert.match(ligada.saida, /^sites lidos: 0$/m)
      assert.match(ligada.saida, /^ {2}recusou a leitura: 0$/m)
      assert.match(ligada.saida, /^com @ apontado: 0 \(0 achados no site\)$/m)
      assert.equal(conferirParticao(ligada.saida), 4)
      const desligada = await rodar([...BASE, '--sem-area', '--saida', join(cwd, 'b')], { cwd, endereco: mapa.endereco })
      assert.equal(desligada.codigo, 0, desligada.erro)
      assert.doesNotMatch(desligada.saida, /sites lidos|achados no site/)
    })
  })

  it('--sem-site segue sendo o filtro dos negócios sem site, e não desliga a etapa do site', async () => {
    await comPasta(async (cwd) => {
      const r = await rodar(['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', 'padaria', '--sem-area', '--sem-site', '--saida', join(cwd, 'c')], { cwd, endereco: mapa.endereco })
      assert.equal(r.codigo, 0, r.erro)
      assert.match(r.saida, /^no filtro: 3$/m)
      assert.match(r.saida, /^sites lidos: 0$/m)
      // sem site próprio: o mapa falso não tem site, então todos passam e vão para o filtrado
      const proprio = await rodar([...BASE, '--sem-area', '--sem-site-proprio', '--saida', join(cwd, 'd')], { cwd, endereco: mapa.endereco })
      assert.equal(proprio.codigo, 0, proprio.erro)
      assert.match(proprio.saida, /^no filtro: 3$/m)
      assert.equal((await linhas(join(cwd, 'd'), 'filtrado.jsonl')).length, 3)
    })
  })

  it('sem --saida, grava em saida/<uf>-<cidade> sob a pasta de trabalho; --csv grava também o CSV', async () => {
    await comPasta(async (cwd) => {
      const r = await rodar([...BASE, '--sem-area', '--csv'], { cwd, endereco: mapa.endereco })
      assert.equal(r.codigo, 0, r.erro)
      const pasta = join(cwd, 'saida', 'sp-barra-do-chapeu')
      assert.ok((await readFile(join(pasta, 'negocios.csv'), 'utf8')).startsWith('﻿id,nome'))
      assert.ok(await existe(join(cwd, 'saida', '.cache')))
      assert.match(r.saida, /^pedidos: 4$/m)
      assert.match(r.saida, /^consultas: 1$/m)
    })
  })

  it('os ramos vêm da lista, do arquivo ou dos dois, sem repetir; o resto da linha é aceito', async () => {
    await comPasta(async (cwd) => {
      const arquivo = join(cwd, 'ramos.txt')
      await writeFile(arquivo, 'mercado\npadaria\n\n  farmácia  \n')
      const r = await rodar(
        ['buscar', '--cidade', CIDADE, '--uf', 'sp', '--ramos', 'padaria, açougue', '--ramos-arquivo', arquivo, '--sem-area', '--sem-instagram', '--posts', '3', '--nao-ler-site'],
        { cwd, endereco: mapa.endereco }
      )
      assert.equal(r.codigo, 0, r.erro)
      assert.match(r.saida, /^consultas: 4$/m, 'padaria, açougue, mercado, farmácia')
    })
  })

  it('a segunda busca na mesma pasta não pede nada; --do-zero pede tudo de novo', async () => {
    await comPasta(async (cwd) => {
      const args = [...BASE, '--sem-area', '--saida', join(cwd, 'p')]
      assert.match((await rodar(args, { cwd, endereco: mapa.endereco })).saida, /^pedidos: 4$/m)
      const de_novo = await rodar(args, { cwd, endereco: mapa.endereco })
      assert.match(de_novo.saida, /^pedidos: 0$/m)
      assert.match(de_novo.saida, /^negócios: 3$/m)
      assert.match((await rodar([...args, '--do-zero'], { cwd, endereco: mapa.endereco })).saida, /^pedidos: 4$/m)
    })
  })

  describe('os filtros gravam o filtrado.jsonl e dizem quantos passaram', () => {
    /** @type {Array<[string, string[], number]>} */
    const casos = [
      ['--sem-site', ['--sem-site'], 3],
      ['--com-site', ['--com-site'], 0],
      ['--so-ramos que bate', ['--so-ramos', 'Padaria'], 3],
      ['--so-ramos que não bate', ['--so-ramos', 'mercado'], 0],
      ['--so-categorias que não bate', ['--so-categorias', 'categoria-que-nao-existe'], 0],
      ['--nota-minima', ['--nota-minima', '3.1'], 2],
      ['--avaliacoes-minimas alto demais', ['--avaliacoes-minimas', '1000000'], 0],
      ['--distancia-maxima-km perto demais', ['--distancia-maxima-km', '0.0001'], 0],
      ['--distancia-maxima-km folgada', ['--distancia-maxima-km', '50'], 3],
      ['--com-arroba', ['--com-arroba'], 0],
      ['--sem-arroba', ['--sem-arroba'], 3],
      ['dois juntos', ['--sem-site', '--nota-minima', '3.2'], 1]
    ]
    for (const [nome, flags, esperados] of casos) {
      it(`${nome}: ${esperados}`, async () => {
        await comPasta(async (cwd) => {
          const pasta = join(cwd, 'f')
          const r = await rodar([...BASE, '--sem-area', '--saida', pasta, ...flags], { cwd, endereco: mapa.endereco })
          assert.equal(r.codigo, 0, r.erro)
          assert.match(r.saida, new RegExp(`^no filtro: ${esperados}$`, 'm'))
          assert.equal((await linhas(pasta, 'filtrado.jsonl')).length, esperados)
          assert.equal((await linhas(pasta, 'negocios.jsonl')).length, 3, 'a saída completa segue inteira')
        })
      })
    }

    it('com --csv o filtrado também sai em CSV', async () => {
      await comPasta(async (cwd) => {
        const pasta = join(cwd, 'f')
        const r = await rodar([...BASE, '--sem-area', '--saida', pasta, '--sem-site', '--csv'], { cwd, endereco: mapa.endereco })
        assert.equal(r.codigo, 0, r.erro)
        assert.ok(await existe(join(pasta, 'filtrado.csv')))
      })
    })
  })

  describe('entrada inválida sai com 2, diz em português o que está errado, numa linha, e não pede nada', () => {
    /** @type {Array<[string, string[], RegExp]>} */
    const ruins = [
      ['sem cidade', ['buscar', '--uf', UF, '--ramos', 'padaria'], /a cidade é obrigatória/],
      ['sem estado', ['buscar', '--cidade', CIDADE, '--ramos', 'padaria'], /o estado é obrigatório/],
      ['estado que não existe', ['buscar', '--cidade', CIDADE, '--uf', 'XX', '--ramos', 'padaria'], /o estado "XX" não existe/],
      ['sem ramos', ['buscar', '--cidade', CIDADE, '--uf', UF], /os ramos são obrigatórios/],
      ['ramos vazio', ['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', ' , '], /os ramos são obrigatórios/],
      ['arquivo de ramos que não existe', [...BASE, '--ramos-arquivo', 'nao-existe.txt'], /não consegui ler o arquivo de ramos/],
      ['chave que não existe', [...BASE, '--foo'], /a opção --foo não existe/],
      ['comando que não existe', ['varrer'], /o comando "varrer" não existe/],
      ['nota que não é número', [...BASE, '--nota-minima', 'abc'], /--nota-minima precisa ser um número/],
      ['nota acima de 5', [...BASE, '--nota-minima', '9'], /--nota-minima precisa ser um número de 0 a 5/],
      ['número vazio', [...BASE, '--avaliacoes-minimas', ''], /--avaliacoes-minimas precisa ser um número/],
      ['distância zero', [...BASE, '--distancia-maxima-km', '0'], /--distancia-maxima-km precisa ser um número maior que zero/],
      ['sem-site e com-site', [...BASE, '--sem-site', '--com-site'], /--sem-site e --com-site se contradizem/],
      ['com-arroba e sem-arroba', [...BASE, '--com-arroba', '--sem-arroba'], /--com-arroba e --sem-arroba se contradizem/],
      ['posts negativo', [...BASE, '--posts', '-1'], /o valor de --posts não pode começar com "-"/],
      ['saída sem valor', [...BASE, '--saida'], /--saida precisa de um valor/],
      ['chave sem valor que recebe um', [...BASE, '--csv=sim'], /--csv não leva valor/]
    ]
    for (const [nome, args, esperado] of ruins) {
      it(`${nome}`, async () => {
        await comPasta(async (cwd) => {
          const antes = mapa.pedidos.length
          const r = await rodar(args, { cwd, endereco: mapa.endereco })
          assert.equal(r.codigo, 2, `saiu com ${r.codigo}: ${r.erro}`)
          assert.match(r.erro, esperado)
          assert.match(r.erro, /^garimpo: .+ \(garimpo --ajuda mostra o uso\)\n$/, 'a mensagem é uma linha só, com a dica da ajuda')
          assert.doesNotMatch(r.erro, /\b(Option|option|Unknown|argument)\b/, 'mensagem em inglês')
          assert.equal(mapa.pedidos.length, antes)
          assert.equal(await existe(join(cwd, 'saida')), false)
        })
      })
    }

    it('o endereço de teste torto também é entrada inválida', async () => {
      await comPasta(async (cwd) => {
        for (const valor of ['isto não é json', '[]', '{"mapa":5}', '{"mapa":"ftp://x.exemplo.invalid"}', '{"mapa":"http://127.0.0.1:1","ritmoMs":-1}']) {
          const r = await rodar(BASE, { cwd, env: { GARIMPO_ENDERECOS: valor } })
          assert.equal(r.codigo, 2, `${valor}: saiu com ${r.codigo} ${r.erro}`)
        }
      })
    })
  })

  it('o mapa bloqueando sai com 3: parcial, com o veredito dito e a saída gravada', async () => {
    const bloqueado = await servirOMapa((url) => (url.pathname === '/search' ? { status: 429, texto: '' } : responderComoOMapa(url)))
    try {
      await comPasta(async (cwd) => {
        const pasta = join(cwd, 'b')
        const r = await rodar([...BASE, '--saida', pasta], { cwd, endereco: bloqueado.endereco })
        assert.equal(r.codigo, 3, r.erro)
        assert.match(r.saida, /^veredito: parcial$/m)
        assert.match(r.saida, /^motivo: mapa-bloqueado$/m)
        assert.equal(JSON.parse(await readFile(join(pasta, 'relatorio.json'), 'utf8')).veredito, 'parcial')
      })
    } finally {
      await bloqueado.fechar()
    }
  })

  it('a página do mapa que mudou de formato sai com 4 e diz isso', async () => {
    const mudou = await servirOMapa((url) => (url.pathname === '/search' && url.searchParams.get('q') !== `${CIDADE}, ${UF}`
      ? { status: 200, texto: '<html>outra coisa</html>' }
      : responderComoOMapa(url)))
    try {
      await comPasta(async (cwd) => {
        const r = await rodar([...BASE, '--saida', join(cwd, 'm')], { cwd, endereco: mudou.endereco })
        assert.equal(r.codigo, 4, r.erro)
        assert.match(r.erro, /formato/)
        assert.match(r.saida, /^veredito: abortado$/m)
      })
    } finally {
      await mudou.fechar()
    }
  })

  it('a pasta em uso por outra execução sai com 5, sem pedir nada', async () => {
    await comPasta(async (cwd) => {
      const pasta = join(cwd, 'ocupada')
      await mkdir(pasta, { recursive: true })
      await writeFile(join(pasta, '.trava'), String(process.pid)) // este processo está vivo
      const antes = mapa.pedidos.length
      const r = await rodar([...BASE, '--saida', pasta], { cwd, endereco: mapa.endereco })
      assert.equal(r.codigo, 5, r.erro)
      assert.match(r.erro, /pasta/)
      assert.equal(mapa.pedidos.length, antes)
    })
  })

  it('o mapa que não responde na busca da cidade sai com 3: parcial, com o motivo dito e sem pilha', async () => {
    const caido = await servirOMapa()
    const endereco = caido.endereco
    await caido.fechar()
    await comPasta(async (cwd) => {
      const r = await rodar([...BASE, '--saida', join(cwd, 'q')], {
        cwd, env: { GARIMPO_ENDERECOS: JSON.stringify({ mapa: endereco, ritmoMs: 0 }) }
      })
      assert.equal(r.codigo, 3, r.erro)
      assert.match(r.saida, /^veredito: parcial$/m)
      assert.match(r.saida, /^motivo: mapa-sem-resposta$/m)
      assert.equal(/\n\s+at /.test(r.erro), false)
    })
  })
})

describe('a linha de comando e a área', () => {
  it('o site do negócio de fora da área só se lê com --ler-fora-da-area; e a variável de teste não abre a rede local', async () => {
    let endereco = ''
    const [a, b, c] = lugaresDaFixtura('lista-pequena.txt')
    const responder = (/** @type {URL} */ url) => {
      if (url.pathname === '/search' && url.searchParams.get('q') === `padaria em ${CIDADE}, ${UF}` && !(url.searchParams.get('pb') ?? '').includes('!8i')) {
        const longe = variar(c, { id: 'longe-1', lat: -25.4, lng: -49.3, cidade: 'Outra Cidade', site: `${endereco}/site-de-longe/` })
        return { status: 200, texto: paginaDeLista([a, b, c, longe]) }
      }
      if (url.pathname === '/site-de-longe/') return { status: 200, texto: '<html><body><p>Texto inventado</p></body></html>', cabecalhos: { 'content-type': 'text/html; charset=utf-8' } }
      return responderComoOMapa(url)
    }
    const servidor = await servirOMapa(responder)
    endereco = servidor.endereco
    try {
      await comPasta(async (cwd) => {
        const comum = ['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', 'padaria', '--sem-area']
        const sem = await rodar([...comum, '--saida', join(cwd, 'a')], { cwd, endereco })
        assert.equal(sem.codigo, 0, sem.erro)
        assert.match(sem.saida, /^ {2}fora da área: 1$/m)
        conferirParticao(sem.saida)
        assert.match(sem.saida, /^sites lidos: 0$/m)
        // o programa publicado, com a variável de teste: o site no 127.0.0.1 se tenta e se recusa
        const com = await rodar([...comum, '--ler-fora-da-area', '--saida', join(cwd, 'b')], { cwd, endereco })
        assert.equal(com.codigo, 0, com.erro)
        assert.match(com.saida, /^sites lidos: 1$/m)
        assert.match(com.saida, /^ {2}no ar: 0$/m)
        assert.equal(conferirParticao(com.saida), 4)
        // a rede local só se abre pela chamada de dentro, que nenhum usuário alcança
        /** @type {string[]} */
        const saidas = []
        const codigo = await principal([...comum, '--ler-fora-da-area', '--saida', join(cwd, 'c')], {
          env: { GARIMPO_ENDERECOS: JSON.stringify({ mapa: endereco, instagram: 'http://127.0.0.1:1', ritmoMs: 0 }) },
          saida: (t) => { saidas.push(t) },
          erro: () => {},
          permitirRedeLocal: true
        })
        assert.equal(codigo, 0)
        assert.match(saidas.join(''), /^sites lidos: 1$/m)
        assert.match(saidas.join(''), /^ {2}no ar: 1$/m)
      })
    } finally {
      await servidor.fechar()
    }
  })
})

describe('a linha de comando e o Instagram', () => {
  const PERFIL = { usuario: { full_name: 'Padaria Exemplo 1', biography: 'Pães inventados', follower_count: 1200, all_media_count: 310, is_private: false } }
  const [A, B, C] = lugaresDaFixtura('lista-pequena.txt')

  /** Um mapa em que o primeiro negócio aponta o @ exemplo_padaria. */
  const comArroba = () => servirOMapa((url) => {
    if (url.pathname === '/search' && url.searchParams.get('q') === `padaria em ${CIDADE}, ${UF}` && !(url.searchParams.get('pb') ?? '').includes('!8i')) {
      return { status: 200, texto: paginaDeLista([variar(A, { id: 'l-1', site: 'https://www.instagram.com/exemplo_padaria/' }), B, C]) }
    }
    return responderComoOMapa(url)
  })
  const COMUM = ['buscar', '--cidade', CIDADE, '--uf', UF, '--ramos', 'padaria', '--sem-area', '--nao-ler-site']

  /**
   * @param {Parameters<typeof servirOInstagram>[0]} perfis
   * @param {(m: Awaited<ReturnType<typeof comArroba>>, ig: Awaited<ReturnType<typeof servirOInstagram>>) => Promise<void>} corpo
   */
  async function comServidores (perfis, corpo) {
    const m = await comArroba()
    const ig = await servirOInstagram(perfis)
    try {
      await corpo(m, ig)
    } finally {
      await m.fechar()
      await ig.fechar()
    }
  }

  it('lê o perfil do @ apontado, conta os perfis no resumo e não mostra nada do perfil na tela', async () => {
    await comServidores({ perfis: { exemplo_padaria: PERFIL, instagram: PERFIL } }, async (m, ig) => {
      await comPasta(async (cwd) => {
        const pasta = join(cwd, 'p')
        const r = await rodar([...COMUM, '--saida', pasta], { cwd, endereco: m.endereco, instagram: ig.endereco })
        assert.equal(r.codigo, 0, r.erro)
        assert.match(r.saida, /^perfis do Instagram:$/m)
        assert.match(r.saida, /^ {2}lidos: 1$/m)
        assert.match(r.saida, /^ {2}não lidos: 0 \(restritos 0, bloqueados 0\)$/m)
        assert.match(r.saida, /^ {2}sem @ apontado: 2$/m)
        conferirParticao(r.saida)
        assert.equal(await existe(join(pasta, 'perfis.jsonl')), true)
        for (const dado of ['exemplo_padaria', 'Padaria Exemplo 1', 'Pães inventados']) assert.equal((r.saida + r.erro).includes(dado), false, dado)
      })
    })
  })

  it('--sem-instagram não faz pedido nenhum ao Instagram e o resumo não fala de perfil', async () => {
    await comServidores({ perfis: { exemplo_padaria: PERFIL, instagram: PERFIL } }, async (m, ig) => {
      await comPasta(async (cwd) => {
        const r = await rodar([...COMUM, '--sem-instagram', '--saida', join(cwd, 'p')], { cwd, endereco: m.endereco, instagram: ig.endereco })
        assert.equal(r.codigo, 0, r.erro)
        assert.equal(ig.falso.chamadas.length, 0)
        assert.doesNotMatch(r.saida, /perfis do Instagram/)
      })
    })
  })

  it('--posts manda: 0 não faz consulta de post, 2 faz duas, e 13 é entrada inválida', async () => {
    await comServidores({ perfis: { exemplo_padaria: PERFIL, instagram: PERFIL } }, async (m, ig) => {
      await comPasta(async (cwd) => {
        const consultas = () => ig.falso.chamadas.filter((c) => c.metodo === 'POST').length
        const zero = await rodar([...COMUM, '--posts', '0', '--saida', join(cwd, 'a')], { cwd, endereco: m.endereco, instagram: ig.endereco })
        assert.equal(zero.codigo, 0, zero.erro)
        assert.equal(consultas(), 0)
        const dois = await rodar([...COMUM, '--posts', '2', '--do-zero', '--saida', join(cwd, 'b')], { cwd, endereco: m.endereco, instagram: ig.endereco })
        assert.equal(dois.codigo, 0, dois.erro)
        assert.equal(consultas(), 2)
        const torto = await rodar([...COMUM, '--posts', '13', '--saida', join(cwd, 'c')], { cwd, endereco: m.endereco, instagram: ig.endereco })
        assert.equal(torto.codigo, 2, torto.erro)
      })
    })
  })

  it('o Instagram bloqueando sai com 3 e diz o motivo, e o mapa não é tocado', async () => {
    await comServidores({ perfis: { exemplo_padaria: { status: 429 }, instagram: PERFIL } }, async (m, ig) => {
      await comPasta(async (cwd) => {
        const r = await rodar([...COMUM, '--saida', join(cwd, 'p')], { cwd, endereco: m.endereco, instagram: ig.endereco })
        assert.equal(r.codigo, 3, r.erro)
        assert.match(r.saida, /^veredito: parcial$/m)
        assert.match(r.saida, /^motivo: instagram-bloqueado$/m)
        assert.match(r.saida, /^ {2}lidos: 0$/m)
        assert.match(r.saida, /^ {2}não lidos: 1 \(restritos 0, bloqueados 1\)$/m)
        assert.match(r.saida, /^ {2}sem @ apontado: 2$/m)
        conferirParticao(r.saida)
        assert.match(r.saida, /^negócios: 3$/m)
      })
    })
  })
})

describe('a linha de comando conferir', () => {
  const PERFIL_DE_CONTROLE = { usuario: { full_name: 'Conta Exemplo', biography: 'Texto inventado', follower_count: 10, all_media_count: 12, is_private: false } }

  /**
   * @param {{ mapa?: Parameters<typeof servirOMapa>[0], instagram?: Parameters<typeof servirOInstagram>[0] }} cenario
   * @param {(rodarConferir: () => Promise<{ codigo: number, saida: string, erro: string }>) => Promise<void>} corpo
   */
  async function conferirCom ({ mapa, instagram = { perfis: { instagram: PERFIL_DE_CONTROLE } } }, corpo) {
    const m = await servirOMapa(mapa)
    const ig = await servirOInstagram(instagram)
    try {
      await comPasta(async (cwd) => corpo(() => rodar(['conferir'], { cwd, endereco: m.endereco, instagram: ig.endereco })))
    } finally {
      await m.fechar()
      await ig.fechar()
    }
  }

  it('as duas fontes respondendo: uma linha por fonte e saída 0', async () => {
    await conferirCom({}, async (rodarConferir) => {
      const r = await rodarConferir()
      assert.equal(r.codigo, 0, r.erro)
      assert.match(r.saida, /^mapa: ok$/m)
      assert.match(r.saida, /^instagram: ok$/m)
    })
  })

  it('o mapa bloqueando sai com 3; o formato do mapa que mudou, com 4', async () => {
    await conferirCom({ mapa: (url) => (url.pathname === '/search' ? { status: 429, texto: '' } : responderComoOMapa(url)) }, async (rodarConferir) => {
      const r = await rodarConferir()
      assert.equal(r.codigo, 3, r.erro)
      assert.match(r.saida, /^mapa: bloqueado \(bloqueio\)$/m)
      assert.match(r.saida, /^instagram: ok$/m)
    })
    await conferirCom({ mapa: (url) => (url.pathname === '/search' ? { status: 200, texto: '<html>outra coisa</html>' } : responderComoOMapa(url)) }, async (rodarConferir) => {
      const r = await rodarConferir()
      assert.equal(r.codigo, 4, r.erro)
      assert.match(r.saida, /^mapa: formato mudou \(formato-mudou\)$/m)
    })
  })

  it('o Instagram com a página casca sai com 4, e com o formato e o bloqueio juntos vale o mais grave', async () => {
    await conferirCom({ instagram: { perfis: { instagram: { pagina: 'casca' } } } }, async (rodarConferir) => {
      const r = await rodarConferir()
      assert.equal(r.codigo, 4, r.erro)
      assert.match(r.saida, /^instagram: formato mudou \(formato-mudou\)$/m)
      assert.match(r.saida, /^mapa: ok$/m)
    })
    await conferirCom({
      mapa: (url) => (url.pathname === '/search' ? { status: 429, texto: '' } : responderComoOMapa(url)),
      instagram: { perfis: { instagram: { pagina: 'casca' } } }
    }, async (rodarConferir) => {
      assert.equal((await rodarConferir()).codigo, 4)
    })
  })

  it('a tela só leva o estado e o motivo: nada do que o perfil de controle mostra', async () => {
    await conferirCom({}, async (rodarConferir) => {
      const r = await rodarConferir()
      for (const dado of ['Conta Exemplo', 'Texto inventado']) assert.equal((r.saida + r.erro).includes(dado), false, dado)
    })
  })

  it('conferir com palavra a mais é comando inexistente (saída 2) e nenhuma fonte é consultada', async () => {
    const m = await servirOMapa()
    try {
      await comPasta(async (cwd) => {
        const r = await rodar(['conferir', 'extra'], { cwd, endereco: m.endereco })
        assert.equal(r.codigo, 2)
        assert.equal(m.pedidos.length, 0)
      })
    } finally {
      await m.fechar()
    }
  })

  it('o conferir não aceita as opções da busca (entrada inválida, saída 2) e a ajuda o descreve', async () => {
    await comPasta(async (cwd) => {
      const r = await rodar(['conferir', '--cidade', CIDADE], { cwd })
      assert.equal(r.codigo, 2)
      assert.match(r.erro, /conferir/)
      const ajuda = await rodar(['--ajuda'], { cwd })
      assert.match(ajuda.saida, /garimpo conferir/)
      assert.doesNotMatch(ajuda.saida, /sem efeito/)
    })
  })
})

describe('o erro que ninguém previu', () => {
  it('sai com 1 e diz só o tipo: a mensagem, que pode levar dado de negócio, não aparece', () => {
    const dado = 'Padaria Exemplo 1'
    assert.deepEqual(dizerErro(new TypeError(`falhou em ${dado}`)), { codigo: 1, mensagem: 'garimpo: erro inesperado (TypeError)' })
    assert.deepEqual(dizerErro(dado), { codigo: 1, mensagem: 'garimpo: erro inesperado (string)' })
  })
})
