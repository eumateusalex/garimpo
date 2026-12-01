// Testes da base compartilhada: erro tipado, telefone, @, URL e semelhança.
// Só dado inventado: telefones da faixa (11) 90000-00NN e (11) 3000-00NN,
// @ no formato exemplo_<palavra> e domínios *.exemplo.invalid.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { ErroGarimpo, CODIGOS } from '../../src/compartilhado/erros.mjs'
import { normalizarTelefone } from '../../src/compartilhado/telefone.mjs'
import { normalizarArroba } from '../../src/compartilhado/arroba.mjs'
import { normalizarUrl, tipoDeSite, hostDe, ehEnderecoInterno } from '../../src/compartilhado/url.mjs'
import { semelhanca, semAcento } from '../../src/compartilhado/texto.mjs'
import { NOMES } from '../fixturas/inventados.mjs'

describe('erro tipado', () => {
  it('carrega o código e o detalhe, e é um Error', () => {
    const erro = new ErroGarimpo(CODIGOS.BLOQUEIO, 'fonte bloqueada', { host: 'a.exemplo.invalid' })
    assert.ok(erro instanceof Error)
    assert.equal(erro.name, 'ErroGarimpo')
    assert.equal(erro.codigo, 'BLOQUEIO')
    assert.deepEqual(erro.detalhe, { host: 'a.exemplo.invalid' })
    assert.equal(erro.message, 'fonte bloqueada')
  })

  it('tem os quatro códigos do contrato', () => {
    assert.deepEqual(
      Object.keys(CODIGOS).sort(),
      ['BLOQUEIO', 'ENTRADA_INVALIDA', 'FORMATO_MUDOU', 'TRAVADO']
    )
  })

  it('recusa código que não é do contrato', () => {
    assert.throws(() => new ErroGarimpo('QUALQUER', 'x'), TypeError)
  })

  it('a mensagem nunca leva telefone, @ nem e-mail', () => {
    const erro = new ErroGarimpo(
      CODIGOS.ENTRADA_INVALIDA,
      'falhou com (11) 90000-0001, @exemplo_padaria e contato@padaria.exemplo.invalid'
    )
    assert.doesNotMatch(erro.message, /90000/)
    assert.doesNotMatch(erro.message, /@/)
    assert.doesNotMatch(erro.message, /exemplo_padaria/)
    assert.match(erro.message, /falhou com/)
  })
})

describe('telefone brasileiro', () => {
  const casosBons = [
    ['(11) 90000-0001', '+5511900000001'],
    ['11900000002', '+5511900000002'],
    ['+55 11 90000-0003', '+5511900000003'],
    ['55 (11) 90000-0004', '+5511900000004'],
    ['011 90000-0005', '+5511900000005'],
    ['0 15 11 90000-0006', '+5511900000006'],
    ['(11) 3000-0007', '+551130000007'],
    ['+55 (11) 3000-0008', '+551130000008'],
    ['011 3000-0009', '+551130000009']
  ]
  for (const [cru, e164] of casosBons) {
    it(`normaliza ${cru}`, () => {
      assert.deepEqual(normalizarTelefone(cru), { e164, cru, normalizado: true })
    })
  }

  const casosRuins = [
    ['sem DDD, celular', '90000-0010'],
    ['sem DDD, fixo', '3000-0011'],
    ['0800', '0800 123 4567'],
    ['curto', '1234'],
    ['vazio', ''],
    ['sem dígito', 'telefone'],
    ['DDD que não existe', '(10) 90000-0012'],
    ['de outro país', '+1 415 555 0100'],
    ['celular sem o 9', '(11) 80000-0013'],
    ['fixo que começa com 6', '(11) 6000-0014'],
    ['comprido demais', '551190000001234']
  ]
  for (const [nome, cru] of casosRuins) {
    it(`não normaliza: ${nome}`, () => {
      assert.deepEqual(normalizarTelefone(cru), { e164: null, cru, normalizado: false })
    })
  }

  it('o que não é texto não normaliza e não derruba', () => {
    // @ts-expect-error entrada fora do contrato, de propósito
    assert.deepEqual(normalizarTelefone(null), { e164: null, cru: '', normalizado: false })
  })
})

describe('@ do Instagram', () => {
  const bons = [
    ['@exemplo_padaria', 'exemplo_padaria'],
    ['exemplo_padaria', 'exemplo_padaria'],
    ['  @Exemplo_Padaria  ', 'exemplo_padaria'],
    ['https://www.instagram.com/exemplo_padaria/', 'exemplo_padaria'],
    ['http://instagram.com/Exemplo_Padaria', 'exemplo_padaria'],
    ['instagram.com/exemplo_padaria?igsh=abc123', 'exemplo_padaria'],
    ['www.instagram.com/exemplo_padaria/#topo', 'exemplo_padaria'],
    ['https://instagram.com/exemplo.padaria/reels/', 'exemplo.padaria'],
    ['exemplo.padaria2', 'exemplo.padaria2']
  ]
  for (const [entrada, saida] of bons) {
    it(`aceita ${entrada}`, () => assert.equal(normalizarArroba(entrada), saida))
  }

  const ruins = [
    ...['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'about', 'legal']
      .map((c) => [`caminho que não é perfil: ${c}`, `https://www.instagram.com/${c}/abc123/`]),
    ['o próprio domínio da rede', 'https://www.instagram.com/'],
    ['de outro site', 'https://exemplo.exemplo.invalid/exemplo_padaria'],
    ['vazio', ''],
    ['só o arroba', '@'],
    ['com espaço', 'exemplo padaria'],
    ['com acento', 'exemplo_lójá'],
    ['31 caracteres', 'a'.repeat(31)],
    ['ponto no fim', 'exemplo_padaria.'],
    ['e-mail', 'contato@exemplo.exemplo.invalid']
  ]
  for (const [nome, entrada] of ruins) {
    it(`recusa: ${nome}`, () => assert.equal(normalizarArroba(entrada), null))
  }

  it('aceita 30 caracteres e recusa o que não é texto', () => {
    assert.equal(normalizarArroba('a'.repeat(30)), 'a'.repeat(30))
    // @ts-expect-error entrada fora do contrato, de propósito
    assert.equal(normalizarArroba(undefined), null)
  })
})

describe('URL e tipo de site', () => {
  it('acrescenta https quando falta e tira o fragmento', () => {
    assert.equal(normalizarUrl('padaria.exemplo.invalid'), 'https://padaria.exemplo.invalid/')
    assert.equal(normalizarUrl('http://padaria.exemplo.invalid/contato#topo'), 'http://padaria.exemplo.invalid/contato')
    assert.equal(normalizarUrl('  //padaria.exemplo.invalid/a '), 'https://padaria.exemplo.invalid/a')
  })

  const recusadas = [
    ['esquema que não é http', 'ftp://padaria.exemplo.invalid'],
    ['mailto', 'mailto:contato@padaria.exemplo.invalid'],
    ['javascript', 'javascript:alert(1)'],
    ['host sem ponto', 'http://localhost/abc'],
    ['host sem ponto e com porta', 'localhost:3000'],
    ['com usuário e senha', 'https://usuario:senha@padaria.exemplo.invalid/'],
    ['vazia', ''],
    ['com espaço no host', 'https://padaria exemplo.invalid']
  ]
  for (const [nome, entrada] of recusadas) {
    it(`recusa: ${nome}`, () => assert.equal(normalizarUrl(entrada), null))
  }

  it('o host vem minúsculo e sem www', () => {
    assert.equal(hostDe('https://WWW.Padaria.Exemplo.invalid/x'), 'padaria.exemplo.invalid')
    assert.equal(hostDe('padaria.exemplo.invalid'), 'padaria.exemplo.invalid')
    assert.equal(hostDe('ftp://x.exemplo.invalid'), null)
  })

  const tipos = [
    ['https://www.instagram.com/exemplo_padaria/', 'instagram'],
    ['instagram.com/exemplo_padaria', 'instagram'],
    ['https://m.facebook.com/exemplo', 'facebook'],
    ['https://pt-br.facebook.com/exemplo', 'facebook'],
    ['https://fb.me/exemplo', 'facebook'],
    ['https://wa.me/5511900000001', 'whatsapp'],
    ['https://api.whatsapp.com/send?phone=5511900000001', 'whatsapp'],
    ['https://linktr.ee/exemplo_padaria', 'links'],
    ['https://beacons.ai/exemplo_padaria', 'links'],
    ['https://www.tiktok.com/@exemplo_padaria', 'outro'],
    ['https://youtu.be/abc', 'outro'],
    ['https://padaria.exemplo.invalid', 'proprio'],
    ['https://notinstagram.com.exemplo.invalid', 'proprio'],
    ['https://instagram.com.exemplo.invalid', 'proprio'],
    ['https://exemplo-1.invalid', 'proprio']
  ]
  for (const [url, tipo] of tipos) {
    it(`classifica ${url} como ${tipo}`, () => assert.equal(tipoDeSite(url), tipo))
  }

  it('url inválida não tem tipo', () => {
    assert.equal(tipoDeSite('ftp://x.exemplo.invalid'), null)
  })
})

describe('endereço de rede interna', () => {
  const internos = [
    ['loopback', '127.0.0.1'], ['loopback em decimal', '2130706433'], ['loopback em hexadecimal', '0x7f.1'],
    ['loopback em octal', '0177.0.0.1'], ['loopback abreviado', '127.1'], ['fim da faixa de loopback', '127.255.255.255'],
    ['privado 10', '10.0.0.5'], ['privado 172.16', '172.16.0.1'], ['fim do privado 172', '172.31.255.255'],
    ['privado 192.168', '192.168.0.1'], ['metadados da nuvem', '169.254.169.254'], ['CGNAT', '100.64.0.1'],
    ['fim do CGNAT', '100.127.255.255'], ['0.0.0.0', '0.0.0.0'], ['0.x', '0.1.2.3'], ['multicast', '224.0.0.1'],
    ['multicast alto', '239.255.255.255'], ['difusão', '255.255.255.255'], ['reservado', '240.0.0.1'],
    ['protocolo 192.0.0', '192.0.0.8'], ['teste 192.0.2', '192.0.2.1'], ['benchmark', '198.18.0.1'], ['benchmark alto', '198.19.255.255'],
    ['teste 198.51.100', '198.51.100.1'], ['teste 203.0.113', '203.0.113.1'],
    ['IPv6 loopback', '::1'], ['IPv6 entre colchetes', '[::1]'], ['IPv6 não especificado', '::'],
    ['IPv6 ULA fc', 'fc00::1'], ['IPv6 ULA fd', 'fd12:3456::1'], ['IPv6 link-local', 'fe80::1'], ['fim do link-local', 'febf::1'],
    ['IPv6 multicast', 'ff02::1'], ['IPv4 mapeado', '::ffff:127.0.0.1'], ['IPv4 mapeado privado', '::ffff:10.0.0.1'],
    ['IPv4 mapeado em hexadecimal', '::ffff:7f00:1'], ['IPv4 compatível', '::7f00:1'], ['NAT64 de loopback', '64:ff9b::7f00:1'],
    ['6to4 de loopback', '2002:7f00:1::'], ['documentação IPv6', '2001:db8::1'],
    ['NAT64 local de loopback', '64:ff9b:1::7f00:1'], ['NAT64 local do metadado', '64:ff9b:1::a9fe:a9fe'], ['NAT64 local de privado', '64:ff9b:1:0:0:0:a00:5'],
    ['NAT64 local com prefixo /64', '64:ff9b:1:0:7f:0:100:0'], ['NAT64 local de público (o bloco todo é local)', '64:ff9b:1::808:808']
  ]
  for (const [nome, endereco] of internos) {
    it(`recusa ${nome}: ${endereco}`, () => assert.equal(ehEnderecoInterno(endereco), true))
  }

  const externos = [
    ['DNS público', '8.8.8.8'], ['outro público', '1.1.1.1'], ['antes do 172 privado', '172.15.255.255'],
    ['depois do 172 privado', '172.32.0.1'], ['antes do CGNAT', '100.63.255.255'], ['depois do CGNAT', '100.128.0.0'],
    ['antes do link-local', '169.253.0.1'], ['depois do 192.168', '192.169.0.1'], ['11.x', '11.0.0.1'], ['antes do loopback', '126.255.255.255'],
    ['antes do multicast', '223.255.255.255'], ['antes do benchmark', '198.17.255.255'], ['depois do benchmark', '198.20.0.1'],
    ['IPv6 público', '2001:4860:4860::8888'], ['outro IPv6 público', '2606:4700::1111'], ['IPv4 mapeado público', '::ffff:8.8.8.8'],
    ['NAT64 de público', '64:ff9b::808:808'], ['6to4 de público', '2002:808:808::'], ['depois da ULA', 'fe00::1'],
    ['nome de domínio', 'padaria.exemplo.invalid'], ['texto vazio', ''], ['não é texto', null]
  ]
  for (const [nome, endereco] of externos) {
    it(`deixa passar ${nome}: ${endereco}`, () => assert.equal(ehEnderecoInterno(/** @type {any} */ (endereco)), false))
  }
})

describe('semelhança de nome', () => {
  it('textos iguais valem 1 e textos sem nada em comum valem 0', () => {
    assert.equal(semelhanca(NOMES[0], NOMES[0]), 1)
    assert.equal(semelhanca('abcd', 'wxyz'), 0)
  })

  it('ignora acento, caixa, pontuação e as palavras vazias', () => {
    assert.equal(semelhanca('Padaria do Pão', 'PADARIA PAO'), 1)
    assert.equal(semelhanca('Doce & Cia Ltda ME', 'doce cia'), 1)
    assert.equal(semelhanca('Padaria da Exemplo EIRELI', 'padaria exemplo'), 1)
  })

  it('compara um domínio com o nome, sem espaço', () => {
    const dominio = semelhanca(NOMES[0], 'padariaexemplo1')
    const outro = semelhanca(NOMES[0], 'oficinadoseu')
    assert.equal(dominio, 1)
    assert.ok(outro < 0.4, `outro deu ${outro}`)
  })

  it('dá o coeficiente de Dice por pares de letras', () => {
    // night: ni ig gh ht; nacht: na ac ch ht; em comum só "ht": 2*1/(4+4)
    assert.equal(semelhanca('night', 'nacht'), 0.25)
  })

  it('é simétrica e fica entre 0 e 1', () => {
    const a = semelhanca('Salão Exemplo Inventado', 'exemplo inventado salao')
    const b = semelhanca('exemplo inventado salao', 'Salão Exemplo Inventado')
    assert.equal(a, b)
    assert.ok(a > 0 && a <= 1)
  })

  it('vazio ou só palavra vazia não se parece com nada', () => {
    assert.equal(semelhanca('', ''), 0)
    assert.equal(semelhanca('de da do', 'ltda'), 0)
    assert.equal(semelhanca('a', 'a'), 1)
    assert.equal(semelhanca('a', 'b'), 0)
  })

  it('semAcento tira os acentos e só eles', () => {
    assert.equal(semAcento('Pão de Açúcar, Ñandú'), 'Pao de Acucar, Nandu')
  })
})
