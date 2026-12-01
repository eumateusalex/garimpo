// O andamento da tela, sem navegador: as três trilhas da busca (o mapa com total, o site e o
// perfil pelo que já leram), a frase do que a busca faz agora, o tempo, o título da aba e o
// aviso de fim.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { aplicar, deAnterior, estadoInicial } from '../../src/app/tela/pagina/estado.mjs'
import { avisoDoFim, dizerAgora, dizerDuracao, duracao, tituloDaAba, trilhas } from '../../src/app/tela/pagina/trilhas.mjs'
import { ARROBAS, NOMES } from '../fixturas/inventados.mjs'

const A = { id: 'lugar-inventado-a', nome: NOMES[0], site: { tipo: 'proprio' }, arrobaApontada: { arroba: ARROBAS[0] } }
const B = { id: 'lugar-inventado-b', nome: NOMES[1], site: null }

/** @param {Record<string, unknown>} [opcoes] */
function comecada (opcoes = { cidade: 'Curitiba', uf: 'PR' }) {
  const e = estadoInicial()
  aplicar(e, { tipo: 'inicio', nome: 'pr-curitiba', opcoes, retomada: false }, 0)
  return e
}

/** @param {ReturnType<typeof trilhas>} t */
const resumo = (t) => t.map((x) => `${x.chave}:${x.situacao}:${x.texto}`)

describe('as trilhas da busca', () => {
  it('no começo o mapa começa e o site e o perfil esperam por ele', () => {
    assert.deepEqual(resumo(trilhas(comecada())), ['mapa:ativa:Começando', 'site:espera:Na espera do mapa', 'perfil:espera:Na espera do mapa'])
  })

  it('o mapa conta as consultas, com fração; o site e o perfil contam o que leram, sem fração', () => {
    const e = comecada()
    aplicar(e, { tipo: 'negocio', negocio: A })
    aplicar(e, { tipo: 'progresso', feitas: 1, total: 4 })
    aplicar(e, { tipo: 'site', id: A.id, resultado: { estado: 'no-ar' } })
    const t = trilhas(e)
    assert.deepEqual(resumo(t), ['mapa:ativa:1 de 4 consultas', 'site:ativa:1 site lido', 'perfil:espera:Na espera do mapa'])
    assert.equal(t[0].fracao, 0.25)
    assert.equal(t[1].fracao, null)
  })

  it('com o mapa feito, o mapa fica pronto e as leituras seguem ativas, mesmo sem nada lido', () => {
    const e = comecada()
    aplicar(e, { tipo: 'progresso', feitas: 1, total: 1 })
    assert.deepEqual(resumo(trilhas(e)), ['mapa:feita:1 de 1 consulta', 'site:ativa:0 sites lidos', 'perfil:ativa:0 perfis lidos'])
  })

  it('a leitura desligada nas opções diz que está desligada', () => {
    const e = comecada({ lerSite: false, instagram: false })
    assert.deepEqual(resumo(trilhas(e)).slice(1), ['site:desligada:Desligado', 'perfil:desligada:Desligado'])
  })

  it('a busca completa fecha as três; a que parou antes deixa as três paradas', () => {
    const completa = comecada()
    aplicar(completa, { tipo: 'negocio', negocio: A })
    aplicar(completa, { tipo: 'perfil', id: A.id, resultado: { estado: 'lido', arroba: ARROBAS[0], seguidores: 10 } })
    aplicar(completa, { tipo: 'fim', relatorio: { veredito: 'completo' }, negocios: [] })
    aplicar(completa, { tipo: 'encerrada' })
    assert.deepEqual(resumo(trilhas(completa)), ['mapa:feita:—', 'site:feita:0 sites lidos', 'perfil:feita:1 perfil lido'])
    assert.equal(trilhas(completa)[0].fracao, 1, 'a completa enche a barra mesmo sem progresso')

    const parada = comecada()
    aplicar(parada, { tipo: 'progresso', feitas: 2, total: 5 })
    aplicar(parada, { tipo: 'encerrada' })
    assert.deepEqual(resumo(trilhas(parada)).map((s) => s.split(':')[1]), ['parada', 'parada', 'parada'])
    assert.equal(trilhas(parada)[0].fracao, 0.4)
  })

  it('a busca anterior aberta conta as consultas pelo relatório e as leituras pelo que veio nos negócios', () => {
    const e = deAnterior({
      resumo: { nome: 'pr-curitiba' },
      relatorio: { veredito: 'completo', etapas: { consultas: 6 } },
      opcoes: { cidade: 'Curitiba', uf: 'PR' },
      negocios: [{ ...A, siteLido: { estado: 'no-ar' }, perfil: { estado: 'lido', arroba: ARROBAS[0] } }, { ...B }],
      noFiltro: null
    })
    assert.deepEqual(resumo(trilhas(e)), ['mapa:feita:6 consultas', 'site:feita:1 site lido', 'perfil:feita:1 perfil lido'])
    assert.equal(trilhas(e)[0].fracao, 1)
  })

  it('a busca parada e sem opções (a anterior sem o arquivo delas) não quebra', () => {
    const e = estadoInicial()
    assert.deepEqual(resumo(trilhas(e)), ['mapa:parada:—', 'site:parada:0 sites lidos', 'perfil:parada:0 perfis lidos'])
  })
})

describe('o que a busca faz agora', () => {
  it('diz o último acontecimento, com o nome do negócio ou o @', () => {
    const e = comecada()
    assert.equal(dizerAgora(e), 'Começando a busca')
    aplicar(e, { tipo: 'negocio', negocio: A })
    assert.equal(dizerAgora(e), `Achou ${NOMES[0]}`)
    aplicar(e, { tipo: 'site', id: A.id, resultado: { estado: 'no-ar' } })
    assert.equal(dizerAgora(e), `Leu o site de ${NOMES[0]}`)
    aplicar(e, { tipo: 'perfil', id: A.id, resultado: { estado: 'lido', arroba: ARROBAS[0], seguidores: 3 } })
    assert.equal(dizerAgora(e), `Leu o perfil @${ARROBAS[0]}`)
    aplicar(e, { tipo: 'progresso', feitas: 2, total: 6 })
    assert.equal(dizerAgora(e), 'Consulta 2 de 6 feita')
  })

  it('a retomada diz que retoma; o negócio que sumiu do estado não quebra; parada, não diz nada', () => {
    const e = estadoInicial()
    aplicar(e, { tipo: 'inicio', nome: 'n', opcoes: {}, retomada: true })
    assert.equal(dizerAgora(e), 'Retomando a busca')
    e.ultimo = { tipo: 'site', id: 'sumiu' }
    assert.equal(dizerAgora(e), 'Retomando a busca')
    aplicar(e, { tipo: 'negocio', negocio: B })
    e.ultimo = { tipo: 'perfil', id: B.id }
    assert.equal(dizerAgora(e), 'Leu o perfil @', 'sem @ conhecido, a frase não inventa um')
    aplicar(e, { tipo: 'encerrada' })
    assert.equal(dizerAgora(e), null)
  })
})

describe('o tempo da busca', () => {
  it('a duração dita para gente', () => {
    assert.equal(dizerDuracao(0), '0 s')
    assert.equal(dizerDuracao(42_900), '42 s')
    assert.equal(dizerDuracao(185_000), '3 min 05 s')
    assert.equal(dizerDuracao(4_320_000), '1 h 12 min')
    assert.equal(dizerDuracao(-1), '—')
    assert.equal(dizerDuracao(NaN), '—')
  })

  it('a ao vivo conta do começo até agora; a parada usa o relatório; sem ele, não sabe', () => {
    const e = comecada()
    assert.equal(duracao(e, 5000), 5000)
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'completo', inicio: '2026-11-30T10:00:00.000Z', fim: '2026-11-30T10:04:30.000Z' }, negocios: [] })
    aplicar(e, { tipo: 'encerrada' })
    assert.equal(duracao(e, 99_999_999), 270_000)
    assert.equal(duracao(estadoInicial(), 1), null)
    const semFim = estadoInicial()
    semFim.relatorio = { inicio: '2026-11-30T10:00:00.000Z', fim: null }
    assert.equal(duracao(semFim, 1), null)
  })
})

describe('a aba e o aviso de fim', () => {
  it('a aba é um painel com a busca rodando, o veredito quando ela acabou longe e a marca no resto', () => {
    const e = comecada()
    aplicar(e, { tipo: 'negocio', negocio: A })
    assert.equal(tituloDaAba(e), 'Buscando · 1 negócio — garimpo')
    aplicar(e, { tipo: 'negocio', negocio: B })
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'completo' }, negocios: [] })
    aplicar(e, { tipo: 'encerrada' })
    assert.equal(tituloDaAba(e), 'garimpo')
    assert.equal(tituloDaAba(e, { acabouLonge: true }), 'Completa · 2 negócios — garimpo')
    assert.equal(tituloDaAba(estadoInicial(), { acabouLonge: true }), 'garimpo', 'sem relatório, não há veredito a dizer')
  })

  it('o aviso diz o veredito, o lugar, quantos e quantos passaram no filtro', () => {
    const e = comecada()
    aplicar(e, { tipo: 'negocio', negocio: A })
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'completo' }, negocios: [], noFiltro: [A.id] })
    assert.deepEqual(avisoDoFim(e), { titulo: 'Busca completa', corpo: 'Curitiba, PR: 1 negócio, 1 no filtro.' })

    const cancelada = comecada({ cidade: 'Curitiba' })
    aplicar(cancelada, { tipo: 'fim', relatorio: { veredito: 'abortado', motivo: 'cancelado' }, negocios: [] })
    assert.deepEqual(avisoDoFim(cancelada), { titulo: 'Busca cancelada', corpo: 'Curitiba: 0 negócios.' })

    const semRelatorio = estadoInicial()
    aplicar(semRelatorio, { tipo: 'inicio', nome: 'sp-x', opcoes: null, retomada: false })
    assert.deepEqual(avisoDoFim(semRelatorio), { titulo: 'A busca parou', corpo: 'sp-x: 0 negócios.' })
    assert.equal(avisoDoFim(estadoInicial()).corpo, 'A busca: 0 negócios.')
  })
})

describe('a trilha que falhou', () => {
  /** A busca com um negócio achado e o perfil dele lido. */
  function comUmLido () {
    const e = comecada()
    aplicar(e, { tipo: 'negocio', negocio: A })
    aplicar(e, { tipo: 'perfil', id: A.id, resultado: { estado: 'lido', arroba: ARROBAS[0], seguidores: 10 } })
    return e
  }

  /** @param {string} motivo @param {Record<string, number>} [etapas] */
  const aberta = (motivo, etapas = {}) => deAnterior({ resumo: { nome: 'pr-curitiba' }, relatorio: { veredito: 'parcial', motivo, etapas }, opcoes: { cidade: 'Curitiba', uf: 'PR' }, negocios: [], noFiltro: null })

  it('ao vivo, o bloqueio do Instagram marca só a trilha do perfil, e as outras seguem', () => {
    const e = comUmLido()
    aplicar(e, { tipo: 'progresso', feitas: 1, total: 2 })
    aplicar(e, { tipo: 'aviso', codigo: 'instagram-bloqueado', mensagem: 'o Instagram bloqueou os pedidos' })
    assert.deepEqual(resumo(trilhas(e)), ['mapa:ativa:1 de 2 consultas', 'site:espera:Na espera do mapa', 'perfil:falhou:Bloqueado · 1 perfil lido'])
  })

  it('o aviso que não é de parada não marca trilha nenhuma', () => {
    const e = comUmLido()
    aplicar(e, { tipo: 'aviso', codigo: 'bloqueio-do-mapa', mensagem: 'esperando a pausa' })
    aplicar(e, { tipo: 'aviso', codigo: 'instagram-consulta-posts', mensagem: 'a consulta de posts parou' })
    aplicar(e, { tipo: 'aviso', mensagem: 'aviso sem código' })
    assert.ok(trilhas(e).every((t) => t.situacao !== 'falhou'))
  })

  it('no fim, o Instagram que falhou fica marcado, e o mapa e os sites, que foram até o fim, ficam feitos', () => {
    const e = comUmLido()
    aplicar(e, { tipo: 'aviso', codigo: 'instagram-formato-mudou', mensagem: 'a página do Instagram mudou' })
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'parcial', motivo: 'instagram-formato-mudou' }, negocios: [] })
    aplicar(e, { tipo: 'encerrada' })
    assert.deepEqual(resumo(trilhas(e)), ['mapa:feita:—', 'site:feita:0 sites lidos', 'perfil:falhou:Mudou de formato · 1 perfil lido'])
  })

  it('o mapa que falhou fica marcado, e as leituras que dependiam dele ficam paradas', () => {
    const e = comecada()
    aplicar(e, { tipo: 'progresso', feitas: 2, total: 5 })
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'parcial', motivo: 'mapa-bloqueado' }, negocios: [] })
    aplicar(e, { tipo: 'encerrada' })
    assert.deepEqual(resumo(trilhas(e)), ['mapa:falhou:Bloqueado · 2 de 5 consultas', 'site:parada:0 sites lidos', 'perfil:parada:0 perfis lidos'])
  })

  it('a busca anterior aberta mostra a falha pelo motivo do relatório', () => {
    assert.deepEqual(resumo(trilhas(aberta('mapa-sem-resposta'))), ['mapa:falhou:Sem resposta', 'site:parada:0 sites lidos', 'perfil:parada:0 perfis lidos'])
    assert.deepEqual(resumo(trilhas(aberta('formato-mudou', { consultas: 3 }))), ['mapa:falhou:Mudou de formato · 3 consultas', 'site:parada:0 sites lidos', 'perfil:parada:0 perfis lidos'])
    assert.deepEqual(resumo(trilhas(aberta('instagram-bloqueado', { consultas: 3 }))), ['mapa:feita:3 consultas', 'site:feita:0 sites lidos', 'perfil:falhou:Bloqueado · 0 perfis lidos'])
  })

  it('a busca que foi até o fim com uma consulta ou os posts falhando fica feita; a cancelada, parada', () => {
    const situacoes = (/** @type {string} */ motivo) => trilhas(aberta(motivo)).map((t) => t.situacao)
    assert.deepEqual(situacoes('consulta-falhou'), ['feita', 'feita', 'feita'])
    assert.deepEqual(situacoes('instagram-consulta-posts'), ['feita', 'feita', 'feita'])
    assert.deepEqual(situacoes('cancelado'), ['parada', 'parada', 'parada'])
    assert.deepEqual(situacoes('erro'), ['parada', 'parada', 'parada'])
  })

  it('a leitura desligada não falha, mesmo com o motivo dela', () => {
    const e = comecada({ instagram: false })
    aplicar(e, { tipo: 'fim', relatorio: { veredito: 'parcial', motivo: 'instagram-bloqueado' }, negocios: [] })
    aplicar(e, { tipo: 'encerrada' })
    assert.equal(trilhas(e)[2].situacao, 'desligada')
  })
})
