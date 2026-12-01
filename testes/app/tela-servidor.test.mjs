// O servidor da tela de ponta a ponta, com pedidos HTTP de verdade: só 127.0.0.1, a
// fronteira (Host, Origin, token), a lista fechada de arquivos, os cabeçalhos de segurança,
// a busca que começa e manda os eventos por SSE na ordem, a reconexão que não repete, a
// segunda busca recusada e o terminal que só leva contagem. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { abrirTela } from '../../src/app/tela/servidor.mjs'
import { ErroGarimpo, CODIGOS } from '../../src/compartilhado/erros.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { CIDADE, UF, servirOMapa } from '../auxiliares/mapa-falso.mjs'
import { buscaContraOsFalsos, buscaDeRoteiro, ouvir, pedir } from '../auxiliares/tela.mjs'

const BUSCA = { cidade: CIDADE, uf: UF, ramos: ['padaria'] }

/**
 * Abre a tela numa pasta temporária, roda o corpo e fecha tudo.
 * @param {(t: { tela: Awaited<ReturnType<typeof abrirTela>>, base: string, pasta: string, ditos: string[] }) => Promise<void>} corpo
 * @param {{ garimpar?: (opcoes: any) => AsyncIterable<any> }} [como]
 */
async function comTela (corpo, { garimpar = buscaDeRoteiro([]).garimpar } = {}) {
  await comPasta(async (pasta) => {
    /** @type {string[]} */
    const ditos = []
    const tela = await abrirTela({ garimpar, raiz: pasta, dizer: (t) => ditos.push(t) })
    try {
      await corpo({ tela, base: `http://127.0.0.1:${tela.porta}`, pasta, ditos })
    } finally {
      await tela.fechar()
    }
  })
}

describe('o servidor da tela', () => {
  it('escuta só no 127.0.0.1, numa porta livre, e o endereço leva o token', async () => {
    await comTela(async ({ tela }) => {
      assert.ok(tela.porta > 0)
      assert.equal(tela.endereco, `http://127.0.0.1:${tela.porta}/?t=${tela.token}`)
      assert.equal(tela.ouvindo, '127.0.0.1')
    })
  })

  it('o token do endereço vira o cookie, e a página sai com os cabeçalhos de segurança', async () => {
    await comTela(async ({ tela, base }) => {
      const troca = await pedir(base, `/?t=${tela.token}`)
      assert.equal(troca.status, 303)
      assert.equal(troca.cabecalhos.location, '/')
      assert.match(String(troca.cabecalhos['set-cookie']), /HttpOnly; SameSite=Strict/)
      const pagina = await pedir(base, '/', { cookie: tela.token })
      assert.equal(pagina.status, 200)
      assert.match(String(pagina.cabecalhos['content-type']), /^text\/html; charset=utf-8/)
      assert.match(pagina.texto, /<main/)
      assert.match(pagina.texto, /uso responsável/i)
      const csp = String(pagina.cabecalhos['content-security-policy'])
      for (const regra of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "frame-ancestors 'none'"]) assert.ok(csp.includes(regra), regra)
      assert.equal(pagina.cabecalhos['x-content-type-options'], 'nosniff')
      assert.equal(pagina.cabecalhos['referrer-policy'], 'no-referrer')
      assert.equal(pagina.cabecalhos['cache-control'], 'no-store')
      assert.equal(pagina.cabecalhos['x-frame-options'], 'DENY')
      assert.equal(pagina.cabecalhos['cross-origin-resource-policy'], 'same-origin')
      assert.equal(pagina.cabecalhos['cross-origin-opener-policy'], 'same-origin')
    })
  })

  it('o Host de fora dá 403 e o pedido sem token dá 401, na página e na API', async () => {
    await comTela(async ({ tela, base }) => {
      assert.equal((await pedir(base, `/?t=${tela.token}`, { cabecalhos: { host: `ataque.exemplo:${tela.porta}` } })).status, 403)
      assert.equal((await pedir(base, '/api/buscas', { cookie: tela.token, cabecalhos: { host: `ataque.exemplo:${tela.porta}` } })).status, 403)
      assert.equal((await pedir(base, '/api/buscas', { metodo: 'POST', corpo: BUSCA, cookie: tela.token, cabecalhos: { origin: 'http://ataque.exemplo' } })).status, 403)
      assert.equal((await pedir(base, '/')).status, 401)
      assert.equal((await pedir(base, '/api/buscas')).status, 401)
      assert.equal((await pedir(base, '/api/eventos')).status, 401)
    })
  })

  it('serve só a lista fechada de arquivos, cada um com o tipo dele', async () => {
    await comTela(async ({ tela, base }) => {
      const tipos = {
        '/marca/marca.css': /^text\/css/,
        '/marca/fontes/manrope-variavel-latin.woff2': /^font\/woff2/,
        '/marca/fontes/geist-mono-variavel-latin-ext.woff2': /^font\/woff2/,
        '/marca/icone-pequeno.svg': /^image\/svg\+xml/,
        '/pagina/tela.css': /^text\/css/,
        '/pagina/resultado.css': /^text\/css/,
        '/pagina/tela.mjs': /^text\/javascript/,
        '/pagina/estado.mjs': /^text\/javascript/,
        '/dominio/contagens.mjs': /^text\/javascript/,
        '/dominio/whatsapp.mjs': /^text\/javascript/
      }
      for (const [caminho, tipo] of Object.entries(tipos)) {
        const r = await pedir(base, caminho, { cookie: tela.token })
        assert.equal(r.status, 200, caminho)
        assert.match(String(r.cabecalhos['content-type']), tipo, caminho)
      }
      for (const caminho of ['/marca/tokens.json', '/package.json', '/pagina/../../cli.mjs', '/marca/../package.json', '/%2e%2e/package.json', '/src/app/cli.mjs', '/pagina/', '/api/nada']) {
        assert.equal((await pedir(base, caminho, { cookie: tela.token })).status, 404, caminho)
      }
      assert.equal((await pedir(base, '/', { metodo: 'DELETE', cookie: tela.token })).status, 405)
    })
  })

  it('tudo o que a página pede existe: o que o HTML carrega, os imports dos módulos e os arquivos que eles citam', async () => {
    await comTela(async ({ tela, base }) => {
      const pagina = join(import.meta.dirname, '../../src/app/tela/pagina')
      const pedidos = new Set()
      const html = await readFile(join(pagina, 'index.html'), 'utf8')
      for (const [, caminho] of html.matchAll(/(?:href|src)="(\/[^"]+)"/g)) pedidos.add(caminho)
      for (const nome of (await readdir(pagina)).filter((n) => n.endsWith('.mjs'))) {
        const codigo = await readFile(join(pagina, nome), 'utf8')
        // o import se resolve como o navegador resolve, a partir do endereço do módulo
        for (const [, relativo] of codigo.matchAll(/from '(\.{1,2}\/[^']+)'/g)) pedidos.add(new URL(relativo, `http://tela/pagina/${nome}`).pathname)
        for (const [, caminho] of codigo.matchAll(/'(\/(?:marca|pagina)\/[^']+)'/g)) pedidos.add(caminho)
      }
      assert.ok(pedidos.size > 10, `achou ${pedidos.size} pedidos: a leitura dos imports quebrou`)
      for (const caminho of pedidos) assert.equal((await pedir(base, caminho, { cookie: tela.token })).status, 200, caminho)
    })
  })

  it('a busca só começa com JSON de até 16 KB e com as opções que a tela tem', async () => {
    await comTela(async ({ tela, base }) => {
      const semJson = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: 'cidade=x', cookie: tela.token, cabecalhos: { 'content-type': 'application/x-www-form-urlencoded' } })
      assert.equal(semJson.status, 415)
      const grande = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: JSON.stringify({ ...BUSCA, cidade: 'x'.repeat(17 * 1024) }), cookie: tela.token, cabecalhos: { 'content-type': 'application/json' } })
      assert.equal(grande.status, 413)
      const torto = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: '{', cookie: tela.token, cabecalhos: { 'content-type': 'application/json' } })
      assert.equal(torto.status, 400)
      const proibida = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: { ...BUSCA, permitirRedeLocal: true }, cookie: tela.token })
      assert.equal(proibida.status, 400)
      assert.match(proibida.json.erro, /permitirRedeLocal/)
    })
  })

  it('a busca começa, os eventos chegam por SSE na ordem, e a reconexão não repete', async () => {
    const roteiro = buscaDeRoteiro([
      { tipo: 'progresso', ramo: 'padaria', consulta: 'base', feitas: 1, total: 1, negocios: 1 },
      { tipo: 'negocio', negocio: { id: 'lugar-inventado-a1', nome: 'Texto inventado 1' } },
      { tipo: 'site', etapa: 'site', id: 'lugar-inventado-a1', resultado: { estado: 'no-ar' } },
      { tipo: 'aviso', codigo: 'teste', mensagem: 'um aviso' },
      { tipo: 'fim', relatorio: { veredito: 'completo', etapas: { negocios: 1 } }, pasta: 'qualquer', negocios: [] }
    ])
    await comTela(async ({ tela, base, pasta }) => {
      const r = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: { ...BUSCA, posts: 0 }, cookie: tela.token })
      assert.equal(r.status, 202)
      assert.match(r.json.nome, /^sp-barra-do-chapeu-\d{8}-\d{6}$/)
      const opcoes = roteiro.chamadas[0]
      assert.equal(opcoes.saida, join(pasta, 'saida', r.json.nome))
      assert.equal(opcoes.cache, join(pasta, 'saida', '.cache'), 'as buscas da tela dividem o cache')
      assert.equal(opcoes.posts, 0)
      assert.ok(opcoes.sinal instanceof AbortSignal)
      assert.equal(opcoes.fetch, undefined)

      const ate = await ouvir(base, tela.token, (e) => e.tipo === 'aviso')
      assert.deepEqual(ate.map((e) => e.dados.tipo), ['inicio', 'progresso', 'negocio', 'site', 'aviso'])
      assert.equal(ate[0].dados.nome, r.json.nome)
      assert.deepEqual(ate[3].dados, { tipo: 'site', id: 'lugar-inventado-a1', resultado: { estado: 'no-ar' } })

      const segunda = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: BUSCA, cookie: tela.token })
      assert.equal(segunda.status, 409)

      roteiro.soltar()
      const resto = await ouvir(base, tela.token, (e) => e.tipo === 'encerrada', { ultimo: String(ate.at(-1)?.id) })
      assert.deepEqual(resto.map((e) => e.dados.tipo), ['fim', 'encerrada'])
      assert.ok(resto[0].id > /** @type {number} */ (ate.at(-1)?.id))
      assert.equal(resto[0].dados.nome, r.json.nome)

      const guardada = JSON.parse(await readFile(join(pasta, 'saida', r.json.nome, 'busca.json'), 'utf8'))
      assert.equal(guardada.versao, 1)
      assert.deepEqual(guardada.opcoes, { ...BUSCA, posts: 0, filtro: {} })
    }, { garimpar: roteiro.garimpar })
  })

  it('o erro do motor chega como evento, com o código e a mensagem dele', async () => {
    const roteiro = buscaDeRoteiro([new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o estado "XX" não existe'), { tipo: 'nunca' }])
    await comTela(async ({ tela, base }) => {
      assert.equal((await pedir(base, '/api/buscas', { metodo: 'POST', corpo: { ...BUSCA, uf: 'XX' }, cookie: tela.token })).status, 202)
      const eventos = await ouvir(base, tela.token, (e) => e.tipo === 'encerrada')
      assert.deepEqual(eventos.map((e) => e.dados.tipo), ['inicio', 'erro', 'encerrada'])
      assert.deepEqual(eventos[1].dados, { tipo: 'erro', codigo: 'ENTRADA_INVALIDA', mensagem: 'o estado "XX" não existe' })
    }, { garimpar: roteiro.garimpar })
    // o erro inesperado chega sem a mensagem dele, que pode trazer pedaço de página de terceiro
    const inesperado = buscaDeRoteiro([new TypeError('Texto inventado 1 (11) 90000-0001'), { tipo: 'nunca' }])
    await comTela(async ({ tela, base, ditos }) => {
      await pedir(base, '/api/buscas', { metodo: 'POST', corpo: BUSCA, cookie: tela.token })
      const eventos = await ouvir(base, tela.token, (e) => e.tipo === 'encerrada')
      assert.deepEqual(eventos[1].dados, { tipo: 'erro', codigo: 'ERRO', mensagem: 'um erro inesperado parou a busca' })
      assert.ok(ditos.some((t) => t.endsWith('erro inesperado (TypeError)')))
      assert.ok(!ditos.join('\n').includes('90000-0001'))
    }, { garimpar: inesperado.garimpar })
  })

  it('cancelar aborta o sinal da busca, e sem busca rodando dá 409', async () => {
    const roteiro = buscaDeRoteiro([{ tipo: 'progresso', feitas: 0, total: 1, negocios: 0 }, { tipo: 'nunca' }])
    await comTela(async ({ tela, base }) => {
      assert.equal((await pedir(base, '/api/cancelar', { metodo: 'POST', cookie: tela.token, corpo: {} })).status, 409)
      await pedir(base, '/api/buscas', { metodo: 'POST', corpo: BUSCA, cookie: tela.token })
      await ouvir(base, tela.token, (e) => e.tipo === 'progresso')
      assert.equal((await pedir(base, '/api/cancelar', { metodo: 'POST', cookie: tela.token, corpo: {} })).status, 202)
      const eventos = await ouvir(base, tela.token, (e) => e.tipo === 'encerrada')
      assert.equal(roteiro.chamadas[0].sinal.aborted, true)
      assert.equal(eventos.find((e) => e.dados.tipo === 'fim')?.dados.relatorio.veredito, 'abortado')
    }, { garimpar: roteiro.garimpar })
  })

  it('uma busca de verdade contra o mapa falso: os negócios no SSE, e o terminal só com contagem', async () => {
    const mapa = await servirOMapa()
    try {
      await comTela(async ({ tela, base, ditos }) => {
        const r = await pedir(base, '/api/buscas', { metodo: 'POST', corpo: { ...BUSCA, area: false, lerSite: false, instagram: false }, cookie: tela.token })
        assert.equal(r.status, 202)
        const eventos = await ouvir(base, tela.token, (e) => e.tipo === 'encerrada')
        const negocios = eventos.filter((e) => e.dados.tipo === 'negocio').map((e) => e.dados.negocio)
        assert.equal(negocios.length, 3)
        const fim = eventos.find((e) => e.dados.tipo === 'fim')?.dados
        assert.equal(fim.relatorio.veredito, 'completo')
        assert.equal(fim.negocios.length, 3)
        assert.equal(fim.nome, r.json.nome)
        const terminal = ditos.join('\n')
        assert.match(terminal, /veredito: completo/)
        assert.match(terminal, /negócios: 3/)
        for (const n of negocios) {
          assert.ok(!terminal.includes(n.nome), 'o nome do negócio foi ao terminal')
          if (n.telefone) assert.ok(!terminal.includes(n.telefone.cru) && !terminal.includes(String(n.telefone.e164)), 'o telefone foi ao terminal')
        }
      }, { garimpar: buscaContraOsFalsos({ mapa: mapa.endereco }) })
    } finally {
      await mapa.fechar()
    }
  })
})
