// A fronteira da tela: o Host e o Origin só da própria tela (a defesa contra DNS rebinding),
// o token de sessão do endereço trocado por um cookie que outra página não manda, e a
// comparação do token que não vaza pelo tempo.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { aceitarHost, aceitarOrigem, criarSessao, nomeDoCookie, tokenDoCookie } from '../../src/app/tela/sessao.mjs'

const PORTA = 43210

describe('a sessão da tela', () => {
  it('aceita só o Host da própria tela, no 127.0.0.1 ou no localhost e na porta dela', () => {
    assert.equal(aceitarHost(`127.0.0.1:${PORTA}`, PORTA), true)
    assert.equal(aceitarHost(`localhost:${PORTA}`, PORTA), true)
    assert.equal(aceitarHost(`LOCALHOST:${PORTA}`, PORTA), true)
    for (const host of [undefined, '', '127.0.0.1', `127.0.0.1:${PORTA + 1}`, `ataque.exemplo:${PORTA}`, `127.0.0.1.ataque.exemplo:${PORTA}`, `[::1]:${PORTA}`, `0.0.0.0:${PORTA}`, `127.0.0.2:${PORTA}`]) {
      assert.equal(aceitarHost(host, PORTA), false, String(host))
    }
  })

  it('aceita a falta do Origin e o Origin da própria tela, e recusa qualquer outro', () => {
    assert.equal(aceitarOrigem(undefined, PORTA), true)
    assert.equal(aceitarOrigem(`http://127.0.0.1:${PORTA}`, PORTA), true)
    assert.equal(aceitarOrigem(`http://localhost:${PORTA}`, PORTA), true)
    for (const origem of ['null', '', `https://127.0.0.1:${PORTA}`, `http://127.0.0.1:${PORTA + 1}`, `http://ataque.exemplo:${PORTA}`, 'http://127.0.0.1', `http://127.0.0.1:${PORTA}/caminho`]) {
      assert.equal(aceitarOrigem(origem, PORTA), false, origem)
    }
  })

  it('lê o token do cookie da sessão e ignora os outros cookies', () => {
    const nome = nomeDoCookie(PORTA)
    assert.equal(nome, `garimpo_sessao_${PORTA}`)
    assert.equal(tokenDoCookie(`outro=1; ${nome}=abc_-1; mais=2`, nome), 'abc_-1')
    assert.equal(tokenDoCookie(undefined, nome), null)
    assert.equal(tokenDoCookie(`${nome}x=abc`, nome), null)
    assert.equal(tokenDoCookie(`${nome}=`, nome), null)
    // o cookie da tela de outra porta não é desta
    assert.equal(tokenDoCookie(`${nomeDoCookie(PORTA + 1)}=abc`, nome), null)
  })

  it('o token tem 32 bytes sorteados, e duas sessões nunca dividem o token', () => {
    const a = criarSessao(PORTA)
    const b = criarSessao(PORTA)
    assert.match(a.token, /^[A-Za-z0-9_-]{43}$/)
    assert.notEqual(a.token, b.token)
  })

  it('o pedido de fora da tela dá 403, antes de olhar o token', () => {
    const s = criarSessao(PORTA)
    const host = `127.0.0.1:${PORTA}`
    assert.deepEqual(s.conferir({ url: `/?t=${s.token}`, headers: { host: `ataque.exemplo:${PORTA}` } }), { status: 403 })
    assert.deepEqual(s.conferir({ url: '/api/buscas', headers: { host, origin: 'http://ataque.exemplo', cookie: `garimpo_sessao_${PORTA}=${s.token}` } }), { status: 403 })
  })

  it('o token certo no endereço vira um cookie HttpOnly e SameSite=Strict, com 303 para a raiz', () => {
    const s = criarSessao(PORTA)
    const r = s.conferir({ url: `/?t=${s.token}`, headers: { host: `localhost:${PORTA}` } })
    assert.equal(r.status, 303)
    assert.equal(r.local, '/')
    assert.equal(r.cookie, `garimpo_sessao_${PORTA}=${s.token}; HttpOnly; SameSite=Strict; Path=/`)
  })

  it('o token no endereço some mesmo quando o cookie já existe (a tela aberta de novo pelo mesmo link)', () => {
    const s = criarSessao(PORTA)
    const r = s.conferir({ url: `/?t=${s.token}`, headers: { host: `127.0.0.1:${PORTA}`, cookie: `garimpo_sessao_${PORTA}=${s.token}` } })
    assert.equal(r.status, 303)
    assert.equal(r.local, '/')
  })

  it('sem o token, com o token errado ou com o token só no endereço de outra rota, dá 401', () => {
    const s = criarSessao(PORTA)
    const host = `127.0.0.1:${PORTA}`
    assert.deepEqual(s.conferir({ url: '/', headers: { host } }), { status: 401 })
    assert.deepEqual(s.conferir({ url: '/?t=errado', headers: { host } }), { status: 401 })
    assert.deepEqual(s.conferir({ url: `/?t=${s.token}x`, headers: { host } }), { status: 401 })
    assert.deepEqual(s.conferir({ url: `/api/buscas?t=${s.token}`, headers: { host } }), { status: 401 })
    assert.deepEqual(s.conferir({ url: '/api/buscas', headers: { host, cookie: `garimpo_sessao_${PORTA}=${s.token.slice(0, -1)}` } }), { status: 401 })
    assert.deepEqual(s.conferir({ url: '/api/buscas', headers: { host, cookie: `garimpo_sessao_${PORTA}=${criarSessao(PORTA).token}` } }), { status: 401 })
    assert.deepEqual(s.conferir({ url: '/api/buscas', headers: { host, cookie: `garimpo_sessao_${PORTA + 1}=${s.token}` } }), { status: 401 })
  })

  it('com o cookie certo, o pedido passa', () => {
    const s = criarSessao(PORTA)
    const r = s.conferir({ url: '/api/buscas', headers: { host: `127.0.0.1:${PORTA}`, origin: `http://127.0.0.1:${PORTA}`, cookie: `garimpo_sessao_${PORTA}=${s.token}` } })
    assert.deepEqual(r, { status: 200 })
  })

  it('o endereço que o comando abre leva o token', () => {
    const s = criarSessao(PORTA)
    assert.equal(s.endereco, `http://127.0.0.1:${PORTA}/?t=${s.token}`)
  })
})
