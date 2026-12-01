// O anonimizador de capturas: troca todo texto e todo número de uma resposta por
// um valor inventado, mantendo a forma, para a fixtura poder entrar no Git. O
// que se prova aqui é o que importa para o Git: nenhum valor de entrada sobra na
// saída, e telefone e @ saem da lista de inventados. Os dados de entrada também
// são inventados (da lista), então o teste exige que a saída seja outra coisa.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { anonimizar } from '../../scripts/anonimizar.mjs'
import { comPasta } from '../auxiliares/pasta.mjs'
import { erroGarimpo } from '../auxiliares/falsos.mjs'
import { ARROBAS, FIXOS, NOMES, TELEFONES, TELEFONES_DIGITOS } from '../fixturas/inventados.mjs'

const executar = promisify(execFile)
const SCRIPT = fileURLToPath(new URL('../../scripts/anonimizar.mjs', import.meta.url))

/** @param {any} valor @returns {any[]} */
function escalares (valor) {
  if (Array.isArray(valor)) return valor.flatMap(escalares)
  if (valor !== null && typeof valor === 'object') return Object.values(valor).flatMap(escalares)
  return [valor]
}

/** A chave que distingue o número 4 do texto "4". @param {any} v */
const chave = (v) => `${typeof v}:${v}`

/** O desenho do dado sem os valores: chaves, tamanhos e tipos. @param {any} valor @returns {any} */
function forma (valor) {
  if (Array.isArray(valor)) return valor.map(forma)
  if (valor !== null && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, forma(v)]))
  }
  return valor === null ? 'null' : typeof valor
}

/** Uma resposta com a forma de uma captura de mapa: listas aninhadas, texto, número, link, telefone e @. */
function captura () {
  return {
    consulta: 'sapataria zona norte',
    paginas: [
      {
        lugares: [
          [
            'ChIJexemploA1', NOMES[0], [-23.5489, -46.6388], 4.6, 213,
            'Rua Exemplo, 100, Bairro Exemplo', TELEFONES[60], `https://www.instagram.com/${ARROBAS[10]}/`,
            'https://www.exemplo-77.invalid/fale-conosco?utm_origem=mapa#topo', true, null
          ],
          [
            'ChIJexemploA2', NOMES[1], [-23.5601, -46.6502], 3.9, 87,
            'Rua Exemplo, 200, Bairro Exemplo', FIXOS[61], `@${ARROBAS[11]}`,
            'https://www.facebook.com/exemplo.pagina.77', false, null
          ]
        ]
      }
    ],
    total: 2,
    contato: { email: 'dono@exemplo-88.invalid', zap: `https://wa.me/55${TELEFONES[62].replace(/\D/g, '')}` }
  }
}

describe('o que a saída guarda da entrada', () => {
  it('mantém a forma: as mesmas chaves, listas do mesmo tamanho e os mesmos tipos', () => {
    assert.deepEqual(forma(anonimizar(captura())), forma(captura()))
  })

  it('nenhum valor de entrada sobra na saída', () => {
    const entrada = escalares(captura()).filter((v) => typeof v === 'string' || typeof v === 'number')
    const saida = new Set(escalares(anonimizar(captura())).map(chave))
    for (const v of entrada) assert.equal(saida.has(chave(v)), false, `sobrou ${chave(v)}`)
  })

  it('nem pedaço de texto de entrada aparece no texto da saída', () => {
    const saida = JSON.stringify(anonimizar(captura()))
    const pedacos = escalares(captura())
      .filter((v) => typeof v === 'string' && v.length >= 6)
      .flatMap((v) => String(v).split(/[\s/?#]+/).filter((p) => p.length >= 6))
    for (const p of pedacos) {
      if (['https:', 'www.instagram.com', 'www.facebook.com', 'wa.me', 'Exemplo,', 'Bairro'].includes(p)) continue
      assert.equal(saida.includes(p), false, `sobrou o pedaço ${p}`)
    }
  })

  it('não altera o que recebeu', () => {
    const entrada = captura()
    anonimizar(entrada)
    assert.deepEqual(entrada, captura())
  })

  it('booleano e nulo ficam como estão', () => {
    assert.deepEqual(anonimizar([true, false, null]), [true, false, null])
  })

  it('texto vazio e só de espaços ficam como estão: não guardam nada', () => {
    assert.deepEqual(anonimizar(['', '  ']), ['', '  '])
  })

  it('um valor solto, sem lista nem objeto, também se troca', () => {
    assert.match(anonimizar(NOMES[3]), /^Texto inventado \d+$/)
    assert.notEqual(anonimizar(1234), 1234)
  })
})

describe('telefone', () => {
  const entrada = [TELEFONES[40], FIXOS[41], TELEFONES[42].replace(/\D/g, ''), `+55${TELEFONES[43].replace(/\D/g, '')}`]

  it('celular e fixo saem da lista de inventados, e diferentes do que entrou', () => {
    const [celular, fixo] = anonimizar(entrada)
    assert.ok(TELEFONES.includes(celular), celular)
    assert.ok(FIXOS.includes(fixo), fixo)
    assert.notEqual(celular, entrada[0])
    assert.notEqual(fixo, entrada[1])
  })

  it('a forma se mantém: com máscara, só dígitos, com 55 e com mais', () => {
    const [mascara, , digitos, e164] = anonimizar([TELEFONES[40], FIXOS[41], entrada[2], entrada[3]])
    assert.match(mascara, /^\(\d{2}\) \d{5}-\d{4}$/)
    assert.match(digitos, /^\d{11}$/)
    assert.ok(TELEFONES_DIGITOS.has(digitos))
    assert.match(e164, /^\+55\d{11}$/)
    assert.ok(TELEFONES_DIGITOS.has(e164.slice(3)))
  })

  it('o mesmo número vira sempre o mesmo, e números diferentes viram diferentes', () => {
    const saida = anonimizar([TELEFONES[40], TELEFONES[41], TELEFONES[40]])
    assert.equal(saida[0], saida[2])
    assert.notEqual(saida[0], saida[1])
  })

  it('o número que sai nunca é um dos que entraram, mesmo todos sendo da lista', () => {
    const todos = Array.from({ length: 30 }, (_, i) => TELEFONES[i])
    const saida = anonimizar(todos)
    for (const s of saida) assert.equal(todos.includes(s), false, s)
    assert.equal(new Set(saida).size, 30, 'sem repetir entre si')
  })

  it('o mesmo número escrito de formas diferentes não vira dois inventados diferentes sem forma', () => {
    const saida = anonimizar([TELEFONES[44], TELEFONES[44].replace(/\D/g, '')])
    assert.equal(saida[0].replace(/\D/g, ''), saida[1])
  })

  it('mais números do que a lista tem é erro claro, não repetição', () => {
    const muitos = Array.from({ length: 101 }, (_, i) => `(21) 9${String(i).padStart(4, '0')}-1111`)
    assert.throws(() => anonimizar(muitos), erroGarimpo('ENTRADA_INVALIDA'))
  })

  it('número que não prova ser telefone é texto comum', () => {
    assert.match(anonimizar('12345'), /^Texto inventado \d+$/)
  })

  it('telefone no meio de uma frase some junto com a frase', () => {
    const saida = anonimizar(`Ligue para ${TELEFONES[45]} hoje`)
    assert.match(saida, /^Texto inventado \d+$/)
  })
})

describe('@ e links', () => {
  it('o @ vira um inventado, com o arroba na frente, e o mesmo @ vira sempre o mesmo', () => {
    const saida = anonimizar([`@${ARROBAS[12]}`, `@${ARROBAS[13]}`, `@${ARROBAS[12]}`])
    assert.match(saida[0], /^@exemplo_[a-z]+(_\d+)?$/)
    assert.equal(saida[0], saida[2])
    assert.notEqual(saida[0], saida[1])
    assert.notEqual(saida[0], `@${ARROBAS[12]}`)
  })

  it('o link de perfil guarda o host e troca o @', () => {
    const [saida] = anonimizar([`https://www.instagram.com/${ARROBAS[14]}/`])
    assert.match(saida, /^https:\/\/www\.instagram\.com\/exemplo_[a-z]+(_\d+)?\/$/)
    assert.equal(saida.includes(ARROBAS[14]), false)
  })

  it('o mesmo @ no texto e no link vira o mesmo inventado', () => {
    const [arroba, link] = anonimizar([`@${ARROBAS[15]}`, `https://instagram.com/${ARROBAS[15]}`])
    assert.equal(link.endsWith(arroba.slice(1)), true)
  })

  it('caminho de publicação do Instagram não é perfil: o tipo do caminho fica', () => {
    const [saida] = anonimizar(['https://www.instagram.com/p/CexemploXYZ1/'])
    assert.match(saida, /^https:\/\/www\.instagram\.com\/p\/trecho-\d+\/$/)
  })

  it('o link do WhatsApp leva o número para um telefone inventado', () => {
    const [saida] = anonimizar([`https://wa.me/55${TELEFONES[46].replace(/\D/g, '')}`])
    const numero = saida.replace('https://wa.me/55', '')
    assert.ok(TELEFONES_DIGITOS.has(numero), saida)
    assert.notEqual(numero, TELEFONES[46].replace(/\D/g, ''))
  })

  it('tel: e mailto: se trocam e guardam o esquema', () => {
    const [tel, mail] = anonimizar([`tel:+55${TELEFONES[47].replace(/\D/g, '')}`, 'mailto:dono@exemplo-90.invalid'])
    assert.match(tel, /^tel:\+55\d{11}$/)
    assert.ok(TELEFONES_DIGITOS.has(tel.slice(7)))
    assert.match(mail, /^mailto:contato@exemplo-\d+\.invalid$/)
  })

  it('o e-mail vira um inventado, e o mesmo domínio vira o mesmo domínio', () => {
    const [a, b, c] = anonimizar(['dono@exemplo-91.invalid', 'vendas@exemplo-91.invalid', 'x@exemplo-92.invalid'])
    assert.match(a, /^contato@exemplo-\d+\.invalid$/)
    assert.equal(a.split('@')[1], b.split('@')[1])
    assert.notEqual(a.split('@')[1], c.split('@')[1])
  })
})

describe('hosts', () => {
  const PUBLICOS = [
    'https://www.instagram.com/p/', 'https://facebook.com/exemplo', 'https://wa.me/', 'https://maps.google.com/maps',
    'https://www.google.com/maps/place', 'https://lh3.gstatic.com/img'
  ]

  it('o host público é mantido, com os subdomínios', () => {
    for (const url of PUBLICOS) {
      const [saida] = anonimizar([url])
      const host = new URL(url).host
      assert.equal(new URL(saida).host, host, url)
    }
  })

  it('o host privado vira exemplo-N.invalid, e o mesmo host vira sempre o mesmo', () => {
    const [a, b, c] = anonimizar([
      'https://www.exemplo-93.invalid/', 'http://exemplo-93.invalid/servicos', 'https://exemplo-94.invalid/'
    ])
    assert.match(a, /^https:\/\/www\.exemplo-\d+\.invalid\/$/)
    assert.equal(new URL(a).host.replace('www.', ''), new URL(b).host)
    assert.notEqual(new URL(a).host, new URL(c).host)
    assert.ok(b.startsWith('http://'), 'o esquema fica')
  })

  it('caminho, consulta e âncora do link privado não sobram', () => {
    const [saida] = anonimizar(['https://exemplo-95.invalid/menu/almoco?cupom=ABC123#topo'])
    assert.equal(/almoco|menu|ABC123|topo|cupom/.test(saida), false, saida)
    assert.match(saida, /^https:\/\/exemplo-\d+\.invalid\/trecho-\d+\/trecho-\d+$/)
  })

  it('endereço sem esquema também se reconhece', () => {
    const [saida] = anonimizar(['www.exemplo-96.invalid/contato'])
    assert.match(saida, /^www\.exemplo-\d+\.invalid\/trecho-\d+$/)
  })

  it('o domínio que sai nunca é um dos que entraram', () => {
    const entrada = Array.from({ length: 12 }, (_, i) => `https://exemplo-${i + 1}.invalid/`)
    const saida = anonimizar(entrada)
    for (const s of saida) assert.equal(entrada.includes(s), false, s)
  })
})

describe('texto livre', () => {
  it('vira "Texto inventado N", e o mesmo texto vira sempre o mesmo', () => {
    const saida = anonimizar([NOMES[5], NOMES[6], NOMES[5]])
    assert.match(saida[0], /^Texto inventado \d+$/)
    assert.equal(saida[0], saida[2])
    assert.notEqual(saida[0], saida[1])
  })

  it('o texto que sai nunca é um dos que entraram', () => {
    const saida = anonimizar(['Texto inventado 1', 'Texto inventado 2', NOMES[7]])
    assert.equal(saida[2].startsWith('Texto inventado'), true)
    assert.equal(['Texto inventado 1', 'Texto inventado 2'].includes(saida[2]), false)
  })
})

describe('números', () => {
  it('o inteiro mantém o sinal e a quantidade de dígitos, e muda', () => {
    const entrada = [7, 42, 213, 98765, 123456789012, -15, -3024]
    const saida = anonimizar(entrada)
    entrada.forEach((n, i) => {
      assert.ok(Number.isInteger(saida[i]), String(saida[i]))
      assert.equal(Math.sign(saida[i]), Math.sign(n), `${n}`)
      assert.equal(String(Math.abs(saida[i])).length, String(Math.abs(n)).length, `${n} → ${saida[i]}`)
      assert.notEqual(saida[i], n)
    })
  })

  it('o decimal mantém o sinal, a parte inteira com os mesmos dígitos e as casas decimais', () => {
    const entrada = [4.6, -23.5489, -46.6388, 3.25, 118.125]
    const saida = anonimizar(entrada)
    entrada.forEach((n, i) => {
      const [inteiroEntra, casasEntra = ''] = String(Math.abs(n)).split('.')
      const [inteiroSai, casasSai = ''] = String(Math.abs(saida[i])).split('.')
      assert.equal(Math.sign(saida[i]), Math.sign(n))
      assert.equal(inteiroSai.length, inteiroEntra.length, `${n} → ${saida[i]}`)
      assert.ok(casasSai.length <= casasEntra.length && casasSai.length >= 1, `${n} → ${saida[i]}`)
      assert.notEqual(saida[i], n)
    })
  })

  it('o mesmo número vira sempre o mesmo, e números diferentes viram diferentes', () => {
    const saida = anonimizar([2024, 2025, 2024])
    assert.equal(saida[0], saida[2])
    assert.notEqual(saida[0], saida[1])
  })

  it('o número que sai nunca é um dos que entraram', () => {
    const entrada = Array.from({ length: 40 }, (_, i) => 100 + i)
    const saida = anonimizar(entrada)
    for (const s of saida) assert.equal(entrada.includes(s), false, String(s))
  })

  it('só um dígito também muda', () => {
    for (const n of [0, 1, 5, 9]) assert.notEqual(anonimizar([n])[0], n)
  })

  it('quando não sobra número do mesmo tamanho, cresce um dígito em vez de falhar', () => {
    const entrada = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    const saida = anonimizar(entrada)
    assert.equal(new Set(saida).size, 9)
    for (const s of saida) assert.ok(!entrada.includes(s) && s >= 10, String(s))
  })

  it('o inteiro positivo nunca vira zero nem negativo, qualquer que seja a semente', () => {
    for (let i = 0; i < 300; i += 1) {
      const [saida] = anonimizar([5], { semente: `s${i}` })
      assert.ok(saida >= 1 && saida <= 9, `semente s${i} → ${saida}`)
    }
  })

  it('o decimal nunca perde uma casa por terminar em zero, qualquer que seja a semente', () => {
    for (let i = 0; i < 300; i += 1) {
      const [saida] = anonimizar([4.6, 3.25], { semente: `s${i}` })
      assert.equal(String(saida).split('.')[1]?.length, 1, `semente s${i} → ${saida}`)
    }
  })
})

describe('manter e semente', () => {
  it('o que está em `manter` fica, texto ou número, e o resto muda', () => {
    const saida = anonimizar(['"resultados":', 'comum', 4, 5], { manter: ['"resultados":', 4] })
    assert.equal(saida[0], '"resultados":')
    assert.equal(saida[2], 4)
    assert.notEqual(saida[1], 'comum')
    assert.notEqual(saida[3], 5)
  })

  it('a mesma semente dá a mesma saída; outra semente dá outra', () => {
    const a = anonimizar(captura(), { semente: 'um' })
    assert.deepEqual(a, anonimizar(captura(), { semente: 'um' }))
    assert.notDeepEqual(a, anonimizar(captura(), { semente: 'dois' }))
  })

  it('a semente muda o telefone e o número, não só um deles', () => {
    const entrada = [TELEFONES[50], 12345, `@${ARROBAS[16]}`]
    const a = anonimizar(entrada, { semente: 'um' })
    const b = anonimizar(entrada, { semente: 'dois' })
    assert.notEqual(a[0], b[0])
    assert.notEqual(a[1], b[1])
    assert.notEqual(a[2], b[2])
  })
})

describe('a linha de comando', () => {
  it('lê o arquivo, grava a saída anonimizada e diz só as contagens', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'captura.json')
      const saida = join(pasta, 'fixtura.json')
      await writeFile(entrada, JSON.stringify(captura()))
      const { stdout } = await executar(process.execPath, [SCRIPT, entrada, saida])
      const anonimo = JSON.parse(await readFile(saida, 'utf8'))
      assert.deepEqual(forma(anonimo), forma(captura()))
      const sobra = new Set(escalares(anonimo).map(chave))
      for (const v of escalares(captura())) {
        if (typeof v === 'string' || typeof v === 'number') assert.equal(sobra.has(chave(v)), false, chave(v))
      }
      assert.match(stdout, /\d+ textos?/)
      assert.match(stdout, /\d+ números?/)
      for (const v of escalares(captura())) {
        if (typeof v === 'string' && v.length > 4) assert.equal(stdout.includes(v), false, 'a saída de tela vazou um valor')
      }
    })
  })

  it('a resposta do mapa, com o prefixo antes do JSON, sai anonimizada e com o mesmo prefixo, numa linha', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'captura.txt')
      const saida = join(pasta, 'fixtura.txt')
      await writeFile(entrada, `)]}'\n${JSON.stringify(captura())}`)
      await executar(process.execPath, [SCRIPT, entrada, saida])
      const texto = await readFile(saida, 'utf8')
      assert.ok(texto.startsWith(")]}'\n"), 'o prefixo do mapa se perdeu')
      const corpo = texto.slice(")]}'\n".length)
      assert.equal(corpo.includes('\n'), false, 'o JSON do mapa volta numa linha só')
      const anonimo = JSON.parse(corpo)
      assert.deepEqual(forma(anonimo), forma(captura()))
      const sobra = new Set(escalares(anonimo).map(chave))
      for (const v of escalares(captura())) {
        if (typeof v === 'string' || typeof v === 'number') assert.equal(sobra.has(chave(v)), false, chave(v))
      }
    })
  })

  it('o prefixo sem quebra de linha também se reconhece', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'a.txt')
      await writeFile(entrada, ")]}'[\"comum\"]")
      await executar(process.execPath, [SCRIPT, entrada, join(pasta, 'b.txt')])
      const texto = await readFile(join(pasta, 'b.txt'), 'utf8')
      assert.ok(texto.startsWith(")]}'"))
      assert.notDeepEqual(JSON.parse(texto.slice(4)), ['comum'])
    })
  })

  it('--manter guarda os valores que a pessoa indicou', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'a.json')
      const saida = join(pasta, 'b.json')
      await writeFile(entrada, JSON.stringify(['"resultados":', 'comum', 7]))
      await executar(process.execPath, [SCRIPT, entrada, saida, '--manter', '"resultados":,7'])
      const anonimo = JSON.parse(await readFile(saida, 'utf8'))
      assert.equal(anonimo[0], '"resultados":')
      assert.equal(anonimo[2], 7)
      assert.notEqual(anonimo[1], 'comum')
    })
  })

  it('--semente muda a saída', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'a.json')
      await writeFile(entrada, JSON.stringify([TELEFONES[51], 123456]))
      await executar(process.execPath, [SCRIPT, entrada, join(pasta, 'b.json'), '--semente', 'x'])
      await executar(process.execPath, [SCRIPT, entrada, join(pasta, 'c.json'), '--semente', 'y'])
      assert.notEqual(await readFile(join(pasta, 'b.json'), 'utf8'), await readFile(join(pasta, 'c.json'), 'utf8'))
    })
  })

  it('sem os dois caminhos, mostra o uso e sai com 2', async () => {
    await assert.rejects(executar(process.execPath, [SCRIPT]), (/** @type {any} */ e) =>
      e.code === 2 && /uso:/i.test(e.stderr))
  })

  it('recusa gravar por cima da entrada: a captura original se perderia', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'a.json')
      await writeFile(entrada, '[1]')
      await assert.rejects(executar(process.execPath, [SCRIPT, entrada, entrada]), (/** @type {any} */ e) => e.code === 2)
      assert.equal(await readFile(entrada, 'utf8'), '[1]')
    })
  })

  it('JSON inválido sai com 1 e não grava nada', async () => {
    await comPasta(async (pasta) => {
      const entrada = join(pasta, 'a.json')
      const saida = join(pasta, 'b.json')
      await writeFile(entrada, '{"cortado": ')
      await assert.rejects(executar(process.execPath, [SCRIPT, entrada, saida]), (/** @type {any} */ e) =>
        e.code === 1 && /JSON/.test(e.stderr))
      await assert.rejects(readFile(saida, 'utf8'), { code: 'ENOENT' })
    })
  })

  it('arquivo que não existe sai com 1 e diz qual', async () => {
    await comPasta(async (pasta) => {
      await assert.rejects(executar(process.execPath, [SCRIPT, join(pasta, 'nao-existe.json'), join(pasta, 'b.json')]),
        (/** @type {any} */ e) => e.code === 1 && /nao-existe\.json/.test(e.stderr))
    })
  })
})
