// O leitor de HTML do site: os href de a, link e area, o content de meta, o JSON de dados
// estruturados e o texto visível, sobre HTML de verdade (torto, com comentário e script com
// link dentro). As páginas são inventadas, em testes/fixturas/site/. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

import { lerHtml, TETO_DE_LINKS } from '../../src/infra/fontes/html.mjs'

/** @param {string} nome */
const pagina = (nome) => readFileSync(new URL(`../fixturas/site/${nome}`, import.meta.url), 'utf8')
/** @param {ReturnType<typeof lerHtml>} lido */
const hrefs = (lido) => lido.links.map((l) => l.href)

describe('os links', () => {
  it('lê o href de a e de link, com o texto da âncora e a tag de onde veio', () => {
    const lido = lerHtml(pagina('inicial-rodape.html'))
    const instagram = lido.links.find((l) => l.href.includes('instagram.com'))
    assert.deepEqual(instagram, { href: 'https://www.instagram.com/exemplo_padaria/?hl=pt-br', texto: 'Instagram', tag: 'a' })
    assert.deepEqual(lido.links.find((l) => l.tag === 'link'), { href: 'https://padaria.exemplo.invalid/', texto: '', tag: 'link' })
    assert.ok(hrefs(lido).includes('mailto:contato@padaria.exemplo.invalid'))
    assert.ok(hrefs(lido).includes('tel:+5511900000012'))
    assert.equal(lido.links.length, 8)
  })

  it('lê o href de area e ignora âncora sem href ou com href vazio', () => {
    const lido = lerHtml('<map><area href="/mapa" alt="x"></map><a>sem</a><a href="">vazio</a><a href="  ">branco</a>')
    assert.deepEqual(lido.links, [{ href: '/mapa', texto: '', tag: 'area' }])
  })

  it('o nome da tag e do atributo vale em qualquer caixa, e o primeiro atributo repetido ganha', () => {
    const lido = lerHtml('<A HREF="/um" href="/dois">Um</A><a  href = "/tres"  >Três</a>')
    assert.deepEqual(lido.links.map((l) => [l.href, l.texto]), [['/um', 'Um'], ['/tres', 'Três']])
  })

  it('atributo sem aspas, com aspas simples e com aspas duplas leem o mesmo valor', () => {
    const lido = lerHtml('<a href=/a>A</a><a href=\'/b\'>B</a><a href="/c">C</a><a href=/d/ class=x>D</a>')
    assert.deepEqual(hrefs(lido), ['/a', '/b', '/c', '/d/'])
  })

  it('decodifica as entidades do atributo', () => {
    const lido = lerHtml(pagina('contato.html'))
    assert.ok(hrefs(lido).includes('https://api.whatsapp.com/send?phone=5511900000016&text=oi'))
  })

  it('a âncora sem fechar termina onde a próxima começa, e o texto dela é só dela', () => {
    const lido = lerHtml(pagina('torto.html'))
    const torto = lido.links.find((l) => l.href === 'https://www.instagram.com/exemplo_papelaria/')
    assert.equal(torto?.texto, 'Perfil torto')
    assert.equal(lido.links.find((l) => l.href.includes('facebook.com'))?.texto, 'Face')
  })

  it('o texto da âncora tem teto, para uma âncora que nunca fecha não levar a página inteira', () => {
    const lido = lerHtml(`<a href="/x">${'palavra '.repeat(200)}`)
    assert.equal(lido.links.length, 1)
    assert.ok(lido.links[0].texto.length <= 200)
  })
})

describe('comentário, script e estilo', () => {
  it('link dentro de comentário, de script e de estilo não conta', () => {
    const lido = lerHtml(pagina('torto.html'))
    const todos = hrefs(lido).join(' ')
    assert.equal(todos.includes('exemplo_costura'), false, 'comentário')
    assert.equal(todos.includes('exemplo_marcenaria'), false, 'script')
    assert.equal(todos.includes('exemplo_livraria'), false, 'estilo')
    assert.equal(lido.texto.includes('document.write'), false)
    assert.equal(lido.texto.includes('content:'), false)
    assert.equal(lido.texto.includes('velho'), false)
  })

  it('o comentário só termina no -->, mesmo com um maior-que dentro', () => {
    assert.equal(lerHtml('a<!-- x > y -->b').texto, 'ab')
  })

  it('o comentário vai até o fim quando nunca fecha, como no navegador', () => {
    const lido = lerHtml('<a href="/antes">A</a><!-- <a href="/dentro">B</a>')
    assert.deepEqual(hrefs(lido), ['/antes'])
  })

  it('o script termina no </script> em qualquer caixa, e um menor-que dentro dele não confunde', () => {
    const lido = lerHtml('<script>if (a < b) { x = "<a href=/no>" }</SCRIPT><a href="/fora">F</a>')
    assert.deepEqual(hrefs(lido), ['/fora'])
  })

  it('o script que nunca fecha engole o resto, sem derrubar', () => {
    const lido = lerHtml('<a href="/antes">A</a><script>var x = "<a href=/dentro>"')
    assert.deepEqual(hrefs(lido), ['/antes'])
  })

  it('o título não é texto visível', () => {
    const lido = lerHtml('<title>Nome da aba</title><p>Corpo</p>')
    assert.equal(lido.texto, 'Corpo')
  })
})

describe('os dados estruturados', () => {
  it('lê o JSON do ld+json inteiro, com o sameAs, e pula os outros scripts', () => {
    const lido = lerHtml(pagina('inicial-sameas.html'))
    assert.equal(lido.blocosJson.length, 1)
    const bloco = /** @type {any} */ (lido.blocosJson[0])
    assert.equal(bloco.name, 'Oficina Exemplo 3')
    assert.equal(bloco.sameAs.length, 3)
    assert.equal(hrefs(lido).length, 0)
    assert.equal(lido.texto.includes('var link'), false)
  })

  it('JSON inválido se conta e se pula, e o resto da página segue', () => {
    const lido = lerHtml(pagina('inicial-sameas.html'))
    assert.equal(lido.jsonInvalidos, 1)
    assert.equal(lido.texto, 'Oficina mecânica.')
  })

  it('o tipo do script se lê sem a caixa e sem o parâmetro', () => {
    const lido = lerHtml('<script type=" Application/LD+JSON; charset=utf-8 ">{"a":1}</script><script type="application/json">{"b":2}</script>')
    assert.deepEqual(lido.blocosJson, [{ a: 1 }])
    assert.equal(lido.jsonInvalidos, 0)
  })

  it('o ld+json que nunca fecha lê se o JSON estiver inteiro, e conta como inválido se estiver cortado', () => {
    const lido = lerHtml('<script type="application/ld+json">{"a":1}')
    assert.deepEqual(lido.blocosJson, [{ a: 1 }])
    const cortado = lerHtml('<script type="application/ld+json">{"a":')
    assert.deepEqual(cortado.blocosJson, [])
    assert.equal(cortado.jsonInvalidos, 1)
  })
})

describe('as metas', () => {
  it('lê name e property com o content decodificado', () => {
    const lido = lerHtml(pagina('inicial-rodape.html'))
    assert.deepEqual(lido.metas.find((m) => m.nome === 'description'), { nome: 'description', conteudo: 'Pães & bolos feitos todo dia, ligue (11) 90000-0010' })
    assert.deepEqual(lido.metas.find((m) => m.nome === 'og:title'), { nome: 'og:title', conteudo: 'Padaria Exemplo 1' })
  })

  it('meta sem content ou sem nome não entra', () => {
    const lido = lerHtml('<meta charset="utf-8"><meta name="so-nome"><meta content="so-conteudo">')
    assert.deepEqual(lido.metas, [])
  })
})

describe('o texto visível', () => {
  it('sai com os espaços normalizados e as entidades decodificadas', () => {
    const lido = lerHtml(pagina('torto.html'))
    assert.ok(lido.texto.includes('Ligue 5 < 6 > 3 (11) 90000-0018 é rápido ç'))
    assert.equal(/\s{2}|\n|\t/.test(lido.texto), false)
  })

  it('um menor-que solto no texto fica no texto', () => {
    assert.equal(lerHtml('<p>2 < 3 e 4<5</p>').texto, '2 < 3 e 4<5')
  })

  it('o espaço duro vira espaço, e a tag separa as palavras', () => {
    assert.equal(lerHtml('<p>um&nbsp;&nbsp;dois</p><p>três</p>').texto, 'um dois três')
  })

  it('entidade que não se conhece, sem ponto e vírgula ou fora da faixa fica como veio', () => {
    const lido = lerHtml('<p>&desconhecida; &amp sem &#xZZ; &#99999999; &#0;</p>')
    assert.equal(lido.texto, '&desconhecida; &amp sem &#xZZ; &#99999999; &#0;')
  })

  it('entidade nomeada de letra acentuada e numérica decimal e hexadecimal', () => {
    assert.equal(lerHtml('<p>&Atilde;&ccedil;&uuml; &#65;&#x42;</p>').texto, 'Ãçü AB')
  })
})

describe('HTML torto e página grande', () => {
  it('tag que não termina no fim do documento não derruba', () => {
    const lido = lerHtml(pagina('torto.html'))
    assert.ok(lido.links.length >= 2)
    assert.doesNotThrow(() => lerHtml('<a href="/x'))
    assert.doesNotThrow(() => lerHtml('<'))
    assert.doesNotThrow(() => lerHtml('</'))
    assert.doesNotThrow(() => lerHtml('<!'))
  })

  it('aspas que nunca fecham não engolem a página: o valor vai até o próximo maior-que', () => {
    const lido = lerHtml('<a href="/sem-fim>A</a><a href="/outro">B</a>')
    assert.deepEqual(hrefs(lido), ['/sem-fim', '/outro'])
  })

  it('não-texto ou vazio devolve a leitura vazia', () => {
    for (const entrada of [undefined, null, '', 42]) {
      const lido = lerHtml(/** @type {any} */ (entrada))
      assert.deepEqual([lido.links, lido.metas, lido.blocosJson, lido.texto, lido.truncado], [[], [], [], '', false])
    }
  })

  it('acima do teto o resto se ignora e se diz', () => {
    const entrada = `<a href="/antes">A</a>${'x'.repeat(100)}<a href="/depois">B</a>`
    const lido = lerHtml(entrada, { teto: 60 })
    assert.equal(lido.truncado, true)
    assert.deepEqual(hrefs(lido), ['/antes'])
    const inteiro = lerHtml(entrada, { teto: entrada.length })
    assert.equal(inteiro.truncado, false)
    assert.equal(inteiro.links.length, 2)
  })

  it('2 MiB de "&" sem ponto e vírgula leem em menos de três segundos, e o texto fica como veio', () => {
    const entrada = '&'.repeat(2 * 1024 * 1024)
    const t0 = performance.now()
    const lido = lerHtml(entrada)
    const ms = performance.now() - t0
    assert.ok(ms < 3000, `levou ${Math.round(ms)} ms`)
    assert.equal(lido.texto, entrada)
  })

  it('a entidade conhecida perto do fim de 2 MiB de "&" ainda se troca', () => {
    const lido = lerHtml(`${'&'.repeat(1024 * 1024)}x&amp;y`)
    assert.ok(lido.texto.endsWith('&x&y'))
  })

  it('2 MiB de aspas abertas sem maior-que leem em menos de três segundos', () => {
    const entrada = '<a b="<'.repeat(Math.floor((2 * 1024 * 1024) / 7))
    const t0 = performance.now()
    lerHtml(entrada)
    const ms = performance.now() - t0
    assert.ok(ms < 3000, `levou ${Math.round(ms)} ms`)
  })

  it('os links passam do teto: só os primeiros se guardam, e o texto de todos segue lido', () => {
    const entrada = Array.from({ length: TETO_DE_LINKS + 10 }, (_, i) => `<a href="/p${i}">t${i}</a><link href="/l${i}">`).join('')
    const lido = lerHtml(entrada)
    assert.equal(lido.links.length, TETO_DE_LINKS)
    assert.equal(lido.links[0].href, '/p0')
    assert.ok(lido.texto.endsWith(`t${TETO_DE_LINKS + 9}`))
  })

  it('a aspa aberta acaba no maior-que antes do próximo menor-que, e não no de depois dele', () => {
    const lido = lerHtml('<a href="/x>A</a><a href="/y">B</a>')
    assert.deepEqual(hrefs(lido), ['/x', '/y'])
    const sem = lerHtml('<a href="/z<a href="/w">B</a>')
    assert.equal(sem.links[0]?.href, '/z')
  })

  it('uma página de milhões de caracteres lê no padrão de 2 MB, sem demorar', () => {
    const entrada = '<p>texto de enchimento</p>'.repeat(120000) + '<a href="/no-fim">fim</a>'
    const t0 = Date.now()
    const lido = lerHtml(entrada)
    assert.equal(lido.truncado, true)
    assert.ok(Date.now() - t0 < 3000)
    assert.equal(lido.links.length, 0)
  })
})
