// O `conferir`: pergunta a cada fonte (o mapa e o Instagram) se ela ainda responde como o código
// espera, com a consulta de controle de cada uma, e diz por fonte: ok, formato mudou, bloqueado ou
// sem resposta, com a página do perfil e a consulta de post do Instagram em linhas separadas.
// Cada desfecho tem um código de saída. O mapa e o Instagram são falsos, o relógio é
// o falso, e nada vai ao disco. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { conferir, codigoDeSaida } from '../../src/app/conferir.mjs'
import { CONTROLE_DO_MAPA } from '../../src/app/motor-opcoes.mjs'
import { criarRelogioFalso, sorteioFixo } from '../auxiliares/falsos.mjs'
import { CODIGOS, criarInstagramFalso } from '../auxiliares/instagram-falso.mjs'
import { criarFetchDoMapa, lerFixtura, responderComoOMapa } from '../auxiliares/mapa-falso.mjs'

const CONTROLE = 'exemplo_controle'
const PERFIL = { usuario: { full_name: 'Padaria Exemplo 1', biography: 'Pães inventados', follower_count: 1200, all_media_count: 310, is_private: false } }

/**
 * O mapa e o Instagram falsos no mesmo `fetch`.
 * @param {object} [extra]
 * @param {Parameters<typeof criarFetchDoMapa>[0]} [extra.mapa]
 * @param {Parameters<typeof criarInstagramFalso>[0]} [extra.instagram]
 * @param {object} [extra.opcoes]
 */
function montar ({ mapa = responderComoOMapa, instagram = { perfis: { [CONTROLE]: PERFIL } }, opcoes = {} } = {}) {
  const relogio = criarRelogioFalso()
  const m = criarFetchDoMapa(mapa)
  const ig = criarInstagramFalso(instagram)
  /** @type {string[]} */
  const hosts = []
  /** @param {string | URL | Request} url @param {RequestInit} [init] */
  const fetch = (url, init) => {
    const host = new URL(String(url)).hostname
    hosts.push(host)
    return host.endsWith('instagram.com') ? ig.fetch(url, init) : m.fetch(url, init)
  }
  return { relogio, mapa: m, ig, hosts, opcoes: { fetch, relogio, sorteio: sorteioFixo(0.5), controleInstagram: CONTROLE, ...opcoes } }
}

/** @param {ReturnType<typeof montar>} m */
const conferirCom = (m) => m.relogio.rodar(conferir(m.opcoes))

/** @param {Awaited<ReturnType<typeof conferir>>} r */
const resumo = (r) => r.fontes.map((f) => `${f.fonte}:${f.estado}${f.motivo === null ? '' : `:${f.motivo}`}`)

describe('as duas fontes respondendo', () => {
  it('mapa e Instagram ok, saída 0, cada um conferido pela consulta de controle', async () => {
    const m = montar()
    const r = await conferirCom(m)
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:ok', 'instagram-posts:ok'])
    assert.equal(r.saida, 0)
    const consultas = m.mapa.pedidos.filter((p) => p.q !== null)
    assert.ok(consultas.some((p) => p.q === CONTROLE_DO_MAPA.consulta), 'o mapa recebeu a consulta de controle')
    assert.ok(m.ig.urls().some((u) => u.endsWith(`/${CONTROLE}/`)), 'o Instagram leu a página do controle')
    assert.equal(m.ig.consultasDe(CODIGOS[0]), 1, 'e a consulta de um post, para conferir a outra metade da leitura')
  })

  it('a conferência nunca lê perfil que não seja o de controle', async () => {
    const m = montar()
    await conferirCom(m)
    const paginas = m.ig.urls().filter((u) => u.startsWith('GET') && !u.endsWith('instagram.com/'))
    assert.deepEqual(paginas, [`GET https://www.instagram.com/${CONTROLE}/`])
  })

  it('o resultado diz estado e motivo, nunca o que a fonte mostrou', async () => {
    const r = await conferirCom(montar())
    const texto = JSON.stringify(r)
    for (const dado of ['Padaria Exemplo 1', 'Pães inventados', CODIGOS[0]]) assert.equal(texto.includes(dado), false, dado)
  })
})

describe('o mapa', () => {
  it('a resposta sem o prefixo de proteção é formato que mudou (saída 4), e o Instagram ainda é conferido', async () => {
    const m = montar({ mapa: (url) => (url.pathname === '/search' ? { status: 200, texto: '<html>outra coisa</html>' } : responderComoOMapa(url)) })
    const r = await conferirCom(m)
    assert.deepEqual(resumo(r), ['mapa:formato-mudou:formato-mudou', 'instagram:ok', 'instagram-posts:ok'])
    assert.equal(r.saida, 4)
  })

  it('429 em toda consulta é bloqueado (saída 3)', async () => {
    const m = montar({ mapa: (url) => (url.pathname === '/search' ? { status: 429, texto: '' } : responderComoOMapa(url)) })
    const r = await conferirCom(m)
    assert.deepEqual(resumo(r), ['mapa:bloqueado:bloqueio', 'instagram:ok', 'instagram-posts:ok'])
    assert.equal(r.saida, 3)
  })

  it('o erro de servidor que não passa mesmo com as repetições é sem resposta (saída 1), com o código HTTP, como no Instagram', async () => {
    const m = montar({ mapa: (url) => (url.pathname === '/search' ? { status: 500, texto: '' } : responderComoOMapa(url)) })
    const r = await conferirCom(m)
    assert.deepEqual(resumo(r), ['mapa:sem-resposta:http-500', 'instagram:ok', 'instagram-posts:ok'])
    assert.equal(r.saida, 1)
  })

  it('a consulta de controle que volta vazia não é sucesso: é bloqueio silencioso (saída 3)', async () => {
    const m = montar({ mapa: (url) => (url.pathname === '/search' ? { status: 200, texto: lerFixtura('alem-do-fim.txt') } : responderComoOMapa(url)) })
    const r = await conferirCom(m)
    assert.deepEqual(resumo(r), ['mapa:bloqueado:controle-vazio', 'instagram:ok', 'instagram-posts:ok'])
    assert.equal(r.saida, 3)
  })

  it('a conexão que cai é sem resposta (saída 1), que não é bloqueio nem formato', async () => {
    const m = montar({ mapa: () => { throw new TypeError('fetch failed') } })
    const r = await conferirCom(m)
    assert.deepEqual(resumo(r), ['mapa:sem-resposta:rede', 'instagram:ok', 'instagram-posts:ok'])
    assert.equal(r.saida, 1)
  })

  it('o controle nunca sai do cache: pede de novo a cada conferência', async () => {
    const m = montar()
    await conferirCom(m)
    const antes = m.mapa.pedidos.length
    await m.relogio.rodar(conferir(m.opcoes))
    assert.equal(m.mapa.pedidos.length, antes * 2)
  })
})

describe('o Instagram', () => {
  /** @param {Parameters<typeof criarInstagramFalso>[0]} instagram */
  const so = (instagram) => montar({ instagram })

  it('429 na página do controle é bloqueado (saída 3), e o mapa ainda é conferido', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: { status: 429 } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:bloqueado:bloqueio', 'instagram-posts:sem-resposta:sem-pagina'])
    assert.equal(r.saida, 3)
  })

  it('a volta ao login é bloqueado', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: { pagina: 'login' } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:bloqueado:bloqueio', 'instagram-posts:sem-resposta:sem-pagina'])
  })

  it('a página casca é formato que mudou (saída 4)', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: { pagina: 'casca' } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:formato-mudou:formato-mudou', 'instagram-posts:sem-resposta:sem-pagina'])
    assert.equal(r.saida, 4)
  })

  it('a consulta de um post que volta como página é formato que mudou, mesmo com a página do perfil certa', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'html' } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:ok', 'instagram-posts:formato-mudou:formato-mudou'])
    assert.equal(r.saida, 4)
  })

  it('429 na consulta de um post é bloqueado', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: PERFIL }, posts: { [CODIGOS[0]]: { status: 429 } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:ok', 'instagram-posts:bloqueado:bloqueio'])
  })

  it('o limite da consulta de post é bloqueado só na linha da consulta: a página do perfil segue ok (saída 3)', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'limite' } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:ok', 'instagram-posts:bloqueado:limite'])
    assert.equal(r.saida, 3)
  })

  it('o controle que a página diz não existir é formato que mudou, nunca ok', async () => {
    const r = await conferirCom(so({ perfis: {} }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:formato-mudou:controle-nao-responde', 'instagram-posts:sem-resposta:sem-pagina'])
    assert.equal(r.saida, 4)
  })

  it('o perfil de controle público que vem sem nenhum post é formato que mudou: a lista de posts sumiu', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: { ...PERFIL, codigos: [] } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:formato-mudou:controle-sem-posts', 'instagram-posts:sem-resposta:sem-pagina'])
  })

  it('a página de outro usuário no lugar do controle é formato que mudou', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: { usuario: { username: 'exemplo_outro' } } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:formato-mudou:controle-nao-responde', 'instagram-posts:sem-resposta:sem-pagina'])
  })

  it('o erro de servidor na página do controle é sem resposta, com o código HTTP no motivo', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: { status: 500 } } }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:sem-resposta:http-500', 'instagram-posts:sem-resposta:sem-pagina'])
    assert.equal(r.saida, 1)
  })

  it('a conexão que cai é sem resposta (saída 1)', async () => {
    const r = await conferirCom(so({ perfis: { [CONTROLE]: PERFIL }, queda: [`https://www.instagram.com/${CONTROLE}/`] }))
    assert.deepEqual(resumo(r), ['mapa:ok', 'instagram:sem-resposta:rede', 'instagram-posts:sem-resposta:sem-pagina'])
    assert.equal(r.saida, 1)
  })
})

describe('o código de saída', () => {
  /** @param {...string} estados */
  const com = (...estados) => codigoDeSaida(estados.map((estado) => ({ fonte: /** @type {const} */ ('mapa'), estado: /** @type {any} */ (estado), motivo: null })))

  it('um código para cada desfecho: 0 ok, 1 sem resposta, 3 bloqueado, 4 formato mudou', () => {
    assert.equal(com('ok', 'ok'), 0)
    assert.equal(com('ok', 'sem-resposta'), 1)
    assert.equal(com('ok', 'bloqueado'), 3)
    assert.equal(com('ok', 'formato-mudou'), 4)
  })

  it('com mais de um desfecho, o mais grave manda: formato mudou, depois bloqueado, depois sem resposta', () => {
    assert.equal(com('bloqueado', 'formato-mudou'), 4)
    assert.equal(com('formato-mudou', 'bloqueado'), 4)
    assert.equal(com('sem-resposta', 'bloqueado'), 3)
    assert.equal(com('bloqueado', 'sem-resposta'), 3)
  })

  it('sem nenhuma fonte conferida não há "ok" para dizer', () => {
    assert.throws(() => codigoDeSaida([]), /nenhuma fonte/)
  })
})

describe('a entrada', () => {
  it('endereço torto cai antes de qualquer pedido, como entrada inválida', async () => {
    const m = montar({ opcoes: { enderecos: { mapa: 'não é endereço' } } })
    await assert.rejects(conferirCom(m), (/** @type {any} */ e) => e.codigo === 'ENTRADA_INVALIDA')
    assert.equal(m.hosts.length, 0)
  })

  it('sem o @ de controle não há como conferir o Instagram, e nenhum pedido sai', async () => {
    const m = montar({ opcoes: { controleInstagram: null } })
    await assert.rejects(conferirCom(m), (/** @type {any} */ e) => e.codigo === 'ENTRADA_INVALIDA')
    assert.equal(m.hosts.length, 0)
  })

  it('o sinal de cancelamento para a conferência', async () => {
    const parar = new AbortController()
    parar.abort()
    const m = montar({ opcoes: { sinal: parar.signal } })
    await assert.rejects(conferirCom(m))
    assert.equal(m.hosts.length, 0)
  })
})
