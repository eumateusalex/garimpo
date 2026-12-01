// O motor, na busca pelo mapa, de ponta a ponta, sem rede: o fetch é o mapa falso das fixturas, o
// relógio é o falso, e o disco é de verdade (uma pasta temporária por teste). Cada caso de
// borda da busca pelo mapa tem o seu: bloqueio, formato que mudou, consulta vazia,
// o mesmo negócio em dois ramos, lugar fora da cidade, estado obrigatório, retomada,
// cancelamento, trava da pasta, estreia da pasta e dado pessoal no log. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, rm, stat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { garimpar, garimparComEtapas, coletar } from '../../src/app/motor.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo, erroGarimpo, consumirComErro } from '../auxiliares/falsos.mjs'
import {
  CIDADE, UF, criarFetchDoMapa, responderComoOMapa, lerFixtura, lugaresDaFixtura, paginaDeLista, variar
} from '../auxiliares/mapa-falso.mjs'

const PASSAGEM = 'google.com'
const CONTROLE = 'restaurante em São Paulo, SP'
const BASE_DO_PADARIA = `padaria em ${CIDADE}, ${UF}`
// além do modelo e da cidade: a base lê duas páginas (a cheia e a vazia), e cada uma das
// quatro células só uma, porque a lista dela só traz o que a base já achou (docs/adr/0002)
const PEDIDOS_DE_UM_RAMO = 6

/**
 * @param {string} pasta
 * @param {object} [extra]
 * @param {Parameters<typeof criarFetchDoMapa>[0]} [extra.responder]
 * @param {object} [extra.opcoes]
 */
function montar (pasta, { responder, opcoes = {} } = {}) {
  const relogio = criarRelogioFalso()
  const mapa = criarFetchDoMapa(responder)
  const base = { cidade: CIDADE, uf: UF, ramos: ['padaria'], lerSite: false, saida: pasta, fetch: mapa.fetch, relogio, sorteio: sorteioFixo(0.5) }
  return { relogio, mapa, opcoes: { ...base, ...opcoes } }
}

/**
 * Consome o iterador sob o relógio falso: devolve os eventos e o erro que ele lançou, se lançou.
 * @param {ReturnType<typeof criarRelogioFalso>} relogio
 * @param {AsyncIterable<any>} iterador
 * @param {(evento: any, i: number) => void} [aoEvento]
 */

/** @param {string} pasta @param {string} arquivo */
const ler = (pasta, arquivo) => readFile(join(pasta, arquivo), 'utf8')
/** @param {string} texto */
const linhas = (texto) => texto.split('\n').filter(Boolean).map((l) => JSON.parse(l))
/** @param {string} caminho */
const existe = (caminho) => stat(caminho).then(() => true, () => false)
const buscas = (/** @type {{ pedidos: any[] }} */ mapa) => mapa.pedidos.filter((p) => p.caminho === '/search')

describe('uma busca inteira', () => {
  it('conta os eventos na ordem: cada negócio uma vez, um progresso por consulta, e o fim com o relatório', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta)
      const { eventos, erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      const tipos = eventos.map((e) => e.tipo)
      assert.equal(tipos.at(-1), 'fim')
      assert.equal(tipos.filter((t) => t === 'negocio').length, 3)
      const progressos = eventos.filter((e) => e.tipo === 'progresso')
      assert.deepEqual(progressos.map((p) => p.consulta), ['base', 'celula-1', 'celula-2', 'celula-3', 'celula-4'])
      assert.deepEqual(progressos.map((p) => [p.feitas, p.total]), [[1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])
      // sem caixa dada, o negócio sai quando a caixa sai das bases: depois delas, antes da primeira célula
      const primeiraCelula = eventos.findIndex((e) => e.tipo === 'progresso' && e.consulta === 'celula-1')
      assert.ok(tipos.indexOf('negocio') > tipos.indexOf('progresso') && tipos.indexOf('negocio') < primeiraCelula)
      assert.equal(new Set(eventos.filter((e) => e.tipo === 'negocio').map((e) => e.negocio.id)).size, 3)
      assert.equal(mapa.pedidos.length, 2 + PEDIDOS_DE_UM_RAMO)
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.equal(fim.relatorio.motivo, null)
      assert.equal(fim.relatorio.consultas.length, 5)
      assert.equal(fim.relatorio.etapas.negocios, 3)
      assert.equal(fim.relatorio.etapas.consultas, 5)
      assert.equal(fim.relatorio.hosts[PASSAGEM].pedidos, 2 + PEDIDOS_DE_UM_RAMO)
      assert.equal(fim.negocios.length, 3)
      assert.equal(fim.pasta, pasta)
    })
  })

  it('o negócio sai com o ramo, a consulta que o achou, a distância do centro e a fonte de cada campo', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta)
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      for (const n of fim.negocios) {
        assert.deepEqual(n.ramos, ['padaria'])
        assert.deepEqual(n.consultas, [BASE_DO_PADARIA, 'padaria'])
        assert.equal(typeof n.distanciaKm, 'number')
        assert.ok(n.distanciaKm < 5)
        assert.equal(n.fontes.nome.fonte, 'mapa')
        assert.ok(n.cidadeDoEndereco !== '')
      }
    })
  })

  it('escreve a saída na pasta: negocios.jsonl, relatorio.json, o diário, os lugares e o log; CSV só quando pedido', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta)
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(linhas(await ler(pasta, 'negocios.jsonl')).length, 3)
      assert.deepEqual(JSON.parse(await ler(pasta, 'relatorio.json')), fim.relatorio)
      assert.ok((await ler(pasta, 'diario.jsonl')).length > 0)
      assert.ok(linhas(await ler(pasta, 'lugares.jsonl')).length >= 3)
      assert.ok(linhas(await ler(pasta, 'log.jsonl')).length > 0)
      assert.equal(await existe(join(pasta, 'negocios.csv')), false)
      assert.equal(await existe(join(pasta, 'filtrado.jsonl')), false)
      assert.equal(await existe(join(pasta, '.trava')), false, 'a trava foi solta')

      const outra = montar(join(pasta, 'com-csv'), { opcoes: { csv: true } })
      await consumirComErro(outra.relogio, garimpar(outra.opcoes))
      assert.ok((await ler(join(pasta, 'com-csv'), 'negocios.csv')).startsWith('﻿id,nome'))
    })
  })

  it('com filtro, grava também o filtrado.jsonl, e a saída completa segue inteira', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { opcoes: { filtro: { notaMinima: 3.1 } } })
      await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(linhas(await ler(pasta, 'negocios.jsonl')).length, 3)
      assert.deepEqual(linhas(await ler(pasta, 'filtrado.jsonl')).map((n) => n.nota).sort(), [3.1, 3.2])
    })
  })

  it('a estreia: a pasta de saída e a do cache nascem sozinhas, até aninhadas', async () => {
    await comPasta(async (pasta) => {
      const fundo = join(pasta, 'a', 'b', 'c')
      const { relogio, opcoes } = montar(fundo)
      await consumirComErro(relogio, garimpar(opcoes))
      assert.ok(await existe(join(fundo, 'negocios.jsonl')))
      assert.ok(await existe(join(fundo, '.cache')))
    })
  })

  it('sem a pasta dada, a saída vai para saida/<uf>-<cidade-sem-acento>, e o cache para saida/.cache', async () => {
    await comPasta(async (raiz) => {
      const { relogio, opcoes } = montar('')
      delete /** @type {any} */ (opcoes).saida
      const { erro } = await consumirComErro(relogio, garimpar({ ...opcoes, raiz }))
      assert.equal(erro, null)
      assert.ok(await existe(join(raiz, 'saida', 'sp-barra-do-chapeu', 'negocios.jsonl')))
      assert.ok(await existe(join(raiz, 'saida', '.cache')))
    })
  })

  it('o ritmo do mapa é um pedido por vez, com 2,5 s entre eles; o ritmo dado vale mais', async () => {
    await comPasta(async (pasta) => {
      const padrao = montar(pasta)
      await consumirComErro(padrao.relogio, garimpar(padrao.opcoes))
      assert.ok(padrao.relogio.dormidas.includes(2500))

      const outra = montar(join(pasta, 'outro'), { opcoes: { ritmo: { [PASSAGEM]: { intervaloMs: 300 } } } })
      await consumirComErro(outra.relogio, garimpar(outra.opcoes))
      assert.ok(outra.relogio.dormidas.includes(300))
      assert.equal(outra.relogio.dormidas.includes(2500), false)
    })
  })

  it('o estado, em minúsculo, vale; o ramo repetido se pede uma vez', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { opcoes: { uf: 'sp', ramos: ['padaria', ' Padaria ', 'padaria'], area: false } })
      const { erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.consultas.length, 1)
      assert.equal(buscas(mapa).filter((p) => p.q === BASE_DO_PADARIA).length > 0, true)
    })
  })

  it('sem a área, só a base de cada ramo é consultada', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { opcoes: { area: false } })
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.deepEqual(fim.relatorio.consultas.map((/** @type {any} */ c) => c.tipo), ['base'])
      assert.equal(mapa.pedidos.length, 2 + 2)
    })
  })
})

describe('o mesmo negócio em vários ramos e o lugar fora da cidade', () => {
  it('sai uma vez, com todos os ramos e todas as consultas que o acharam', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { opcoes: { ramos: ['padaria', 'mercado'] } })
      const { eventos, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(eventos.filter((e) => e.tipo === 'negocio').length, 3)
      assert.equal(fim.negocios.length, 3)
      for (const n of fim.negocios) {
        assert.deepEqual(n.ramos, ['padaria', 'mercado'])
        // as bases de todos os ramos antes das células
        assert.deepEqual(n.consultas, [BASE_DO_PADARIA, `mercado em ${CIDADE}, ${UF}`, 'padaria', 'mercado'])
      }
      assert.equal(linhas(await ler(pasta, 'negocios.jsonl')).length, 3)
      assert.equal(fim.relatorio.etapas.consultas, 10)
    })
  })

  it('o lugar longe, de outra cidade, sai com a distância e a cidade do endereço: cortar é filtro de quem chama', async () => {
    await comPasta(async (pasta) => {
      const [a, b, c] = lugaresDaFixtura('lista-pequena.txt')
      const pagina = paginaDeLista([a, b, variar(c, { id: 'longe-1', lat: -25.4, lng: -49.3, cidade: 'Outra Cidade' })])
      const responder = (/** @type {URL} */ url) => (url.pathname === '/search' && url.searchParams.get('q') === BASE_DO_PADARIA && !url.searchParams.get('pb')?.includes('!8i')
        ? { status: 200, texto: pagina }
        : responderComoOMapa(url))
      const { relogio, opcoes } = montar(pasta, { responder, opcoes: { area: false } })
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      const longe = fim.negocios.find((/** @type {any} */ n) => n.id === 'longe-1')
      assert.equal(longe.cidadeDoEndereco, 'Outra Cidade')
      assert.ok(longe.distanciaKm > 100)
      assert.equal(fim.negocios.length, 3)
    })
  })
})

describe('entrada inválida antes de qualquer pedido', () => {
  /** @type {Array<[string, object]>} */
  const ruins = [
    ['cidade vazia', { cidade: '' }], ['cidade que não é texto', { cidade: 5 }], ['sem estado', { uf: undefined }],
    ['estado vazio', { uf: '' }], ['estado que não existe', { uf: 'XX' }], ['sem ramos', { ramos: [] }],
    ['ramo vazio', { ramos: [''] }], ['ramos que não é lista', { ramos: 'padaria' }],
    ['filtro com chave desconhecida', { filtro: { semSiti: true } }], ['filtro que se contradiz', { filtro: { semSite: true, comSite: true } }],
    ['intervalo negativo', { ritmo: { [PASSAGEM]: { intervaloMs: -1 } } }], ['concorrência zero', { ritmo: { [PASSAGEM]: { concorrencia: 0 } } }],
    ['posts negativo', { posts: -1 }], ['caixa incompleta', { caixa: { minLat: 1 } }], ['endereço que não é web', { enderecos: { mapa: 'ftp://x.exemplo.invalid' } }]
  ]
  for (const [nome, troca] of ruins) {
    it(`${nome}: ENTRADA_INVALIDA, nenhum pedido e nenhuma pasta`, async () => {
      await comPasta(async (pasta) => {
        const alvo = join(pasta, 'nao-criada')
        const { relogio, mapa, opcoes } = montar(alvo, { opcoes: troca })
        const { erro } = await consumirComErro(relogio, garimpar(opcoes))
        assert.ok(erroGarimpo('ENTRADA_INVALIDA')(erro), String(erro))
        assert.equal(mapa.pedidos.length, 0)
        assert.equal(await existe(alvo), false)
      })
    })
  }

  it('a cidade que o mapa não acha é entrada inválida dita com todas as letras, e a trava é solta', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { opcoes: { cidade: 'Cidade Inexistente' } })
      const { erro } = await consumirComErro(relogio, garimpar(opcoes))
      assert.ok(erroGarimpo('ENTRADA_INVALIDA')(erro))
      assert.match(erro.message, /cidade não foi achada/)
      assert.equal(await existe(join(pasta, '.trava')), false)
    })
  })
})

describe('a retomada', () => {
  it('uma busca cortada no meio recomeça só do que falta, sem pedir de novo o que terminou', async () => {
    await comPasta(async (pasta) => {
      const controle = new AbortController()
      const primeira = montar(pasta, { opcoes: { sinal: controle.signal } })
      const um = await consumirComErro(primeira.relogio, garimpar(primeira.opcoes), (e) => {
        if (e.tipo === 'progresso' && e.feitas === 2) controle.abort()
      })
      assert.equal(um.fim.relatorio.veredito, 'abortado')
      assert.equal(um.fim.relatorio.motivo, 'cancelado')
      assert.equal(um.erro, null, 'cancelar não é erro')
      assert.equal(primeira.mapa.pedidos.length, 2 + 3, 'o modelo, a cidade, a base e a primeira célula')

      await rm(join(pasta, '.cache'), { recursive: true, force: true })
      const segunda = montar(pasta)
      const dois = await consumirComErro(segunda.relogio, garimpar(segunda.opcoes))
      assert.equal(dois.fim.relatorio.veredito, 'completo')
      assert.equal(segunda.mapa.pedidos.length, 1 + 3, 'o modelo e as três células que faltavam; a cidade e as duas feitas não')
      assert.equal(dois.eventos.filter((e) => e.tipo === 'negocio').length, 3, 'os negócios já lidos voltam uma vez só')
      assert.deepEqual(dois.fim.relatorio.consultas.map((/** @type {any} */ c) => c.motivo).slice(0, 2), ['retomada', 'retomada'])
      assert.equal(linhas(await ler(pasta, 'negocios.jsonl')).length, 3)

      await rm(join(pasta, '.cache'), { recursive: true, force: true })
      const terceira = montar(pasta)
      const tres = await consumirComErro(terceira.relogio, garimpar(terceira.opcoes))
      assert.equal(tres.fim.relatorio.veredito, 'completo')
      assert.equal(terceira.mapa.pedidos.length, 0, 'tudo feito: nenhum pedido')
      assert.equal(tres.fim.negocios.length, 3)
    })
  })

  it('uma linha cortada no fim do arquivo de lugares é ignorada, e as de antes valem', async () => {
    await comPasta(async (pasta) => {
      const um = montar(pasta, { opcoes: { area: false } })
      await consumirComErro(um.relogio, garimpar(um.opcoes))
      const { appendFile } = await import('node:fs/promises')
      await appendFile(join(pasta, 'lugares.jsonl'), '{"esquema":1,"id":"cortado","no')
      const dois = montar(pasta, { opcoes: { area: false } })
      const { erro, fim } = await consumirComErro(dois.relogio, garimpar(dois.opcoes))
      assert.equal(erro, null)
      assert.equal(fim.negocios.length, 3)
    })
  })

  it('a consulta que falhou não conta como feita: a retomada pede de novo só ela', async () => {
    await comPasta(async (pasta) => {
      const quebrada = (/** @type {URL} */ url) => (url.searchParams.get('q') === 'padaria' ? { status: 503, texto: '' } : responderComoOMapa(url))
      const um = montar(pasta, { responder: quebrada })
      const r1 = await consumirComErro(um.relogio, garimpar(um.opcoes))
      assert.equal(r1.fim.relatorio.veredito, 'parcial')
      assert.equal(r1.fim.relatorio.motivo, 'consulta-falhou')
      assert.equal(r1.eventos.filter((e) => e.tipo === 'aviso' && e.codigo === 'consulta-falhou').length, 4)
      assert.equal(r1.fim.negocios.length, 3, 'o que deu para colher fica')
      assert.ok(linhas(await ler(pasta, 'diario.jsonl')).some((l) => l.tipo === 'falha'))

      await rm(join(pasta, '.cache'), { recursive: true, force: true })
      const dois = montar(pasta)
      const r2 = await consumirComErro(dois.relogio, garimpar(dois.opcoes))
      assert.equal(r2.fim.relatorio.veredito, 'completo')
      assert.equal(dois.mapa.pedidos.length, 1 + 4, 'o modelo e as quatro células; a base já estava feita')
    })
  })

  it('doZero esquece o diário e o cache: pede tudo de novo', async () => {
    await comPasta(async (pasta) => {
      const um = montar(pasta)
      await consumirComErro(um.relogio, garimpar(um.opcoes))
      const dois = montar(pasta, { opcoes: { doZero: true } })
      const { fim } = await consumirComErro(dois.relogio, garimpar(dois.opcoes))
      assert.equal(dois.mapa.pedidos.length, 2 + PEDIDOS_DE_UM_RAMO)
      assert.equal(fim.relatorio.consultas.some((/** @type {any} */ c) => c.motivo === 'retomada'), false)
      assert.equal(fim.negocios.length, 3)
    })
  })
})

describe('cancelamento e trava da pasta', () => {
  it('o sinal já cancelado antes de começar: nenhum pedido, relatório abortado e a trava solta', async () => {
    await comPasta(async (pasta) => {
      const controle = new AbortController()
      controle.abort()
      const { relogio, mapa, opcoes } = montar(pasta, { opcoes: { sinal: controle.signal } })
      const { erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(mapa.pedidos.length, 0)
      assert.equal(fim.relatorio.veredito, 'abortado')
      assert.equal(await existe(join(pasta, '.trava')), false)
    })
  })

  it('quem sai do laço no meio solta a trava e para de pedir', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta)
      await relogio.rodar((async () => {
        for await (const e of garimpar(opcoes)) {
          if (e.tipo === 'negocio') break
        }
      })())
      assert.equal(await existe(join(pasta, '.trava')), false)
      const pedidos = mapa.pedidos.length
      assert.ok(pedidos < 2 + PEDIDOS_DE_UM_RAMO)
      const de_novo = montar(pasta)
      const { erro } = await consumirComErro(de_novo.relogio, garimpar(de_novo.opcoes))
      assert.equal(erro, null, 'a pasta ficou livre para a próxima busca')
    })
  })

  it('duas buscas na mesma pasta: a segunda não começa enquanto a primeira está de pé', async () => {
    await comPasta(async (pasta) => {
      const um = montar(pasta)
      const dois = montar(pasta)
      const resultado = await um.relogio.rodar((async () => {
        const primeira = garimpar(um.opcoes)[Symbol.asyncIterator]()
        await primeira.next()
        /** @type {any} */
        let segundoErro = null
        try {
          for await (const e of garimpar(dois.opcoes)) void e
        } catch (e) {
          segundoErro = e
        }
        await primeira.return?.(undefined)
        return segundoErro
      })())
      assert.ok(erroGarimpo('TRAVADO')(resultado), String(resultado))
      assert.equal(dois.mapa.pedidos.length, 0)
      assert.equal(await existe(join(pasta, '.trava')), false)
    })
  })
})

describe('bloqueio do mapa', () => {
  /** @param {(n: number) => boolean} bloquear n é o número da busca (1, 2, 3...) */
  const bloqueando = (bloquear) => {
    let n = 0
    return (/** @type {URL} */ url) => {
      if (url.pathname === '/search' && url.searchParams.get('q') !== `${CIDADE}, ${UF}`) {
        n += 1
        if (bloquear(n)) return { status: 429, texto: '' }
      }
      return responderComoOMapa(url)
    }
  }

  it('um bloqueio só: espera a pausa, tenta de novo e segue até o fim', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { responder: bloqueando((n) => n === 3) })
      const { erro, fim, eventos } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.ok(relogio.dormidas.some((ms) => ms >= 59000), 'esperou a pausa de um minuto')
      assert.equal(fim.relatorio.hosts[PASSAGEM].bloqueios, 1)
      assert.ok(eventos.some((e) => e.tipo === 'aviso' && e.codigo === 'bloqueio-do-mapa'))
      assert.equal(fim.negocios.length, 3)
    })
  })

  it('o segundo bloqueio seguido para: parcial, mapa-bloqueado, o que veio fica gravado e não é erro', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { responder: bloqueando((n) => n >= 3) })
      const { erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'parcial')
      assert.equal(fim.relatorio.motivo, 'mapa-bloqueado')
      assert.equal(fim.relatorio.hosts[PASSAGEM].bloqueios, 2)
      assert.equal(linhas(await ler(pasta, 'negocios.jsonl')).length, 3)
      assert.equal(JSON.parse(await ler(pasta, 'relatorio.json')).veredito, 'parcial')
      assert.equal(await existe(join(pasta, '.trava')), false)
    })
  })

  /** @param {string} retryAfter o Retry-After do 429 da terceira busca */
  const bloqueioPedindo = (retryAfter) => {
    let n = 0
    return (/** @type {URL} */ url) => {
      if (url.pathname === '/search' && url.searchParams.get('q') !== `${CIDADE}, ${UF}`) {
        n += 1
        if (n === 3) return { status: 429, texto: '', cabecalhos: { 'retry-after': retryAfter } }
      }
      return responderComoOMapa(url)
    }
  }

  it('bloqueio que pede pausa acima do teto (Retry-After de um dia) não se dorme: para na hora, mapa-bloqueado, com o aviso', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { responder: bloqueioPedindo('86400') })
      const { erro, fim, eventos } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.deepEqual([fim.relatorio.veredito, fim.relatorio.motivo], ['parcial', 'mapa-bloqueado'])
      const maior = Math.max(...relogio.dormidas)
      assert.ok(maior <= 15 * 60000, `nenhuma espera passa do teto da pausa (a maior foi ${maior} ms)`)
      assert.ok(eventos.some((e) => e.tipo === 'aviso' && e.codigo === 'pausa-longa'))
      assert.equal(eventos.some((e) => e.tipo === 'aviso' && e.codigo === 'bloqueio-do-mapa'), false)
      assert.equal(fim.relatorio.hosts[PASSAGEM].bloqueios, 1)
    })
  })

  it('bloqueio que pede a pausa do tamanho do teto ainda se espera, e a busca segue', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { responder: bloqueioPedindo('900') })
      const { erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.ok(relogio.dormidas.includes(900000 + 1000), 'esperou a pausa pedida, com a margem')
    })
  })

  it('bloqueio já na busca da cidade também é parcial, sem tentar de novo', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { responder: (url) => (url.pathname === '/search' ? { status: 429, texto: '' } : responderComoOMapa(url)) })
      const { erro, fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'parcial')
      assert.equal(fim.relatorio.motivo, 'mapa-bloqueado')
      assert.equal(fim.negocios.length, 0)
    })
  })
})

describe('a página mudou de formato', () => {
  it('é erro de formato, nunca "não achei nada": grava o que há, avisa, e lança com o relatório abortado', async () => {
    await comPasta(async (pasta) => {
      const mudou = (/** @type {URL} */ url) => (url.pathname === '/search' && url.searchParams.get('q') !== `${CIDADE}, ${UF}`
        ? { status: 200, texto: '<html>outra coisa</html>' }
        : responderComoOMapa(url))
      const { relogio, opcoes } = montar(pasta, { responder: mudou })
      const { erro, eventos } = await consumirComErro(relogio, garimpar(opcoes))
      assert.ok(erroGarimpo('FORMATO_MUDOU')(erro), String(erro))
      assert.equal(erro.detalhe.relatorio.veredito, 'abortado')
      assert.equal(erro.detalhe.relatorio.motivo, 'formato-mudou')
      assert.ok(eventos.some((e) => e.tipo === 'aviso' && e.codigo === 'formato-mudou'))
      assert.equal(eventos.at(-1).tipo, 'fim')
      assert.equal(JSON.parse(await ler(pasta, 'relatorio.json')).veredito, 'abortado')
      assert.equal(await existe(join(pasta, '.trava')), false)
    })
  })
})

describe('consultas vazias', () => {
  const vazias = (/** @type {string[]} */ controleComResultado) => (/** @type {URL} */ url) => {
    const q = url.searchParams.get('q') ?? ''
    if (url.pathname === '/search' && q !== `${CIDADE}, ${UF}` && !controleComResultado.includes(q)) {
      return { status: 200, texto: lerFixtura('alem-do-fim.txt') }
    }
    return responderComoOMapa(url)
  }

  it('oito vazias seguidas e o controle também vazio: suspeita de bloqueio, para com parcial', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { responder: vazias([]), opcoes: { ramos: ['padaria', 'mercado'] } })
      const { erro, fim, eventos } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(erro, null)
      assert.equal(fim.relatorio.veredito, 'parcial')
      assert.equal(fim.relatorio.motivo, 'mapa-bloqueado')
      assert.equal(fim.relatorio.consultas.length, 8)
      assert.equal(fim.relatorio.consultasVazias, 8)
      assert.equal(buscas(mapa).filter((p) => p.q === CONTROLE).length, 1)
      assert.ok(eventos.some((e) => e.tipo === 'aviso' && e.codigo === 'suspeita-de-bloqueio'))
    })
  })

  it('o controle que traz resultado desfaz a suspeita: as vazias são vazias de verdade, e o controle não entra', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta, { responder: vazias([CONTROLE]), opcoes: { ramos: ['padaria', 'mercado'] } })
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(fim.relatorio.veredito, 'completo')
      assert.equal(fim.relatorio.consultas.length, 10)
      assert.equal(fim.relatorio.consultasVazias, 10)
      assert.equal(fim.negocios.length, 0)
    })
  })

  it('o controle vai sempre à rede: uma resposta guardada dele não esconde o bloqueio de agora', async () => {
    await comPasta(async (raiz) => {
      // primeira busca: o controle responde com lugar e a resposta cai no cache do mapa
      const antes = montar(raiz, { responder: vazias([CONTROLE]), opcoes: { ramos: ['padaria', 'mercado'], saida: undefined, raiz } })
      const um = await consumirComErro(antes.relogio, garimpar(antes.opcoes))
      assert.equal(um.fim.relatorio.veredito, 'completo')
      // segunda busca do zero no diário, com o cache de pé: agora o controle volta vazio, como num bloqueio silencioso
      const pastaDaBusca = join(raiz, 'saida', 'sp-barra-do-chapeu')
      for (const arquivo of ['diario.jsonl', 'lugares.jsonl']) await rm(join(pastaDaBusca, arquivo), { force: true })
      const agora = montar(raiz, { responder: vazias([]), opcoes: { ramos: ['padaria', 'mercado'], saida: undefined, raiz } })
      const dois = await consumirComErro(agora.relogio, garimpar(agora.opcoes))
      assert.equal(buscas(agora.mapa).filter((p) => p.q === CONTROLE).length, 1, 'o controle foi pedido à rede')
      assert.equal(dois.fim.relatorio.motivo, 'mapa-bloqueado')
      assert.equal(dois.fim.relatorio.veredito, 'parcial')
    })
  })

  it('menos de oito vazias seguidas não chamam o controle', async () => {
    await comPasta(async (pasta) => {
      const { relogio, mapa, opcoes } = montar(pasta, { responder: vazias([]), opcoes: { ramos: ['padaria'] } })
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      assert.equal(fim.relatorio.consultasVazias, 5)
      assert.equal(buscas(mapa).filter((p) => p.q === CONTROLE).length, 0)
    })
  })
})

describe('as etapas internas', () => {
  /**
   * @param {object} [extra]
   * @param {number} [extra.concorrencia]
   */
  function etapaFalsa ({ concorrencia = 2 } = {}) {
    const visto = { ativos: 0, maximo: 0, recebidos: /** @type {string[]} */ ([]) }
    return {
      visto,
      etapa: {
        nome: 'site',
        concorrencia,
        aceita: (/** @type {any} */ n) => n.site === null,
        processar: async (/** @type {any} */ n) => {
          visto.recebidos.push(n.id)
          visto.ativos += 1
          visto.maximo = Math.max(visto.maximo, visto.ativos)
          await new Promise((r) => setTimeout(r, 5))
          visto.ativos -= 1
          return { lido: true }
        }
      }
    }
  }

  it('cada negócio que a etapa aceita passa por ela, no limite de concorrência, e o resultado sai como evento', async () => {
    await comPasta(async (pasta) => {
      const { visto, etapa } = etapaFalsa({ concorrencia: 2 })
      const { relogio, opcoes } = montar(pasta, { opcoes: { area: false } })
      const { eventos, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
      const doSite = eventos.filter((e) => e.tipo === 'etapa')
      assert.equal(doSite.length, visto.recebidos.length)
      assert.ok(visto.recebidos.length > 0 && visto.recebidos.length <= 3)
      assert.ok(visto.maximo <= 2)
      assert.deepEqual(doSite[0].resultado, { lido: true })
      assert.equal(doSite[0].etapa, 'site')
      assert.equal(fim.relatorio.etapas.site, visto.recebidos.length)
    })
  })

  it('o filtro vale para quem passa pelas etapas: quem ele barra não é processado, mas continua na saída', async () => {
    await comPasta(async (pasta) => {
      const { visto, etapa } = etapaFalsa()
      const { relogio, opcoes } = montar(pasta, { opcoes: { area: false, filtro: { notaMinima: 5 } } })
      const { fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
      assert.deepEqual(visto.recebidos, [])
      assert.equal(fim.negocios.length, 3)
    })
  })

  it('quem o filtro barrou no primeiro ramo e passa num ramo seguinte entra nas etapas, uma vez só', async () => {
    // com a caixa dada, cada negócio sai na primeira consulta que o traz: a da padaria; a do
    // mercado traz os mesmos. Com o filtro no mercado, quem a padaria trouxe entra pela do
    // mercado; sem filtro, entra pela da padaria e a do mercado não o entrega de novo.
    const caixa = { minLat: -25.6, minLng: -50, maxLat: -24, maxLng: -48 }
    for (const filtro of [{ ramos: ['mercado'] }, undefined]) {
      await comPasta(async (pasta) => {
        const { visto, etapa } = etapaFalsa()
        const { relogio, opcoes } = montar(pasta, { opcoes: { area: false, caixa, ramos: ['padaria', 'mercado'], ...(filtro ? { filtro } : {}) } })
        const { fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
        const semSite = fim.negocios.filter((/** @type {any} */ n) => n.site === null).map((/** @type {any} */ n) => n.id).sort()
        assert.ok(semSite.length > 0)
        assert.deepEqual([...visto.recebidos].sort(), semSite, `filtro: ${JSON.stringify(filtro)}`)
      })
    }
  })

  it('achado de novo num ramo seguinte, quem o filtro ou a área continua barrando não entra nas etapas', async () => {
    // a mesma busca de dois ramos, com o negócio barrado nos dois: pelo filtro (ninguém tem
    // nota 5) ou pela área (a caixa dada não cobre ninguém)
    const cobreTodos = { minLat: -25.6, minLng: -50, maxLat: -24, maxLng: -48 }
    const naoCobreNinguem = { minLat: 10, minLng: 10, maxLat: 11, maxLng: 11 }
    for (const extra of [{ caixa: cobreTodos, filtro: { notaMinima: 5 } }, { caixa: naoCobreNinguem }]) {
      await comPasta(async (pasta) => {
        const { visto, etapa } = etapaFalsa()
        const { relogio, opcoes } = montar(pasta, { opcoes: { area: false, ramos: ['padaria', 'mercado'], ...extra } })
        const { fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
        assert.ok(fim.negocios.length > 0)
        assert.deepEqual(visto.recebidos, [], JSON.stringify(extra))
      })
    }
  })

  it('na retomada sem o centro da cidade, a área é desconhecida: os lugares guardados saem, mas só entram nas etapas com lerForaDaArea', async () => {
    const cidadeBloqueada = (/** @type {URL} */ url) => (url.pathname === '/search' && url.searchParams.get('q') === `${CIDADE}, ${UF}`
      ? { status: 429, texto: '' }
      : responderComoOMapa(url))
    for (const lerForaDaArea of [false, true]) {
      await comPasta(async (pasta) => {
        const primeira = montar(pasta, { opcoes: { area: false } })
        await consumirComErro(primeira.relogio, garimpar(primeira.opcoes))
        await rm(join(pasta, '.cache'), { recursive: true, force: true })
        await rm(join(pasta, 'centro.json'), { force: true })
        const { visto, etapa } = etapaFalsa()
        const segunda = montar(pasta, { responder: cidadeBloqueada, opcoes: { area: false, lerForaDaArea } })
        const { fim } = await consumirComErro(segunda.relogio, garimparComEtapas(segunda.opcoes, { etapas: [etapa] }))
        assert.equal(fim.relatorio.motivo, 'mapa-bloqueado')
        assert.equal(fim.negocios.length, 3, 'os lugares guardados saem')
        const semSite = fim.negocios.filter((/** @type {any} */ n) => n.site === null).length
        assert.equal(visto.recebidos.length, lerForaDaArea ? semSite : 0, `lerForaDaArea: ${lerForaDaArea}`)
      })
    }
  })

  it('etapa que falha vira um aviso só e a contagem de falha, e não derruba a busca', async () => {
    await comPasta(async (pasta) => {
      const etapa = { nome: 'site', concorrencia: 1, aceita: () => true, processar: async () => { throw new Error('queda') } }
      const { relogio, opcoes } = montar(pasta, { opcoes: { area: false } })
      const { erro, eventos, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
      assert.equal(erro, null)
      assert.equal(eventos.filter((e) => e.tipo === 'aviso' && e.codigo === 'etapa-falhou').length, 1, 'um aviso por etapa; a contagem é do relatório')
      assert.equal(fim.relatorio.etapas.siteFalhas, 3)
      assert.equal(fim.relatorio.veredito, 'completo')
    })
  })

  it('o juntar que lança conta como falha da etapa, com aviso, e não vira rejeição solta', async () => {
    /** @type {unknown[]} */
    const soltas = []
    const aoSoltar = (/** @type {unknown} */ motivo) => { soltas.push(motivo) }
    process.on('unhandledRejection', aoSoltar)
    try {
      await comPasta(async (pasta) => {
        const etapa = {
          nome: 'site', concorrencia: 1, aceita: () => true,
          processar: async () => ({ lido: true }),
          juntar: () => { throw new Error('defeito inventado') }
        }
        const { relogio, opcoes } = montar(pasta, { opcoes: { area: false } })
        const { erro, eventos, fim } = await consumirComErro(relogio, garimparComEtapas(opcoes, { etapas: [etapa] }))
        await new Promise((r) => setImmediate(r))
        assert.equal(erro, null)
        assert.equal(eventos.filter((e) => e.tipo === 'aviso' && e.codigo === 'etapa-falhou').length, 1, 'um aviso por etapa; a contagem é do relatório')
        assert.deepEqual([fim.relatorio.etapas.site, fim.relatorio.etapas.siteFalhas], [0, 3])
      })
    } finally {
      process.off('unhandledRejection', aoSoltar)
    }
    assert.deepEqual(soltas, [])
  })
})

describe('dado pessoal', () => {
  it('o log, o diário e o relatório não levam nome, endereço, telefone nem site de negócio algum', async () => {
    await comPasta(async (pasta) => {
      const { relogio, opcoes } = montar(pasta)
      const { fim } = await consumirComErro(relogio, garimpar(opcoes))
      const guardados = (await Promise.all(['log.jsonl', 'diario.jsonl', 'relatorio.json'].map((a) => ler(pasta, a)))).join('\n')
      for (const n of fim.negocios) {
        for (const dado of [n.nome, n.endereco, n.telefone?.cru, n.site?.url, n.id]) {
          if (dado) assert.equal(guardados.includes(dado), false, 'um dado do negócio foi parar no log, no diário ou no relatório')
        }
      }
    })
  })
})

describe('coletar', () => {
  it('devolve os negócios com o filtro aplicado e o relatório; a saída em disco segue completa', async () => {
    await comPasta(async (pasta) => {
      const [a, b] = lugaresDaFixtura('lista-pequena.txt')
      const pagina = paginaDeLista([variar(a, { id: 'sem-site', site: null }), variar(b, { id: 'com-site', site: 'https://exemplo-3.invalid/' })])
      const responder = (/** @type {URL} */ url, /** @type {any} */ p) => (url.pathname === '/search' && url.searchParams.get('q') !== `${CIDADE}, ${UF}` && p.deslocamento === 0
        ? { status: 200, texto: pagina }
        : responderComoOMapa(url))
      const { relogio, opcoes } = montar(pasta, { responder, opcoes: { area: false, filtro: { semSite: true } } })
      const { negocios, relatorio } = await relogio.rodar(coletar(opcoes))
      assert.deepEqual(negocios.map((n) => n.id), ['sem-site'])
      assert.equal(relatorio.veredito, 'completo')
      assert.equal(linhas(await ler(pasta, 'negocios.jsonl')).length, 2)
      assert.deepEqual(linhas(await ler(pasta, 'filtrado.jsonl')).map((n) => n.id), ['sem-site'])
    })
  })

  it('o filtro torto é entrada inválida; o formato que mudou chega como erro', async () => {
    await comPasta(async (pasta) => {
      const um = montar(pasta, { opcoes: { filtro: { semSiti: true } } })
      await assert.rejects(um.relogio.rodar(coletar(um.opcoes)), erroGarimpo('ENTRADA_INVALIDA'))
      await mkdir(join(pasta, 'x'), { recursive: true })
      const mudou = (/** @type {URL} */ url) => (url.pathname === '/search' && url.searchParams.get('q') !== `${CIDADE}, ${UF}` ? { status: 200, texto: 'x' } : responderComoOMapa(url))
      const dois = montar(join(pasta, 'x'), { responder: mudou })
      await assert.rejects(dois.relogio.rodar(coletar(dois.opcoes)), erroGarimpo('FORMATO_MUDOU'))
    })
  })
})
