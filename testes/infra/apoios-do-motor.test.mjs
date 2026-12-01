// O que o motor pede às camadas de baixo: as métricas por host no cliente HTTP (para o
// relatório), o evento de consulta no diário (para a retomada), os lugares em disco
// (para a retomada achar o que já leu), a saída filtrada e a trava que não deixa duas
// execuções na mesma pasta. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { criarCliente } from '../../src/infra/http/cliente.mjs'
import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { abrirDiario, travar } from '../../src/infra/diario.mjs'
import { gravarSaida, gravarFiltrado, anexarLugares, lerLugares } from '../../src/infra/saida.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { criarRelogioFalso, sorteioFixo, erroGarimpo } from '../auxiliares/falsos.mjs'
import { NOMES, TELEFONES, DOMINIOS } from '../fixturas/inventados.mjs'

const HOST = 'maps.exemplo.invalid'
const URL_A = `https://${HOST}/busca`

/**
 * Um cliente cujo fetch gasta o tempo que o roteiro manda: cada item é [status, ms].
 * @param {Array<[number, number]>} roteiro
 */
function montar (roteiro) {
  const relogio = criarRelogioFalso()
  let i = 0
  /** @type {typeof fetch} */
  const falso = async () => {
    const [status, ms] = roteiro[Math.min(i++, roteiro.length - 1)]
    relogio.avancar(ms)
    return new Response('corpo', { status })
  }
  const ritmos = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
  const cliente = criarCliente({ fetch: falso, relogio, sorteio: sorteioFixo(0), ritmos })
  return { relogio, cliente }
}

describe('métricas do cliente por host', () => {
  it('sem pedido nenhum, nenhum host', () => {
    assert.deepEqual(montar([[200, 0]]).cliente.metricas(), {})
  })

  it('conta pedidos e status, e dá a latência mediana e a do percentil 95 de cada tentativa', async () => {
    const tempos = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]
    const { relogio, cliente } = montar(tempos.map((ms) => /** @type {[number, number]} */ ([200, ms])))
    for (let i = 0; i < 10; i += 1) await relogio.rodar(cliente.pedir(`${URL_A}?p=${i}`))
    assert.deepEqual(cliente.metricas(), {
      [HOST]: { pedidos: 10, porStatus: { 200: 10 }, novasTentativas: 0, bloqueios: 0, pausas: 0, latenciaP50: 500, latenciaP95: 1000 }
    })
  })

  it('a nova tentativa entra como tentativa, e o status de cada uma entra na conta', async () => {
    const { relogio, cliente } = montar([[503, 50], [200, 70]])
    await relogio.rodar(cliente.pedir(URL_A))
    const m = cliente.metricas()[HOST]
    assert.equal(m.pedidos, 1)
    assert.equal(m.novasTentativas, 1)
    assert.deepEqual(m.porStatus, { 200: 1, 503: 1 })
    assert.equal(m.latenciaP50, 50)
    assert.equal(m.latenciaP95, 70)
  })

  it('bloqueio conta como bloqueio e abre uma pausa; o segundo seguido estende, e não abre outra', async () => {
    const { relogio, cliente } = montar([[429, 10]])
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A)), erroGarimpo('BLOQUEIO'))
    assert.equal(cliente.metricas()[HOST].bloqueios, 1)
    assert.equal(cliente.metricas()[HOST].pausas, 1)
    relogio.avancar(10 * 60 * 1000)
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A)), erroGarimpo('BLOQUEIO'))
    const m = cliente.metricas()[HOST]
    assert.equal(m.bloqueios, 2)
    assert.equal(m.pausas, 1)
    assert.deepEqual(m.porStatus, { 429: 2 })
  })

  it('o pedido barrado pela pausa, sem ir ao servidor, não conta como pedido nem como bloqueio', async () => {
    const { relogio, cliente } = montar([[429, 10]])
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A)), erroGarimpo('BLOQUEIO'))
    await assert.rejects(relogio.rodar(cliente.pedir(URL_A)), erroGarimpo('BLOQUEIO'))
    const m = cliente.metricas()[HOST]
    assert.equal(m.pedidos, 1)
    assert.equal(m.bloqueios, 1)
  })

  it('cada host tem as suas, e quem mexe no resultado não mexe no cliente', async () => {
    const { relogio, cliente } = montar([[200, 5]])
    await relogio.rodar(cliente.pedir(URL_A))
    await relogio.rodar(cliente.pedir('https://outro.exemplo.invalid/x'))
    const m = cliente.metricas()
    assert.deepEqual(Object.keys(m).sort(), [HOST, 'outro.exemplo.invalid'])
    m[HOST].porStatus[200] = 99
    assert.equal(cliente.metricas()[HOST].porStatus[200], 1)
  })
})

const relogio = () => ({ agora: () => Date.UTC(2026, 10, 8, 12, 0, 0) })

describe('diário: o evento de consulta', () => {
  it('a consulta concluída é lembrada na retomada, e o tipo faz parte da chave', async () => {
    await comPasta(async (pasta) => {
      const um = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await um.registrar({ tipo: 'consulta', chave: 'c-abc123', estado: 'completa' })
      const dois = await abrirDiario(pasta, { execId: 'exec-2', agora: relogio().agora })
      assert.equal(dois.concluido('consulta', 'c-abc123'), true)
      assert.equal(dois.concluido('lugar', 'c-abc123'), false)
      assert.equal(dois.concluido('consulta', 'c-outra'), false)
      assert.equal(JSON.parse((await readFile(join(pasta, 'diario.jsonl'), 'utf8')).split('\n')[0]).tipo, 'consulta')
    })
  })

  it('o texto da consulta não entra: chave com espaço é recusada', async () => {
    await comPasta(async (pasta) => {
      const d = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await assert.rejects(d.registrar({ tipo: 'consulta', chave: 'padaria em Cidade Exemplo', estado: 'completa' }), erroGarimpo('ENTRADA_INVALIDA'))
    })
  })
})

/** @param {number} i @returns {import('../../src/compartilhado/tipos.mjs').Negocio} */
function negocio (i) {
  return {
    esquema: 1, id: `lugar-${i}`, nome: NOMES[i], ramos: ['padaria'], consultas: ['padaria zona sul'],
    categorias: ['Padaria'], endereco: `Rua Exemplo, ${i}`, cidadeDoEndereco: 'Cidade Exemplo',
    coordenadas: { lat: -23.5, lng: -46.6 }, distanciaKm: 1.5, naArea: null,
    telefone: { e164: `+55${TELEFONES[i].replace(/\D/g, '')}`, cru: TELEFONES[i], normalizado: true },
    site: { url: `https://${DOMINIOS[i]}/`, tipo: 'proprio' }, nota: 4.5, avaliacoes: 10, horario: null, aviso: null,
    linkDoMapa: null, arrobaApontada: null, fontes: { nome: { fonte: 'mapa', em: '2026-11-08T12:00:00.000Z' } }
  }
}

/** @type {import('../../src/compartilhado/tipos.mjs').Relatorio} */
const RELATORIO = {
  execId: 'exec-1', inicio: '2026-11-08T12:00:00.000Z', fim: null, veredito: 'completo',
  etapas: { lugares: 2 }, hosts: {}, consultasVazias: 0, motivo: null, consultas: []
}

describe('saída: o CSV opcional e a saída filtrada', () => {
  it('sem pedir CSV, a saída não leva o CSV: só o jsonl e o relatório', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0)], RELATORIO, { csv: false })
      await readFile(join(pasta, 'negocios.jsonl'))
      await readFile(join(pasta, 'relatorio.json'))
      await assert.rejects(readFile(join(pasta, 'negocios.csv')), { code: 'ENOENT' })
    })
  })

  it('o CSV continua saindo por padrão', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0)], RELATORIO)
      assert.ok((await readFile(join(pasta, 'negocios.csv'), 'utf8')).includes('lugar-0'))
    })
  })

  it('gravarFiltrado escreve filtrado.jsonl, e o CSV só quando pedido', async () => {
    await comPasta(async (pasta) => {
      await gravarFiltrado(pasta, [negocio(1)], { csv: false })
      assert.equal(JSON.parse((await readFile(join(pasta, 'filtrado.jsonl'), 'utf8')).trim()).id, 'lugar-1')
      await assert.rejects(readFile(join(pasta, 'filtrado.csv')), { code: 'ENOENT' })
      await gravarFiltrado(pasta, [negocio(1)], { csv: true })
      assert.ok((await readFile(join(pasta, 'filtrado.csv'), 'utf8')).includes('lugar-1'))
    })
  })
})

describe('lugares em disco', () => {
  it('cada leitura é anexada em uma linha, e a leitura devolve na ordem', async () => {
    await comPasta(async (pasta) => {
      await anexarLugares(pasta, [negocio(0), negocio(1)])
      await anexarLugares(pasta, [negocio(0)])
      const lidos = await lerLugares(pasta)
      assert.deepEqual(lidos.map((l) => l.id), ['lugar-0', 'lugar-1', 'lugar-0'])
      assert.equal(lidos[0].nome, NOMES[0])
    })
  })

  it('pasta sem o arquivo é lista vazia; anexar lista vazia não cria nada', async () => {
    await comPasta(async (pasta) => {
      assert.deepEqual(await lerLugares(pasta), [])
      await anexarLugares(pasta, [])
      assert.deepEqual(await lerLugares(pasta), [])
    })
  })

  it('a última linha cortada por uma queda se ignora, e o que veio inteiro volta', async () => {
    await comPasta(async (pasta) => {
      await anexarLugares(pasta, [negocio(0)])
      const { appendFile } = await import('node:fs/promises')
      await appendFile(join(pasta, 'lugares.jsonl'), '{"esquema":1,"id":"cortado","no')
      assert.deepEqual((await lerLugares(pasta)).map((l) => l.id), ['lugar-0'])
      await anexarLugares(pasta, [negocio(1)])
      assert.deepEqual((await lerLugares(pasta)).map((l) => l.id), ['lugar-0', 'lugar-1'])
    })
  })
})

describe('trava: a velha que não sai de cena', () => {
  /** @param {string} codigo */
  const falhaDe = (codigo) => async () => { throw Object.assign(new Error(`falha inventada ${codigo}`), { code: codigo }) }

  it('a trava de quem morreu que não pode ser tirada diz o erro verdadeiro, e não que outro pegou a pasta', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), '999999')
      await assert.rejects(
        travar(pasta, { estaVivo: () => false, renomear: falhaDe('EPERM') }),
        (/** @type {any} */ e) => e.code === 'EPERM'
      )
    })
  })

  it('a trava velha que já tinha sumido (ENOENT) é só perdoada, e a execução assume a pasta', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), '999999')
      const trava = await travar(pasta, { estaVivo: () => false, renomear: async (de, para) => { const { rename } = await import('node:fs/promises'); await rename(de, para); throw Object.assign(new Error('sumiu'), { code: 'ENOENT' }) } })
      assert.equal(trava.assumida, true)
      assert.equal(trava.pidAnterior, 999999)
      await trava.soltar()
    })
  })

  it('a trava com o pid deste processo que ele não segura é velha (o pid voltou depois de uma queda) e se assume', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), String(process.pid))
      const trava = await travar(pasta)
      assert.deepEqual([trava.assumida, trava.pidAnterior], [true, process.pid])
      await trava.soltar()
    })
  })

  it('a trava que este processo segura continua valendo para ele mesmo: a segunda chamada é TRAVADO', async () => {
    await comPasta(async (pasta) => {
      const um = await travar(pasta)
      await assert.rejects(travar(pasta), erroGarimpo('TRAVADO'))
      await um.soltar()
      const dois = await travar(pasta)
      assert.equal(dois.assumida, false)
      await dois.soltar()
    })
  })

  it('a mesma pasta por outro caminho (um atalho para ela), no mesmo processo, dá TRAVADO na segunda', async () => {
    await comPasta(async (pasta) => {
      const real = join(pasta, 'real')
      const atalho = join(pasta, 'atalho')
      await mkdir(real)
      await symlink(real, atalho, 'junction')
      const um = await travar(real)
      await assert.rejects(travar(atalho), erroGarimpo('TRAVADO'))
      assert.equal((await readFile(join(real, '.trava'), 'utf8')).trim(), String(process.pid), 'a primeira trava fica')
      await um.soltar()
    })
  })

  it('a mesma pasta com a letra do disco em outra caixa dá TRAVADO na segunda (só onde o disco tem letra)', { skip: process.platform !== 'win32' }, async () => {
    await comPasta(async (pasta) => {
      const outraCaixa = pasta.replace(/^[a-z]:/i, (d) => (d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()))
      assert.notEqual(outraCaixa, pasta)
      const um = await travar(pasta)
      await assert.rejects(travar(outraCaixa), erroGarimpo('TRAVADO'))
      await um.soltar()
    })
  })

  it('quem tira a trava velha e acha no lugar a trava nova de outro a devolve e sai com TRAVADO', async () => {
    await comPasta(async (pasta) => {
      const caminho = join(pasta, '.trava')
      await writeFile(caminho, '999998')
      // entre a leitura da trava velha e a troca, outro processo assumiu e gravou a dele
      const renomear = async (/** @type {string} */ de, /** @type {string} */ para) => {
        await writeFile(de, '999997')
        const { rename } = await import('node:fs/promises')
        await rename(de, para)
      }
      await assert.rejects(travar(pasta, { estaVivo: (pid) => pid === 999997, renomear }), erroGarimpo('TRAVADO'))
      assert.equal((await readFile(caminho, 'utf8')).trim(), '999997', 'a trava do outro voltou para o lugar')
    })
  })
})
