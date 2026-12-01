// O Instagram como fonte: o perfil de um @ (a página sem login), a data de cada post tirada do
// código dele, as curtidas e os comentários dos N mais recentes pela consulta de cada post, o
// número de posts pela descrição da página, o fixado (que a consulta não traz: sai não verificado),
// o "não existe" que só vale depois do controle positivo, o cache que guarda só a página que se
// lê como perfil, o user-agent único do pacote, o bloqueio e o formato que mudou. Fetch, relógio e ritmo falsos: nenhum
// pedido sai de verdade. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { criarFonteDoInstagram } from '../../src/infra/fontes/instagram.mjs'
import { criarCliente } from '../../src/infra/http/cliente.mjs'
import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { NAVEGADOR } from '../../src/infra/http/navegador.mjs'
import { CODIGOS, BASE, criarInstagramFalso } from '../auxiliares/instagram-falso.mjs'
import { criarRelogioFalso, sorteioFixo } from '../auxiliares/falsos.mjs'

const PADARIA = 'exemplo_padaria'
const CONTROLE = 'exemplo_controle'
const PERFIL = {
  usuario: {
    full_name: 'Padaria Exemplo 1', biography: 'Pães inventados', follower_count: 1200, following_count: 80,
    all_media_count: 310, is_private: false, is_verified: false,
    bio_links: [{ url: 'https://exemplo-1.invalid/pedido', title: '' }]
  }
}

/** O cache em memória, com a mesma forma do de disco; `memoria` mostra o que ficou guardado. */
function cacheEmMemoria () {
  /** @type {Map<string, any>} */
  const memoria = new Map()
  const cache = {
    obter: async (/** @type {string} */ tipo, /** @type {string} */ pedido) => memoria.get(`${tipo}|${pedido}`) ?? null,
    gravar: async (/** @type {string} */ tipo, /** @type {string} */ pedido, /** @type {any} */ r) => { memoria.set(`${tipo}|${pedido}`, r) }
  }
  return { cache, memoria }
}

/**
 * @param {Parameters<typeof criarInstagramFalso>[0]} [falsoOpcoes]
 * @param {{ posts?: number, controle?: string | null, cache?: any }} [fonteOpcoes]
 */
function montar (falsoOpcoes = { perfis: { [PADARIA]: PERFIL, [CONTROLE]: {} } }, { posts, controle = CONTROLE, cache } = {}) {
  const relogio = criarRelogioFalso()
  const falso = criarInstagramFalso(falsoOpcoes)
  const ritmos = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
  const cliente = criarCliente({ fetch: falso.fetch, relogio, sorteio: sorteioFixo(0.5), ritmos, cache })
  const fonte = criarFonteDoInstagram({ cliente, relogio, posts, controle })
  /** @param {string} arroba */
  const ler = (arroba) => relogio.rodar(fonte.lerPerfil(arroba))
  return { relogio, falso, ler, fonte }
}

describe('o perfil da página', () => {
  it('lê o nome, a bio, os números, os links da bio e o estado, e diz quando leu', async () => {
    const { ler } = montar()
    const p = await ler(PADARIA)
    assert.deepEqual(
      [p.arroba, p.estado, p.motivo, p.nome, p.bio, p.seguidores, p.seguindo, p.posts, p.privado, p.verificado],
      [PADARIA, 'lido', null, 'Padaria Exemplo 1', 'Pães inventados', 1200, 80, 310, false, false]
    )
    assert.deepEqual(p.linksDaBio, ['https://exemplo-1.invalid/pedido'])
    assert.equal(p.lidoEm, '2026-11-08T12:00:00.000Z')
  })

  it('o que a página não traz fica null, nunca zero', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: { usuario: { follower_count: null, all_media_count: null, biography: null, bio_links: null } } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.seguidores, p.posts, p.bio, p.linksDaBio], ['lido', null, null, null, []])
  })

  it('o @ sai normalizado: com arroba, em maiúscula ou pelo link do perfil', async () => {
    const { ler } = montar()
    for (const entrada of ['@Exemplo_Padaria', 'EXEMPLO_PADARIA', 'https://www.instagram.com/exemplo_padaria/']) {
      assert.equal((await ler(entrada)).arroba, PADARIA, entrada)
    }
  })

  it('o @ torto não vira pedido', async () => {
    const { falso, ler } = montar()
    await assert.rejects(ler('padaria exemplo'), { codigo: 'ENTRADA_INVALIDA' })
    assert.deepEqual(falso.chamadas, [])
  })

  it('a página de outro usuário não vale como a deste: não verificado, com o motivo', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: { usuario: { username: 'exemplo_outra' } } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo, p.seguidores, p.recentes], ['nao-verificado', 'outro-perfil', null, []])
  })

  it('a página sem o nome de usuário não vale como perfil: formato mudou', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: { usuario: { username: null } } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo, p.seguidores], ['nao-verificado', 'formato-mudou', null])
  })

  it('perfil privado é lido e marcado, sem consulta de post', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: { usuario: { is_private: true } } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.privado, p.recentes, p.ultimoPost], ['lido', true, [], null], 'mesmo que a página traga códigos')
    assert.equal(falso.urls().filter((u) => u.startsWith('POST')).length, 0)
  })
})

describe('a data de cada post', () => {
  it('vem do código, sem pedido, e o último post é o mais novo da página inteira', async () => {
    const { falso, ler } = montar(undefined, { posts: 0 })
    const p = await ler(PADARIA)
    assert.equal(p.ultimoPost, '2026-11-06T11:48:50.659Z')
    assert.deepEqual(falso.urls(), [`GET ${BASE}/${PADARIA}/`], 'sem consulta, só a página do perfil')
  })

  it('o último post não é o primeiro da lista quando o primeiro é um fixado antigo', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: { codigos: ['DfB_wAyOfxP', 'DfVEpVvuCbd', 'DfTEgo9dKHu'] } } }, { posts: 0 })
    const p = await ler(PADARIA)
    assert.equal(p.ultimoPost, '2026-11-04T18:12:34.104Z')
  })

  it('cada recente leva a data do código dele', async () => {
    const { ler } = montar(undefined, { posts: 3 })
    const p = await ler(PADARIA)
    assert.deepEqual(p.recentes.map((r) => [r.codigo, r.data]), [
      ['DfZiUnFDXsz', '2026-11-06T11:48:50.659Z'],
      ['DfVEpVvuCbd', '2026-11-04T18:12:34.104Z'],
      ['DfTEgo9dKHu', '2026-11-03T23:32:53.971Z']
    ])
  })

  it('o código que não decodifica deixa o post sem data e sem consulta, e não derruba a leitura', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: { codigos: ['DfZiUnFDXsz', 'torto torto'] } } }, { posts: 2 })
    const p = await ler(PADARIA)
    assert.deepEqual(p.recentes.map((r) => r.codigo), ['DfZiUnFDXsz'])
    assert.equal(falso.urls().filter((u) => u.startsWith('POST')).length, 1)
  })
})

describe('as curtidas e os comentários dos recentes', () => {
  it('são 3 por padrão: a página, a sessão e uma consulta por post, nada além', async () => {
    const { falso, ler } = montar(undefined, { posts: undefined })
    const p = await ler(PADARIA)
    assert.equal(p.recentes.length, 3)
    assert.deepEqual(falso.urls(), [
      `GET ${BASE}/${PADARIA}/`, `GET ${BASE}/`, `POST ${BASE}/api/graphql`, `POST ${BASE}/api/graphql`, `POST ${BASE}/api/graphql`
    ])
    assert.deepEqual(falso.chamadas.slice(2).map((c) => CODIGOS.findIndex((cod) => (c.corpo ?? '').includes(cod))), [0, 1, 2])
  })

  it('o N manda: um, zero (sem sessão e sem consulta) e mais que a página tem', async () => {
    for (const [n, esperado, pedidos] of [[1, 1, 3], [0, 0, 1], [50, 12, 14]]) {
      const { falso, ler } = montar(undefined, { posts: n })
      const p = await ler(PADARIA)
      assert.equal(p.recentes.length, esperado, `N ${n}`)
      assert.equal(falso.chamadas.length, pedidos, `pedidos com N ${n}`)
    }
  })

  it('a curtida e o comentário vêm da consulta de cada post', async () => {
    const { ler } = montar({
      perfis: { [PADARIA]: PERFIL },
      posts: { [CODIGOS[0]]: { like_count: 120, comment_count: 7 }, [CODIGOS[1]]: { like_count: 0, comment_count: 0 } }
    })
    const p = await ler(PADARIA)
    assert.deepEqual(p.recentes.slice(0, 2).map((r) => [r.curtidas, r.comentarios]), [[120, 7], [0, 0]])
  })

  it('curtida oculta é "oculto", nunca zero, mesmo quando a consulta manda um número', async () => {
    const { ler } = montar({
      perfis: { [PADARIA]: PERFIL },
      posts: { [CODIGOS[0]]: { like_and_view_counts_disabled: true, like_count: 0, comment_count: 4 } }
    })
    const p = await ler(PADARIA)
    assert.deepEqual([p.recentes[0].curtidas, p.recentes[0].comentarios], ['oculto', 4])
  })

  it('o campo que a consulta não traz fica null, nunca zero', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { taken_at: 1 } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.recentes[0].curtidas, p.recentes[0].comentarios], [null, null])
  })

  it('o post que já não existe volta sem número e sem fixado, e a leitura segue', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[1]]: { resposta: 'vazio' } } })
    const p = await ler(PADARIA)
    assert.deepEqual(
      [p.estado, p.motivo, p.recentes[1].curtidas, p.recentes[1].comentarios, p.recentes[1].fixado, p.recentes[2].curtidas],
      ['lido', null, null, null, 'nao-verificado', 10]
    )
  })

  it('a consulta leva o contrato inteiro: o documento, a variável extra, o token, os cookies e a origem', async () => {
    const { falso, ler } = montar(undefined, { posts: 1 })
    await ler(PADARIA)
    const consulta = falso.chamadas.find((c) => c.metodo === 'POST')
    assert.ok(consulta)
    const corpo = new URLSearchParams(consulta.corpo ?? '')
    assert.equal(corpo.get('doc_id'), '27128499623469141')
    assert.equal(corpo.get('server_timestamps'), 'true')
    assert.equal(corpo.get('lsd'), 'lsd-inventado-1')
    assert.deepEqual(JSON.parse(corpo.get('variables') ?? '{}'), {
      shortcode: CODIGOS[0], __relay_internal__pv__PolarisAIGMMediaWebLabelEnabledrelayprovider: false
    })
    assert.equal(consulta.cabecalhos['x-csrftoken'], 'csrf-inventado')
    assert.equal(consulta.cabecalhos['x-fb-lsd'], 'lsd-inventado-1')
    assert.equal(consulta.cabecalhos.cookie, 'csrftoken=csrf-inventado; mid=mid-inventado')
    assert.equal(consulta.cabecalhos.referer, `${BASE}/${PADARIA}/`)
  })

  it('a sessão é uma só por leitura de fonte: dois perfis, uma página inicial', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL, exemplo_mercado: {} } }, { posts: 1 })
    await ler(PADARIA)
    await ler('exemplo_mercado')
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/`).length, 1)
  })
})

describe('o número de posts', () => {
  it('vem da descrição da página quando o bloco do usuário não traz; número abreviado não é número', async () => {
    /** @type {Array<[string, number | null]>} */
    const casos = [
      ['1.234 seguidores, seguindo 56, 78 posts - Veja as fotos', 78],
      ['686M seguidores, seguindo 170, 8,640 posts &#x2014; Veja', 8640],
      ['137 Followers, 50 Following, 6 Posts - See photos', 6],
      ['10 mil seguidores, seguindo 5, 1.204 publicações', 1204],
      ['10 mil seguidores, seguindo 5, 1.204 publica&#xe7;&#xf5;es', 1204],
      ['3 seguidores, seguindo 2, 45 publica&#231;&#245;es', 45],
      ['5 seguidores, seguindo 1, 12K posts', null],
      ['5 seguidores, seguindo 1, 1,2 mil posts', null],
      ['uma descrição sem a contagem', null]
    ]
    for (const [descricao, esperado] of casos) {
      const { ler } = montar({ perfis: { [PADARIA]: { usuario: { all_media_count: null }, descricao } } }, { posts: 0 })
      const p = await ler(PADARIA)
      assert.equal(p.posts, esperado, descricao)
    }
  })

  it('o número do bloco do usuário, quando vem, vale sobre a descrição', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: { ...PERFIL, descricao: '1 seguidores, seguindo 1, 78 posts' } } }, { posts: 0 })
    const p = await ler(PADARIA)
    assert.equal(p.posts, 310)
  })
})

describe('o post fixado', () => {
  it('a consulta não traz sinal de fixado (medido em 08/11/2026): todo recente sai não verificado', async () => {
    const { ler } = montar()
    const p = await ler(PADARIA)
    assert.deepEqual(p.recentes.map((r) => r.fixado), ['nao-verificado', 'nao-verificado', 'nao-verificado'])
  })

  it('sem consulta (N zero) é não verificado', async () => {
    const { ler } = montar(undefined, { posts: 0 })
    const p = await ler(PADARIA)
    assert.deepEqual(p.recentes.map((r) => [r.fixado, r.curtidas, r.comentarios]), [])
  })
})

describe('o perfil que não existe', () => {
  it('só se diz depois de o controle positivo responder certo, na mesma leitura', async () => {
    const { falso, ler } = montar({ perfis: { [CONTROLE]: {} } })
    const p = await ler('exemplo_fantasma')
    assert.deepEqual([p.estado, p.motivo, p.recentes], ['nao-existe', null, []])
    assert.deepEqual(falso.urls(), [`GET ${BASE}/exemplo_fantasma/`, `GET ${BASE}/${CONTROLE}/`])
  })

  it('o controle é pedido de novo a cada "não existe": o veredito é do mesmo instante', async () => {
    const { falso, ler } = montar({ perfis: { [CONTROLE]: {} } })
    await ler('exemplo_fantasma')
    await ler('exemplo_sumida')
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/${CONTROLE}/`).length, 2)
  })

  it('com o cache ligado, o controle vai à rede a cada "não existe", e a página dele não fica guardada', async () => {
    const { cache, memoria } = cacheEmMemoria()
    const { falso, ler } = montar({ perfis: { [CONTROLE]: {} } }, { cache })
    await ler('exemplo_fantasma')
    await ler('exemplo_sumida')
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/${CONTROLE}/`).length, 2)
    assert.ok(![...memoria.keys()].some((k) => k.includes(`/${CONTROLE}/`)), 'a página do controle não entra no cache')
  })

  it('o "não existe" de ontem não fica guardado: hoje o mesmo @ volta lido', async () => {
    const { cache } = cacheEmMemoria()
    const ontem = montar({ perfis: { [CONTROLE]: {} } }, { cache })
    assert.equal((await ontem.ler('exemplo_fantasma')).estado, 'nao-existe')
    const hoje = montar({ perfis: { [CONTROLE]: {}, exemplo_fantasma: {} } }, { cache, posts: 0 })
    assert.equal((await hoje.ler('exemplo_fantasma')).estado, 'lido')
  })

  it('se o controle também não responde, o perfil é não verificado com o motivo sem-controle', async () => {
    const { ler } = montar({ perfis: {} })
    const p = await ler('exemplo_fantasma')
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'sem-controle'])
  })

  it('sem controle configurado nunca se afirma que não existe', async () => {
    const { falso, ler } = montar({ perfis: {} }, { controle: null })
    const p = await ler('exemplo_fantasma')
    assert.deepEqual([p.estado, p.motivo, falso.chamadas.length], ['nao-verificado', 'sem-controle', 1])
  })

  it('o controle bloqueado deixa o perfil não verificado, com o motivo bloqueio', async () => {
    const { ler } = montar({ perfis: { [CONTROLE]: { status: 429 } } })
    const p = await ler('exemplo_fantasma')
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'bloqueio'])
  })

  it('o controle que volta como casca não prova nada', async () => {
    const { ler } = montar({ perfis: { [CONTROLE]: { pagina: 'casca' } } })
    const p = await ler('exemplo_fantasma')
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'sem-controle'])
  })

  it('a página de erro de um @ que é o próprio controle não se confirma por ele mesmo', async () => {
    const { ler } = montar({ perfis: {} })
    const p = await ler(CONTROLE)
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'sem-controle'])
  })

  it('o erro 404 da página não é "não existe": é não verificado com o motivo http', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: { status: 404 }, [CONTROLE]: {} } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'http-404'])
  })
})

describe('o bloqueio', () => {
  it('429 e 403 na página: não verificado com o motivo bloqueio', async () => {
    for (const status of [429, 403]) {
      const { ler } = montar({ perfis: { [PADARIA]: { status } } })
      const p = await ler(PADARIA)
      assert.deepEqual([p.estado, p.motivo, p.seguidores], ['nao-verificado', 'bloqueio', null], String(status))
    }
  })

  it('a volta ao login é bloqueio, não "não existe"', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: { pagina: 'login' }, [CONTROLE]: {} } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'bloqueio'])
    assert.equal(falso.urls().includes(`GET ${BASE}/${CONTROLE}/`), false, 'bloqueio não gasta pedido de controle')
  })

  it('depois do bloqueio o host fica em pausa: o perfil seguinte sai bloqueado sem pedido novo', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: { status: 429 }, exemplo_mercado: {} } })
    await ler(PADARIA)
    const antes = falso.chamadas.length
    const p = await ler('exemplo_mercado')
    assert.deepEqual([p.estado, p.motivo, falso.chamadas.length], ['nao-verificado', 'bloqueio', antes])
  })

  it('401 (pede login) é bloqueio, na página e na consulta', async () => {
    const pagina = montar({ perfis: { [PADARIA]: { status: 401 } } })
    assert.equal((await pagina.ler(PADARIA)).motivo, 'bloqueio')
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { status: 401 } } })
    assert.equal((await ler(PADARIA)).motivo, 'bloqueio')
  })

  it('429 na consulta de um post: o perfil já lido fica, a consulta para, e o motivo diz bloqueio', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[1]]: { status: 429 } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo, p.nome], ['lido', 'bloqueio', 'Padaria Exemplo 1'])
    assert.deepEqual(p.recentes.map((r) => [r.curtidas, r.comentarios, r.fixado]), [
      [10, 2, 'nao-verificado'], [null, null, 'nao-verificado'], [null, null, 'nao-verificado']
    ])
    assert.equal(falso.consultasDe(CODIGOS[2]), 0, 'o post seguinte nem é consultado')
  })
})

describe('o perfil restrito a quem não está logado', () => {
  const RESTRITOS = ['exemplo_mercado', 'exemplo_salao', 'exemplo_oficina', 'exemplo_clinica', 'exemplo_academia']

  it('a página com a consulta e o usuário nulo, sem a página de erro, é restrito: só aquele perfil, sem pedir o controle', async () => {
    const { falso, ler, fonte } = montar({ perfis: { exemplo_mercado: { pagina: 'restrita' }, [PADARIA]: PERFIL, [CONTROLE]: {} } })
    const r = await ler('exemplo_mercado')
    assert.deepEqual([r.estado, r.motivo, r.nome, r.seguidores], ['nao-verificado', 'restrito', null, null])
    assert.equal(falso.urls().includes(`GET ${BASE}/${CONTROLE}/`), false)
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', null], 'o perfil seguinte se lê normal')
    assert.equal(fonte.consultaParou(), null)
  })

  it('cinco restritos seguidos são bloqueio disfarçado: o quinto sai bloqueio', async () => {
    const perfis = Object.fromEntries(RESTRITOS.map((a) => [a, { pagina: 'restrita' }]))
    const { ler } = montar({ perfis: { ...perfis, [CONTROLE]: {} } })
    const motivos = []
    for (const a of RESTRITOS) motivos.push((await ler(a)).motivo)
    assert.deepEqual(motivos, ['restrito', 'restrito', 'restrito', 'restrito', 'bloqueio'])
  })

  it('a página de erro com o usuário nulo é "não existe" (com o controle), nunca restrito', async () => {
    const { ler } = montar({ perfis: { exemplo_mercado: { pagina: 'inexistente-nula' }, [CONTROLE]: {} } })
    const r = await ler('exemplo_mercado')
    assert.deepEqual([r.estado, r.motivo], ['nao-existe', null])
  })

  it('a página de erro no meio também zera a conta dos restritos seguidos', async () => {
    const perfis = Object.fromEntries(RESTRITOS.map((a) => [a, { pagina: 'restrita' }]))
    const { ler } = montar({ perfis: { ...perfis, exemplo_fantasma: { pagina: 'inexistente' }, [CONTROLE]: {} } })
    const motivos = []
    for (const a of [...RESTRITOS.slice(0, 4), 'exemplo_fantasma', RESTRITOS[4]]) motivos.push((await ler(a)).motivo)
    assert.deepEqual(motivos, ['restrito', 'restrito', 'restrito', 'restrito', null, 'restrito'])
  })

  it('o perfil lido no meio zera a conta dos restritos seguidos', async () => {
    const perfis = Object.fromEntries(RESTRITOS.map((a) => [a, { pagina: 'restrita' }]))
    const { ler } = montar({ perfis: { ...perfis, [PADARIA]: PERFIL, [CONTROLE]: {} } })
    const motivos = []
    for (const a of [...RESTRITOS.slice(0, 4), PADARIA, ...RESTRITOS]) motivos.push((await ler(a)).motivo)
    assert.deepEqual(motivos, ['restrito', 'restrito', 'restrito', 'restrito', null, 'restrito', 'restrito', 'restrito', 'restrito', 'bloqueio'])
  })
})

describe('o formato que mudou', () => {

  it('a página casca (200 sem os dados nem a página de erro) é formato mudou, nunca "não existe"', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: { pagina: 'casca' }, [CONTROLE]: {} } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'formato-mudou'])
    assert.equal(falso.urls().includes(`GET ${BASE}/${CONTROLE}/`), false)
  })

  it('os dados fora de um bloco de JSON não valem: formato mudou, e o controle nem é pedido', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: { pagina: 'dados-em-texto' }, [CONTROLE]: {} } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'formato-mudou'])
    assert.equal(falso.urls().includes(`GET ${BASE}/${CONTROLE}/`), false)
  })

  it('a consulta que volta como página é formato mudou, nunca "sem curtidas": os números ficam null', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'html' } } }, { posts: 1 })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'formato-mudou'])
    assert.deepEqual([p.recentes[0].curtidas, p.recentes[0].comentarios, p.recentes[0].fixado], [null, null, 'nao-verificado'])
  })

  it('a sessão vencida se renova uma vez e a consulta é repetida com o token novo', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, sessaoValidaAPartirDe: 2 }, { posts: 1 })
    const p = await ler(PADARIA)
    assert.deepEqual([p.motivo, p.recentes[0].curtidas], [null, 10])
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/`).length, 2)
    assert.equal(falso.consultasDe(CODIGOS[0]), 2)
  })

  it('a sessão que não se renova para a consulta de vez: formato mudou, sem laço', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, sessaoValidaAPartirDe: 99 }, { posts: 3 })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'formato-mudou'])
    assert.ok(falso.chamadas.length <= 6, `pedidos: ${falso.chamadas.length}`)
  })

  it('o token vazio na página inicial não é token', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, tokenVazio: true })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'formato-mudou'])
    assert.equal(falso.urls().some((u) => u.startsWith('POST')), false)
  })

  it('a página inicial sem o token ou sem o cookie é formato mudou, e nenhuma consulta sai', async () => {
    for (const falha of [{ semToken: true }, { semCookie: true }]) {
      const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, ...falha })
      const p = await ler(PADARIA)
      assert.deepEqual([p.estado, p.motivo], ['lido', 'formato-mudou'], JSON.stringify(falha))
      assert.equal(falso.urls().some((u) => u.startsWith('POST')), false)
    }
  })
})

describe('a consulta que volta uma lista de erros sem dados', () => {
  it('o limite de pedidos é limite, nunca formato mudou: o perfil fica lido, sem renovar a sessão e sem consultar o resto', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'limite' } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo, p.nome], ['lido', 'limite', 'Padaria Exemplo 1'])
    assert.deepEqual(p.recentes.map((r) => r.curtidas), [null, null, null])
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/`).length, 1, 'a sessão não se renova por um limite')
    assert.deepEqual([falso.consultasDe(CODIGOS[0]), falso.consultasDe(CODIGOS[1])], [1, 0])
  })

  it('consultaParou diz por que a consulta parou na execução, e null enquanto ela anda', async () => {
    const { ler, fonte } = montar({ perfis: { [PADARIA]: PERFIL, exemplo_mercado: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'limite' } } })
    assert.equal(fonte.consultaParou(), null)
    await ler(PADARIA)
    assert.equal(fonte.consultaParou(), 'limite')
    await ler('exemplo_mercado')
    assert.equal(fonte.consultaParou(), 'limite')
  })

  it('a consulta que anda deixa consultaParou em null', async () => {
    const { ler, fonte } = montar()
    await ler(PADARIA)
    assert.equal(fonte.consultaParou(), null)
  })

  it('a consulta que não existe mais é formato mudou: o identificador da consulta precisa de troca, e esperar não resolve', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'documento' } } }, { posts: 1 })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'formato-mudou'])
  })

  it('outra lista de erros sem dados é bloqueio, nunca formato mudou', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'erro' } } }, { posts: 1 })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'bloqueio'])
  })

  it('a consulta que parou não sai de novo na execução: o perfil seguinte é lido pela página, sem consulta, com o mesmo motivo', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL, exemplo_mercado: PERFIL }, posts: { [CODIGOS[0]]: { resposta: 'limite' } } })
    await ler(PADARIA)
    const antes = falso.urls().filter((u) => u.startsWith('POST')).length
    const p = await ler('exemplo_mercado')
    assert.deepEqual([p.estado, p.motivo, p.seguidores], ['lido', 'limite', 1200])
    assert.deepEqual(p.recentes.map((r) => r.curtidas), [null, null, null])
    assert.equal(falso.urls().filter((u) => u.startsWith('POST')).length, antes, 'nenhuma consulta nova')
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/`).length, 1, 'nenhuma sessão nova')
  })

  it('a sessão que não se renova também para a consulta da execução, e o perfil seguinte não abre outra', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL, exemplo_mercado: PERFIL }, sessaoValidaAPartirDe: 99 }, { posts: 1 })
    await ler(PADARIA)
    const antes = falso.chamadas.length
    const p = await ler('exemplo_mercado')
    assert.deepEqual([p.estado, p.motivo], ['lido', 'formato-mudou'])
    assert.equal(falso.chamadas.length, antes + 1, 'só a página do perfil')
  })
})

describe('a consulta que falha no servidor', () => {
  it('erro 5xx num post deixa o post sem número, sem repetir o pedido, e o primeiro motivo é o que fica', async () => {
    const { falso, ler } = montar({ perfis: { [PADARIA]: PERFIL }, posts: { [CODIGOS[0]]: { status: 500 }, [CODIGOS[1]]: { status: 502 } } })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'http-500'])
    assert.deepEqual(p.recentes.map((r) => r.curtidas), [null, null, 10])
    assert.equal(falso.consultasDe(CODIGOS[0]), 1)
  })
})

describe('a rede', () => {
  it('queda de conexão na página: não verificado com o motivo rede', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, queda: [`${BASE}/${PADARIA}/`] })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['nao-verificado', 'rede'])
  })

  it('queda na consulta de um post: o post fica sem número e a leitura dos outros segue', async () => {
    const { ler } = montar({ perfis: { [PADARIA]: PERFIL }, queda: [`${BASE}/api/graphql`] })
    const p = await ler(PADARIA)
    assert.deepEqual([p.estado, p.motivo], ['lido', 'rede'])
    assert.deepEqual(p.recentes.map((r) => r.curtidas), [null, null, null])
  })
})

describe('o cache do Instagram', () => {
  it('a página do perfil lê pelo tipo instagram e a repetição não pede de novo; a consulta de post não entra', async () => {
    const memoria = new Map()
    /** @type {string[]} */
    const tipos = []
    const cache = {
      obter: async (/** @type {string} */ tipo, /** @type {string} */ pedido) => { tipos.push(tipo); return memoria.get(`${tipo}|${pedido}`) ?? null },
      gravar: async (/** @type {string} */ tipo, /** @type {string} */ pedido, /** @type {any} */ r) => { memoria.set(`${tipo}|${pedido}`, r) }
    }
    const { falso, ler } = montar(undefined, { posts: 1, cache })
    const um = await ler(PADARIA)
    const dois = await ler(PADARIA)
    assert.deepEqual(new Set(tipos), new Set(['instagram']))
    assert.equal(falso.urls().filter((u) => u === `GET ${BASE}/${PADARIA}/`).length, 1)
    assert.equal(falso.urls().filter((u) => u.startsWith('POST')).length, 2, 'o número do post é do momento: não vai ao cache')
    assert.equal(dois.nome, um.nome)
  })

  it('só a página que se lê como o perfil pedido fica guardada: a de erro, a casca, a de dados em texto e a de outro perfil vão à rede de novo', async () => {
    const { cache, memoria } = cacheEmMemoria()
    const ruins = ['exemplo_fantasma', 'exemplo_oficina', 'exemplo_mercado', 'exemplo_clinica']
    const { falso, ler } = montar({
      perfis: { [CONTROLE]: {}, exemplo_oficina: { pagina: 'casca' }, exemplo_mercado: { pagina: 'dados-em-texto' }, exemplo_clinica: { usuario: { username: 'exemplo_outra' } } }
    }, { cache, posts: 0 })
    for (const arroba of ruins) await ler(arroba)
    for (const arroba of ruins) await ler(arroba)
    for (const arroba of ruins) {
      assert.ok(![...memoria.keys()].some((k) => k.includes(`/${arroba}/`)), `a página de ${arroba} não entra no cache`)
      assert.ok(falso.urls().filter((u) => u === `GET ${BASE}/${arroba}/`).length >= 2, `${arroba} vai à rede nas duas leituras`)
    }
    const bom = montar(undefined, { cache, posts: 0 })
    await bom.ler(PADARIA)
    assert.ok([...memoria.keys()].some((k) => k.includes(`/${PADARIA}/`)), 'o perfil lido entra no cache')
  })
})

describe('o user-agent', () => {
  it('a página e a consulta de post mandam o user-agent único do pacote', async () => {
    const { falso, ler } = montar(undefined, { posts: 1 })
    await ler(PADARIA)
    const agentes = falso.chamadas.map((c) => c.cabecalhos['user-agent'])
    assert.ok(agentes.length >= 3)
    assert.deepEqual(new Set(agentes), new Set([NAVEGADOR]))
  })

  it('o user-agent único é o de um navegador de mesa: a página pública só vem inteira para navegador', () => {
    assert.match(NAVEGADOR, /^Mozilla\/5\.0 \(Windows NT [\d.]+; Win64; x64\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Chrome\/\d+\.[\d.]+ Safari\/[\d.]+$/)
  })
})
