// O estado da página, sem navegador: os eventos da busca viram a lista de negócios, com o
// site e o perfil juntados ao negócio certo, o andamento, os avisos, o relatório e quem passou
// no filtro. A busca anterior aberta vira o mesmo estado. E o jeito de dizer número, data,
// veredito e motivo na tela.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { aplicar, contagens, parada, dizerData, dizerErroDaBusca, dizerFalhaDoPedido, dizerMotivo, dizerNumero, dizerTelefone, dizerVeredito, deAnterior, estadoInicial, linkDoMapaSeguro, linkDoWhatsapp, linkSeguro, podeAnotar, seloDoPerfil, seloDoSite, tomDoVeredito } from '../../src/app/tela/pagina/estado.mjs'

const NEGOCIO = { id: 'lugar-inventado-a1', nome: 'Texto inventado 1', ramos: ['padaria'], site: { url: 'https://exemplo-1.invalid', tipo: 'proprio' }, telefone: { e164: '+5511900000001', cru: '(11) 90000-0001' } }

describe('o estado da página', () => {
  it('o início zera a busca anterior e guarda o nome e as opções', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'negocio', negocio: NEGOCIO })
    const mudou = aplicar(e, { tipo: 'inicio', nome: 'sp-x-20261125-120000', opcoes: { cidade: 'X', uf: 'SP', ramos: ['a'] }, retomada: false })
    assert.deepEqual(mudou, { tipo: 'inicio' })
    assert.equal(e.nome, 'sp-x-20261125-120000')
    assert.equal(e.rodando, true)
    assert.equal(e.ordem.length, 0)
    assert.equal(e.opcoes?.cidade, 'X')
  })

  it('o negócio entra uma vez; o site e o perfil se juntam a ele; o id desconhecido não cria linha', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false })
    assert.deepEqual(aplicar(e, { tipo: 'negocio', negocio: NEGOCIO }), { tipo: 'negocio', id: NEGOCIO.id, novo: true })
    assert.deepEqual(aplicar(e, { tipo: 'negocio', negocio: { ...NEGOCIO, nota: 4.5 } }), { tipo: 'negocio', id: NEGOCIO.id, novo: false })
    assert.equal(e.ordem.length, 1)
    assert.equal(e.negocios.get(NEGOCIO.id)?.nota, 4.5)
    assert.deepEqual(aplicar(e, { tipo: 'site', id: NEGOCIO.id, resultado: { estado: 'no-ar' } }), { tipo: 'negocio', id: NEGOCIO.id, novo: false })
    assert.equal(e.negocios.get(NEGOCIO.id)?.siteLido?.estado, 'no-ar')
    aplicar(e, { tipo: 'perfil', id: NEGOCIO.id, resultado: { estado: 'lido', seguidores: 10 } })
    assert.equal(e.negocios.get(NEGOCIO.id)?.perfil?.seguidores, 10)
    assert.equal(aplicar(e, { tipo: 'site', id: 'outro', resultado: {} }), null)
    assert.equal(e.ordem.length, 1)
  })

  it('o andamento, o aviso, o fim e o encerramento', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false })
    aplicar(e, { tipo: 'progresso', feitas: 2, total: 8, negocios: 5 })
    assert.deepEqual(e.progresso, { feitas: 2, total: 8 })
    aplicar(e, { tipo: 'aviso', codigo: 'x', mensagem: 'cuidado' })
    assert.deepEqual(e.avisos, ['cuidado'])
    aplicar(e, { tipo: 'fim', nome: 'n', relatorio: { veredito: 'parcial', etapas: { negocios: 1 } }, negocios: [{ ...NEGOCIO, naArea: true }], noFiltro: [NEGOCIO.id] })
    assert.equal(e.relatorio?.veredito, 'parcial')
    assert.equal(e.negocios.get(NEGOCIO.id)?.naArea, true)
    assert.deepEqual([...(e.noFiltro ?? [])], [NEGOCIO.id])
    assert.equal(e.rodando, true)
    aplicar(e, { tipo: 'erro', codigo: 'TRAVADO', mensagem: 'a pasta está em uso' })
    assert.equal(e.erro, 'a pasta está em uso')
    aplicar(e, { tipo: 'encerrada', nome: 'n' })
    assert.equal(e.rodando, false)
    assert.equal(aplicar(e, { tipo: 'desconhecido' }), null)
  })

  it('as contagens saem do estado', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false })
    aplicar(e, { tipo: 'negocio', negocio: NEGOCIO })
    aplicar(e, { tipo: 'negocio', negocio: { ...NEGOCIO, id: 'b', site: null } })
    aplicar(e, { tipo: 'site', id: NEGOCIO.id, resultado: { estado: 'no-ar' } })
    aplicar(e, { tipo: 'perfil', id: 'b', resultado: { estado: 'lido' } })
    assert.deepEqual(contagens(e), { negocios: 2, comSite: 1, comArroba: 0, sitesLidos: 1, perfisLidos: 1, noFiltro: null })
    aplicar(e, { tipo: 'negocio', negocio: { ...NEGOCIO, id: 'c', arrobaApontada: { arroba: 'exemplo_padaria' } } })
    assert.equal(contagens(e).comArroba, 1)
  })

  it('a busca está parada quando encerrou ou quando o fim já chegou', () => {
    const e = estadoInicial()
    assert.equal(parada(e), true)
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false })
    assert.equal(parada(e), false)
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'completo' }, negocios: [] })
    assert.equal(parada(e), true, 'o fim chega antes do encerramento')
  })

  it('guarda quando a busca começou e o último acontecimento dela', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false }, 1000)
    assert.equal(e.desde, 1000)
    assert.equal(e.ultimo, null)
    aplicar(e, { tipo: 'negocio', negocio: NEGOCIO })
    assert.deepEqual(e.ultimo, { tipo: 'negocio', id: NEGOCIO.id })
    aplicar(e, { tipo: 'site', id: NEGOCIO.id, resultado: { estado: 'no-ar' } })
    assert.deepEqual(e.ultimo, { tipo: 'site', id: NEGOCIO.id })
    aplicar(e, { tipo: 'perfil', id: 'outro', resultado: {} })
    assert.deepEqual(e.ultimo, { tipo: 'site', id: NEGOCIO.id }, 'o perfil de quem não está na lista não conta')
    aplicar(e, { tipo: 'progresso', feitas: 1, total: 2 })
    assert.deepEqual(e.ultimo, { tipo: 'progresso' })
  })

  it('a busca anterior aberta vira o mesmo estado, parada', () => {
    const e = deAnterior({ resumo: { nome: 'n', veredito: 'completo' }, relatorio: { veredito: 'completo' }, opcoes: { cidade: 'X' }, negocios: [NEGOCIO], noFiltro: null })
    assert.equal(e.nome, 'n')
    assert.equal(e.rodando, false)
    assert.deepEqual(e.ordem, [NEGOCIO.id])
    assert.equal(e.relatorio?.veredito, 'completo')
  })

  it('número, data, telefone e veredito na língua da tela', () => {
    assert.equal(dizerNumero(1234567), '1.234.567')
    assert.equal(dizerNumero(4.5), '4,5')
    assert.equal(dizerNumero(null), '—')
    assert.match(dizerData('2026-11-25T14:32:07.000Z'), /25\/11\/2026/)
    assert.equal(dizerData(null), '—')
    assert.equal(dizerTelefone({ e164: '+5511900000001', cru: '(11) 90000-0001' }), '(11) 90000-0001')
    assert.equal(dizerTelefone(null), '—')
    assert.equal(dizerVeredito('completo'), 'Completa')
    assert.equal(dizerVeredito('parcial'), 'Parcial')
    assert.equal(dizerVeredito('abortado'), 'Cancelada')
    assert.equal(dizerVeredito('interrompida'), 'Interrompida')
    assert.equal(dizerVeredito('ilegivel'), 'Ilegível')
    // o abortado que não foi cancelamento parou sozinho, e tem a cor do erro
    assert.equal(dizerVeredito('abortado', 'cancelado'), 'Cancelada')
    assert.equal(dizerVeredito('abortado', 'formato-mudou'), 'Parou')
    assert.equal(dizerVeredito('completo', null), 'Completa')
    assert.deepEqual(
      [['completo'], ['parcial', 'mapa-bloqueado'], ['interrompida'], ['abortado', 'cancelado'], ['abortado'], ['abortado', 'erro'], ['ilegivel']].map(([v, m]) => tomDoVeredito(v, m)),
      ['certo', 'aviso', 'aviso', 'neutro', 'neutro', 'erro', 'erro']
    )
  })

  it('só link http e https vira link; o resto fica texto', () => {
    assert.equal(linkSeguro('https://exemplo-1.invalid/contato'), 'https://exemplo-1.invalid/contato')
    assert.equal(linkSeguro('http://exemplo-1.invalid'), 'http://exemplo-1.invalid/')
    for (const torto of ['javascript:alert(1)', 'data:text/html,x', 'exemplo-1.invalid', '', null]) assert.equal(linkSeguro(torto), null, String(torto))
    const doMapa = 'https://www.google.com/maps/search/?api=1&query=Padaria%20Exemplo%201&query_place_id=lugar-1'
    assert.equal(linkDoMapaSeguro(doMapa), doMapa)
    for (const torto of ['https://exemplo-1.invalid/maps/', 'http://www.google.com/maps/', 'https://www.google.com.exemplo-1.invalid/maps/', 'https://www.google.com/search?q=x', 'javascript:alert(1)', null]) {
      assert.equal(linkDoMapaSeguro(torto), null, String(torto))
    }
  })
})

describe('os selos da lista', () => {
  it('o site: sem site, o tipo que não é próprio, na fila e o estado da leitura', () => {
    assert.deepEqual(seloDoSite({ site: null }), { texto: 'Sem site', tom: 'neutro' })
    assert.deepEqual(seloDoSite({ site: { tipo: 'instagram' } }), { texto: 'Só Instagram', tom: 'neutro' })
    assert.deepEqual(seloDoSite({ site: { tipo: 'desconhecido' } }), { texto: 'Outro', tom: 'neutro' })
    assert.deepEqual(seloDoSite({ site: { tipo: 'proprio' } }), { texto: 'Na fila', tom: 'neutro' })
    assert.deepEqual(seloDoSite({ site: { tipo: 'proprio' } }, true), { texto: 'Não lido', tom: 'neutro' }, 'com a busca parada, não há mais fila')
    assert.deepEqual(seloDoSite({ site: { tipo: 'proprio' }, siteLido: { estado: 'no-ar' } }), { texto: 'No ar', tom: 'certo' })
    assert.deepEqual(seloDoSite({ site: { tipo: 'proprio' }, siteLido: { estado: 'certificado' } }), { texto: 'Certificado inválido', tom: 'erro' })
    assert.deepEqual(seloDoSite({ site: { tipo: 'proprio' }, siteLido: { estado: 'outro' } }), { texto: 'Não lido', tom: 'neutro' })
  })

  it('o perfil: sem @, na fila, lido com os seguidores e os estados de falha', () => {
    assert.deepEqual(seloDoPerfil({}), { arroba: null, selo: null })
    assert.deepEqual(seloDoPerfil({ arrobaApontada: { arroba: 'exemplo_padaria' } }), { arroba: 'exemplo_padaria', selo: { texto: 'Na fila', tom: 'neutro' } })
    assert.deepEqual(seloDoPerfil({ arrobaApontada: { arroba: 'exemplo_padaria' } }, true), { arroba: 'exemplo_padaria', selo: { texto: 'Não lido', tom: 'neutro' } })
    assert.deepEqual(seloDoPerfil({ perfil: { arroba: 'exemplo_padaria', estado: 'lido', seguidores: 1200 } }), { arroba: 'exemplo_padaria', selo: { texto: '1.200 seguidores', tom: 'dado' } })
    assert.deepEqual(seloDoPerfil({ perfil: { arroba: 'exemplo_padaria', estado: 'bloqueio' } }), { arroba: 'exemplo_padaria', selo: { texto: 'Bloqueado', tom: 'aviso' } })
    assert.deepEqual(seloDoPerfil({ perfil: { arroba: 'exemplo_padaria', estado: 'nao-verificado', motivo: 'restrito' } }), { arroba: 'exemplo_padaria', selo: { texto: 'Restrito', tom: 'neutro' } })
    assert.deepEqual(seloDoPerfil({ perfil: { arroba: 'exemplo_padaria', estado: 'nao-verificado', motivo: 'formato-mudou' } }), { arroba: 'exemplo_padaria', selo: { texto: 'Não verificado', tom: 'neutro' } })
    assert.deepEqual(seloDoPerfil({ perfil: { arroba: 'exemplo_padaria', estado: 'novo' } }), { arroba: 'exemplo_padaria', selo: { texto: 'Não lido', tom: 'neutro' } })
  })

  it('o motivo do relatório dito para gente', () => {
    assert.equal(dizerMotivo('cancelado'), 'a busca foi cancelada')
    assert.equal(dizerMotivo('instagram-bloqueado'), 'o Instagram bloqueou os pedidos')
    assert.equal(dizerMotivo('instagram-formato-mudou'), 'a página do Instagram mudou de formato')
    assert.equal(dizerMotivo('instagram-consulta-limite'), 'a consulta de posts do Instagram parou (limite): os perfis saíram sem curtidas nem comentários')
    assert.equal(dizerMotivo('motivo-que-a-tela-nao-conhece'), 'motivo-que-a-tela-nao-conhece')
    assert.equal(dizerMotivo(null), null)
  })

  it('a busca anotável tem pasta e não está rodando; a anterior traz as anotações', () => {
    const e = estadoInicial()
    assert.equal(podeAnotar(e), false)
    aplicar(e, { tipo: 'inicio', nome: 'sp-x-20261125-120000', opcoes: {}, retomada: false })
    assert.equal(podeAnotar(e), false)
    aplicar(e, { tipo: 'encerrada' })
    assert.equal(podeAnotar(e), true)
    assert.equal(e.anotacoes.size, 0)
    const anotacao = { situacao: 'contatado', nota: 'texto inventado', em: '2026-11-30T12:00:00.000Z' }
    const aberta = deAnterior({ resumo: { nome: 'n', veredito: 'completo' }, relatorio: null, opcoes: null, negocios: [NEGOCIO], noFiltro: null, anotacoes: { [NEGOCIO.id]: anotacao } })
    assert.deepEqual(aberta.anotacoes.get(NEGOCIO.id), anotacao)
    assert.equal(podeAnotar(aberta), true)
    assert.equal(deAnterior({ resumo: { nome: 'n' }, relatorio: null, opcoes: null, negocios: [], noFiltro: null }).anotacoes.size, 0)
  })

  it('o WhatsApp: o número que o site aponta primeiro, depois o celular do mapa; fixo e estrangeiro não', () => {
    assert.deepEqual(linkDoWhatsapp({ telefone: { e164: '+5511900000001' } }), { url: 'https://wa.me/5511900000001', deOnde: 'mapa' })
    assert.deepEqual(linkDoWhatsapp({ telefone: { e164: '+5511900000001' }, siteLido: { whatsapp: ['+15550000000', '+551130000002'] } }), { url: 'https://wa.me/551130000002', deOnde: 'site' })
    assert.equal(linkDoWhatsapp({ telefone: { e164: '+551130000002' } }), null)
    assert.equal(linkDoWhatsapp({ telefone: { e164: null, cru: '0800 000 0000' } }), null)
    assert.equal(linkDoWhatsapp({ telefone: null, siteLido: { whatsapp: [7, null] } }), null)
    assert.equal(linkDoWhatsapp(null), null)
  })
})

describe('as falhas ditas na tela', () => {
  it('o pedido que não chegou diz para olhar o terminal da tela; o que chegou diz a resposta', () => {
    assert.equal(dizerFalhaDoPedido({ status: null, mensagem: 'Failed to fetch' }), 'A tela parou de responder. Veja se o terminal onde o garimpo tela roda continua aberto.')
    assert.equal(dizerFalhaDoPedido({ status: 409, mensagem: 'já há uma busca rodando' }), 'Já há uma busca rodando.')
    assert.equal(dizerFalhaDoPedido({ status: 404, mensagem: 'essa busca não existe.' }), 'Essa busca não existe.')
    assert.equal(dizerFalhaDoPedido({ status: 500, mensagem: '' }), 'A tela respondeu 500.')
  })

  it('o erro do motor diz onde fica o registro da busca; sem nome, só a mensagem', () => {
    const e = estadoInicial()
    assert.equal(dizerErroDaBusca(e), null)
    e.erro = 'um erro inesperado parou a busca'
    assert.equal(dizerErroDaBusca(e), 'Um erro inesperado parou a busca.')
    e.nome = 'pr-curitiba'
    assert.equal(dizerErroDaBusca(e), 'Um erro inesperado parou a busca. O registro dela fica em saida/pr-curitiba/log.jsonl.')
  })

  it('o código de cada aviso fica guardado; o início zera', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false })
    aplicar(e, { tipo: 'aviso', codigo: 'instagram-bloqueado', mensagem: 'o Instagram bloqueou os pedidos' })
    aplicar(e, { tipo: 'aviso', codigo: 'pausa-longa', mensagem: 'pausa' })
    assert.deepEqual([...e.codigos], ['instagram-bloqueado', 'pausa-longa'])
    assert.deepEqual(e.avisos, ['o Instagram bloqueou os pedidos', 'pausa'])
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: false })
    assert.equal(e.codigos.size, 0)
  })
})
