// O transporte do pedido de site: o endereço se confere na mesma resolução de nome que abre a
// conexão, então a resposta que troca de público para interno entre a conferência e a conexão
// não passa. E ele faz o que o cliente espera de um fetch: cabeçalhos, corpo descompactado,
// redirecionamento sem seguir, o endereço pedido, o corpo do POST e o cancelamento.
// Servidor local em 127.0.0.1 e resolução de nome falsa: nenhum pedido sai da máquina. No teste do
// cliente, o fetch global vira um espião, então nem um defeito que pule o transporte alcança a rede.
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { getDefaultAutoSelectFamily, setDefaultAutoSelectFamily } from 'node:net'
import { gzipSync, brotliCompressSync, deflateSync, createGzip } from 'node:zlib'

import { criarTransporte } from '../../src/infra/http/transporte.mjs'
import { criarCliente } from '../../src/infra/http/cliente.mjs'
import { criarRitmo, relogioReal } from '../../src/infra/http/ritmo.mjs'
import { lerCorpo } from '../../src/infra/http/corpo.mjs'

const NOME = 'troca.exemplo.invalid'
/** @type {import('node:http').Server} */
let servidor
let porta = 0
/** @type {Array<{ metodo: string | undefined, url: string | undefined, cabecalhos: import('node:http').IncomingHttpHeaders, corpo: string }>} */
const recebidos = []
/** @type {import('node:net').Socket[]} as conexões que serviram o corpo compactado sem fim */
const conexoesSemFim = []

/** Um corpo gzip que não acaba: só o fechamento da conexão o encerra. */
function gzipSemFim (/** @type {import('node:http').ServerResponse} */ res, /** @type {number} */ status) {
  res.writeHead(status, { 'content-encoding': 'gzip', ...(status === 302 ? { location: '/' } : {}) })
  if (res.socket) conexoesSemFim.push(res.socket)
  const compactar = createGzip()
  compactar.pipe(res)
  // texto que não se repete, para o compactado crescer junto
  let n = 0
  const bloco = () => Buffer.from(Array.from({ length: 2048 }, () => (n++ * 2654435761 >>> 0).toString(36)).join(''))
  const relogio = setInterval(() => compactar.write(bloco()), 2)
  res.on('close', () => { clearInterval(relogio); compactar.destroy() })
}

/** A conexão fecha em até `prazoMs`, ou o teste falha dizendo que ficou presa. */
function fecha (/** @type {import('node:net').Socket | undefined} */ conexao, prazoMs = 2000) {
  if (!conexao) return Promise.reject(new Error('o servidor não viu a conexão'))
  if (conexao.destroyed) return Promise.resolve()
  return new Promise((pronto, falhou) => {
    const limite = setTimeout(() => falhou(new Error('a conexão ficou presa depois do corpo cancelado')), prazoMs)
    conexao.once('close', () => { clearTimeout(limite); pronto(undefined) })
  })
}

/** @type {Record<string, (res: import('node:http').ServerResponse) => void>} */
const ROTAS = {
  '/': (res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<html>ola</html>') },
  '/gzip': (res) => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync('comprimido em gzip')) },
  '/br': (res) => { res.writeHead(200, { 'content-encoding': 'br' }); res.end(brotliCompressSync('comprimido em br')) },
  '/deflate': (res) => { res.writeHead(200, { 'content-encoding': 'deflate' }); res.end(deflateSync('comprimido em deflate')) },
  '/cookies': (res) => { res.setHeader('set-cookie', ['a=1; Path=/', 'b=2; Path=/']); res.writeHead(200); res.end('') },
  '/vai': (res) => { res.writeHead(302, { location: '/' }); res.end('') },
  '/vazio': (res) => { res.writeHead(204); res.end() },
  '/demora': () => { /* nunca responde: só o cancelamento encerra */ },
  '/gzip-sem-fim': (res) => gzipSemFim(res, 200),
  '/vai-com-gzip': (res) => gzipSemFim(res, 302)
}

/** Uma resolução de nome falsa que devolve sempre o mesmo endereço, no formato do dns.lookup. */
function dnsQueDevolve (/** @type {string} */ endereco) {
  /** @type {string[]} */
  const consultados = []
  /** @type {any} */
  const consultar = (/** @type {string} */ nome, /** @type {any} */ opcoes, /** @type {any} */ retorno) => {
    consultados.push(nome)
    const familia = endereco.includes(':') ? 6 : 4
    if (opcoes?.all) retorno(null, [{ address: endereco, family: familia }])
    else retorno(null, endereco, familia)
  }
  return { consultar, consultados }
}

const urlDe = (/** @type {string} */ caminho) => `http://${NOME}:${porta}${caminho}`

before(async () => {
  servidor = createServer((req, res) => {
    let corpo = ''
    req.on('data', (p) => { corpo += p })
    req.on('end', () => {
      recebidos.push({ metodo: req.method, url: req.url, cabecalhos: req.headers, corpo })
      const rota = ROTAS[req.url ?? '/'] ?? ((/** @type {any} */ r) => { r.writeHead(404); r.end('') })
      rota(res)
    })
  })
  await new Promise((pronto) => servidor.listen(0, '127.0.0.1', () => pronto(undefined)))
  porta = /** @type {import('node:net').AddressInfo} */ (servidor.address()).port
})

after(async () => {
  servidor.closeAllConnections()
  await new Promise((fim) => servidor.close(() => fim(undefined)))
})

describe('o endereço se confere na resolução que conecta', () => {
  it('o nome que resolve para dentro na hora de conectar é recusado, e o servidor não recebe nada', async () => {
    const antes = recebidos.length
    const dns = dnsQueDevolve('127.0.0.1')
    const buscar = criarTransporte({ consultarDns: dns.consultar })
    await assert.rejects(buscar(urlDe('/'), {}), (/** @type {any} */ e) => e.code === 'EDESTINOINTERNO')
    assert.deepEqual(dns.consultados, [NOME])
    assert.equal(recebidos.length, antes)
  })

  it('o metadado da nuvem e o IPv6 interno também se recusam', async () => {
    for (const endereco of ['169.254.169.254', '10.0.0.7', '::1', '::ffff:127.0.0.1']) {
      const buscar = criarTransporte({ consultarDns: dnsQueDevolve(endereco).consultar })
      await assert.rejects(buscar(urlDe('/'), {}), (/** @type {any} */ e) => e.code === 'EDESTINOINTERNO', endereco)
    }
  })

  it('com a rede local permitida (só os testes), o mesmo nome conecta pela resolução dada', async () => {
    const buscar = criarTransporte({ consultarDns: dnsQueDevolve('127.0.0.1').consultar, permitirRedeLocal: true })
    const r = await buscar(urlDe('/'), { headers: { 'user-agent': 'agente-de-teste' } })
    assert.equal(r.status, 200)
    assert.equal(await r.text(), '<html>ola</html>')
    assert.equal(recebidos.at(-1)?.cabecalhos['user-agent'], 'agente-de-teste')
  })
})

describe('o que o cliente espera de um fetch', () => {
  const buscar = criarTransporte({ consultarDns: dnsQueDevolve('127.0.0.1').consultar, permitirRedeLocal: true })

  it('descompacta gzip, br e deflate, e pede as três', async () => {
    assert.equal(await (await buscar(urlDe('/gzip'), {})).text(), 'comprimido em gzip')
    assert.equal(recebidos.at(-1)?.cabecalhos['accept-encoding'], 'gzip, deflate, br')
    assert.equal(await (await buscar(urlDe('/br'), {})).text(), 'comprimido em br')
    assert.equal(await (await buscar(urlDe('/deflate'), {})).text(), 'comprimido em deflate')
  })

  it('o corpo sai na codificação declarada: cabeçalho, meta da página, e UTF-8 sem declaração ou com rótulo desconhecido', async () => {
    const latin1 = Buffer.from('<p>Padaria São João</p>', 'latin1')
    const corpo = (/** @type {Uint8Array} */ bytes, /** @type {Record<string, string>} */ cabecalhos) => lerCorpo(new Response(bytes, { headers: cabecalhos }), 1024)
    assert.equal(await corpo(latin1, { 'content-type': 'text/html; charset=ISO-8859-1' }), '<p>Padaria São João</p>')
    const comMeta = Buffer.concat([Buffer.from('<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1252"></head>', 'latin1'), latin1])
    assert.ok((await corpo(comMeta, { 'content-type': 'text/html' }))?.endsWith('São João</p>'))
    assert.ok((await corpo(Buffer.concat([Buffer.from('<meta charset="latin1">'), latin1]), {}))?.endsWith('São João</p>'))
    assert.equal(await corpo(Buffer.from('<p>São João</p>'), {}), '<p>São João</p>')
    assert.equal(await corpo(Buffer.from('<p>São João</p>'), { 'content-type': 'text/html; charset=nao-existe' }), '<p>São João</p>')
  })

  it('o corpo descompactado passa pelo teto de bytes do cliente', async () => {
    const r = await buscar(urlDe('/gzip'), {})
    assert.equal(await lerCorpo(r, 5), null)
  })

  it('o corpo compactado cortado no teto ou cancelado fecha a conexão: quem serve não a prende', async () => {
    const r = await buscar(urlDe('/gzip-sem-fim'), {})
    assert.equal(await lerCorpo(r, 64 * 1024), null)
    await fecha(conexoesSemFim.at(-1))
    const salto = await buscar(urlDe('/vai-com-gzip'), {})
    assert.equal(salto.status, 302)
    await salto.body?.cancel()
    await fecha(conexoesSemFim.at(-1))
    assert.equal(conexoesSemFim.length, 2)
  })

  it('não segue o redirecionamento: devolve o 302 com o destino, para o cliente conferir', async () => {
    const r = await buscar(urlDe('/vai'), {})
    assert.deepEqual([r.status, r.headers.get('location')], [302, '/'])
  })

  it('a resposta diz o endereço pedido e traz cada cookie separado', async () => {
    const r = await buscar(urlDe('/cookies'), {})
    assert.equal(r.url, urlDe('/cookies'))
    assert.deepEqual(r.headers.getSetCookie(), ['a=1; Path=/', 'b=2; Path=/'])
  })

  it('a resposta sem corpo sai sem corpo', async () => {
    const r = await buscar(urlDe('/vazio'), {})
    assert.deepEqual([r.status, r.body], [204, null])
  })

  it('o POST leva o método e o corpo', async () => {
    await buscar(urlDe('/'), { method: 'POST', body: 'x=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    assert.deepEqual([recebidos.at(-1)?.metodo, recebidos.at(-1)?.corpo], ['POST', 'x=1'])
  })

  it('o cancelamento derruba o pedido pendurado', { timeout: 2000 }, async () => {
    const parar = new AbortController()
    const pedido = buscar(urlDe('/demora'), { signal: parar.signal })
    setTimeout(() => parar.abort(), 50)
    await assert.rejects(pedido, { name: 'AbortError' })
  })
})

describe('sem a escolha automática de família', () => {
  it('a resolução de um endereço só também conecta, e a interna também se recusa', async () => {
    const antes = getDefaultAutoSelectFamily()
    setDefaultAutoSelectFamily(false)
    try {
      const novo = criarTransporte({ consultarDns: dnsQueDevolve('127.0.0.1').consultar, permitirRedeLocal: true })
      assert.equal(await (await novo(urlDe('/'), {})).text(), '<html>ola</html>')
      const fechado = criarTransporte({ consultarDns: dnsQueDevolve('127.0.0.1').consultar })
      await assert.rejects(fechado(urlDe('/'), {}), (/** @type {any} */ e) => e.code === 'EDESTINOINTERNO')
    } finally {
      setDefaultAutoSelectFamily(antes)
    }
  })
})

describe('o cliente usa o transporte no pedido de site', () => {
  it('a conferência vê um endereço público, a conexão vê 127.0.0.1: o pedido sai recusado por destino, sem chegar ao servidor', async () => {
    const antes = recebidos.length
    // o fetch global vira um espião: o cliente segue vendo o fetch de verdade (é o global) e pega
    // o transporte, e o código que pulasse o transporte cairia no espião, nunca no DNS da máquina
    const original = globalThis.fetch
    /** @type {string[]} */
    const peloFetch = []
    globalThis.fetch = /** @type {typeof fetch} */ (async (/** @type {any} */ entrada) => { peloFetch.push(String(entrada)); return new Response('<html>ola</html>') })
    try {
      const relogio = relogioReal()
      const ritmos = criarRitmo({ relogio, sorteio: () => 0.5, intervaloMs: 0 })
      const cliente = criarCliente({
        relogio, sorteio: () => 0.5, ritmos,
        resolver: async () => ['93.184.216.34'],
        consultarDns: dnsQueDevolve('127.0.0.1').consultar
      })
      const r = await cliente.pedir(urlDe('/'), { fonte: 'site', prazoMs: 5000 })
      assert.deepEqual([r.status, r.motivo, r.tentativas], [0, 'destino', 1])
      assert.deepEqual([recebidos.length - antes, peloFetch.length], [0, 0])
    } finally {
      globalThis.fetch = original
    }
  })
})
