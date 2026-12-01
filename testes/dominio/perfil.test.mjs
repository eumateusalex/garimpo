// O perfil do Instagram ligado a um negócio: a prova de que o perfil é dele (pelo telefone, pelo
// nome e pelo domínio, ou sem prova) e as médias de curtidas e comentários dos posts lidos, com
// todos, sem o primeiro e sem os fixados. Curtida oculta nunca entra como zero. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { mediaDosPosts, montarPerfil, perfilNaoLido, provarPerfil } from '../../src/dominio/perfil.mjs'
import { normalizarTelefone } from '../../src/compartilhado/telefone.mjs'

/** @param {Partial<import('../../src/compartilhado/tipos.mjs').PerfilLido>} [extra] */
function lido (extra = {}) {
  return /** @type {import('../../src/compartilhado/tipos.mjs').PerfilLido} */ ({
    arroba: 'exemplo_oficina', estado: 'lido', motivo: null, nome: null, seguidores: 1200, seguindo: 80, posts: 310,
    bio: null, linksDaBio: [], privado: false, verificado: false, ultimoPost: '2026-11-06T18:00:00.000Z', recentes: [],
    lidoEm: '2026-11-08T12:00:00.000Z', ...extra
  })
}

/** @param {Partial<{ nome: string, telefone: string | null, site: string | null, siteLido: any }>} [extra] */
function negocio (extra = {}) {
  const { telefone = '(11) 90000-0001', site = 'https://padaria.exemplo.invalid/', ...resto } = extra
  return {
    nome: 'Padaria Exemplo 1',
    telefone: telefone === null ? null : normalizarTelefone(telefone),
    site: site === null ? null : { url: site, tipo: /** @type {const} */ ('proprio') },
    ...resto
  }
}

/** @param {Array<[number | 'oculto' | null, number | null, 'sim' | 'nao' | 'nao-verificado']>} linhas */
const posts = (linhas) => linhas.map(([curtidas, comentarios, fixado], i) => ({ codigo: `c${i}`, data: '2026-11-06T00:00:00.000Z', curtidas, comentarios, fixado }))

describe('a prova de que o perfil é do negócio', () => {
  it('pelo telefone: o número da bio, em qualquer forma de escrever, é o do mapa', () => {
    for (const bio of ['Peça: (11) 90000-0001', 'zap 11 90000-0001!', 'contato +55 11 90000-0001', '11900000001']) {
      assert.deepEqual(provarPerfil(lido({ bio }), negocio()), ['telefone'], bio)
    }
  })

  it('pelo telefone: o link de conversa na bio vale, com o número no endereço', () => {
    const p = lido({ linksDaBio: ['https://wa.me/5511900000001?text=oi'] })
    assert.deepEqual(provarPerfil(p, negocio()), ['telefone'])
    const q = lido({ linksDaBio: ['https://api.whatsapp.com/send?phone=5511900000001'] })
    assert.deepEqual(provarPerfil(q, negocio()), ['telefone'])
  })

  it('pelo telefone: o número que o site do negócio mostra também vale', () => {
    const siteLido = { telefones: ['+5511900000002'], whatsapp: [], urlFinal: null }
    assert.deepEqual(provarPerfil(lido({ bio: 'ligue (11) 90000-0002' }), negocio({ siteLido })), ['telefone'])
  })

  it('o telefone de outro número não prova, nem o que só termina igual', () => {
    assert.equal(provarPerfil(lido({ bio: '(11) 90000-0002' }), negocio()), 'sem-prova')
    assert.equal(provarPerfil(lido({ bio: 'protocolo 90000-0001' }), negocio()), 'sem-prova')
  })

  it('o negócio sem telefone no mapa não prova por telefone', () => {
    assert.equal(provarPerfil(lido({ bio: '(11) 90000-0001' }), negocio({ telefone: null })), 'sem-prova')
  })

  it('pelo nome: o nome do perfil parece o do negócio, com ou sem acento e caixa', () => {
    assert.deepEqual(provarPerfil(lido({ nome: 'PADARIA EXEMPLO 1 - Pães' }), negocio({ telefone: null })), ['nome'])
    assert.deepEqual(provarPerfil(lido({ nome: 'Padaria Exemplo' }), negocio({ telefone: null })), ['nome'])
  })

  it('pelo nome: o @ também conta quando o nome do perfil não diz nada', () => {
    assert.deepEqual(provarPerfil(lido({ arroba: 'padaria.exemplo1', nome: null }), negocio({ telefone: null })), ['nome'])
  })

  it('um nome que não se parece não prova', () => {
    assert.equal(provarPerfil(lido({ nome: 'Oficina Mecânica Exemplo 9' }), negocio({ telefone: null })), 'sem-prova')
  })

  it('pelo domínio: o link da bio é do site do negócio, com ou sem www e caminho', () => {
    const p = lido({ linksDaBio: ['https://www.padaria.exemplo.invalid/cardapio?x=1'] })
    assert.deepEqual(provarPerfil(p, negocio({ telefone: null })), ['dominio'])
  })

  it('pelo domínio: o site depois do redirecionamento vale, e o domínio de outro não', () => {
    const siteLido = { telefones: [], whatsapp: [], urlFinal: 'https://novo.exemplo-1.invalid/inicio' }
    assert.deepEqual(provarPerfil(lido({ linksDaBio: ['https://exemplo-1.invalid/x'] }), negocio({ telefone: null, siteLido })), ['dominio'])
    assert.equal(provarPerfil(lido({ linksDaBio: ['https://exemplo-2.invalid/x'] }), negocio({ telefone: null })), 'sem-prova')
  })

  it('pelo domínio: o negócio sem site próprio não prova, e um link de rede nunca é o domínio dele', () => {
    const p = lido({ linksDaBio: ['https://linktr.ee/exemplo_padaria'] })
    assert.equal(provarPerfil(p, negocio({ telefone: null, site: 'https://linktr.ee/exemplo_padaria' })), 'sem-prova')
    assert.equal(provarPerfil(lido({ linksDaBio: ['https://padaria.exemplo.invalid/'] }), negocio({ telefone: null, site: null })), 'sem-prova')
  })

  it('as provas se somam, na ordem telefone, nome, domínio', () => {
    const p = lido({ nome: 'Padaria Exemplo 1', bio: '(11) 90000-0001', linksDaBio: ['https://padaria.exemplo.invalid/'] })
    assert.deepEqual(provarPerfil(p, negocio()), ['telefone', 'nome', 'dominio'])
  })

  it('o perfil que não foi lido não tem o que provar', () => {
    for (const estado of /** @type {const} */ (['nao-existe', 'nao-verificado'])) {
      assert.equal(provarPerfil(lido({ estado, nome: 'Padaria Exemplo 1' }), negocio()), 'nao-lido', estado)
    }
  })
})

describe('as médias dos posts', () => {
  it('sem nenhum post lido não há média', () => {
    assert.equal(mediaDosPosts([]), null)
  })

  it('com todos, sem o primeiro e sem os fixados, de curtidas e de comentários', () => {
    const m = mediaDosPosts(posts([[100, 10, 'sim'], [20, 2, 'nao'], [40, 6, 'nao']]))
    assert.deepEqual(m?.comTodos, { curtidas: 53.3, comentarios: 6 })
    assert.deepEqual(m?.semPrimeiro, { curtidas: 30, comentarios: 4 })
    assert.deepEqual(m?.semFixado, { curtidas: 30, comentarios: 4 })
    assert.equal(m?.fixadoVerificado, true)
  })

  it('o primeiro não sai da média sem fixado quando ele não é o fixado', () => {
    const m = mediaDosPosts(posts([[100, 10, 'nao'], [20, 2, 'sim'], [40, 6, 'nao']]))
    assert.deepEqual(m?.semPrimeiro, { curtidas: 30, comentarios: 4 })
    assert.deepEqual(m?.semFixado, { curtidas: 70, comentarios: 8 })
  })

  it('curtida oculta não entra na média de curtidas, nem como zero, mas o comentário do post entra', () => {
    const m = mediaDosPosts(posts([[30, 3, 'nao'], ['oculto', 9, 'nao'], [10, 0, 'nao']]))
    assert.deepEqual(m?.comTodos, { curtidas: 20, comentarios: 4 })
    assert.equal(m?.curtidasOcultas, 1)
  })

  it('o post não lido (null) não entra na média de nada, nem como zero', () => {
    const m = mediaDosPosts(posts([[30, 3, 'nao'], [null, null, 'nao-verificado'], [10, 1, 'nao']]))
    assert.deepEqual(m?.comTodos, { curtidas: 20, comentarios: 2 })
    assert.equal(m?.curtidasOcultas, 0)
  })

  it('a média que não tem nenhum número é null, nunca zero', () => {
    const m = mediaDosPosts(posts([['oculto', null, 'nao'], ['oculto', null, 'nao']]))
    assert.deepEqual(m?.comTodos, { curtidas: null, comentarios: null })
    assert.equal(m?.curtidasOcultas, 2)
    const um = mediaDosPosts(posts([[10, 1, 'nao']]))
    assert.deepEqual(um?.semPrimeiro, { curtidas: null, comentarios: null })
  })

  it('o fixado só está verificado quando todo post lido diz sim ou não', () => {
    assert.equal(mediaDosPosts(posts([[1, 1, 'nao'], [1, 1, 'nao-verificado']]))?.fixadoVerificado, false)
    assert.equal(mediaDosPosts(posts([[1, 1, 'nao'], [1, 1, 'sim']]))?.fixadoVerificado, true)
  })

  it('sem verificação do fixado, "sem fixado" não finge: fica igual a todos', () => {
    const m = mediaDosPosts(posts([[100, 10, 'nao-verificado'], [20, 2, 'nao-verificado']]))
    assert.deepEqual(m?.semFixado, m?.comTodos)
    assert.equal(m?.fixadoVerificado, false)
  })

  it('arredonda a uma casa', () => {
    const m = mediaDosPosts(posts([[1, 1, 'nao'], [1, 1, 'nao'], [2, 2, 'nao']]))
    assert.deepEqual(m?.comTodos, { curtidas: 1.3, comentarios: 1.3 })
  })
})

describe('o perfil montado', () => {
  it('um perfil lido leva a origem, os números, as médias e a prova', () => {
    const l = lido({ nome: 'Padaria Exemplo 1', recentes: posts([[10, 1, 'nao'], [30, 3, 'nao']]), bio: 'x', linksDaBio: ['https://exemplo-1.invalid/a'] })
    const p = montarPerfil({ lido: l, origem: 'site', negocio: negocio() })
    assert.deepEqual([p.arroba, p.origem, p.estado, p.motivo, p.seguidores, p.nome, p.prova], ['exemplo_oficina', 'site', 'lido', null, 1200, 'Padaria Exemplo 1', ['nome']])
    assert.deepEqual(p.media?.comTodos, { curtidas: 20, comentarios: 2 })
    assert.deepEqual(p.linksDaBio, ['https://exemplo-1.invalid/a'])
  })

  it('o que não se leu vira estado de bloqueio ou de formato, e o resto fica não verificado', () => {
    const casos = /** @type {const} */ ([['bloqueio', 'bloqueio'], ['formato-mudou', 'formato-mudou'], ['rede', 'nao-verificado'], ['sem-controle', 'nao-verificado']])
    for (const [motivo, estado] of casos) {
      const p = montarPerfil({ lido: lido({ estado: 'nao-verificado', motivo }), origem: 'mapa', negocio: negocio() })
      assert.deepEqual([p.estado, p.motivo, p.prova, p.media, p.seguidores, p.recentes], [estado, motivo, 'nao-lido', null, null, []], motivo)
    }
  })

  it('o perfil lido pela metade (consulta parou) fica lido, com o motivo e as médias do que veio', () => {
    const l = lido({ motivo: 'bloqueio', recentes: posts([[10, 1, 'nao'], [null, null, 'nao-verificado']]) })
    const p = montarPerfil({ lido: l, origem: 'mapa', negocio: negocio() })
    assert.deepEqual([p.estado, p.motivo, p.media?.comTodos], ['lido', 'bloqueio', { curtidas: 10, comentarios: 1 }])
  })

  it('não existe se diz como é, sem números nem prova', () => {
    const p = montarPerfil({ lido: lido({ estado: 'nao-existe' }), origem: 'quem-chama', negocio: negocio() })
    assert.deepEqual([p.estado, p.motivo, p.origem, p.prova, p.seguidores, p.media], ['nao-existe', null, 'quem-chama', 'nao-lido', null, null])
  })

  it('o perfil que a etapa não chegou a pedir sai não lido, com o motivo', () => {
    const p = perfilNaoLido('exemplo_padaria', 'mapa', 'bloqueio')
    assert.deepEqual([p.arroba, p.origem, p.estado, p.motivo, p.prova, p.media, p.recentes, p.privado], ['exemplo_padaria', 'mapa', 'bloqueio', 'bloqueio', 'nao-lido', null, [], false])
    assert.equal(perfilNaoLido('exemplo_padaria', 'mapa', 'formato-mudou').estado, 'formato-mudou')
    assert.equal(perfilNaoLido('exemplo_padaria', 'mapa', 'cancelado').estado, 'nao-verificado')
  })
})
