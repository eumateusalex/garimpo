// As contagens de uma busca a partir dos negócios: as mesmas no relatório da linha de comando e
// na tela. Cada grupo é uma partição: as partes somam o todo, para quem confere a conta não
// achar negócio contado duas vezes. Este arquivo não importa nada, porque a tela o serve ao
// navegador como está.

/** @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio */

/**
 * O que o mapa diz de cada negócio: quantos são, onde estão e o que o campo do site aponta.
 * `naArea + foraDaArea + semLocalizacao = negocios` e `comSiteProprio + comRedeNoSite + semSite = negocios`.
 * @param {Negocio[]} negocios
 */
export function contagensDoMapa (negocios) {
  let comSiteProprio = 0
  let comRedeNoSite = 0
  let comArroba = 0
  let naArea = 0
  let foraDaArea = 0
  for (const n of negocios) {
    if (n.site?.tipo === 'proprio') comSiteProprio++
    else if (n.site) comRedeNoSite++
    // o @ do perfil já lido conta antes de o negócio voltar com o @ apontado: a tela conta no meio da busca
    if ((n.perfil?.arroba ?? n.arrobaApontada?.arroba ?? null) !== null) comArroba++
    if (n.naArea === true) naArea++
    else if (n.naArea === false) foraDaArea++
  }
  const comSite = comSiteProprio + comRedeNoSite
  return {
    negocios: negocios.length,
    comSite,
    comSiteProprio,
    comRedeNoSite,
    semSite: negocios.length - comSite,
    comArroba,
    naArea,
    foraDaArea,
    semLocalizacao: negocios.length - naArea - foraDaArea
  }
}

/**
 * As contagens do site: quantos foram lidos e, deles, quantos em cada estado (as partes somam os
 * lidos), e quantos @ só o site achou.
 * @param {Negocio[]} negocios
 */
export function contagensDoSite (negocios) {
  /** @type {Record<string, number>} */
  const porEstado = {}
  let sitesLidos = 0
  let arrobasDoSite = 0
  for (const n of negocios) {
    if (n.siteLido) {
      sitesLidos++
      porEstado[n.siteLido.estado] = (porEstado[n.siteLido.estado] ?? 0) + 1
    }
    if (n.arrobaApontada?.origem === 'site') arrobasDoSite++
  }
  return {
    sitesLidos,
    sitesNoAr: porEstado['no-ar'] ?? 0,
    sitesForaDoAr: porEstado['fora-do-ar'] ?? 0,
    sitesRedireciona: porEstado.redireciona ?? 0,
    sitesLentos: porEstado.lento ?? 0,
    sitesCertificado: porEstado.certificado ?? 0,
    sitesRecusaram: porEstado.recusou ?? 0,
    arrobasDoSite
  }
}

/**
 * As contagens do Instagram. Lidos, não existem, não lidos, sem @ e fora da etapa somam os
 * negócios: o sem @ passou pela etapa e não tinha @ apontado; o fora da etapa nem passou (fora
 * da área, fora do filtro, ou a busca parou antes). Bloqueados e restritos são parte dos não lidos.
 * @param {Negocio[]} negocios
 */
export function contagensDoInstagram (negocios) {
  let perfisLidos = 0
  let perfisNaoExistem = 0
  let perfisNaoLidos = 0
  let perfisBloqueados = 0
  let perfisRestritos = 0
  let perfisSemArroba = 0
  let perfisForaDaEtapa = 0
  for (const n of negocios) {
    const perfil = n.perfil
    if (perfil === undefined) perfisForaDaEtapa++
    else if (perfil === null) perfisSemArroba++
    else if (perfil.estado === 'lido') perfisLidos++
    else if (perfil.estado === 'nao-existe') perfisNaoExistem++
    else {
      // não verificado, bloqueado ou formato que mudou: a leitura não disse se o perfil existe
      perfisNaoLidos++
      if (perfil.estado === 'bloqueio') perfisBloqueados++
      if (perfil.motivo === 'restrito') perfisRestritos++
    }
  }
  return { perfisLidos, perfisNaoExistem, perfisNaoLidos, perfisBloqueados, perfisRestritos, perfisSemArroba, perfisForaDaEtapa }
}
