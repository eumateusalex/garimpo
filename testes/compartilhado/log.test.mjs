// O log deixa passar só a lista branca de chaves, e confere o valor de cada uma:
// telefone, @, e-mail, endereço de caminho e nome de negócio plantados nos dados
// não podem aparecer em linha nenhuma, nem nas chaves permitidas.
// Só dado inventado, da lista única (testes/fixturas/inventados.mjs).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { criarLog } from '../../src/compartilhado/privacidade/log.mjs'
import { ErroGarimpo } from '../../src/compartilhado/erros.mjs'
import { ARROBAS, DOMINIOS, EMAILS, NOMES, TELEFONES } from '../fixturas/inventados.mjs'

const INSTANTE = Date.UTC(2026, 10, 8, 12, 0, 0)
const ARROBA = ARROBAS[0]
const NOME = NOMES[0]
const TELEFONE = TELEFONES[1]
const DIGITOS = TELEFONE.replace(/\D/g, '')
const DOMINIO = DOMINIOS[0]
const PALAVRA_DO_NOME = NOME.split(' ')[0]

function novoLog (execId = 'exec-1') {
  /** @type {string[]} */
  const linhas = []
  const log = criarLog({ escrever: (l) => { linhas.push(l) }, execId, agora: () => INSTANTE })
  return { log, linhas, ultima: () => JSON.parse(linhas[linhas.length - 1]) }
}

const CHAVES_PERMITIDAS = [
  'negocioId', 'etapa', 'host', 'status', 'ms', 'tentativa', 'codigo', 'contagem', 'pausaAte'
]

// O que nunca pode sair, escrito de formas que um descuido de quem chama produziria.
const PLANTADOS = [
  TELEFONE,
  DIGITOS,
  `+55${DIGITOS}`,
  `55${DIGITOS}`,
  `@${ARROBA}`,
  EMAILS[0],
  `https://www.instagram.com/${ARROBA}/?ref=@${ARROBA}`,
  `https://${DOMINIO}/contato`,
  NOME,
  PALAVRA_DO_NOME,
  `${NOME} Ltda`,
  `C:\\Users\\${ARROBA}\\saida\\negocios.jsonl`,
  `/home/${ARROBA}/saida/negocios.jsonl`
]

// Os pedaços que denunciam o dado, procurados na saída inteira.
const DENUNCIAS = [
  DIGITOS.slice(2, 7), '@', ARROBA, PALAVRA_DO_NOME, NOME.split(' ')[1], 'negocios.jsonl',
  'contato', 'instagram', DOMINIO.split('.')[0]
]

describe('o formato da linha', () => {
  it('cada linha é um JSON com instante, nível, evento e execução', () => {
    const { log, linhas, ultima } = novoLog('exec-9')
    log.info('mapa.pagina')
    assert.equal(linhas.length, 1)
    assert.deepEqual(ultima(), {
      t: '2026-11-08T12:00:00.000Z',
      nivel: 'info',
      evento: 'mapa.pagina',
      execId: 'exec-9'
    })
  })

  it('os três níveis têm o nome certo', () => {
    const { log, linhas } = novoLog()
    log.info('a')
    log.aviso('b')
    log.erro('c')
    assert.deepEqual(linhas.map((l) => JSON.parse(l).nivel), ['info', 'aviso', 'erro'])
  })

  it('o instante vem do relógio injetado, e cada linha pergunta de novo', () => {
    /** @type {string[]} */
    const linhas = []
    let agora = INSTANTE
    const log = criarLog({ escrever: (l) => { linhas.push(l) }, execId: 'e1', agora: () => agora })
    log.info('a')
    agora += 1500
    log.info('b')
    assert.deepEqual(linhas.map((l) => JSON.parse(l).t), ['2026-11-08T12:00:00.000Z', '2026-11-08T12:00:01.500Z'])
  })

  it('sem campos nem chave descartada, a linha não tem `descartados`', () => {
    const { log, ultima } = novoLog()
    log.info('a', { host: 'maps.exemplo.invalid' })
    assert.equal('descartados' in ultima(), false)
  })

  it('a execução precisa ser um rótulo e o destino precisa ser uma função', () => {
    const escrever = () => {}
    for (const execId of ['Execução 1', '', 'a b', `@${ARROBA}`, 'EXEC']) {
      assert.throws(
        () => criarLog({ escrever, execId, agora: () => INSTANTE }),
        (/** @type {any} */ e) => e instanceof ErroGarimpo && e.codigo === 'ENTRADA_INVALIDA',
        `execId ${execId}`
      )
    }
    assert.throws(
      // @ts-expect-error destino fora do contrato, de propósito
      () => criarLog({ escrever: 'arquivo', execId: 'e1', agora: () => INSTANTE }),
      (/** @type {any} */ e) => e instanceof ErroGarimpo && e.codigo === 'ENTRADA_INVALIDA'
    )
  })
})

describe('a lista branca de chaves', () => {
  it('deixa passar cada chave permitida com valor bom', () => {
    const { log, ultima } = novoLog()
    /** @type {Record<string, any>} */
    const campos = {
      negocioId: 'lugar-0x94ce59:0x1a2b',
      etapa: 'mapa',
      host: 'www.exemplo-1.invalid',
      status: 429,
      ms: 812.5,
      tentativa: 2,
      codigo: 'bloqueio',
      contagem: 20,
      pausaAte: '2026-11-08T12:05:00.000Z'
    }
    log.aviso('pedido.falhou', campos)
    const linha = ultima()
    for (const chave of CHAVES_PERMITIDAS) assert.equal(linha[chave], campos[chave], chave)
    assert.equal('descartados' in linha, false)
  })

  it('o instante de pausa também vem como milissegundos', () => {
    const { log, ultima } = novoLog()
    log.aviso('host.pausado', { pausaAte: INSTANTE + 60000 })
    assert.equal(ultima().pausaAte, '2026-11-08T12:01:00.000Z')
  })

  it('descarta a chave fora da lista, com o nome que for, e conta', () => {
    const { log, ultima } = novoLog()
    log.info('a', {
      nome: 'rotulo', telefone: 'rotulo', arroba: 'rotulo', email: 'rotulo', url: 'maps.exemplo.invalid',
      endereco: 'rotulo', bio: 'rotulo', t: 'rotulo', nivel: 'rotulo', evento: 'rotulo', execId: 'rotulo',
      descartados: 0
    })
    const linha = ultima()
    assert.deepEqual(Object.keys(linha), ['t', 'nivel', 'evento', 'execId', 'descartados'])
    assert.equal(linha.nivel, 'info')
    assert.equal(linha.evento, 'a')
    assert.equal(linha.execId, 'exec-1')
    assert.equal(linha.t, '2026-11-08T12:00:00.000Z')
    assert.equal(linha.descartados, 12)
  })

  it('campos que não são um objeto simples não derrubam o log', () => {
    const { log, ultima } = novoLog()
    // @ts-expect-error campos fora do contrato, de propósito
    log.info('a', 'telefone')
    // @ts-expect-error campos fora do contrato, de propósito
    log.info('b', null)
    assert.equal(ultima().evento, 'b')
  })
})

describe('o valor de cada chave também se confere', () => {
  it('o nome do evento é um rótulo; o que não é vira evento_invalido', () => {
    const { log, linhas } = novoLog()
    for (const plantado of PLANTADOS) log.info(plantado)
    for (const l of linhas) {
      const linha = JSON.parse(l)
      assert.equal(linha.evento, 'evento_invalido')
      assert.equal(linha.descartados, 1)
    }
  })

  it('rótulo é minúsculo: maiúscula, espaço e acento ficam de fora', () => {
    const { log, ultima } = novoLog()
    log.info('a', { etapa: 'Mapa', codigo: 'BLOQUEIO', negocioId: 'ChIJabc123' })
    const linha = ultima()
    assert.equal(linha.descartados, 3)
    assert.equal('etapa' in linha, false)
    assert.equal('codigo' in linha, false)
    assert.equal('negocioId' in linha, false)
  })

  it('rótulo tem de 1 a 64 caracteres e só a-z, 0-9, ponto, dois-pontos, sublinhado e hífen', () => {
    const { log, ultima } = novoLog()
    log.info('a', { etapa: 'a'.repeat(64) })
    assert.equal(ultima().etapa, 'a'.repeat(64))
    log.info('a', { etapa: 'a'.repeat(65), codigo: '', negocioId: 'abc def', host: 'a.exemplo.invalid' })
    const linha = ultima()
    assert.equal(linha.descartados, 3)
    assert.equal(linha.host, 'a.exemplo.invalid')
  })

  it('número de telefone escrito só com dígitos não passa por rótulo', () => {
    const { log, ultima } = novoLog()
    log.info('a', { negocioId: '11900000001', etapa: '5511900000001', codigo: '1190000-0001' })
    const linha = ultima()
    assert.equal(linha.descartados, 3)
    assert.equal('negocioId' in linha, false)
  })

  it('telefone com uma letra colada na frente também não passa', () => {
    const { log, ultima } = novoLog()
    log.info('a', { negocioId: 'lugar-5511900000001', etapa: 'x11900000001', codigo: 'tel:11900000001' })
    const linha = ultima()
    assert.equal(linha.descartados, 3)
    assert.equal('negocioId' in linha, false)
  })

  it('um id com dígitos mas com letras e sem sequência de telefone passa', () => {
    const { log, ultima } = novoLog()
    log.info('a', { negocioId: 'lugar-0x94ce59:0x1a2b' })
    assert.equal(ultima().negocioId, 'lugar-0x94ce59:0x1a2b')
  })

  it('o host é só nome de host válido', () => {
    const { log, ultima } = novoLog()
    const ruins = [
      EMAILS[0], `https://${DOMINIO}/`, `${DOMINIO}/contato`,
      DOMINIO.toUpperCase(), PALAVRA_DO_NOME.toLowerCase(), '5511900000001', 'a..exemplo.invalid', '-a.exemplo.invalid',
      'a_b.exemplo.invalid', 'a.exemplo.invalid?x=1', 'a b.exemplo.invalid', '(11) 90000-0001',
      `${'a'.repeat(64)}.exemplo.invalid`, '11.90000.0001', '999.1.1.1'
    ]
    for (const host of ruins) {
      log.info('a', { host })
      const linha = ultima()
      assert.equal('host' in linha, false, host)
      assert.equal(linha.descartados, 1, host)
    }
    for (const host of ['exemplo-1.invalid', 'maps.exemplo.invalid', 'localhost', '127.0.0.1', '127.0.0.1:8080']) {
      log.info('a', { host })
      assert.equal(ultima().host, host)
    }
  })

  it('número é número finito dentro de uma faixa que não cabe telefone', () => {
    const { log, ultima } = novoLog()
    const ruins = {
      status: [11900000001, 99, 600, 429.5, NaN, Infinity, '429', null, {}, [429]],
      ms: [-1, NaN, Infinity, 11900000001, '10', true],
      tentativa: [-1, 1.5, 21, 11900000001, NaN, '2'],
      contagem: [-1, 1.5, 1000001, 11900000001, 1130000007, NaN, '20']
    }
    for (const [chave, valores] of Object.entries(ruins)) {
      for (const valor of valores) {
        log.info('a', { [chave]: valor })
        const linha = ultima()
        assert.equal(chave in linha, false, `${chave} ${String(valor)}`)
        assert.equal(linha.descartados, 1, `${chave} ${String(valor)}`)
      }
    }
    log.info('a', { status: 100, ms: 0, tentativa: 0, contagem: 0 })
    assert.deepEqual(
      [ultima().status, ultima().ms, ultima().tentativa, ultima().contagem],
      [100, 0, 0, 0]
    )
    log.info('a', { status: 599, ms: 100000000, tentativa: 20, contagem: 1000000 })
    assert.deepEqual(
      [ultima().status, ultima().ms, ultima().tentativa, ultima().contagem],
      [599, 100000000, 20, 1000000]
    )
  })

  it('o instante de pausa é ISO em UTC ou milissegundos plausíveis', () => {
    const { log, ultima } = novoLog()
    for (const ruim of ['amanha', '2026-11-08', '2026-11-08T12:00:00-03:00', '(11) 90000-0001', 11900000001, 5, NaN, {}]) {
      log.info('a', { pausaAte: ruim })
      assert.equal('pausaAte' in ultima(), false, String(ruim))
    }
  })

  it('o que não é texto nem número não passa', () => {
    const { log, ultima } = novoLog()
    log.info('a', { negocioId: { a: 'lugar-1' }, etapa: ['mapa'], host: () => 'a.exemplo.invalid', codigo: null, status: undefined })
    const linha = ultima()
    assert.equal(linha.descartados, 5)
    for (const chave of CHAVES_PERMITIDAS) assert.equal(chave in linha, false, chave)
  })
})

describe('dado pessoal plantado não sai', () => {
  it('em nenhuma chave, permitida ou não, e em nenhum nível', () => {
    const { log, linhas } = novoLog()
    const chaves = [...CHAVES_PERMITIDAS, 'nome', 'telefone', 'arroba', 'email', 'url', 'endereco', 'bio', 'dados']
    for (const nivel of /** @type {const} */ (['info', 'aviso', 'erro'])) {
      for (const plantado of PLANTADOS) {
        /** @type {Record<string, unknown>} */
        const campos = {}
        for (const chave of chaves) campos[chave] = plantado
        campos.aninhado = { telefone: plantado, lista: [plantado] }
        campos.lista = [plantado]
        log[nivel](`teste.${nivel}`, campos)
      }
    }
    assert.equal(linhas.length, 3 * PLANTADOS.length)
    const saida = linhas.join('\n')
    for (const denuncia of DENUNCIAS) {
      assert.equal(saida.includes(denuncia), false, `"${denuncia}" apareceu no log`)
    }
  })

  it('a conta de descartados bate com o que foi plantado', () => {
    const { log, linhas } = novoLog()
    const chaves = [...CHAVES_PERMITIDAS, 'nome', 'telefone', 'arroba', 'email']
    for (const plantado of PLANTADOS) {
      /** @type {Record<string, unknown>} */
      const campos = {}
      for (const chave of chaves) campos[chave] = plantado
      log.info('a', campos)
    }
    for (const l of linhas) {
      const linha = JSON.parse(l)
      assert.equal(linha.descartados, chaves.length, l)
      for (const chave of CHAVES_PERMITIDAS) assert.equal(chave in linha, false, chave)
    }
  })

  it('a execução com o nome certo e o dado plantado, junto, sai só com o que é seguro', () => {
    const { log, ultima } = novoLog()
    log.erro('pedido.falhou', {
      host: 'maps.exemplo.invalid',
      status: 429,
      nome: NOME,
      telefone: TELEFONE,
      negocioId: `@${ARROBA}`
    })
    assert.deepEqual(ultima(), {
      t: '2026-11-08T12:00:00.000Z',
      nivel: 'erro',
      evento: 'pedido.falhou',
      execId: 'exec-1',
      host: 'maps.exemplo.invalid',
      status: 429,
      descartados: 3
    })
  })
})
