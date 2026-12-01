// A porta da biblioteca e as pastas do motor. A porta pública é `garimpar(opcoes)` e
// `coletar(opcoes)`: a injeção de etapa é de teste e mora numa função interna, que a porta
// não exporta. E o motor nunca deixa o resultado de uma busca (negócios, perfis, o cache de
// páginas) à vista do git de quem o usa: grava um `.gitignore` com `*` nas pastas que cria.
// A porta também recusa o `fetch` e o `permitirRedeLocal`, que só os testes usam: com eles, o
// pedido do site perderia a conferência do endereço na resolução que conecta.
// Só dado inventado; o mapa da porta é um servidor local em 127.0.0.1, nenhum pedido sai da máquina.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import * as porta from '../../src/app/index.mjs'
import { garimparComEtapas, coletarComEtapas } from '../../src/app/motor.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo } from '../auxiliares/falsos.mjs'
import { CIDADE, UF, criarFetchDoMapa, servirOMapa } from '../auxiliares/mapa-falso.mjs'
import { erroGarimpo } from '../auxiliares/falsos.mjs'

/**
 * @param {Record<string, unknown>} extra
 */
function montar (extra) {
  const relogio = criarRelogioFalso()
  const mapa = criarFetchDoMapa()
  const opcoes = { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, area: false, fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5), ...extra }
  return { relogio, opcoes }
}

/**
 * As opções da porta: sem fetch, o mapa é um servidor local pelo `enderecos`, sem espera entre
 * pedidos, e o Instagram e o site ficam desligados.
 * @param {string} endereco
 * @param {Record<string, unknown>} extra
 */
function opcoesDaPorta (endereco, extra) {
  return { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, area: false, instagram: false, enderecos: { mapa: endereco, instagram: 'http://127.0.0.1:1' }, ritmo: { '127.0.0.1': { intervaloMs: 0 } }, sorteio: sorteioFixo(0.5), ...extra }
}

/** Uma etapa que conta quantos negócios recebeu. */
function etapaQueConta () {
  const visto = { recebidos: 0 }
  return {
    visto,
    etapa: { nome: 'conta', concorrencia: 1, aceita: () => true, processar: async () => { visto.recebidos += 1; return { ok: true } } }
  }
}

/** @param {string} caminho */
const existe = (caminho) => stat(caminho).then(() => true, () => false)

describe('a porta pública', () => {
  it('garimpar e coletar da porta só têm as opções: a etapa que se tenta injetar não roda', async () => {
    const mapa = await servirOMapa()
    try {
      await comPasta(async (pasta) => {
        const { visto, etapa } = etapaQueConta()
        const opcoes = opcoesDaPorta(mapa.endereco, { saida: pasta })
        const interno = /** @type {any} */ ({ etapas: [etapa] })
        let negocios = 0
        for await (const evento of /** @type {any} */ (porta.garimpar)(opcoes, interno)) if (evento.tipo === 'negocio') negocios += 1
        assert.equal(negocios, 3, 'a porta garimpou pelo mapa local')
        assert.equal(visto.recebidos, 0, 'o garimpar da porta rodou a etapa injetada')
        const { negocios: coletados } = await /** @type {any} */ (porta.coletar)({ ...opcoes, doZero: true }, interno)
        assert.equal(coletados.length, 3)
        assert.equal(visto.recebidos, 0, 'o coletar da porta rodou a etapa injetada')
      })
    } finally {
      await mapa.fechar()
    }
  })

  it('o fetch e o permitirRedeLocal não entram pela porta: ENTRADA_INVALIDA antes de qualquer pedido', async () => {
    const mapa = await servirOMapa()
    try {
      await comPasta(async (pasta) => {
        /** @type {string[]} */
        const pedidosDoFetch = []
        const fetchQueConta = /** @type {typeof fetch} */ (async (/** @type {any} */ u) => { pedidosDoFetch.push(String(u)); throw new Error('a porta não devia pedir') })
        for (const extra of [{ fetch: fetchQueConta }, { permitirRedeLocal: true }, { permitirRedeLocal: false }]) {
          const opcoes = opcoesDaPorta(mapa.endereco, { saida: pasta, ...extra })
          const chave = Object.keys(extra)[0]
          await assert.rejects((async () => { for await (const _ of porta.garimpar(/** @type {any} */ (opcoes))) { void _ } })(), erroGarimpo('ENTRADA_INVALIDA'), `garimpar com ${chave}`)
          await assert.rejects(porta.coletar(/** @type {any} */ (opcoes)), erroGarimpo('ENTRADA_INVALIDA'), `coletar com ${chave}`)
          await assert.rejects(porta.conferir(/** @type {any} */ ({ ...extra, enderecos: { mapa: mapa.endereco, instagram: mapa.endereco } })), erroGarimpo('ENTRADA_INVALIDA'), `conferir com ${chave}`)
        }
        assert.deepEqual([pedidosDoFetch, mapa.pedidos.length], [[], 0])
      })
    } finally {
      await mapa.fechar()
    }
  })

  it('a porta sem opções é ENTRADA_INVALIDA, não um TypeError', async () => {
    await assert.rejects((async () => { for await (const _ of porta.garimpar(/** @type {any} */ (undefined))) { void _ } })(), erroGarimpo('ENTRADA_INVALIDA'))
    await assert.rejects(porta.coletar(/** @type {any} */ (null)), erroGarimpo('ENTRADA_INVALIDA'))
  })

  it('a função interna, essa sim, roda a etapa (o controle do teste acima)', async () => {
    await comPasta(async (pasta) => {
      const { visto, etapa } = etapaQueConta()
      const { relogio, opcoes } = montar({ saida: pasta })
      await relogio.rodar((async () => { for await (const _ of garimparComEtapas(opcoes, { etapas: [etapa] })) { void _ } })())
      assert.equal(visto.recebidos, 3)
      const antes = visto.recebidos
      await relogio.rodar(coletarComEtapas({ ...opcoes, doZero: true }, { etapas: [etapa] }))
      assert.equal(visto.recebidos, antes + 3)
    })
  })

  it('a porta não exporta a função interna', () => {
    assert.deepEqual(Object.keys(porta).sort(), ['CODIGOS', 'ErroGarimpo', 'coletar', 'conferir', 'filtrar', 'garimpar'])
  })
})

describe('as pastas do motor ficam fora do git de quem o usa', () => {
  /** @param {string} pasta */
  const iniciarGit = (pasta) => execFileSync('git', ['init', '-q'], { cwd: pasta })
  /** @param {string} pasta */
  const status = (pasta) => execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: pasta, encoding: 'utf8' })

  it('a pasta padrão (saida/<uf>-<cidade>) e o cache saem com o git de quem chamou sem nada para adicionar', async () => {
    await comPasta(async (raiz) => {
      iniciarGit(raiz)
      const { relogio, opcoes } = montar({ raiz })
      const { negocios } = await relogio.rodar(coletarComEtapas({ ...opcoes, csv: true }, { etapas: [] }))
      assert.equal(negocios.length, 3)
      assert.ok(await existe(join(raiz, 'saida', 'sp-barra-do-chapeu', 'negocios.jsonl')), 'a busca gravou o resultado')
      assert.ok(await existe(join(raiz, 'saida', '.cache')), 'e o cache')
      assert.equal(status(raiz), '', 'sobrou algo para o git ver')
    })
  })

  it('a pasta escolhida por quem chama, com o cache dentro dela, também', async () => {
    await comPasta(async (raiz) => {
      iniciarGit(raiz)
      const saida = join(raiz, 'resultado', 'minha-busca')
      const { relogio, opcoes } = montar({ saida })
      await relogio.rodar(coletarComEtapas(opcoes, { etapas: [] }))
      assert.ok(await existe(join(saida, '.cache')))
      assert.equal(status(raiz), '')
      assert.equal(await readFile(join(saida, '.gitignore'), 'utf8'), '*\n')
    })
  })

  it('o cache dado por quem chama vale no lugar do padrão, e vazio é entrada inválida', async () => {
    await comPasta(async (raiz) => {
      iniciarGit(raiz)
      const saida = join(raiz, 'resultado', 'busca-1')
      const cache = join(raiz, 'resultado', '.cache')
      const { relogio, opcoes } = montar({ saida, cache })
      await relogio.rodar(coletarComEtapas(opcoes, { etapas: [] }))
      assert.ok((await readdir(cache)).length > 1, 'o cache dado guardou as respostas')
      assert.equal(await existe(join(saida, '.cache')), false)
      assert.equal(status(raiz), '')
      const torto = montar({ saida, cache: ' ' })
      await assert.rejects(torto.relogio.rodar(coletarComEtapas(torto.opcoes, { etapas: [] })), erroGarimpo('ENTRADA_INVALIDA'))
    })
  })

  it('uma pasta que já existe vazia recebe o .gitignore; a que já tem coisa de quem chamou, não', async () => {
    await comPasta(async (raiz) => {
      const vazia = join(raiz, 'vazia')
      const ocupada = join(raiz, 'ocupada')
      await mkdir(vazia)
      await mkdir(ocupada)
      await writeFile(join(ocupada, 'meu-arquivo.txt'), 'meu')
      const { relogio, opcoes } = montar({ saida: vazia })
      await relogio.rodar(coletarComEtapas(opcoes, { etapas: [] }))
      assert.ok(await existe(join(vazia, '.gitignore')))
      const outra = montar({ saida: ocupada })
      await outra.relogio.rodar(coletarComEtapas(outra.opcoes, { etapas: [] }))
      assert.equal(await existe(join(ocupada, '.gitignore')), false, 'a pasta com arquivos de quem chamou não ganha regra que esconde tudo')
    })
  })
})
