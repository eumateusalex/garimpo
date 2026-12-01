// As contagens da busca: cada grupo é uma partição dos negócios, para a conta do resumo fechar.
// O teste de invariante gera os negócios de todas as combinações de estado e confere que as
// partes somam o todo. Sem rede, sem disco. Só dado inventado.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { contagensDoInstagram, contagensDoMapa, contagensDoSite } from '../../src/dominio/contagens.mjs'

const lido = (/** @type {string} */ estado) => ({ estado, motivo: null, urlFinal: null, paginas: [], arrobas: [], emails: [], telefones: [], whatsapp: [], redes: [] })

/** Todas as combinações de estado que um negócio pode ter no fim de uma busca. */
function todasAsCombinacoes () {
  const sites = [null, { url: 'https://padaria.exemplo.invalid', tipo: 'proprio' }, { url: 'https://instagram.com/exemplo_padaria', tipo: 'instagram' }, { url: 'https://linktr.ee/exemplo', tipo: 'links' }]
  const lidos = [undefined, null, ...['no-ar', 'fora-do-ar', 'redireciona', 'lento', 'certificado', 'recusou'].map(lido)]
  const areas = [true, false, null]
  const arrobas = [null, { arroba: 'exemplo_padaria', origem: 'mapa' }, { arroba: 'exemplo_salao', origem: 'site' }]
  const perfis = [undefined, null, { estado: 'lido', motivo: null }, { estado: 'nao-existe', motivo: null }, { estado: 'nao-verificado', motivo: 'restrito' },
    { estado: 'nao-verificado', motivo: 'nao-verificado' }, { estado: 'bloqueio', motivo: 'bloqueio' }, { estado: 'formato-mudou', motivo: 'formato-mudou' }]
  const negocios = []
  for (const site of sites) for (const siteLido of lidos) for (const naArea of areas) for (const arrobaApontada of arrobas) for (const perfil of perfis) {
    negocios.push(/** @type {any} */ ({ id: `l-${negocios.length}`, site, siteLido, naArea, arrobaApontada, perfil }))
  }
  return negocios
}

describe('as contagens são partições', () => {
  const negocios = todasAsCombinacoes()

  it('no mapa: área, fora da área e sem localização somam os negócios; site próprio, rede no site e sem site também', () => {
    const c = contagensDoMapa(negocios)
    assert.equal(c.negocios, negocios.length)
    assert.equal(c.naArea + c.foraDaArea + c.semLocalizacao, c.negocios)
    assert.equal(c.comSiteProprio + c.comRedeNoSite + c.semSite, c.negocios)
    assert.equal(c.comSite, c.comSiteProprio + c.comRedeNoSite)
    assert.ok(c.semLocalizacao > 0 && c.comRedeNoSite > 0, 'a combinação gerada cobre os casos raros')
  })

  it('no site: os estados somam os sites lidos', () => {
    const c = contagensDoSite(negocios)
    const partes = c.sitesNoAr + c.sitesForaDoAr + c.sitesRedireciona + c.sitesLentos + c.sitesCertificado + c.sitesRecusaram
    assert.equal(partes, c.sitesLidos)
    assert.ok(c.sitesRecusaram > 0)
  })

  it('no Instagram: lidos, não existem, não lidos, sem @ e fora da etapa somam os negócios; bloqueados e restritos cabem nos não lidos', () => {
    const c = contagensDoInstagram(negocios)
    assert.equal(c.perfisLidos + c.perfisNaoExistem + c.perfisNaoLidos + c.perfisSemArroba + c.perfisForaDaEtapa, negocios.length)
    assert.ok(c.perfisBloqueados + c.perfisRestritos <= c.perfisNaoLidos)
    assert.ok(c.perfisBloqueados > 0 && c.perfisRestritos > 0)
  })
})

describe('cada contagem, um a um', () => {
  it('o Instagram conta cada estado uma vez, e o que não passou pela etapa fica à parte', () => {
    const com = (/** @type {any} */ perfil) => /** @type {any} */ ({ id: 'x', perfil })
    const c = contagensDoInstagram([
      com({ estado: 'lido' }), com({ estado: 'nao-existe' }), com({ estado: 'nao-verificado' }),
      com({ estado: 'bloqueio' }), com({ estado: 'formato-mudou' }), com({ estado: 'nao-verificado', motivo: 'restrito' }), com(null), com(undefined)
    ])
    assert.deepEqual(c, { perfisLidos: 1, perfisNaoExistem: 1, perfisNaoLidos: 4, perfisBloqueados: 1, perfisRestritos: 1, perfisSemArroba: 1, perfisForaDaEtapa: 1 })
  })

  it('o site conta pelos negócios finais, um a um', () => {
    const negocios = /** @type {any[]} */ ([
      { siteLido: lido('no-ar'), arrobaApontada: { arroba: 'exemplo_padaria', origem: 'site' } },
      { siteLido: lido('no-ar'), arrobaApontada: { arroba: 'exemplo_salao', origem: 'mapa' } },
      { siteLido: lido('redireciona'), arrobaApontada: null },
      { siteLido: lido('lento'), arrobaApontada: null },
      { siteLido: lido('recusou'), arrobaApontada: null },
      { arrobaApontada: null }
    ])
    assert.deepEqual(contagensDoSite(negocios), {
      sitesLidos: 5, sitesNoAr: 2, sitesForaDoAr: 0, sitesRedireciona: 1, sitesLentos: 1, sitesCertificado: 0, sitesRecusaram: 1, arrobasDoSite: 1
    })
  })

  it('o mapa separa o site próprio da rede social no campo do site', () => {
    const c = contagensDoMapa(/** @type {any[]} */ ([
      { site: { tipo: 'proprio' }, naArea: true, arrobaApontada: null },
      { site: { tipo: 'instagram' }, naArea: true, arrobaApontada: { arroba: 'exemplo_padaria', origem: 'mapa' } },
      { site: null, naArea: false, arrobaApontada: null },
      { site: null, naArea: null }
    ]))
    assert.deepEqual(c, { negocios: 4, comSite: 2, comSiteProprio: 1, comRedeNoSite: 1, semSite: 2, comArroba: 1, naArea: 2, foraDaArea: 1, semLocalizacao: 1 })
  })
})
