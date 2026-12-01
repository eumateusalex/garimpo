// O site como fonte: o que se tira de cada página (os @ de link, de dados estruturados e soltos
// no texto, e-mails, telefones, WhatsApp, redes, páginas de contato) e a leitura do site
// de um negócio (a página inicial e até três de contato, os estados no ar, fora do ar,
// redireciona, lento e certificado, o link de rede social que não se baixa). Fetch, relógio e
// ritmo falsos: nenhum pedido sai de verdade. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

import { lerHtml } from '../../src/infra/fontes/html.mjs'
import { extrairDaPagina } from '../../src/infra/fontes/site-extrair.mjs'
import { criarFonteDoSite } from '../../src/infra/fontes/site.mjs'
import { NAVEGADOR } from '../../src/infra/http/navegador.mjs'
import { criarCliente } from '../../src/infra/http/cliente.mjs'
import { criarRitmo } from '../../src/infra/http/ritmo.mjs'
import { tipoDeSite } from '../../src/compartilhado/url.mjs'
import { criarRelogioFalso, sorteioFixo } from '../auxiliares/falsos.mjs'
import { criarFetchDoSite, paginaDoSite } from '../auxiliares/site-falso.mjs'

const BASE = 'https://x.exemplo.invalid/'
/** @param {string} html @param {string} [pagina] */
const extrair = (html, pagina = BASE) => extrairDaPagina(lerHtml(html), pagina)
const SO_CORPO = (/** @type {string} */ t) => `<html><body>${t}</body></html>`

describe('os @ de uma página', () => {
  it('o link do perfil vira o @ normalizado: minúsculo, sem barra, sem parâmetro', () => {
    const r = extrair('<a href="https://www.instagram.com/Exemplo_Padaria/?hl=pt-br">i</a><a href="https://m.instagram.com/exemplo_mercado">m</a>')
    assert.deepEqual(r.arrobas, [{ arroba: 'exemplo_padaria', origem: 'link' }, { arroba: 'exemplo_mercado', origem: 'link' }])
  })

  it('post, reel, explorar e a raiz da rede não são @', () => {
    const r = extrair('<a href="https://www.instagram.com/p/AbC123/">p</a><a href="https://www.instagram.com/reel/Zz9/">r</a><a href="https://www.instagram.com/explore/">e</a><a href="https://www.instagram.com/">i</a><a href="https://www.instagram.com/stories/x/1">s</a>')
    assert.deepEqual(r.arrobas, [])
  })

  it('o @ do sameAs dos dados estruturados é de origem sameAs, em texto ou lista, em qualquer fundo do JSON', () => {
    const json = '{"@graph":[{"@type":"Org","sameAs":"https://www.instagram.com/exemplo_oficina/"},{"nested":{"sameAs":["https://instagram.com/exemplo_salao","https://www.facebook.com/exemplo_salao",7]}}]}'
    const r = extrair(`<script type="application/ld+json">${json}</script>`)
    assert.deepEqual(r.arrobas, [{ arroba: 'exemplo_oficina', origem: 'sameAs' }, { arroba: 'exemplo_salao', origem: 'sameAs' }])
    assert.deepEqual(r.redes, ['https://www.facebook.com/exemplo_salao'])
  })

  it('o @ solto no texto entra só com a marca texto, sem pegar o fim de frase nem o e-mail', () => {
    const r = extrair(SO_CORPO('<p>Siga @exemplo_marcenaria. Fale: vendas@exemplo_costura.exemplo.invalid ou foo@exemplo_livraria</p>'))
    assert.deepEqual(r.arrobas, [{ arroba: 'exemplo_marcenaria', origem: 'texto' }])
  })

  it('o mesmo @ por link e por texto fica uma vez, com a origem mais forte', () => {
    const r = extrair('<p>@exemplo_salao</p><a href="https://instagram.com/exemplo_salao">i</a><p>@exemplo_salao</p>')
    assert.deepEqual(r.arrobas, [{ arroba: 'exemplo_salao', origem: 'link' }])
  })

  it('o @ torto do texto não passa: comprido, com ponto no fim ou só um caractere', () => {
    const r = extrair(SO_CORPO(`<p>@${'a'.repeat(31)} @x @.. @a.</p>`))
    assert.deepEqual(r.arrobas, [])
  })
})

describe('e-mail, telefone e WhatsApp de uma página', () => {
  it('o e-mail sai do mailto e do texto, minúsculo e sem repetir, sem confundir nome de arquivo', () => {
    const r = extrair('<a href="mailto:Suporte@Padaria.Exemplo.Invalid?subject=oi">e</a><p>contato@padaria.exemplo.invalid, vendas@padaria.exemplo.invalid. foto@2x.png a@b</p>')
    assert.deepEqual(r.emails, ['suporte@padaria.exemplo.invalid', 'contato@padaria.exemplo.invalid', 'vendas@padaria.exemplo.invalid'])
  })

  it('o telefone sai do tel:, do texto, da meta e dos dados estruturados, em E.164, sem repetir', () => {
    const html = '<meta name="description" content="Ligue (11) 90000-0030"><script type="application/ld+json">{"telephone":"(11) 3000-0031"}</script><a href="tel:+5511900000032">t</a><p>(11) 90000-0030 e 11 90000-0033</p>'
    assert.deepEqual(extrair(html).telefones.sort(), ['+551130000031', '+5511900000030', '+5511900000032', '+5511900000033'])
  })

  it('o que não se prova telefone brasileiro fica de fora', () => {
    const r = extrair(SO_CORPO('<p>0800 123 4567, 12345678, 1234-5678, CNPJ 12.345.678/0001-95, (00) 90000-0034</p>'))
    assert.deepEqual(r.telefones, [])
  })

  it('o link de conversa vira o número, em wa.me e em api.whatsapp.com, e sem número não vira nada', () => {
    const r = extrair('<a href="https://wa.me/5511900000020?text=oi">a</a><a href="https://api.whatsapp.com/send?phone=5511900000021&amp;text=oi">b</a><a href="https://wa.me/message/ABCDEF">c</a><a href="https://wa.me/123">d</a>')
    assert.deepEqual(r.whatsapp, ['+5511900000020', '+5511900000021'])
    assert.deepEqual(r.redes, [])
  })
})

describe('as outras redes de uma página', () => {
  it('guarda o endereço da rede sem parâmetro, sem o Instagram nem o WhatsApp, e sem link de compartilhar', () => {
    const r = extrair([
      '<a href="https://www.facebook.com/exemplo_padaria?ref=rodape">f</a>',
      '<a href="https://www.facebook.com/sharer/sharer.php?u=x">compartilhar</a>',
      '<a href="https://twitter.com/intent/tweet?text=x">tuitar</a>',
      '<a href="https://www.youtube.com/@exemplo_padaria/">y</a>',
      '<a href="https://linktr.ee/exemplo_padaria">l</a>',
      '<a href="https://www.facebook.com/exemplo_padaria/">f de novo</a>',
      '<a href="https://www.instagram.com/exemplo_padaria/">i</a>',
      '<a href="https://wa.me/5511900000020">w</a>',
      '<a href="https://www.facebook.com/">raiz da rede</a>'
    ].join(''))
    assert.deepEqual(r.redes, ['https://www.facebook.com/exemplo_padaria', 'https://www.youtube.com/@exemplo_padaria', 'https://linktr.ee/exemplo_padaria'])
  })
})

describe('as páginas de contato de uma página', () => {
  it('escolhe os links do mesmo host pelo texto ou pelo caminho, na ordem da página, sem repetir', () => {
    const r = extrairDaPagina(lerHtml(paginaDoSite('inicial-contato.html')), 'https://salao.exemplo.invalid/')
    assert.deepEqual(r.contatos, [
      'https://salao.exemplo.invalid/contato',
      'https://salao.exemplo.invalid/sobre-nos',
      'https://salao.exemplo.invalid/loja/atendimento.html',
      'https://salao.exemplo.invalid/localizacao'
    ])
  })

  it('o www, o http e o caminho relativo contam como o mesmo host', () => {
    const r = extrairDaPagina(lerHtml('<a href="http://www.salao.exemplo.invalid/contato">c</a><a href="fale-conosco">f</a><a href="//salao.exemplo.invalid/sobre">s</a>'), 'https://salao.exemplo.invalid/a/')
    assert.deepEqual(r.contatos, ['http://www.salao.exemplo.invalid/contato', 'https://salao.exemplo.invalid/a/fale-conosco', 'https://salao.exemplo.invalid/sobre'])
  })

  it('palavra que só contém a palavra de contato não é contato, e arquivo que não é página também não', () => {
    const r = extrair('<a href="/sobremesas">Sobremesas</a><a href="/falecimento">x</a><a href="/contato.pdf">Contato</a><a href="/img/contato.png">c</a><a href="mailto:a@b.exemplo.invalid">contato</a><a href="#contato">contato</a><a href="/frase">Tudo sobre a nossa padaria que faz pão fresco todo dia</a>')
    assert.deepEqual(r.contatos, [])
  })

  it('quem somos, localização e atendimento valem, com ou sem acento e hífen', () => {
    const r = extrair('<a href="/quem-somos">x</a><a href="/y">Quem Somos</a><a href="/quemsomos">x</a><a href="/z">Localização</a><a href="/atendimento">a</a>')
    assert.equal(r.contatos.length, 5)
  })

  it('não leva a própria página', () => {
    const r = extrair('<a href="/contato">Contato</a>', 'https://x.exemplo.invalid/contato')
    assert.deepEqual(r.contatos, [])
  })
})

/**
 * @param {Parameters<typeof criarFetchDoSite>[0]} paginas
 * @param {{ intervaloMs?: number, cache?: any, aoPedir?: (url: string, sinal?: AbortSignal) => Promise<void> }} [extra]
 */
function montar (paginas, { intervaloMs = 0, cache, aoPedir } = {}) {
  const relogio = criarRelogioFalso()
  const falso = criarFetchDoSite(paginas, { aoPedir })
  const ritmos = criarRitmo({ relogio, sorteio: sorteioFixo(0.5), intervaloMs })
  const cliente = criarCliente({ fetch: falso.fetch, relogio, sorteio: sorteioFixo(0.5), ritmos, cache })
  const fonte = criarFonteDoSite({ cliente })
  /** @param {string | null} url @param {string} [nome] */
  const ler = (url, nome = 'Texto inventado 1') => relogio.rodar(fonte.lerSite({
    id: 'lugar-1', nome, site: url === null ? null : { url, tipo: /** @type {any} */ (tipoDeSite(url)) }
  }))
  return { relogio, falso, ler }
}

const HOME = 'https://padaria.exemplo.invalid/'

describe('a página inicial', () => {
  it('lê o rodapé: o @ do link com a página onde achou e a semelhança, e o resto do contato', async () => {
    const { falso, ler } = montar({ [HOME]: { arquivo: 'inicial-rodape.html' } })
    const site = await ler(HOME, 'Padaria Exemplo 1')
    assert.ok(site)
    assert.equal(site.estado, 'no-ar')
    assert.equal(site.motivo, null)
    assert.equal(site.urlFinal, HOME)
    assert.deepEqual(site.paginas, [HOME])
    assert.equal(site.arrobas.length, 1)
    assert.deepEqual({ ...site.arrobas[0], semelhanca: undefined }, { arroba: 'exemplo_padaria', pagina: HOME, origem: 'link', semelhanca: undefined })
    assert.ok(site.arrobas[0].semelhanca > 0.8)
    assert.deepEqual(site.emails, ['contato@padaria.exemplo.invalid'])
    assert.deepEqual(site.telefones.sort(), ['+5511900000010', '+5511900000012'])
    assert.deepEqual(site.whatsapp, ['+5511900000011'])
    assert.deepEqual(site.redes, ['https://www.facebook.com/exemplo_padaria'])
    assert.equal(falso.chamadas.length, 1, 'com o @ achado na inicial, não segue para as de contato')
  })

  it('lê o sameAs dos dados estruturados e pula o script com link dentro e o JSON quebrado', async () => {
    const url = 'https://oficina.exemplo.invalid/'
    const { ler } = montar({ [url]: { arquivo: 'inicial-sameas.html' } })
    const site = await ler(url, 'Oficina Exemplo 3')
    assert.ok(site)
    assert.deepEqual(site.arrobas.map((a) => [a.arroba, a.origem]), [['exemplo_oficina', 'sameAs']])
    assert.deepEqual(site.emails, ['oficina@oficina.exemplo.invalid'])
    assert.deepEqual(site.telefones, ['+551130000013'])
    assert.deepEqual(site.redes, ['https://www.facebook.com/exemplo_oficina', 'https://www.youtube.com/@exemplo_oficina'])
  })

  it('o @ só no texto sai com a marca texto e a semelhança, e o resto do contato do texto', async () => {
    const url = 'https://mercado.exemplo.invalid/'
    const { ler } = montar({ [url]: { arquivo: 'inicial-so-texto.html' } })
    const site = await ler(url, 'Mercado Exemplo 4')
    assert.ok(site)
    assert.deepEqual(site.arrobas.map((a) => [a.arroba, a.origem]), [['exemplo_mercado', 'texto']])
    assert.ok(site.arrobas[0].semelhanca > 0.5)
    assert.deepEqual(site.emails, ['vendas@mercado.exemplo.invalid'])
    assert.deepEqual(site.telefones.sort(), ['+551130000014', '+5511900000015'])
  })

  it('vários @: saem todos, e o que mais se parece com o nome vem primeiro, mesmo vindo depois na página', async () => {
    const url = 'https://clinica.exemplo.invalid/'
    const { ler } = montar({ [url]: { arquivo: 'varios-arrobas.html' } })
    const site = await ler(url, 'Clínica Exemplo 5')
    assert.ok(site)
    assert.deepEqual(site.arrobas.map((a) => a.arroba), ['exemplo_clinica', 'exemplo_estudio'])
    assert.ok(site.arrobas[0].semelhanca > site.arrobas[1].semelhanca)
  })

  it('sem parecer com o nome, a semelhança com o domínio decide', async () => {
    const url = 'https://clinica.exemplo.invalid/'
    const { ler } = montar({ [url]: { arquivo: 'varios-arrobas.html' } })
    const site = await ler(url, 'Texto inventado 1')
    assert.ok(site)
    assert.equal(site.arrobas[0].arroba, 'exemplo_clinica')
  })

  it('HTML torto não derruba: acha o perfil de aspas ausentes e ignora o que está em comentário, script e estilo', async () => {
    const url = 'https://papelaria.exemplo.invalid/'
    const { ler } = montar({ [url]: { arquivo: 'torto.html' } })
    const site = await ler(url, 'Papelaria Exemplo 7')
    assert.ok(site)
    assert.equal(site.estado, 'no-ar')
    assert.deepEqual(site.arrobas.map((a) => a.arroba), ['exemplo_papelaria'])
    assert.deepEqual(site.telefones, ['+5511900000018'])
  })

  it('o pedido leva os cabeçalhos de navegador e o prazo de 10 s', async () => {
    const { falso, relogio, ler } = montar({ [HOME]: { arquivo: 'inicial-rodape.html' } })
    await ler(HOME)
    const [c] = falso.chamadas
    assert.equal(c.cabecalhos['user-agent'], NAVEGADOR)
    assert.match(c.cabecalhos['user-agent'], /Mozilla\/5\.0/)
    assert.match(c.cabecalhos.accept, /text\/html/)
    assert.match(c.cabecalhos['accept-language'], /pt-BR/)
    assert.ok(relogio.dormidas.includes(10000), 'o prazo de cada pedido é 10 s')
  })
})

describe('as páginas de contato', () => {
  const SALAO = 'https://salao.exemplo.invalid/'
  const vazia = { texto: SO_CORPO('<p>nada de rede aqui</p>') }

  it('sem @ na inicial, segue as de contato e para quando acha o @', async () => {
    const { falso, ler } = montar({
      [SALAO]: { arquivo: 'inicial-contato.html' },
      [`${SALAO}contato`]: { arquivo: 'contato.html' },
      [`${SALAO}sobre-nos`]: vazia
    })
    const site = await ler(SALAO, 'Salão Exemplo 6')
    assert.ok(site)
    assert.deepEqual(falso.urls(), [SALAO, `${SALAO}contato`])
    assert.deepEqual(site.paginas, [SALAO, `${SALAO}contato`])
    assert.deepEqual(site.arrobas.map((a) => [a.arroba, a.pagina, a.origem]), [['exemplo_salao', `${SALAO}contato`, 'link']])
    assert.deepEqual(site.whatsapp, ['+5511900000016'])
    assert.deepEqual(site.telefones, ['+5511900000017'])
    assert.deepEqual(site.emails, ['salao@salao.exemplo.invalid'])
  })

  it('no máximo três páginas de contato, do mesmo host, e a quarta não se pede', async () => {
    const { falso, ler } = montar({
      [SALAO]: { arquivo: 'inicial-contato.html' },
      [`${SALAO}contato`]: vazia,
      [`${SALAO}sobre-nos`]: vazia,
      [`${SALAO}loja/atendimento.html`]: vazia,
      [`${SALAO}localizacao`]: vazia
    })
    const site = await ler(SALAO)
    assert.ok(site)
    assert.deepEqual(falso.urls(), [SALAO, `${SALAO}contato`, `${SALAO}sobre-nos`, `${SALAO}loja/atendimento.html`])
    assert.equal(site.paginas.length, 4)
    assert.deepEqual(site.arrobas, [])
  })

  it('página de contato que falha não derruba o site: as outras seguem', async () => {
    const { ler } = montar({
      [SALAO]: { arquivo: 'inicial-contato.html' },
      [`${SALAO}contato`]: { status: 404, texto: SO_CORPO('x') },
      [`${SALAO}sobre-nos`]: { rede: true },
      [`${SALAO}loja/atendimento.html`]: { arquivo: 'contato.html' }
    })
    const site = await ler(SALAO)
    assert.ok(site)
    assert.equal(site.estado, 'no-ar')
    assert.deepEqual(site.paginas, [SALAO, `${SALAO}loja/atendimento.html`])
    assert.equal(site.arrobas.length, 1)
  })
})

describe('o custo da extração de telefone', () => {
  const TELEFONE = '+5511900000001'
  /** @param {() => unknown} corpo */
  const medir = (corpo) => {
    const inicio = performance.now()
    const valor = corpo()
    return { valor, ms: performance.now() - inicio }
  }

  it('mil grupos de dígitos soltos não travam a leitura: o custo é linear no texto, não cúbico', () => {
    const { valor, ms } = medir(() => extrair(SO_CORPO(`<p>${'1 '.repeat(1000)}</p>`)).telefones)
    assert.ok(ms < 500, `mil grupos levaram ${Math.round(ms)} ms`)
    assert.deepEqual(valor, [])
  })

  it('uma página de 50 mil números soltos passa em menos de dois segundos, e o telefone no meio deles é achado', () => {
    const texto = `${'1 '.repeat(25000)}(11) 90000-0001 ${'1 '.repeat(25000)}`
    const { valor, ms } = medir(() => extrair(SO_CORPO(`<p>${texto}</p>`)).telefones)
    assert.ok(ms < 2000, `50 mil números levaram ${Math.round(ms)} ms`)
    assert.ok(/** @type {string[]} */ (valor).includes(TELEFONE))
  })

  it('o telefone escrito em até sete grupos se acha; o resto da janela não se tenta', () => {
    for (const escrito of ['(11) 90000-0001', '55 11 9 0000 0001', '11 9 00 00 00 0 1']) {
      assert.deepEqual(extrair(SO_CORPO(`<p>${escrito}</p>`)).telefones, [TELEFONE], escrito)
    }
  })

  it('o teto do texto varrido: o telefone depois dos primeiros 200 mil caracteres não entra', () => {
    const cedo = extrair(SO_CORPO(`<p>(11) 90000-0001 ${'a'.repeat(250000)} (11) 90000-0002</p>`)).telefones
    assert.deepEqual(cedo, [TELEFONE])
    const limite = extrair(SO_CORPO(`<p>${'a'.repeat(199000)} (11) 90000-0003</p>`)).telefones
    assert.deepEqual(limite, ['+5511900000003'], 'antes do teto ainda se lê')
  })

  it('o telefone de link tel: e de meta não passa pelo teto do texto', () => {
    const r = extrair(`<a href="tel:+55 11 90000-0001">ligar</a><meta name="x" content="(11) 90000-0004"><p>${'a'.repeat(250000)}</p>`)
    assert.deepEqual(r.telefones.sort(), [TELEFONE, '+5511900000004'])
  })
})

// O teto de três segundos deixa folga para a suíte inteira sob cobertura; a leitura
// quadrática destas mesmas páginas leva de 6 a 40 segundos.
describe('a página hostil de 2 MiB', () => {
  const DOIS_MIB = 2 * 1024 * 1024
  /** @param {(i: number) => string} pedaco @param {number} [ate] */
  const encher = (pedaco, ate = DOIS_MIB) => {
    const partes = []
    let tamanho = 0
    for (let i = 0; tamanho < ate; i += 1) {
      const p = pedaco(i)
      partes.push(p)
      tamanho += p.length
    }
    return partes.join('')
  }
  /** @param {() => unknown} corpo */
  const medir = (corpo) => {
    const inicio = performance.now()
    const valor = corpo()
    return { valor, ms: performance.now() - inicio }
  }

  it('links de contato todos diferentes leem em menos de três segundos, e só os primeiros se guardam', () => {
    const html = encher((i) => `<a href="/contato-${i}">contato</a>`)
    const { valor, ms } = medir(() => extrair(html, BASE))
    assert.ok(ms < 3000, `levou ${Math.round(ms)} ms`)
    const { contatos } = /** @type {ReturnType<typeof extrair>} */ (valor)
    assert.equal(contatos.length, 20)
    assert.equal(contatos[0], `${BASE}contato-0`)
  })

  it('e-mails todos diferentes leem em menos de três segundos, sem repetir', () => {
    const html = encher((i) => `<p>c${i}@exemplo.invalid</p>`)
    const { valor, ms } = medir(() => extrair(html, BASE))
    assert.ok(ms < 3000, `levou ${Math.round(ms)} ms`)
    assert.ok(/** @type {ReturnType<typeof extrair>} */ (valor).emails.length > 5000)
  })

  it('o e-mail e o telefone que aparecem nas duas páginas entram uma vez só', async () => {
    const SALAO = 'https://salao.exemplo.invalid/'
    const comum = '<p>ola@salao.exemplo.invalid (11) 90000-0001</p>'
    const { ler } = montar({ [SALAO]: { texto: SO_CORPO('<a href="/contato">contato</a>' + comum) }, [SALAO + 'contato']: { texto: SO_CORPO(comum) } })
    const site = await ler(SALAO)
    assert.ok(site)
    assert.equal(site.paginas.length, 2)
    assert.deepEqual([site.emails, site.telefones], [['ola@salao.exemplo.invalid'], ['+5511900000001']])
  })

  it('o site que junta duas páginas de 1 MiB cheias de e-mails diferentes lê em menos de três segundos', async () => {
    const SALAO = 'https://salao.exemplo.invalid/'
    const inicial = encher((i) => i === 0 ? '<a href="/contato">contato</a>' : `<p>a${i}@exemplo.invalid</p>`, DOIS_MIB / 2)
    const contato = encher((i) => `<p>b${i}@exemplo.invalid</p>`, DOIS_MIB / 2)
    const { ler } = montar({ [SALAO]: { texto: SO_CORPO(inicial) }, [`${SALAO}contato`]: { texto: SO_CORPO(contato) } })
    const inicio = performance.now()
    const site = await ler(SALAO)
    const ms = performance.now() - inicio
    assert.ok(site)
    assert.deepEqual([site.estado, site.motivo], ['no-ar', null])
    assert.equal(site.paginas.length, 2)
    assert.ok(site.emails.length > 40000)
    assert.ok(ms < 3000, `levou ${Math.round(ms)} ms`)
  })
})

describe('os caminhos comuns de contato', () => {
  const SALAO = 'https://salao.exemplo.invalid/'
  const SEM_LINK = { texto: SO_CORPO('<p>só o endereço, nenhum link de contato</p>') }
  const vazia = { texto: SO_CORPO('<p>nada de rede aqui</p>') }

  it('a inicial sem nenhum link de contato faz tentar /contato, e para quando acha o @', async () => {
    const { falso, ler } = montar({ [SALAO]: SEM_LINK, [`${SALAO}contato`]: { arquivo: 'contato.html' }, [`${SALAO}fale-conosco`]: vazia })
    const site = await ler(SALAO, 'Salão Exemplo 6')
    assert.deepEqual(falso.urls(), [SALAO, `${SALAO}contato`])
    assert.deepEqual(site?.paginas, [SALAO, `${SALAO}contato`])
    assert.deepEqual(site?.arrobas.map((a) => a.arroba), ['exemplo_salao'])
  })

  it('segue /fale-conosco e /contact quando os de antes não existem, e a página que falha não derruba a leitura', async () => {
    const { falso, ler } = montar({
      [SALAO]: SEM_LINK, [`${SALAO}contato`]: { status: 404, texto: SO_CORPO('x') },
      [`${SALAO}fale-conosco`]: { rede: true }, [`${SALAO}contact`]: { arquivo: 'contato.html' }
    })
    const site = await ler(SALAO)
    // a queda de conexão do /fale-conosco se repete uma vez (duas tentativas no site): a URL conta uma só
    assert.deepEqual([...new Set(falso.urls())], [SALAO, `${SALAO}contato`, `${SALAO}fale-conosco`, `${SALAO}contact`])
    assert.deepEqual([site?.estado, site?.paginas], ['no-ar', [SALAO, `${SALAO}contact`]])
  })

  it('nenhum dos três existe: a leitura fecha no-ar com só a inicial, dentro do teto de quatro páginas', async () => {
    const { falso, ler } = montar({ [SALAO]: SEM_LINK })
    const site = await ler(SALAO)
    assert.equal(falso.chamadas.length, 4)
    assert.deepEqual([site?.estado, site?.paginas, site?.arrobas], ['no-ar', [SALAO], []])
  })

  it('a inicial que aponta uma página de contato não faz tentar os caminhos comuns', async () => {
    const { falso, ler } = montar({ [SALAO]: { arquivo: 'inicial-contato.html' }, [`${SALAO}contato`]: vazia, [`${SALAO}sobre-nos`]: vazia, [`${SALAO}loja/atendimento.html`]: vazia })
    await ler(SALAO)
    assert.ok(!falso.urls().some((u) => u.endsWith('/fale-conosco') || u.endsWith('/contact')), falso.urls().join(' '))
  })

  it('a inicial que já aponta o @ não faz tentar nenhum caminho', async () => {
    const { falso, ler } = montar({ [HOME]: { arquivo: 'inicial-rodape.html' } })
    await ler(HOME)
    assert.deepEqual(falso.urls(), [HOME])
  })

  it('os caminhos saem da raiz do endereço final, depois de um redirecionamento', async () => {
    const final = 'https://novo.exemplo.invalid/loja/inicio'
    const { falso, ler } = montar({ [SALAO]: { ...SEM_LINK, url: final } })
    await ler(SALAO)
    assert.deepEqual(falso.urls().slice(1), ['https://novo.exemplo.invalid/contato', 'https://novo.exemplo.invalid/fale-conosco', 'https://novo.exemplo.invalid/contact'])
  })
})

describe('o estado do site', () => {
  it('fora do ar: queda de conexão, 404 e 500, com o motivo, e a leitura segue sem dado', async () => {
    for (const [pagina, motivo] of /** @type {const} */ ([[{ rede: true }, 'rede'], [{ status: 404, texto: SO_CORPO('x') }, 'http-404'], [{ status: 500, texto: 'erro' }, 'http-500']])) {
      const { ler } = montar({ [HOME]: pagina })
      const site = await ler(HOME)
      assert.ok(site)
      assert.deepEqual([site.estado, site.motivo, site.paginas, site.arrobas, site.emails], ['fora-do-ar', motivo, [], [], []], motivo)
    }
  })

  it('bloqueio do site (403 ou 429) é site que recusou a leitura, com o motivo bloqueio: não está fora do ar nem é erro da busca', async () => {
    for (const status of [403, 429]) {
      const { ler } = montar({ [HOME]: { status, texto: 'não' } })
      const site = await ler(HOME)
      assert.deepEqual([site?.estado, site?.motivo], ['recusou', 'bloqueio'], String(status))
    }
  })

  it('lento: passou do prazo de 10 s nas tentativas', async () => {
    const { falso, ler } = montar({ [HOME]: { pendurar: true } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.motivo], ['lento', 'prazo'])
    assert.equal(falso.chamadas.length, 2, 'no site, duas tentativas no máximo')
  })

  it('certificado inválido: estado certificado, sem repetir o pedido', async () => {
    const { falso, ler } = montar({ [HOME]: { causa: 'CERT_HAS_EXPIRED' } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.motivo, falso.chamadas.length], ['certificado', 'certificado', 1])
  })

  it('redireciona: o host final é outro; a página de lá é lida e a url final se diz', async () => {
    const final = 'https://novo.exemplo.invalid/inicio'
    const { ler } = montar({ [HOME]: { arquivo: 'inicial-rodape.html', url: final } })
    const site = await ler(HOME, 'Padaria Exemplo 1')
    assert.deepEqual([site?.estado, site?.urlFinal, site?.paginas], ['redireciona', final, [final]])
    assert.equal(site?.arrobas[0].arroba, 'exemplo_padaria')
  })

  it('www, http e https do mesmo domínio não são redirecionamento', async () => {
    for (const final of ['https://www.padaria.exemplo.invalid/', 'https://padaria.exemplo.invalid/inicio/']) {
      const { ler } = montar({ [HOME]: { arquivo: 'inicial-rodape.html', url: final } })
      assert.equal((await ler(HOME))?.estado, 'no-ar', final)
    }
    const { ler } = montar({ 'http://padaria.exemplo.invalid/': { arquivo: 'inicial-rodape.html', url: HOME } })
    assert.equal((await ler('http://padaria.exemplo.invalid/'))?.estado, 'no-ar')
  })

  it('redirecionar para o perfil da rede: o @ sai do endereço final e a página não se lê como site', async () => {
    const final = 'https://www.instagram.com/exemplo_padaria/'
    const { ler } = montar({ [HOME]: { texto: SO_CORPO('<a href="https://www.instagram.com/exemplo_estudio/">x</a>'), url: final } })
    const site = await ler(HOME, 'Padaria Exemplo 1')
    assert.deepEqual([site?.estado, site?.paginas], ['redireciona', []])
    assert.deepEqual(site?.arrobas.map((a) => [a.arroba, a.pagina, a.origem]), [['exemplo_padaria', final, 'link']])
  })

  it('o que não é HTML pelo content-type não se lê', async () => {
    const { ler } = montar({ [HOME]: { texto: '<html><body><a href="https://instagram.com/exemplo_padaria">i</a></body></html>', tipo: 'application/pdf' } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.motivo, site?.arrobas], ['fora-do-ar', 'nao-e-html', []])
  })

  it('sem html nem body na resposta o formato não é de página: fora do ar com o motivo formato', async () => {
    const { ler } = montar({ [HOME]: { texto: '{"erro":"nao sou pagina"}' } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.motivo], ['fora-do-ar', 'formato'])
  })

  it('a página grande, abaixo do teto de 2 MiB, lê só o começo, sem derrubar nem demorar', async () => {
    const grande = SO_CORPO('<p>enchimento enchimento</p>'.repeat(60000) + '<a href="https://instagram.com/exemplo_padaria">i</a>')
    assert.ok(grande.length < 2 * 1024 * 1024)
    const { ler } = montar({ [HOME]: { texto: grande } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.arrobas.map((a) => a.arroba)], ['no-ar', ['exemplo_padaria']])
  })

  it('a página acima de 2 MiB não se lê: fora do ar com o motivo tamanho, e sem nova tentativa', async () => {
    const enorme = SO_CORPO('<p>enchimento enchimento</p>'.repeat(150000) + '<a href="https://instagram.com/exemplo_padaria">i</a>')
    const { falso, ler } = montar({ [HOME]: { texto: enorme } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.motivo, site?.arrobas], ['fora-do-ar', 'tamanho', []])
    assert.equal(falso.chamadas.length, 1)
    const logoAcima = SO_CORPO('<p>enchimento enchimento</p>'.repeat(78000))
    assert.ok(logoAcima.length > 2 * 1024 * 1024 && logoAcima.length < 2.5 * 1024 * 1024)
    assert.equal((await montar({ [HOME]: { texto: logoAcima } }).ler(HOME))?.motivo, 'tamanho')
  })

  it('o endereço do site que aponta para a rede interna não se pede: fora do ar com o motivo destino', async () => {
    for (const interno of ['http://127.0.0.1:8000/', 'http://169.254.169.254/latest/meta-data/', 'http://192.168.0.1/', 'http://10.0.0.5/', 'http://2130706433/', 'http://0x7f.1/']) {
      const { falso, ler } = montar({ [interno]: { arquivo: 'inicial-rodape.html' } })
      const site = await ler(interno)
      assert.deepEqual([site?.estado, site?.motivo, site?.paginas], ['fora-do-ar', 'destino', []], interno)
      assert.equal(falso.chamadas.length, 0, interno)
    }
  })

  it('o site público que redireciona para a rede interna: o destino não se pede, e o estado diz o motivo', async () => {
    const { falso, ler } = montar({ [HOME]: { status: 302, texto: '', cabecalhos: { location: 'http://169.254.169.254/latest/meta-data/' } } })
    const site = await ler(HOME)
    assert.deepEqual([site?.estado, site?.motivo], ['fora-do-ar', 'destino'])
    assert.deepEqual(falso.urls(), [HOME])
  })

  it('o redirecionamento para outro site público se segue e a leitura diz que redireciona', async () => {
    const novo = 'https://novo.exemplo.invalid/inicio'
    const { falso, ler } = montar({
      [HOME]: { status: 301, texto: '', cabecalhos: { location: novo } },
      [novo]: { arquivo: 'inicial-rodape.html' }
    })
    const site = await ler(HOME, 'Padaria Exemplo 1')
    assert.deepEqual([site?.estado, site?.urlFinal, site?.paginas], ['redireciona', novo, [novo]])
    assert.equal(site?.arrobas[0].arroba, 'exemplo_padaria')
    assert.deepEqual(falso.chamadas.map((c) => c.redirect), ['manual', 'manual'])
  })
})

describe('o que não se baixa', () => {
  it('perfil de rede, página de links, WhatsApp, outra rede e negócio sem site: nenhum pedido, e a leitura é nula', async () => {
    for (const url of ['https://www.instagram.com/exemplo_padaria/', 'https://www.facebook.com/exemplo_padaria', 'https://linktr.ee/exemplo_padaria', 'https://wa.me/5511900000010', 'https://www.tiktok.com/@exemplo_padaria', null]) {
      const { falso, ler } = montar({ [url ?? 'x']: { arquivo: 'pagina-de-links.html' } })
      assert.equal(await ler(url), null, String(url))
      assert.equal(falso.chamadas.length, 0, String(url))
    }
  })
})

describe('o cache do site', () => {
  it('lê pelo tipo site, e a repetição não pede de novo', async () => {
    const memoria = new Map()
    /** @type {string[]} */
    const tipos = []
    const cache = {
      obter: async (/** @type {string} */ tipo, /** @type {string} */ pedido) => { tipos.push(tipo); return memoria.get(`${tipo}|${pedido}`) ?? null },
      gravar: async (/** @type {string} */ tipo, /** @type {string} */ pedido, /** @type {any} */ r) => { memoria.set(`${tipo}|${pedido}`, r) }
    }
    const { falso, ler } = montar({ [HOME]: { arquivo: 'inicial-rodape.html', url: 'https://novo.exemplo.invalid/' } }, { cache })
    const um = await ler(HOME)
    const dois = await ler(HOME)
    assert.equal(falso.chamadas.length, 1)
    assert.deepEqual(new Set(tipos), new Set(['site']))
    assert.deepEqual(dois, um)
    assert.equal(dois?.estado, 'redireciona', 'o endereço final também vem do cache')
  })
})
