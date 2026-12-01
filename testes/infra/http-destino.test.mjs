// O cliente HTTP diante de entrada hostil: o destino que o pedido da fonte do site pode
// alcançar (rede interna, nome que resolve para dentro, redirecionamento para dentro, teto de
// saltos), o teto do corpo lido em pedaços, o domínio de site que não vaza para o relatório nem
// para o log, e o validador que decide o que entra no cache. Fetch, relógio, resolvedor de nomes
// e fluxos falsos: nenhum pedido nem consulta de nome sai de verdade. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ReadableStream } from 'node:stream/web'

import { criarCliente } from '../../src/infra/http/cliente.mjs'
import { criarConferidorDeDestino } from '../../src/infra/http/destino.mjs'
import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { criarLog } from '../../src/compartilhado/privacidade/log.mjs'
import { criarRelogioFalso, sorteioFixo, INICIO } from '../auxiliares/falsos.mjs'

// Um prazo que nenhuma outra espera do teste usa.
const PRAZO = 777777
const SITE = 'https://padaria-inventada.exemplo.invalid/'
const OUTRO_SITE = 'https://oficina-inventada.exemplo.invalid/'
const MAPA = 'https://maps.exemplo.invalid/busca'
const PUBLICO = ['93.184.216.34']

/**
 * @typedef {object} ItemFalso
 * @property {number} [status]
 * @property {string} [texto]
 * @property {Record<string, string>} [cabecalhos]
 * @property {ReadableStream} [fluxo]
 */

/**
 * Um fluxo que só produz o que o leitor pede e conta quanto pediu.
 * @param {{ pedaco?: number, total?: number }} [opcoes] total em bytes; o padrão (20 MiB) é "sem fim" para quem lê até o teto
 */
function fluxo ({ pedaco = 1000, total = 20 * 1024 * 1024 } = {}) {
  const estado = { puxadas: 0, cancelado: false }
  const corpo = new ReadableStream({
    pull (controle) {
      estado.puxadas += 1
      if (estado.puxadas * pedaco > total) controle.close()
      else controle.enqueue(new TextEncoder().encode('a'.repeat(pedaco)))
    },
    cancel () { estado.cancelado = true }
  }, { highWaterMark: 0 })
  return { corpo, estado }
}

/**
 * @param {Record<string, ItemFalso>} tabela o que cada endereço responde (o que falta é 404)
 * @param {object} [extra]
 * @param {(nome: string) => Promise<string[]>} [extra.resolver]
 * @param {boolean} [extra.permitirRedeLocal]
 * @param {any} [extra.cache]
 * @param {any} [extra.log]
 */
function montar (tabela, { resolver, permitirRedeLocal, cache, log } = {}) {
  const relogio = criarRelogioFalso()
  /** @type {Array<{ url: string, redirect: string | undefined, metodo: string | undefined }>} */
  const chamadas = []
  /** @type {typeof fetch} */
  const falso = async (entrada, init = {}) => {
    const url = String(entrada)
    chamadas.push({ url, redirect: init.redirect, metodo: init.method })
    const item = tabela[url] ?? { status: 404, texto: '' }
    const semCorpo = item.status === 204
    return new Response(semCorpo ? null : item.fluxo ?? item.texto ?? '', { status: item.status ?? 200, headers: item.cabecalhos })
  }
  const ritmos = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs: 0 })
  const cliente = criarCliente({ fetch: falso, relogio, sorteio: sorteioFixo(0.5), ritmos, cache, log, resolver, permitirRedeLocal })
  /** @param {string} url @param {object} [opcoes] */
  const pedirSite = (url, opcoes = {}) => relogio.rodar(cliente.pedir(url, { fonte: 'site', prazoMs: PRAZO, ...opcoes }))
  return { relogio, chamadas, cliente, pedirSite }
}

/** @param {string[]} nomes */
function resolvedor (...nomes) {
  /** @type {string[]} */
  const consultados = []
  /** @type {Record<string, string[]>} */
  const tabela = {}
  for (const entrada of nomes) {
    const [nome, ...enderecos] = entrada.split('=')
    tabela[nome] = enderecos
  }
  return {
    consultados,
    /** @param {string} nome */
    async resolver (nome) {
      consultados.push(nome)
      const achado = tabela[nome]
      if (!achado) throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' })
      return achado
    }
  }
}

const paraDentro = (/** @type {any} */ r) => [r.status, r.classe, r.motivo]

describe('o destino do pedido da fonte do site', () => {
  const internos = [
    'http://127.0.0.1:8000/', 'http://169.254.169.254/latest/meta-data/', 'http://192.168.0.1/', 'http://10.0.0.5/',
    'http://0.0.0.0:3000/', 'http://100.64.0.1/', 'http://172.16.0.9/',
    'http://2130706433/', 'http://0x7f.1/', 'http://127.1/', 'http://0177.0.0.1/',
    'http://app.localhost/', 'http://localhost./', 'http://app.localhost./'
  ]
  for (const url of internos) {
    it(`recusa ${url} sem pedir nem consultar nome`, async () => {
      const dns = resolvedor()
      const { chamadas, pedirSite } = montar({ [url]: { texto: '<html></html>' } }, { resolver: dns.resolver })
      const r = await pedirSite(url)
      assert.deepEqual(paraDentro(r), [0, 'retentar', 'destino'])
      assert.equal(r.tentativas, 1, 'destino recusado não se repete')
      assert.equal(chamadas.length, 0)
      assert.deepEqual(dns.consultados, [])
    })
  }

  it('o IPv6 e o nome sem ponto já caem na normalização do endereço, antes de qualquer pedido', async () => {
    for (const url of ['http://[::1]/', 'http://[::ffff:7f00:1]:80/', 'http://localhost:3000/']) {
      const { chamadas, pedirSite } = montar({})
      await assert.rejects(pedirSite(url), (/** @type {any} */ erro) => erro.codigo === 'ENTRADA_INVALIDA', url)
      assert.equal(chamadas.length, 0, url)
    }
  })

  it('o nome que resolve para dentro é recusado se QUALQUER endereço dele for interno', async () => {
    const dns = resolvedor('troca.exemplo.invalid=93.184.216.34=10.0.0.5')
    const { chamadas, pedirSite } = montar({}, { resolver: dns.resolver })
    const r = await pedirSite('https://troca.exemplo.invalid/')
    assert.deepEqual(paraDentro(r), [0, 'retentar', 'destino'])
    assert.deepEqual(dns.consultados, ['troca.exemplo.invalid'])
    assert.equal(chamadas.length, 0)
  })

  it('o nome que resolve para o IPv6 local ou o mapeado também é recusado', async () => {
    for (const interno of ['::1', 'fd00::1', '::ffff:127.0.0.1']) {
      const dns = resolvedor(`v6.exemplo.invalid=${interno}`)
      const { chamadas, pedirSite } = montar({}, { resolver: dns.resolver })
      const r = await pedirSite('https://v6.exemplo.invalid/')
      assert.equal(r.motivo, 'destino', interno)
      assert.equal(chamadas.length, 0, interno)
    }
  })

  it('o nome sem nenhum endereço é falha de rede, não passagem livre', async () => {
    const { chamadas, pedirSite } = montar({ [SITE]: { texto: '<html>ok</html>' } }, { resolver: async () => [] })
    const r = await pedirSite(SITE)
    assert.equal(r.motivo, 'rede')
    assert.equal(chamadas.length, 0)
  })

  it('o conferidor lê o IPv6 entre colchetes sem consultar nome', async () => {
    const dns = resolvedor()
    const conferir = criarConferidorDeDestino({ resolver: dns.resolver })
    assert.equal(await conferir('http://[::1]/'), 'interno')
    assert.equal(await conferir('http://[2606:4700::1111]/'), null)
    assert.deepEqual(dns.consultados, [])
  })

  it('o nome público passa, e o pedido sai com o redirecionamento na mão do cliente', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
    const { chamadas, pedirSite } = montar({ [SITE]: { texto: '<html>ok</html>' } }, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.deepEqual([r.status, r.classe, r.texto], [200, 'ok', '<html>ok</html>'])
    assert.deepEqual(chamadas.map((c) => [c.url, c.redirect]), [[SITE, 'manual']])
  })

  it('o nome que não resolve é falha de rede, e repete como qualquer falha de rede', async () => {
    const dns = resolvedor()
    const { chamadas, pedirSite } = montar({}, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.deepEqual(paraDentro(r), [0, 'retentar', 'rede'])
    assert.equal(r.tentativas, 3)
    assert.equal(chamadas.length, 0)
  })

  it('o nome que nunca resolve não segura o pedido: o prazo vale também para a consulta do nome', async () => {
    const { chamadas, pedirSite } = montar({ [SITE]: { texto: '<html>ok</html>' } }, { resolver: () => new Promise(() => {}) })
    const r = await pedirSite(SITE, { prazoMs: 5000, tentativas: 1 })
    assert.deepEqual(paraDentro(r), [0, 'retentar', 'prazo'])
    assert.equal(chamadas.length, 0)
  })

  it('o site público que redireciona para dentro é recusado no salto, sem pedir o endereço interno', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
    const { chamadas, pedirSite } = montar({
      [SITE]: { status: 302, cabecalhos: { location: 'http://169.254.169.254/latest/meta-data/' } }
    }, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.deepEqual(paraDentro(r), [0, 'retentar', 'destino'])
    assert.deepEqual(chamadas.map((c) => c.url), [SITE])
  })

  it('o redirecionamento para um nome que resolve para dentro também é recusado', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`, 'interno.exemplo.invalid=192.168.1.20')
    const { chamadas, pedirSite } = montar({
      [SITE]: { status: 301, cabecalhos: { location: 'https://interno.exemplo.invalid/admin' } }
    }, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.equal(r.motivo, 'destino')
    assert.deepEqual(chamadas.map((c) => c.url), [SITE])
    assert.deepEqual(dns.consultados, ['padaria-inventada.exemplo.invalid', 'interno.exemplo.invalid'])
  })

  it('o site numa porta que não é a 80 nem a 443 é recusado sem pedir nem consultar nome', async () => {
    for (const url of ['https://padaria-inventada.exemplo.invalid:8443/', 'http://padaria-inventada.exemplo.invalid:22/', 'http://padaria-inventada.exemplo.invalid:6379/']) {
      const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
      const { chamadas, pedirSite } = montar({ [url]: { texto: '<html></html>' } }, { resolver: dns.resolver })
      const r = await pedirSite(url)
      assert.deepEqual(paraDentro(r), [0, 'retentar', 'destino'], url)
      assert.equal(chamadas.length, 0, url)
      assert.deepEqual(dns.consultados, [], url)
    }
  })

  it('a porta 80 e a 443 escritas no endereço passam, em http e em https', async () => {
    for (const url of ['http://padaria-inventada.exemplo.invalid:443/', 'https://padaria-inventada.exemplo.invalid:80/']) {
      const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
      const { chamadas, pedirSite } = montar({ [url]: { texto: '<html>ok</html>' } }, { resolver: dns.resolver })
      const r = await pedirSite(url)
      assert.equal(r.status, 200, url)
      assert.equal(chamadas.length, 1, url)
    }
  })

  it('o redirecionamento para outra porta é recusado no salto, sem pedir o destino', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
    const { chamadas, pedirSite } = montar({
      [SITE]: { status: 302, cabecalhos: { location: 'https://padaria-inventada.exemplo.invalid:2375/containers' } }
    }, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.equal(r.motivo, 'destino')
    assert.deepEqual(chamadas.map((c) => c.url), [SITE])
  })

  it('o redirecionamento legítimo se segue, com o Location relativo resolvido, e a resposta diz o endereço final', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`, `oficina-inventada.exemplo.invalid=${PUBLICO[0]}`)
    const { chamadas, pedirSite } = montar({
      [SITE]: { status: 301, cabecalhos: { location: `${OUTRO_SITE}inicio` } },
      [`${OUTRO_SITE}inicio`]: { status: 307, cabecalhos: { location: '/pagina' } },
      [`${OUTRO_SITE}pagina`]: { texto: '<html>fim</html>' }
    }, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.deepEqual([r.status, r.texto, r.url], [200, '<html>fim</html>', `${OUTRO_SITE}pagina`])
    assert.deepEqual(chamadas.map((c) => c.url), [SITE, `${OUTRO_SITE}inicio`, `${OUTRO_SITE}pagina`])
  })

  it('o redirecionamento sem Location é a resposta como ela veio', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
    const { chamadas, pedirSite } = montar({ [SITE]: { status: 302, texto: 'sem destino' } }, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.equal(r.status, 302)
    assert.equal(chamadas.length, 1)
  })

  it('cinco saltos se seguem e o sexto é recusado: o teto vale para o laço de redirecionamento', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
    const salto = (/** @type {number} */ n) => `https://padaria-inventada.exemplo.invalid/${n}`
    /** @type {Record<string, ItemFalso>} */
    const tabela = {}
    for (let n = 0; n < 12; n += 1) tabela[n === 0 ? SITE : salto(n)] = { status: 302, cabecalhos: { location: salto(n + 1) } }
    const { chamadas, pedirSite } = montar(tabela, { resolver: dns.resolver })
    const r = await pedirSite(SITE)
    assert.deepEqual(paraDentro(r), [0, 'retentar', 'destino'])
    assert.equal(chamadas.length, 6, 'o pedido inicial e cinco saltos')

    const fim = montar({ ...tabela, [salto(5)]: { texto: '<html>chegou</html>' } }, { resolver: dns.resolver })
    const chegou = await fim.pedirSite(SITE)
    assert.deepEqual([chegou.status, chegou.url], [200, salto(5)])
  })

  it('o redirecionamento para esquema que não é http, ou com credencial, é recusado', async () => {
    for (const destino of ['ftp://padaria-inventada.exemplo.invalid/x', 'https://u:s@padaria-inventada.exemplo.invalid/x', 'file:///etc/passwd']) {
      const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
      const { chamadas, pedirSite } = montar({ [SITE]: { status: 302, cabecalhos: { location: destino } } }, { resolver: dns.resolver })
      const r = await pedirSite(SITE)
      assert.equal(r.motivo, 'destino', destino)
      assert.equal(chamadas.length, 1, destino)
    }
  })

  it('303 vira GET e 307 mantém o método', async () => {
    const dns = resolvedor(`padaria-inventada.exemplo.invalid=${PUBLICO[0]}`)
    for (const [status, esperado] of /** @type {const} */ ([[303, 'GET'], [307, 'POST']])) {
      const { chamadas, pedirSite } = montar({
        [SITE]: { status, cabecalhos: { location: `${SITE}b` } }, [`${SITE}b`]: { texto: 'ok' }
      }, { resolver: dns.resolver })
      await pedirSite(SITE, { metodo: 'POST', corpo: 'k=v' })
      assert.equal(chamadas[1].metodo, esperado, String(status))
    }
  })

  it('com a permissão de rede local, o endereço interno passa e o nome nem se consulta', async () => {
    const dns = resolvedor()
    const local = 'http://127.0.0.1:8000/'
    const { chamadas, pedirSite } = montar({ [local]: { texto: '<html>local</html>' } }, { resolver: dns.resolver, permitirRedeLocal: true })
    const r = await pedirSite(local)
    assert.deepEqual([r.status, r.texto], [200, '<html>local</html>'])
    assert.equal(chamadas.length, 1)
    await pedirSite(SITE)
    assert.deepEqual(dns.consultados, [])
  })

  it('a permissão vem desligada: sem ela o mesmo endereço local é recusado', async () => {
    const local = 'http://127.0.0.1:8000/'
    const { chamadas, pedirSite } = montar({ [local]: { texto: '<html>local</html>' } })
    const r = await pedirSite(local)
    assert.equal(r.motivo, 'destino')
    assert.equal(chamadas.length, 0)
  })

  it('só o pedido da fonte do site é conferido: o do mapa e o do Instagram saem sem conferência de destino', async () => {
    const local = 'http://127.0.0.1:9000/busca'
    const { relogio, chamadas, cliente } = montar({ [local]: { texto: 'mapa' } })
    const r = await relogio.rodar(cliente.pedir(local, { prazoMs: PRAZO }))
    assert.deepEqual([r.status, r.texto], [200, 'mapa'])
    assert.equal(chamadas[0].redirect, undefined)
  })

  it('com o fetch injetado e sem resolvedor o nome não se resolve, e o IP literal interno continua recusado', async () => {
    const { chamadas, pedirSite } = montar({ [SITE]: { texto: '<html>ok</html>' }, 'http://10.1.2.3/': { texto: 'x' } })
    assert.equal((await pedirSite(SITE)).status, 200)
    assert.equal((await pedirSite('http://10.1.2.3/')).motivo, 'destino')
    assert.deepEqual(chamadas.map((c) => c.url), [SITE])
  })
})

describe('o teto do corpo da resposta', () => {
  const TETO = 5000

  it('recusa cedo pelo content-length, sem ler um byte do corpo', async () => {
    const { corpo, estado } = fluxo({ total: 100 })
    const { chamadas, pedirSite } = montar({ [SITE]: { fluxo: corpo, cabecalhos: { 'content-length': '999999' } } }, { permitirRedeLocal: true })
    const r = await pedirSite(SITE, { tetoDeBytes: TETO })
    assert.deepEqual(paraDentro(r), [0, 'retentar', 'tamanho'])
    assert.equal(estado.puxadas, 0)
    assert.equal(estado.cancelado, true)
    assert.equal(chamadas.length, 1, 'corpo grande demais não se pede de novo')
  })

  it('sem content-length, para de ler no teto e cancela o fluxo em vez de ler tudo', async () => {
    const { corpo, estado } = fluxo({ pedaco: 1000 })
    const { pedirSite } = montar({ [SITE]: { fluxo: corpo } }, { permitirRedeLocal: true })
    const r = await pedirSite(SITE, { tetoDeBytes: TETO })
    assert.equal(r.motivo, 'tamanho')
    assert.ok(estado.puxadas <= 7, `leu ${estado.puxadas} pedaços de um fluxo sem fim`)
    assert.equal(estado.cancelado, true)
  })

  it('o teto conta bytes, não letras: dez letras de dois bytes passam do teto de dez', async () => {
    const { pedirSite } = montar({ [SITE]: { texto: 'é'.repeat(6) } }, { permitirRedeLocal: true })
    assert.equal((await pedirSite(SITE, { tetoDeBytes: 10 })).motivo, 'tamanho')
  })

  it('o corpo do tamanho exato do teto passa, e um byte a mais não', async () => {
    const { pedirSite } = montar({ [SITE]: { texto: 'a'.repeat(TETO) }, [OUTRO_SITE]: { texto: 'a'.repeat(TETO + 1) } }, { permitirRedeLocal: true })
    const cabe = await pedirSite(SITE, { tetoDeBytes: TETO })
    assert.deepEqual([cabe.status, cabe.texto.length, cabe.classe], [200, TETO, 'ok'])
    assert.equal((await pedirSite(OUTRO_SITE, { tetoDeBytes: TETO })).motivo, 'tamanho')
  })

  it('o teto padrão é de 8 MiB para qualquer fonte, com o texto inteiro abaixo dele', async () => {
    const MIB = 1024 * 1024
    const { pedirSite } = montar({ [SITE]: { texto: 'a'.repeat(MIB) }, [OUTRO_SITE]: { texto: 'a'.repeat(9 * MIB) } }, { permitirRedeLocal: true })
    assert.equal((await pedirSite(SITE)).texto.length, MIB)
    assert.equal((await pedirSite(OUTRO_SITE)).motivo, 'tamanho')
  })

  it('a resposta que passou do teto não vai para o cache', async () => {
    /** @type {string[]} */
    const gravadas = []
    const cache = { obter: async () => null, gravar: async (/** @type {string} */ _t, /** @type {string} */ p) => { gravadas.push(p) } }
    const { pedirSite } = montar({ [SITE]: { texto: 'a'.repeat(TETO + 1) } }, { cache, permitirRedeLocal: true })
    await pedirSite(SITE, { tetoDeBytes: TETO, tipoDeCache: 'site' })
    assert.deepEqual(gravadas, [])
  })

  it('resposta sem corpo vira texto vazio', async () => {
    const { pedirSite } = montar({ [SITE]: { status: 204 } }, { permitirRedeLocal: true })
    const r = await pedirSite(SITE)
    assert.deepEqual([r.status, r.texto], [204, ''])
  })
})

describe('o domínio de site não vaza', () => {
  it('o relatório soma os sites num balde só, e o domínio não aparece em chave nenhuma', async () => {
    const { relogio, cliente, pedirSite } = montar({
      [SITE]: { texto: 'a' }, [OUTRO_SITE]: { status: 500, texto: 'erro' }, [MAPA]: { texto: 'mapa' }
    }, { permitirRedeLocal: true })
    await pedirSite(SITE)
    await pedirSite(OUTRO_SITE, { tentativas: 1 })
    await relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO }))
    const metricas = cliente.metricas()
    assert.deepEqual(Object.keys(metricas).sort(), ['maps.exemplo.invalid', 'sites'])
    assert.equal(metricas.sites.pedidos, 2)
    assert.deepEqual(metricas.sites.porStatus, { 200: 1, 500: 1 })
    assert.equal(metricas['maps.exemplo.invalid'].pedidos, 1)
    assert.ok(!JSON.stringify(metricas).includes('inventada'))
  })

  it('o balde soma bloqueios, pausas e novas tentativas dos sites e junta as latências', async () => {
    const { cliente, pedirSite } = montar({ [SITE]: { status: 429, texto: 'x' }, [OUTRO_SITE]: { status: 503, texto: 'x' } }, { permitirRedeLocal: true })
    await assert.rejects(pedirSite(SITE))
    await pedirSite(OUTRO_SITE, { tentativas: 3 })
    const { sites } = cliente.metricas()
    assert.equal(sites.bloqueios, 1)
    assert.equal(sites.pausas, 1)
    assert.equal(sites.novasTentativas, 2)
    assert.equal(sites.pedidos, 2)
    assert.deepEqual(sites.porStatus, { 429: 1, 503: 3 })
    assert.equal(typeof sites.latenciaP50, 'number')
  })

  it('o log não leva o domínio do site no pedido nem no bloqueio, e o do mapa segue com o host', async () => {
    const linhas = /** @type {string[]} */ ([])
    const log = criarLog({ escrever: (l) => { linhas.push(l) }, execId: 'exec-1', agora: () => INICIO })
    const { relogio, cliente, pedirSite } = montar({
      [SITE]: { texto: 'a' }, [OUTRO_SITE]: { status: 429, texto: 'x' }, [MAPA]: { texto: 'mapa' }
    }, { log, permitirRedeLocal: true })
    await pedirSite(SITE)
    await assert.rejects(pedirSite(OUTRO_SITE), (/** @type {any} */ erro) => {
      assert.ok(!JSON.stringify(erro.detalhe).includes('inventada'), 'o erro de bloqueio também não leva o domínio')
      return true
    })
    await relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO }))
    const todo = linhas.join('\n')
    assert.ok(!todo.includes('inventada'), 'domínio de site no log')
    const objetos = linhas.map((l) => JSON.parse(l))
    assert.equal(objetos.length, 4)
    assert.ok(objetos.slice(0, 3).every((o) => o.host === undefined && o.etapa === 'site' && !('descartados' in o)))
    assert.equal(objetos[3].host, 'maps.exemplo.invalid')
  })
})

describe('o validador do pedido decide o que entra no cache', () => {
  /** @param {Map<string, any>} memoria */
  const cacheEm = (memoria) => ({
    obter: async (/** @type {string} */ tipo, /** @type {string} */ pedido) => memoria.get(`${tipo}|${pedido}`) ?? null,
    gravar: async (/** @type {string} */ tipo, /** @type {string} */ pedido, /** @type {any} */ r) => { memoria.set(`${tipo}|${pedido}`, r) }
  })

  it('resposta que o validador aprova entra no cache; a que ele reprova volta ao chamador e não entra', async () => {
    const memoria = new Map()
    const { relogio, cliente } = montar({ [MAPA]: { texto: 'boa' }, [`${MAPA}2`]: { texto: 'ruim' } }, { cache: cacheEm(memoria) })
    /** @type {string[]} */
    const vistas = []
    const validar = (/** @type {any} */ r) => { vistas.push(r.texto); return r.texto === 'boa' }
    const boa = await relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO, tipoDeCache: 'mapa', validar }))
    const ruim = await relogio.rodar(cliente.pedir(`${MAPA}2`, { prazoMs: PRAZO, tipoDeCache: 'mapa', validar }))
    assert.deepEqual([boa.classe, boa.texto, ruim.classe, ruim.texto], ['ok', 'boa', 'ok', 'ruim'])
    assert.deepEqual(vistas, ['boa', 'ruim'])
    assert.deepEqual([...memoria.keys()].map((k) => k.split('GET ')[1]), [MAPA])
  })

  it('o validador aceita resposta assíncrona e só roda em resposta ok, nunca na que veio do cache', async () => {
    const memoria = new Map()
    const { relogio, cliente } = montar({ [MAPA]: { texto: 'boa' }, [`${MAPA}x`]: { status: 503, texto: 'x' } }, { cache: cacheEm(memoria) })
    let chamadas = 0
    const validar = async () => { chamadas += 1; return true }
    await relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO, tipoDeCache: 'mapa', validar }))
    const deCache = await relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO, tipoDeCache: 'mapa', validar }))
    await relogio.rodar(cliente.pedir(`${MAPA}x`, { prazoMs: PRAZO, tipoDeCache: 'mapa', validar, tentativas: 1 }))
    assert.equal(deCache.deCache, true)
    assert.equal(chamadas, 1)
  })

  it('o validador que lança derruba o pedido com o erro dele e nada entra no cache', async () => {
    const memoria = new Map()
    const { relogio, cliente } = montar({ [MAPA]: { texto: 'boa' } }, { cache: cacheEm(memoria) })
    const defeito = new Error('validador quebrou')
    await assert.rejects(
      relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO, tipoDeCache: 'mapa', validar: () => { throw defeito } })),
      (/** @type {unknown} */ e) => e === defeito
    )
    assert.equal(memoria.size, 0)
  })

  it('sem validador o comportamento é o de sempre: toda resposta ok entra no cache', async () => {
    const memoria = new Map()
    const { relogio, cliente } = montar({ [MAPA]: { texto: 'boa' } }, { cache: cacheEm(memoria) })
    await relogio.rodar(cliente.pedir(MAPA, { prazoMs: PRAZO, tipoDeCache: 'mapa' }))
    assert.equal(memoria.size, 1)
  })
})
