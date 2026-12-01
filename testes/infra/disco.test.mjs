// O que o motor guarda em disco: o cache com prazo por tipo, o diário que deixa
// retomar uma execução cortada, a trava que impede duas execuções na mesma pasta
// e a saída em JSONL, CSV e relatório. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile, readdir, mkdir, open, rm, stat, truncate } from 'node:fs/promises'
import { join } from 'node:path'

import { criarCache } from '../../src/infra/cache.mjs'
import { abrirDiario, travar } from '../../src/infra/diario.mjs'
import { anexarLugares, anexarPerfis, anexarSites, apagarFiltrado, gravarFiltrado, gravarSaida, lerSites } from '../../src/infra/saida.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { erroGarimpo, INICIO } from '../auxiliares/falsos.mjs'
import { NOMES, TELEFONES, DOMINIOS } from '../fixturas/inventados.mjs'

const DIA = 24 * 60 * 60 * 1000

/** Um relógio que só anda quando o teste manda. */
function relogio () {
  let t = INICIO
  return { agora: () => t, avancar: (/** @type {number} */ ms) => { t += ms } }
}

/** @param {string} texto */
const resposta = (texto = 'corpo inventado', status = 200) => ({ status, cabecalhos: { 'content-type': 'text/html' }, texto })

describe('cache', () => {
  it('guarda o endereço final da resposta quando ele existe, e não inventa um quando não existe', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await cache.gravar('site', 'com', { ...resposta('a'), url: 'https://exemplo-2.invalid/inicio' })
      await cache.gravar('site', 'sem', resposta('b'))
      assert.equal((await cache.obter('site', 'com'))?.url, 'https://exemplo-2.invalid/inicio')
      assert.equal('url' in /** @type {object} */ (await cache.obter('site', 'sem')), false)
    })
  })

  it('devolve o que gravou, igual, e ausente quando nunca gravou', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      assert.equal(await cache.obter('site', 'GET https://exemplo-1.invalid/'), null)
      await cache.gravar('site', 'GET https://exemplo-1.invalid/', resposta('olá'))
      assert.deepEqual(await cache.obter('site', 'GET https://exemplo-1.invalid/'), resposta('olá'))
    })
  })

  it('o tipo e o pedido formam a chave: nada vaza de um para outro', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await cache.gravar('site', 'GET https://exemplo-1.invalid/', resposta('do site'))
      assert.equal(await cache.obter('mapa', 'GET https://exemplo-1.invalid/'), null)
      assert.equal(await cache.obter('site', 'GET https://exemplo-2.invalid/'), null)
    })
  })

  it('o prazo é por tipo: mapa 3 dias, site 7, instagram 1', async () => {
    await comPasta(async (pasta) => {
      const r = relogio()
      const cache = criarCache({ pasta, agora: r.agora })
      for (const tipo of ['mapa', 'site', 'instagram']) await cache.gravar(tipo, 'p', resposta(tipo))
      r.avancar(1 * DIA - 1)
      assert.ok(await cache.obter('instagram', 'p'), 'instagram ainda vale um instante antes do dia')
      r.avancar(1)
      assert.equal(await cache.obter('instagram', 'p'), null, 'instagram vence no dia 1')
      assert.ok(await cache.obter('mapa', 'p'))
      r.avancar(2 * DIA - 1)
      assert.ok(await cache.obter('mapa', 'p'), 'mapa ainda vale um instante antes do dia 3')
      r.avancar(1)
      assert.equal(await cache.obter('mapa', 'p'), null, 'mapa vence no dia 3')
      assert.ok(await cache.obter('site', 'p'))
      r.avancar(4 * DIA - 1)
      assert.ok(await cache.obter('site', 'p'), 'site ainda vale um instante antes do dia 7')
      r.avancar(1)
      assert.equal(await cache.obter('site', 'p'), null, 'site vence no dia 7')
    })
  })

  it('os prazos se trocam por parâmetro', async () => {
    await comPasta(async (pasta) => {
      const r = relogio()
      const cache = criarCache({ pasta, agora: r.agora, prazos: { site: 1000 } })
      await cache.gravar('site', 'p', resposta())
      r.avancar(999)
      assert.ok(await cache.obter('site', 'p'))
      r.avancar(1)
      assert.equal(await cache.obter('site', 'p'), null)
    })
  })

  it('gravar de novo renova o prazo', async () => {
    await comPasta(async (pasta) => {
      const r = relogio()
      const cache = criarCache({ pasta, agora: r.agora })
      await cache.gravar('instagram', 'p', resposta('velha'))
      r.avancar(DIA - 10)
      await cache.gravar('instagram', 'p', resposta('nova'))
      r.avancar(20)
      assert.equal((await cache.obter('instagram', 'p'))?.texto, 'nova')
    })
  })

  it('não grava resposta reprovada: erro de servidor, bloqueio, redirecionamento e sem resposta', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      for (const status of [0, 301, 403, 404, 429, 500, 503]) {
        await cache.gravar('site', `p${status}`, resposta('x', status))
        assert.equal(await cache.obter('site', `p${status}`), null, `status ${status}`)
      }
      assert.deepEqual(await readdir(pasta), [], 'nem arquivo ficou')
    })
  })

  it('grava a resposta 200 e a 204', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await cache.gravar('site', 'a', resposta('', 204))
      await cache.gravar('site', 'b', resposta('x', 200))
      assert.ok(await cache.obter('site', 'a'))
      assert.ok(await cache.obter('site', 'b'))
    })
  })

  it('tipo fora da lista é erro do chamador', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await assert.rejects(cache.gravar('qualquer', 'p', resposta()), erroGarimpo('ENTRADA_INVALIDA'))
      await assert.rejects(cache.obter('qualquer', 'p'), erroGarimpo('ENTRADA_INVALIDA'))
    })
  })

  it('desligado, não lê nem grava', async () => {
    await comPasta(async (pasta) => {
      const ligado = criarCache({ pasta, agora: relogio().agora })
      await ligado.gravar('site', 'p', resposta())
      const desligado = criarCache({ pasta, agora: relogio().agora, ligado: false })
      assert.equal(await desligado.obter('site', 'p'), null)
      await desligado.gravar('site', 'q', resposta())
      assert.equal(await ligado.obter('site', 'q'), null)
    })
  })

  it('arquivo corrompido vale como ausente, e a próxima gravação o conserta', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await cache.gravar('site', 'p', resposta('boa'))
      const [arquivo] = await readdir(pasta)
      await writeFile(join(pasta, arquivo), '{"texto": "cortad')
      assert.equal(await cache.obter('site', 'p'), null)
      await cache.gravar('site', 'p', resposta('nova'))
      assert.equal((await cache.obter('site', 'p'))?.texto, 'nova')
    })
  })

  it('o cache que não lê vale como ausente, e o que não grava não derruba quem pediu', async () => {
    await comPasta(async (pasta) => {
      // a pasta do cache é um arquivo: nem ler nem gravar funcionam
      const arquivo = join(pasta, 'nao-e-pasta')
      await writeFile(arquivo, 'x')
      const cache = criarCache({ pasta: arquivo, agora: relogio().agora })
      assert.equal(await cache.gravar('site', 'p', resposta()), false)
      assert.equal(await cache.obter('site', 'p'), null)
    })
  })

  it('o arquivo do cache que é uma pasta vale como ausente, e a gravação falha sem resto', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await cache.gravar('site', 'p', resposta())
      const [nome] = await readdir(pasta)
      await rm(join(pasta, nome))
      await mkdir(join(pasta, nome))
      assert.equal(await cache.obter('site', 'p'), null)
      assert.equal(await cache.gravar('site', 'p', resposta()), false)
      assert.deepEqual(await readdir(pasta), [nome])
    })
  })

  it('o nome do arquivo é um hash: não mostra o pedido', async () => {
    await comPasta(async (pasta) => {
      const cache = criarCache({ pasta, agora: relogio().agora })
      await cache.gravar('site', `GET https://${DOMINIOS[10]}/contato`, resposta())
      const nomes = await readdir(pasta)
      assert.equal(nomes.length, 1)
      assert.match(nomes[0], /^[0-9a-f]{64}\.json$/)
    })
  })

  it('cria a pasta se ela não existe', async () => {
    await comPasta(async (pasta) => {
      const fundo = join(pasta, 'a', 'b')
      const cache = criarCache({ pasta: fundo, agora: relogio().agora })
      await cache.gravar('mapa', 'p', resposta())
      assert.ok(await cache.obter('mapa', 'p'))
    })
  })
})

/**
 * @param {string} chave
 * @param {'consulta' | 'falha'} [tipo]
 * @param {string} [estado]
 */
const evento = (chave, tipo = 'consulta', estado = 'lido') => ({ tipo, chave, estado })

describe('diário', () => {
  it('cada evento é uma linha inteira de JSON, com instante e execução', async () => {
    await comPasta(async (pasta) => {
      const diario = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await diario.registrar(evento('lugar-1'))
      await diario.registrar(evento('exemplo-1.invalid', 'falha', 'bloqueio'))
      const linhas = (await readFile(join(pasta, 'diario.jsonl'), 'utf8')).split('\n')
      assert.equal(linhas.length, 3)
      assert.equal(linhas[2], '')
      assert.deepEqual(JSON.parse(linhas[0]), {
        t: new Date(INICIO).toISOString(), execId: 'exec-1', tipo: 'consulta', chave: 'lugar-1', estado: 'lido'
      })
      assert.equal(JSON.parse(linhas[1]).tipo, 'falha')
    })
  })

  it('retoma: o que terminou antes é pulado, o resto não', async () => {
    await comPasta(async (pasta) => {
      const um = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await um.registrar(evento('lugar-1'))
      await um.registrar(evento('exemplo_padaria', 'consulta', 'lido'))
      const dois = await abrirDiario(pasta, { execId: 'exec-2', agora: relogio().agora })
      assert.equal(dois.concluido('consulta', 'lugar-1'), true)
      assert.equal(dois.concluido('consulta', 'exemplo_padaria'), true)
      assert.equal(dois.concluido('consulta', 'lugar-2'), false)
      assert.equal(dois.concluido('falha', 'lugar-1'), false, 'o tipo faz parte da chave')
    })
  })

  it('falha não conclui: o item volta na retomada, e um sucesso depois conclui', async () => {
    await comPasta(async (pasta) => {
      const diario = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await diario.registrar(evento('exemplo-1.invalid', 'falha', 'bloqueio'))
      assert.equal(diario.concluido('falha', 'exemplo-1.invalid'), false)
      assert.equal(diario.concluido('consulta', 'exemplo-1.invalid'), false)
      await diario.registrar(evento('exemplo-1.invalid', 'consulta', 'no-ar'))
      assert.equal(diario.concluido('consulta', 'exemplo-1.invalid'), true)
    })
  })

  it('a última linha cortada por uma queda é tolerada, contada e não atrapalha o resto', async () => {
    await comPasta(async (pasta) => {
      const um = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await um.registrar(evento('lugar-1'))
      await um.registrar(evento('lugar-2'))
      const arquivo = join(pasta, 'diario.jsonl')
      const inteiro = await readFile(arquivo, 'utf8')
      await writeFile(arquivo, inteiro + '{"t":"2026-11-08T12:0')
      const dois = await abrirDiario(pasta, { execId: 'exec-2', agora: relogio().agora })
      assert.equal(dois.concluido('consulta', 'lugar-2'), true)
      assert.equal(dois.linhasIgnoradas, 1)
      await dois.registrar(evento('lugar-3'))
      const tres = await abrirDiario(pasta, { execId: 'exec-3', agora: relogio().agora })
      assert.equal(tres.concluido('consulta', 'lugar-3'), true, 'a linha nova não grudou na cortada')
      assert.equal(tres.concluido('consulta', 'lugar-1'), true)
    })
  })

  it('linha estragada no meio também é ignorada e contada, sem derrubar a leitura', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'diario.jsonl')
      const boa = (/** @type {string} */ c) => JSON.stringify({ t: 'x', execId: 'e', tipo: 'consulta', chave: c, estado: 'lido' })
      await writeFile(arquivo, [boa('a'), 'lixo', '{"tipo":"consulta"}', boa('b'), ''].join('\n'))
      const diario = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      assert.equal(diario.concluido('consulta', 'a'), true)
      assert.equal(diario.concluido('consulta', 'b'), true)
      assert.equal(diario.linhasIgnoradas, 2)
    })
  })

  it('só a consulta e a falha entram: a linha com tipo lugar, site ou perfil não se grava e não conclui nada', async () => {
    await comPasta(async (pasta) => {
      const recusados = ['lugar', 'site', 'perfil']
      const linhaDoTipo = (/** @type {string} */ tipo) => JSON.stringify({ t: 'x', execId: 'e', tipo, chave: 'k-1', estado: 'lido' })
      await writeFile(join(pasta, 'diario.jsonl'), recusados.map(linhaDoTipo).join('\n') + '\n')
      const diario = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      assert.deepEqual(recusados.map((tipo) => diario.concluido(tipo, 'k-1')), [false, false, false])
      assert.equal(diario.linhasIgnoradas, 3)
      for (const tipo of recusados) {
        await assert.rejects(diario.registrar({ tipo: /** @type {any} */ (tipo), chave: 'k-2', estado: 'lido' }), erroGarimpo('ENTRADA_INVALIDA'), tipo)
      }
    })
  })

  it('pasta sem diário começa vazia e cria a pasta', async () => {
    await comPasta(async (pasta) => {
      const diario = await abrirDiario(join(pasta, 'nova'), { execId: 'exec-1', agora: relogio().agora })
      assert.equal(diario.linhasIgnoradas, 0)
      assert.equal(diario.concluido('consulta', 'x'), false)
    })
  })

  it('eventos em paralelo não se misturam: toda linha continua um JSON inteiro', async () => {
    await comPasta(async (pasta) => {
      const diario = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      await Promise.all(Array.from({ length: 50 }, (_, i) => diario.registrar(evento(`lugar-${i}`))))
      const linhas = (await readFile(join(pasta, 'diario.jsonl'), 'utf8')).trimEnd().split('\n')
      assert.equal(linhas.length, 50)
      for (const linha of linhas) JSON.parse(linha)
    })
  })

  it('só id e estado entram: chave com cara de telefone, e-mail ou texto livre é recusada', async () => {
    await comPasta(async (pasta) => {
      const diario = await abrirDiario(pasta, { execId: 'exec-1', agora: relogio().agora })
      for (const chave of [TELEFONES[3], 'contato@exemplo-1.invalid', NOMES[0], '', 'a'.repeat(200)]) {
        await assert.rejects(diario.registrar(evento(chave)), erroGarimpo('ENTRADA_INVALIDA'), chave)
      }
      await assert.rejects(diario.registrar({ tipo: /** @type {any} */ ('outro'), chave: 'a', estado: 'lido' }), erroGarimpo('ENTRADA_INVALIDA'))
      await assert.rejects(diario.registrar(evento('a', 'consulta', 'estado com espaço')), erroGarimpo('ENTRADA_INVALIDA'))
      await assert.rejects(readFile(join(pasta, 'diario.jsonl'), 'utf8'), { code: 'ENOENT' }, 'nada foi gravado')
    })
  })
})

describe('trava', () => {
  it('a segunda execução na mesma pasta é recusada, com o pid de quem segura', async () => {
    await comPasta(async (pasta) => {
      const trava = await travar(pasta)
      await assert.rejects(travar(pasta), (/** @type {any} */ e) =>
        erroGarimpo('TRAVADO')(e) && e.detalhe?.pid === process.pid)
      await trava.soltar()
    })
  })

  it('o arquivo da trava guarda o pid', async () => {
    await comPasta(async (pasta) => {
      const trava = await travar(pasta)
      assert.equal((await readFile(join(pasta, '.trava'), 'utf8')).trim(), String(process.pid))
      await trava.soltar()
    })
  })

  it('soltar libera: a próxima execução entra', async () => {
    await comPasta(async (pasta) => {
      const um = await travar(pasta)
      await um.soltar()
      await assert.rejects(readFile(join(pasta, '.trava'), 'utf8'), { code: 'ENOENT' })
      const dois = await travar(pasta)
      await dois.soltar()
    })
  })

  it('soltar duas vezes não estraga a trava de quem entrou depois', async () => {
    await comPasta(async (pasta) => {
      const um = await travar(pasta)
      await um.soltar()
      const dois = await travar(pasta)
      await um.soltar()
      await assert.rejects(travar(pasta), erroGarimpo('TRAVADO'))
      await dois.soltar()
    })
  })

  it('trava de um processo que morreu é assumida, com aviso', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), '999999')
      const consultados = /** @type {number[]} */ ([])
      const trava = await travar(pasta, { estaVivo: (pid) => { consultados.push(pid); return false } })
      assert.deepEqual(consultados, [999999])
      assert.equal(trava.assumida, true)
      assert.equal(trava.pidAnterior, 999999)
      assert.equal((await readFile(join(pasta, '.trava'), 'utf8')).trim(), String(process.pid))
      await trava.soltar()
    })
  })

  it('trava de um processo vivo não é assumida', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), '999999')
      await assert.rejects(travar(pasta, { estaVivo: () => true }), (/** @type {any} */ e) =>
        erroGarimpo('TRAVADO')(e) && e.detalhe?.pid === 999999)
      assert.equal((await readFile(join(pasta, '.trava'), 'utf8')).trim(), '999999', 'a trava dele ficou')
    })
  })

  it('trava com conteúdo que não é um pid vale como de processo morto', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), 'lixo')
      const trava = await travar(pasta, { estaVivo: () => { throw new Error('não deveria perguntar') } })
      assert.equal(trava.assumida, true)
      await trava.soltar()
    })
  })

  it('o teste padrão de vida reconhece um processo vivo (o pai deste) e um pid que não existe', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, '.trava'), String(process.ppid))
      await assert.rejects(travar(pasta), erroGarimpo('TRAVADO'))
      await writeFile(join(pasta, '.trava'), '2147483646')
      const trava = await travar(pasta)
      assert.equal(trava.assumida, true)
      await trava.soltar()
    })
  })

  it('duas tentativas ao mesmo tempo: só uma entra', async () => {
    await comPasta(async (pasta) => {
      const resultados = await Promise.allSettled([travar(pasta), travar(pasta), travar(pasta)])
      assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1)
      for (const r of resultados) if (r.status === 'fulfilled') await r.value.soltar()
    })
  })

  it('cria a pasta se ela não existe', async () => {
    await comPasta(async (pasta) => {
      const trava = await travar(join(pasta, 'nova', 'funda'))
      await trava.soltar()
    })
  })
})

/** @param {number} i @returns {import('../../src/compartilhado/tipos.mjs').Negocio} */
function negocio (i) {
  return {
    esquema: 1,
    id: `lugar-${i}`,
    nome: NOMES[i],
    ramos: ['padaria'],
    consultas: ['padaria zona sul'],
    categorias: ['Padaria', 'Confeitaria'],
    endereco: `Rua Exemplo, ${i}, Bairro Exemplo`,
    cidadeDoEndereco: 'Cidade Exemplo',
    coordenadas: { lat: -23.5, lng: -46.6 },
    distanciaKm: 1.5,
    naArea: null,
    telefone: { e164: `+55${TELEFONES[i].replace(/\D/g, '')}`, cru: TELEFONES[i], normalizado: true },
    site: { url: `https://${DOMINIOS[i]}/`, tipo: 'proprio' },
    nota: 4.5,
    avaliacoes: 120,
    horario: null,
    aviso: null,
    linkDoMapa: null,
    arrobaApontada: null,
    fontes: { nome: { fonte: 'mapa', em: '2026-11-08T12:00:00.000Z' } }
  }
}

/** @type {import('../../src/compartilhado/tipos.mjs').Relatorio} */
const RELATORIO = {
  execId: 'exec-1', inicio: '2026-11-08T12:00:00.000Z', fim: null, veredito: 'completo',
  etapas: { lugares: 2 }, hosts: {}, consultasVazias: 0, motivo: null, consultas: []
}

describe('saída', () => {
  it('negocios.jsonl tem uma linha de JSON por negócio, com o esquema', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0), negocio(1)], RELATORIO)
      const linhas = (await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).trimEnd().split('\n')
      assert.equal(linhas.length, 2)
      const primeira = JSON.parse(linhas[0])
      assert.equal(primeira.esquema, 1)
      assert.equal(primeira.id, 'lugar-0')
      assert.equal(primeira.telefone.cru, TELEFONES[0])
      assert.equal(JSON.parse(linhas[1]).id, 'lugar-1')
    })
  })

  it('relatorio.json é o relatório, legível', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0)], RELATORIO)
      assert.deepEqual(JSON.parse(await readFile(join(pasta, 'relatorio.json'), 'utf8')), RELATORIO)
    })
  })

  it('o CSV tem BOM, cabeçalho, uma linha por negócio e quebra de linha CRLF', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0), negocio(1)], RELATORIO)
      const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
      assert.equal(csv.charCodeAt(0), 0xFEFF)
      const linhas = csv.slice(1).split('\r\n')
      assert.equal(linhas.length, 4)
      assert.equal(linhas[3], '')
      assert.match(linhas[0], /^id,nome,/)
      assert.ok(linhas[1].startsWith('lugar-0,'))
      assert.ok(linhas[1].includes(NOMES[0]))
      assert.ok(linhas[1].includes(TELEFONES[0].replace(/\D/g, '')))
    })
  })

  it('o CSV protege vírgula, aspas e quebra de linha', async () => {
    await comPasta(async (pasta) => {
      const n = { ...negocio(0), nome: 'Padaria "Exemplo", a melhor\nda rua' }
      await gravarSaida(pasta, [n], RELATORIO)
      const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
      assert.ok(csv.includes('"Padaria ""Exemplo"", a melhor\nda rua"'))
    })
  })

  it('o CSV desarma fórmula: valor que começa com = + - @ tab ou CR ganha apóstrofo', async () => {
    await comPasta(async (pasta) => {
      for (const comeco of ['=', '+', '-', '@', '\t', '\r']) {
        const n = { ...negocio(0), nome: `${comeco}SOMA(A1)` }
        await gravarSaida(pasta, [n], RELATORIO)
        const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
        const linha = csv.slice(1).split('\r\n')[1]
        assert.ok(linha.includes(`'${comeco}SOMA(A1)`), JSON.stringify(comeco))
        assert.ok(!linha.includes(`,${comeco}SOMA`), JSON.stringify(comeco))
      }
    })
  })

  it('o CSV desarma a fórmula depois de cada ponto e vírgula e põe entre aspas o valor que tem um', async () => {
    await comPasta(async (pasta) => {
      // a planilha em português separa colunas por ponto e vírgula: o "=1+1" viraria uma célula
      const n = { ...negocio(0), nome: 'x;=1+1', endereco: 'Rua A;@B;+C' }
      await gravarSaida(pasta, [n], RELATORIO)
      const linha = (await readFile(join(pasta, 'negocios.csv'), 'utf8')).slice(1).split('\r\n')[1]
      assert.ok(linha.includes(`,"x;'=1+1",`), linha)
      assert.ok(linha.includes(`,"Rua A;'@B;'+C",`), linha)
      assert.ok(!linha.includes(';=') && !linha.includes(';@') && !linha.includes(';+'), linha)
    })
  })

  it('o CSV desarma a fórmula depois de uma quebra de linha, depois de aspas e depois de espaço', async () => {
    await comPasta(async (pasta) => {
      for (const [nome, esperado] of [['x\n=1+1;', `"x\n'=1+1;"`], ['x;"=1+1', `"x;'""=1+1"`], ['x; =1+1', `"x;' =1+1"`], ['\r\n=1', `"'\r\n'=1"`]]) {
        await gravarSaida(pasta, [{ ...negocio(0), nome }], RELATORIO)
        const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
        assert.ok(csv.includes(`,${esperado},`), JSON.stringify([nome, csv]))
      }
    })
  })

  it('o CSV traz o WhatsApp, o estado do site, o @ e os seguidores', async () => {
    await comPasta(async (pasta) => {
      const celular = `+55${TELEFONES[0].replace(/\D/g, '')}`
      const lido = { estado: 'no-ar', whatsapp: [celular] }
      // sem vírgula no texto: a linha se divide pela vírgula
      const simples = { endereco: 'Rua Exemplo', categorias: ['Padaria'] }
      const comPerfil = { ...negocio(0), ...simples, siteLido: lido, arrobaApontada: { arroba: 'exemplo_padaria', origem: 'site' }, perfil: { arroba: 'exemplo_padaria', estado: 'lido', seguidores: 1234 } }
      const semLeitura = { ...negocio(1), ...simples, telefone: null, arrobaApontada: { arroba: 'exemplo_salao', origem: 'mapa' }, perfil: { arroba: 'exemplo_salao', estado: 'bloqueio', seguidores: null } }
      await gravarSaida(pasta, /** @type {any[]} */ ([comPerfil, semLeitura]), RELATORIO)
      const [cabecalho, primeira, segunda] = (await readFile(join(pasta, 'negocios.csv'), 'utf8')).slice(1).split('\r\n').map((l) => l.split(','))
      const valor = (/** @type {string[]} */ linha, /** @type {string} */ coluna) => linha[cabecalho.indexOf(coluna)]
      assert.equal(valor(primeira, 'whatsapp'), celular.slice(1))
      assert.equal(valor(primeira, 'estadoDoSite'), 'no-ar')
      assert.equal(valor(primeira, 'arroba'), 'exemplo_padaria')
      assert.equal(valor(primeira, 'seguidores'), '1234')
      assert.deepEqual(['whatsapp', 'estadoDoSite', 'arroba', 'seguidores'].map((c) => valor(segunda, c)), ['', '', 'exemplo_salao', ''])
    })
  })

  it('a saída sem CSV apaga o CSV de uma rodada anterior, e a busca sem filtro apaga o filtrado', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0)], RELATORIO)
      await gravarFiltrado(pasta, [negocio(0)], { csv: true })
      await gravarSaida(pasta, [negocio(1)], RELATORIO, { csv: false })
      await gravarFiltrado(pasta, [negocio(1)])
      assert.deepEqual((await readdir(pasta)).sort(), ['filtrado.jsonl', 'negocios.jsonl', 'relatorio.json'])
      await apagarFiltrado(pasta)
      assert.deepEqual((await readdir(pasta)).sort(), ['negocios.jsonl', 'relatorio.json'])
    })
  })

  it('o CSV não põe apóstrofo em valor comum nem em número negativo de coordenada', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0)], RELATORIO)
      const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
      assert.ok(!csv.includes("'"))
      assert.ok(csv.includes('-23.5'))
    })
  })

  it('campos ausentes saem vazios, e listas saem separadas por ponto e vírgula', async () => {
    await comPasta(async (pasta) => {
      const n = { ...negocio(0), telefone: null, site: null, coordenadas: null, nota: null }
      await gravarSaida(pasta, [n], RELATORIO)
      const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
      const cabecalho = csv.slice(1).split('\r\n')[0].split(',')
      const linha = csv.slice(1).split('\r\n')[1]
      assert.ok(linha.includes('Padaria;Confeitaria'))
      assert.equal(cabecalho.includes('telefone'), true)
      assert.ok(!linha.includes('null') && !linha.includes('undefined'))
    })
  })

  it('sem negócio algum, a saída existe e está vazia de linhas', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [], RELATORIO)
      assert.equal(await readFile(join(pasta, 'negocios.jsonl'), 'utf8'), '')
      const csv = await readFile(join(pasta, 'negocios.csv'), 'utf8')
      assert.equal(csv.slice(1).split('\r\n').length, 2)
    })
  })

  it('não deixa arquivo temporário para trás e substitui a saída velha por inteiro', async () => {
    await comPasta(async (pasta) => {
      await gravarSaida(pasta, [negocio(0), negocio(1)], RELATORIO)
      await gravarSaida(pasta, [negocio(2)], RELATORIO)
      assert.deepEqual((await readdir(pasta)).sort(), ['negocios.csv', 'negocios.jsonl', 'relatorio.json'])
      const linhas = (await readFile(join(pasta, 'negocios.jsonl'), 'utf8')).trimEnd().split('\n')
      assert.equal(linhas.length, 1)
    })
  })

  it('cria a pasta de saída', async () => {
    await comPasta(async (pasta) => {
      await mkdir(join(pasta, 'x'))
      await gravarSaida(join(pasta, 'x', 'y'), [negocio(0)], RELATORIO)
      assert.ok((await readdir(join(pasta, 'x', 'y'))).includes('negocios.jsonl'))
    })
  })
})

describe('anexar sem reler o arquivo', () => {
  // maior que o maior texto que o Node monta: quem relê o arquivo inteiro para olhar o fim quebra
  const GRANDE = 600 * 1024 * 1024

  /** @param {string} arquivo @param {number} quantos */
  async function fim (arquivo, quantos) {
    const { size } = await stat(arquivo)
    const h = await open(arquivo, 'r')
    try {
      const b = Buffer.alloc(quantos)
      await h.read(b, 0, quantos, size - quantos)
      return { size, texto: b.toString('utf8') }
    } finally {
      await h.close()
    }
  }

  const casos = /** @type {const} */ ([
    ['lugares.jsonl', (/** @type {string} */ p) => anexarLugares(p, [negocio(0)]), JSON.stringify(negocio(0))],
    ['sites.jsonl', (/** @type {string} */ p) => anexarSites(p, [{ host: DOMINIOS[0], site: /** @type {any} */ ({ estado: 'no-ar' }) }]), JSON.stringify({ host: DOMINIOS[0], site: { estado: 'no-ar' } })],
    ['perfis.jsonl', (/** @type {string} */ p) => anexarPerfis(p, [{ arroba: 'exemplo', perfil: /** @type {any} */ ({ estado: 'ok' }) }]), JSON.stringify({ arroba: 'exemplo', perfil: { estado: 'ok' } })]
  ])

  for (const [nome, anexar, registro] of casos) {
    it(`${nome}: o arquivo enorme com a última linha cortada ganha a quebra e o registro, sem ser lido inteiro`, async () => {
      await comPasta(async (pasta) => {
        const arquivo = join(pasta, nome)
        await writeFile(arquivo, '')
        await truncate(arquivo, GRANDE)
        await anexar(pasta)
        const { size, texto } = await fim(arquivo, registro.length + 3)
        assert.equal(size, GRANDE + 1 + registro.length + 1)
        assert.equal(texto, `\u0000\n${registro}\n`)
      })
    })

    it(`${nome}: o arquivo vazio não ganha quebra antes do primeiro registro`, async () => {
      await comPasta(async (pasta) => {
        const arquivo = join(pasta, nome)
        await writeFile(arquivo, '')
        await anexar(pasta)
        assert.equal(await readFile(arquivo, 'utf8'), `${registro}\n`)
      })
    })

    it(`${nome}: o arquivo que já acaba em quebra de linha não ganha outra`, async () => {
      await comPasta(async (pasta) => {
        const arquivo = join(pasta, nome)
        await writeFile(arquivo, '{"inteira":1}\n')
        await anexar(pasta)
        assert.equal(await readFile(arquivo, 'utf8'), `{"inteira":1}\n${registro}\n`)
      })
    })
  }
})

describe('os sites lidos', () => {
  /** @param {string} estado @returns {import('../../src/compartilhado/tipos.mjs').SiteLido} */
  const lido = (estado) => ({ estado: /** @type {any} */ (estado), motivo: null, urlFinal: `https://${DOMINIOS[0]}/`, paginas: [], arrobas: [], emails: [], telefones: [], whatsapp: [], redes: [] })

  it('guarda por host e devolve igual, anexando sem apagar o que já havia', async () => {
    await comPasta(async (pasta) => {
      await anexarSites(pasta, [{ host: DOMINIOS[0], site: lido('no-ar') }])
      await anexarSites(pasta, [{ host: DOMINIOS[1], site: lido('lento') }])
      const sites = await lerSites(pasta)
      assert.deepEqual([...sites.keys()], [DOMINIOS[0], DOMINIOS[1]])
      assert.deepEqual(sites.get(DOMINIOS[1]), lido('lento'))
    })
  })

  it('sem arquivo não há sites, e anexar nada não cria arquivo', async () => {
    await comPasta(async (pasta) => {
      await anexarSites(pasta, [])
      assert.equal((await lerSites(pasta)).size, 0)
      assert.deepEqual(await readdir(pasta), [])
    })
  })

  it('o mesmo host duas vezes vale a última, e a linha cortada por uma queda se pula e a seguinte volta inteira', async () => {
    await comPasta(async (pasta) => {
      await anexarSites(pasta, [{ host: DOMINIOS[0], site: lido('no-ar') }])
      await writeFile(join(pasta, 'sites.jsonl'), (await readFile(join(pasta, 'sites.jsonl'), 'utf8')) + '{"host":"cortada')
      await anexarSites(pasta, [{ host: DOMINIOS[0], site: lido('certificado') }])
      const sites = await lerSites(pasta)
      assert.equal(sites.size, 1)
      assert.equal(sites.get(DOMINIOS[0])?.estado, 'certificado')
    })
  })

  it('linha que não tem a forma de registro não entra', async () => {
    await comPasta(async (pasta) => {
      await writeFile(join(pasta, 'sites.jsonl'), '{"host":1,"site":{}}\n{"site":{}}\n[]\n{"host":"a.exemplo.invalid","site":null}\n')
      assert.equal((await lerSites(pasta)).size, 0)
    })
  })

  it('o site sem uma das listas não volta: a retomada o lê de novo em vez de quebrar adiante', async () => {
    await comPasta(async (pasta) => {
      const linhas = ['paginas', 'arrobas', 'emails', 'telefones', 'whatsapp', 'redes'].map((campo, i) => {
        const site = /** @type {Record<string, unknown>} */ ({ ...lido('no-ar') })
        if (i % 2 === 0) delete site[campo]
        else site[campo] = 'não é lista'
        return JSON.stringify({ host: `h${i}.exemplo.invalid`, site })
      })
      linhas.push(JSON.stringify({ host: DOMINIOS[0], site: lido('no-ar') }))
      await writeFile(join(pasta, 'sites.jsonl'), linhas.join('\n') + '\n')
      assert.deepEqual([...(await lerSites(pasta)).keys()], [DOMINIOS[0]])
    })
  })
})
