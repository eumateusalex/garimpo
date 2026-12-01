// Nenhuma fixtura carrega dado real. Telefone, @ (com ou sem o sinal), link de perfil,
// e-mail, site (com ou sem esquema), coordenada de lugar, código de post e categoria
// nas fixturas só podem vir da lista única de inventados (testes/fixturas/inventados.mjs);
// o nome, o endereço e o id de cada lugar do mapa e o nome e a bio de cada perfil do
// Instagram só podem ser "Texto inventado N" (ou a cidade da consulta, no lugar que é a
// própria cidade). A forma das respostas é real, o conteúdo é inventado. O horário dos
// lugares não tem como ser conferido por máquina: ele é inventado à mão (ver
// CONTRIBUTING.md, "Criar uma fixtura"). Cada regra tem um caso com
// o defeito plantado, montado em tempo de execução, e a varredura diz quantos
// arquivos olhou: verde sem ter olhado nada não prova nada.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { normalizarTelefone } from '../../src/compartilhado/telefone.mjs'
import { lerResposta } from '../../src/infra/fontes/maps.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { lugaresDaFixtura, paginaDeLista, variar } from '../auxiliares/mapa-falso.mjs'
import { ARROBAS, CATEGORIAS, CENTROS, CIDADES, CODIGOS_DE_POST, COORDENADAS, TELEFONES_DIGITOS } from '../fixturas/inventados.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const PASTA_DAS_FIXTURAS = 'testes/fixturas/'
const LISTA_DOS_INVENTADOS = 'testes/fixturas/inventados.mjs'

/**
 * @param {string} raiz
 * @param {string[]} argumentos
 * @returns {string}
 */
const git = (raiz, ...argumentos) => execFileSync('git', ['-c', 'core.autocrlf=false', '-C', raiz, ...argumentos], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

/**
 * Um repositório de verdade, numa pasta temporária, com os arquivos e a mensagem dados.
 * @param {string} pasta
 * @param {Record<string, string>} arquivos
 * @param {string} mensagem
 */
async function criarRepositorio (pasta, arquivos, mensagem) {
  git(pasta, 'init', '-q')
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    await mkdir(dirname(join(pasta, caminho)), { recursive: true })
    await writeFile(join(pasta, caminho), conteudo)
  }
  git(pasta, 'add', '-A')
  git(pasta, '-c', 'user.name=teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', mensagem)
}

// Telefone solto no texto, com ou sem máscara, com ou sem o 55.
const TELEFONE_SOLTO = /(?<!\d)(?:\+?55[\s-]?)?\(?\d{2}\)?[\s-]?\d{4,5}[\s-]?\d{4}(?!\d)/g
// @ de perfil: não conta o que é parte de e-mail, de caminho de link, chave de JSON-LD ou regra de CSS.
const ARROBA_SOLTO = /(?<![\w.@/])@([A-Za-z0-9._]{2,30})(?![\w@])(?!"\s*:)/g
const NAO_E_PERFIL = new Set([
  'media', 'font-face', 'import', 'keyframes', 'charset', 'supports', 'page', 'namespace', 'layer', 'container', 'property',
  'context', 'type', 'id', 'graph', 'vocab', 'language', 'value', 'list', 'set', 'reverse', 'index', 'base', 'version'
])
// O link de perfil começa no domínio da plataforma: cdninstagram.com/v/... é imagem, não perfil.
const LINK_INSTAGRAM = /(?<![\w-])instagram\.com\/([A-Za-z0-9._]+)/gi
const LINK_FACEBOOK = /(?<![\w-])facebook\.com\/([A-Za-z0-9._-]+)/gi
const CAMINHOS_GERAIS = new Set([
  'p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'about', 'legal',
  'sharer', 'sharer.php', 'tr', 'plugins', 'dialog', 'login', 'share', 'policies', 'help'
])
const EMAIL_SOLTO = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g
// O host de um link, com ou sem esquema. Os domínios das plataformas que o garimpo lê
// ficam; qualquer outro precisa ser inventado, sob o domínio reservado .invalid.
const HOST_DE_LINK = /(?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})/gi
// O host sem esquema ("www.padaria.example.com", "padaria.example.com"): começa com www. ou
// termina num domínio de topo de site. Não conta o que vem depois de //, de @ ou de outro ponto.
const HOST_SOLTO = /(?<![\w@./\\-])((?:www\.(?:[a-z0-9-]+\.)+[a-z]{2,})|(?:[a-z0-9-]+\.)+(?:com|net|org|br|io|app|dev|co|ai|xyz|tech|blog|art|eco|site|online|store|shop|info|biz|me))(?![\w-])/gi
const PLATAFORMAS = [
  'google.com', 'gstatic.com', 'instagram.com', 'cdninstagram.com', 'facebook.com', 'fbcdn.net',
  'wa.me', 'whatsapp.com', 'youtube.com', 'schema.org'
]

/**
 * A linha como a fonte a quis dizer: o JSON escreve a barra como \/, qualquer caractere
 * (a barra e o @, quase sempre) como \u e quatro dígitos hexadecimais, as aspas de um JSON
 * dentro de outro como \" e a quebra de linha como \n. Tudo se lê depois de desfazer o
 * escape; caractere de controle vira espaço.
 * @param {string} bruto
 */
const desfazerEscape = (bruto) => bruto
  .replace(/\\u([0-9a-f]{4})/gi, (_, h) => {
    const c = parseInt(h, 16)
    return c < 0x20 ? ' ' : String.fromCharCode(c)
  })
  .replace(/\\[nrt]/g, ' ')
  .replace(/\\([/"])/g, '$1')

// O código de um post, no JSON da plataforma ou num link de post; o que tem "exemplo" é inventado à vista.
const CODIGO_NO_JSON = /"[a-z_]*code"\s*:\s*"([A-Za-z0-9_-]{6,})"/gi
const CODIGO_NO_LINK = /(?<![\w-])instagram\.com\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/gi
/** @param {string} codigo */
const codigoInventado = (codigo) => CODIGOS_DE_POST.includes(codigo) || /exemplo/i.test(codigo)
const COORDENADAS_PERMITIDAS = new Set([...COORDENADAS, ...CENTROS])

// O que identifica um perfil no JSON do Instagram: o nome de usuário, sem o sinal de @, e
// o nome e a bio, que só podem ser o texto do anonimizador (ou vazios).
const USUARIO_NO_JSON = /"username"\s*:\s*"([^"]*)"/g
const TEXTO_DE_PERFIL = /"(full_name|biography)"\s*:\s*"((?:[^"\\]|\\.)*)"/g
const TEXTO_INVENTADO = /^Texto inventado \d+$/

/** @param {string} host */
const hostPermitido = (host) => /\.invalid$/i.test(host) || PLATAFORMAS.some((p) => host === p || host.endsWith(`.${p}`))

/** @param {string} nome */
function arrobaInventada (nome) {
  const m = nome.toLowerCase().match(/^(exemplo_[a-z]+)(?:_\d+)?$/)
  return m !== null && ARROBAS.includes(m[1])
}

/**
 * Tudo que parece dado de negócio e não está na lista de inventados.
 * @param {string} texto
 * @returns {Array<{ tipo: string, linha: number }>}
 */
function acharDadoDeNegocio (texto) {
  /** @type {Array<{ tipo: string, linha: number }>} */
  const achados = []
  texto.split('\n').forEach((bruto, i) => {
    const linha = i + 1
    const conteudo = desfazerEscape(bruto)
    for (const [solto] of conteudo.matchAll(TELEFONE_SOLTO)) {
      const n = normalizarTelefone(solto)
      if (n.normalizado && n.e164 !== null && !TELEFONES_DIGITOS.has(n.e164.slice(3))) achados.push({ tipo: 'telefone', linha })
    }
    for (const [, nome] of conteudo.matchAll(ARROBA_SOLTO)) {
      if (!NAO_E_PERFIL.has(nome.toLowerCase()) && !arrobaInventada(nome)) achados.push({ tipo: 'arroba', linha })
    }
    for (const [, nome] of conteudo.matchAll(USUARIO_NO_JSON)) {
      if (!arrobaInventada(nome)) achados.push({ tipo: 'arroba', linha })
    }
    for (const [, nome] of [...conteudo.matchAll(LINK_INSTAGRAM), ...conteudo.matchAll(LINK_FACEBOOK)]) {
      if (!CAMINHOS_GERAIS.has(nome.toLowerCase()) && !arrobaInventada(nome)) achados.push({ tipo: 'link de perfil', linha })
    }
    for (const [, campo, valor] of conteudo.matchAll(TEXTO_DE_PERFIL)) {
      if (valor !== '' && !TEXTO_INVENTADO.test(valor)) achados.push({ tipo: campo === 'biography' ? 'bio' : 'nome', linha })
    }
    for (const [, dominio] of conteudo.matchAll(EMAIL_SOLTO)) {
      if (!/(^|\.)exemplo\.invalid$/i.test(dominio) && !/^exemplo-\d+\.invalid$/i.test(dominio)) achados.push({ tipo: 'e-mail', linha })
    }
    for (const [, host] of [...conteudo.matchAll(HOST_DE_LINK), ...conteudo.matchAll(HOST_SOLTO)]) {
      if (!hostPermitido(host.toLowerCase())) achados.push({ tipo: 'site', linha })
    }
    for (const [, codigo] of [...conteudo.matchAll(CODIGO_NO_JSON), ...conteudo.matchAll(CODIGO_NO_LINK)]) {
      if (!codigoInventado(codigo)) achados.push({ tipo: 'código de post', linha })
    }
  })
  return achados
}

/**
 * Os lugares de uma resposta do mapa, pelo mesmo leitor do garimpo. O que não é resposta
 * do mapa não tem lugar; por isso a varredura conta os lugares que leu, e um leitor que
 * passasse a recusar tudo não deixa o teste verde e mudo.
 * @param {string} texto
 */
function lugaresDaResposta (texto) {
  try {
    return lerResposta(texto, 0).lugares
  } catch {
    return []
  }
}

/**
 * O que identifica um lugar numa resposta do mapa e não é inventado: a coordenada e a
 * categoria fora da lista, o nome, o endereço e o id que não são "Texto inventado N" (o
 * nome do lugar que é a própria cidade pode ser a cidade).
 * @param {string} texto
 * @returns {Array<{ tipo: string, linha: number }>}
 */
function acharLugarReal (texto) {
  const lugares = lugaresDaResposta(texto)
  /** @param {string} valor */
  const linhaDe = (valor) => texto.slice(0, Math.max(0, texto.indexOf(valor))).split('\n').length
  /** @type {Array<{ tipo: string, linha: number }>} */
  const achados = []
  for (const l of lugares) {
    const c = l.coordenadas
    if (c !== null && !COORDENADAS_PERMITIDAS.has(`${c.lat},${c.lng}`)) achados.push({ tipo: 'coordenada', linha: linhaDe(String(c.lat)) })
    if (!TEXTO_INVENTADO.test(l.nome) && !CIDADES.includes(l.nome)) achados.push({ tipo: 'nome', linha: linhaDe(l.nome) })
    if (l.endereco !== null && !TEXTO_INVENTADO.test(l.endereco)) achados.push({ tipo: 'endereço', linha: linhaDe(l.endereco) })
    if (!TEXTO_INVENTADO.test(l.id)) achados.push({ tipo: 'id do lugar', linha: linhaDe(l.id) })
    for (const categoria of l.categorias) {
      if (!CATEGORIAS.includes(categoria)) achados.push({ tipo: 'categoria', linha: linhaDe(categoria) })
    }
  }
  return achados
}

/**
 * Os arquivos de fixtura: os rastreados e os novos ainda não rastreados (uma
 * fixtura recém-gerada precisa ser conferida antes de entrar), menos a própria lista.
 * @param {string} raiz
 */
function arquivosDeFixtura (raiz) {
  return git(raiz, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', PASTA_DAS_FIXTURAS)
    .split('\0').filter((c) => c !== '' && c !== LISTA_DOS_INVENTADOS)
}

/** @param {string} raiz */
async function varrerFixturas (raiz) {
  const arquivos = arquivosDeFixtura(raiz)
  /** @type {Array<{ onde: string, tipo: string, linha: number }>} */
  const achados = []
  let lugares = 0
  for (const arquivo of arquivos) {
    const texto = await readFile(join(raiz, arquivo), 'utf8')
    lugares += lugaresDaResposta(texto).length
    for (const a of [...acharDadoDeNegocio(texto), ...acharLugarReal(texto)]) achados.push({ onde: arquivo, ...a })
  }
  return { arquivos: arquivos.length, lugares, achados }
}

// Valores que a regra tem de acusar, montados em tempo de execução a partir de pedaços.
// Ficam fora da lista de inventados e se leem como inventados: o telefone logo depois da
// faixa inventada, o @ com a forma de inventado e as palavras "fora da lista", os domínios
// reservados .example e example.com, o código de post de um instante que ainda não chegou,
// e o nome, o endereço, a bio e a categoria que dizem que estão fora da lista.
const TELEFONE_REAL = `(11) 9${'0000'}-${'0100'}`
const NOME_FORA = ['exemplo', 'fora', 'da', 'lista'].join('_')
const ARROBA_REAL = `@${NOME_FORA}`
const PERFIL_REAL = `https://www.instagram.com/${NOME_FORA}/`
const EMAIL_REAL = `${'dona'}@${'padaria'}.example`
const HOST_REAL = `${'padaria'}.example`
const HOST_REAL_COM_TOPO = `${'padaria'}.${'example'}.com`
const CODIGO_REAL = 'Z'.repeat(11)
const TEXTO_FORA = (/** @type {string} */ campo) => `${campo} ${'Fora'} ${'Da Lista'}`

// Quantos lugares as fixturas do mapa têm, contados uma vez: a varredura que lê menos
// que isso parou de olhar o conteúdo delas.
const LUGARES_NAS_FIXTURAS = 44

describe('dado de negócio nas fixturas: a regra com o defeito plantado', () => {
  it('acusa telefone fora da lista, com máscara, só dígitos, com 55 e em link do WhatsApp', () => {
    const digitos = TELEFONE_REAL.replace(/\D/g, '')
    for (const texto of [TELEFONE_REAL, digitos, `+55${digitos}`, `https://wa.me/55${digitos}`]) {
      assert.deepEqual(acharDadoDeNegocio(texto).map((a) => a.tipo), ['telefone'], texto)
    }
  })

  it('acusa @, link de perfil e e-mail fora da lista', () => {
    assert.deepEqual(acharDadoDeNegocio(`"arroba": "${ARROBA_REAL}"`).map((a) => a.tipo), ['arroba'])
    assert.deepEqual(acharDadoDeNegocio(`"link": "${PERFIL_REAL}"`).map((a) => a.tipo), ['link de perfil'])
    assert.deepEqual(acharDadoDeNegocio(`"email": "${EMAIL_REAL}"`).map((a) => a.tipo), ['e-mail'])
    assert.deepEqual(acharDadoDeNegocio(`https://www.facebook.com/${NOME_FORA}`).map((a) => a.tipo), ['link de perfil'])
  })

  it('acusa o link de perfil e o @ escritos com escape de JSON', () => {
    assert.deepEqual(acharDadoDeNegocio(`"link": "https:\\/\\/www.instagram.com\\/${NOME_FORA}\\/"`).map((a) => a.tipo), ['link de perfil'])
    assert.deepEqual(acharDadoDeNegocio(`"link": "https:\\u002f\\u002fwww.instagram.com\\u002f${NOME_FORA}"`).map((a) => a.tipo), ['link de perfil'])
    assert.deepEqual(acharDadoDeNegocio(`"texto": "fale com \\u0040${NOME_FORA}"`).map((a) => a.tipo), ['arroba'])
  })

  it('acusa o nome de usuário sem o sinal de @, e o nome e a bio do perfil que não são inventados', () => {
    assert.deepEqual(acharDadoDeNegocio(`"username": "${NOME_FORA}"`).map((a) => a.tipo), ['arroba'])
    assert.deepEqual(acharDadoDeNegocio(`"full_name": "${TEXTO_FORA('Nome')}"`).map((a) => a.tipo), ['nome'])
    assert.deepEqual(acharDadoDeNegocio(`"biography": "${TEXTO_FORA('Bio')}"`).map((a) => a.tipo), ['bio'])
    assert.deepEqual(acharDadoDeNegocio(`"username": "${ARROBAS[0]}", "full_name": "Texto inventado 5", "biography": ""`), [])
  })

  it('acusa o link de um site que não é de plataforma nem inventado, escrito de qualquer jeito, com ou sem esquema', () => {
    for (const texto of [
      `https://${HOST_REAL}/contato`, `"site": "https:\\/\\/www.${HOST_REAL}\\/"`, `https:\\u002f\\u002f${HOST_REAL}`, `<a href="//${HOST_REAL}">`,
      `"site": "www.${HOST_REAL}"`, `"site": "${HOST_REAL_COM_TOPO}"`, `visite ${HOST_REAL_COM_TOPO}/cardapio`
    ]) {
      assert.deepEqual(acharDadoDeNegocio(texto).map((a) => a.tipo), ['site'], texto)
    }
  })

  it('acusa o host sem esquema em todo domínio de topo de site que a regra conhece', () => {
    for (const topo of ['dev', 'co', 'ai', 'xyz', 'tech', 'blog', 'art', 'eco', 'shop', 'app']) {
      assert.deepEqual(acharDadoDeNegocio(`"site": "${'padaria'}.${topo}"`).map((a) => a.tipo), ['site'], topo)
    }
  })

  it('acusa o que vem escondido por qualquer escape de JSON: \\uXXXX, \\" de JSON dentro de JSON e \\n', () => {
    const digitos = TELEFONE_REAL.replace(/\D/g, '')
    assert.deepEqual(acharDadoDeNegocio(`"t": "\\u0028${digitos.slice(0, 2)}\\u0029 ${digitos.slice(2, 7)}-${digitos.slice(7)}"`).map((a) => a.tipo), ['telefone'])
    assert.deepEqual(acharDadoDeNegocio(`"dados": "{\\"username\\": \\"${NOME_FORA}\\"}"`).map((a) => a.tipo), ['arroba'])
    assert.deepEqual(acharDadoDeNegocio(`"bio": "linha um\\nwww.${HOST_REAL}"`).map((a) => a.tipo), ['site'])
  })

  it('não acusa o host das imagens das plataformas', () => {
    assert.deepEqual(acharDadoDeNegocio('https://scontent-gru1-1.cdninstagram.com/v/x.jpg https://scontent.xx.fbcdn.net/y.jpg'), [])
  })

  it('o host sem esquema não confunde nome de arquivo, número nem host de plataforma', () => {
    assert.deepEqual(acharDadoDeNegocio('lista-pequena.txt bloco-posts.json versão 1.2.3 www.instagram.com exemplo-2.invalid'), [])
  })

  it('acusa código de post fora da lista, no JSON (com qualquer chave de código) e no link do post', () => {
    for (const texto of [
      `"code": "${CODIGO_REAL}"`, `"shortcode": "${CODIGO_REAL}"`, `https://www.instagram.com/p/${CODIGO_REAL}/`,
      `https:\\/\\/www.instagram.com\\/reel\\/${CODIGO_REAL}\\/`
    ]) {
      assert.deepEqual(acharDadoDeNegocio(texto).map((a) => a.tipo), ['código de post'], texto)
    }
    assert.deepEqual(acharDadoDeNegocio(`"code": "${CODIGOS_DE_POST[0]}"`), [])
  })

  it('acusa a coordenada, o nome, o endereço, o id e a categoria de lugar que não são inventados, pelo leitor do mapa', () => {
    const [molde] = lugaresDaFixtura('lista-pequena.txt')
    // um ponto no meio do Atlântico: fora da lista e de ninguém
    assert.deepEqual(acharLugarReal(paginaDeLista([variar(molde, { lat: -30.5, lng: -35.5 })])).map((a) => a.tipo), ['coordenada'])
    assert.deepEqual(acharLugarReal(paginaDeLista([variar(molde, { nome: TEXTO_FORA('Nome') })])).map((a) => a.tipo), ['nome'])
    assert.deepEqual(acharLugarReal(paginaDeLista([variar(molde, { id: `0x${'abc'}:0x${'def'}` })])).map((a) => a.tipo), ['id do lugar'])
    const limpa = paginaDeLista([molde])
    const endereco = lerResposta(limpa, 0).lugares[0].endereco
    assert.deepEqual(acharLugarReal(limpa.split(JSON.stringify(endereco)).join(JSON.stringify(TEXTO_FORA('Endereço')))).map((a) => a.tipo), ['endereço'])
    assert.deepEqual(acharLugarReal(limpa.split('"Padaria"').join(`"${TEXTO_FORA('Categoria')}"`)).map((a) => a.tipo), ['categoria'])
  })

  it('não acusa o lugar inventado, o lugar que é a própria cidade, nem o que não é resposta do mapa', () => {
    const [molde] = lugaresDaFixtura('lista-pequena.txt')
    const [lat, lng] = COORDENADAS[1].split(',').map(Number)
    assert.deepEqual(acharLugarReal(paginaDeLista([variar(molde, { lat, lng })])), [])
    assert.deepEqual(acharLugarReal(paginaDeLista([variar(molde, { lat, lng, nome: CIDADES[0] })])), [])
    assert.deepEqual(acharLugarReal('{"nao": "é resposta do mapa"}'), [])
  })

  it('diz a linha certa', () => {
    const [achado] = acharDadoDeNegocio(`um\ndois ${TELEFONE_REAL}\ntrês`)
    assert.equal(achado.linha, 2)
  })

  it('não acusa o que vem da lista de inventados', () => {
    const texto = [
      '(11) 90000-0007', '11900000008', '+5511900000009', '(11) 3000-0010', 'https://wa.me/5511900000011',
      `@${ARROBAS[3]}`, `@${ARROBAS[3]}_2`, `https://www.instagram.com/${ARROBAS[4]}/`, 'https://instagram.com/p/CexemploXYZ/',
      'https://www.facebook.com/sharer/sharer.php', 'contato@exemplo-3.invalid', 'dono@padaria.exemplo.invalid',
      'https://exemplo-3.invalid/contato', 'https:\\/\\/www.exemplo-4.invalid\\/', 'https://ssl.gstatic.com/x', 'https://www.google.com/maps/place/x'
    ].join('\n')
    assert.deepEqual(acharDadoDeNegocio(texto), [])
  })

  it('não acusa o que parece @ mas não é perfil: regra de CSS e chave de JSON-LD', () => {
    assert.deepEqual(acharDadoDeNegocio('@media (max-width: 600px) { a { color: red } }\n{"@context": "x", "@type": "Place"}'), [])
  })

  it('número que não é telefone brasileiro não acusa', () => {
    assert.deepEqual(acharDadoDeNegocio('{"id": 1234567890123, "lat": -23.5489, "total": 4521}'), [])
  })

  it('a varredura de fixturas olha os arquivos novos e acusa o plantado, conta os lugares e ignora a própria lista', async () => {
    const [molde] = lugaresDaFixtura('lista-pequena.txt')
    const [lat, lng] = COORDENADAS[1].split(',').map(Number)
    await comPasta(async (pasta) => {
      await criarRepositorio(pasta, {
        [LISTA_DOS_INVENTADOS]: `export const TELEFONES = ['${TELEFONE_REAL}']\n`,
        'testes/fixturas/boa.json': '{"nome": "Texto inventado 1"}\n',
        'testes/fixturas/mapa/lugar.txt': paginaDeLista([variar(molde, { lat, lng })]),
        'src/fora.mjs': `// ${TELEFONE_REAL} fora das fixturas não é desta regra\n`
      }, 'inicio')
      await writeFile(join(pasta, 'testes/fixturas/nova.json'), `{"zap": "${TELEFONE_REAL}"}\n`)
      const { arquivos, lugares, achados } = await varrerFixturas(pasta)
      assert.equal(arquivos, 3)
      assert.equal(lugares, 1)
      assert.deepEqual(achados, [{ onde: 'testes/fixturas/nova.json', tipo: 'telefone', linha: 1 }])
    })
  })
})

describe('dado de negócio nas fixturas: o projeto de verdade', () => {
  it('nenhuma fixtura tem telefone, @, link de perfil, e-mail, site, coordenada ou código de post fora da lista, e diz quantas leu', async (/** @type {any} */ t) => {
    const { arquivos, lugares, achados } = await varrerFixturas(RAIZ)
    t.diagnostic(`fixturas varridas: ${arquivos} (além da lista de inventados), lugares do mapa lidos: ${lugares}`)
    assert.ok(arquivos > 0, 'a varredura não olhou nenhuma fixtura')
    assert.ok(lugares >= LUGARES_NAS_FIXTURAS, `o leitor do mapa leu ${lugares} lugares nas fixturas, menos que os ${LUGARES_NAS_FIXTURAS} que elas têm`)
    assert.deepEqual(achados, [])
  })
})
