// O andamento da busca, sem DOM. A busca corre em três trilhas ao mesmo tempo: o mapa, os
// sites e os perfis do Instagram (o negócio entra na fila do site e do perfil assim que o mapa
// o acha). Só o mapa sabe o total de antemão; o site e o perfil dizem quantos já leram, sem
// inventar porcentagem. Aqui também mora a linha do que a busca faz agora, o tempo, o título
// da aba e o texto do aviso de fim.
import { contagens, dizerNumero, dizerVeredito, seloDoPerfil } from './estado.mjs'

/**
 * @typedef {'espera' | 'ativa' | 'feita' | 'parada' | 'desligada' | 'falhou'} Situacao
 * @typedef {{ chave: 'mapa' | 'site' | 'perfil', rotulo: string, situacao: Situacao, texto: string, fracao: number | null }} Trilha
 */

/** @param {number} n @param {string} um @param {string} varios */
const plural = (n, um, varios) => `${dizerNumero(n)} ${n === 1 ? um : varios}`

/**
 * O que para uma trilha, pelo motivo do relatório ou pelo código do aviso ao vivo, e a palavra
 * que ela mostra. O site não tem parada própria: cada site que falha falha sozinho.
 * @type {Record<string, ['mapa' | 'perfil', string]>}
 */
const FALHAS = {
  'mapa-bloqueado': ['mapa', 'Bloqueado'],
  'formato-mudou': ['mapa', 'Mudou de formato'],
  'mapa-sem-resposta': ['mapa', 'Sem resposta'],
  'instagram-bloqueado': ['perfil', 'Bloqueado'],
  'instagram-formato-mudou': ['perfil', 'Mudou de formato']
}

/**
 * O motivo de uma etapa que não para a busca: a busca vai até o fim, e o motivo só diz o que
 * faltou nela (os perfis que saíram não lidos, os posts, uma consulta do mapa).
 * @param {string | null} motivo
 */
const motivoDeEtapa = (motivo) => motivo !== null && (motivo.startsWith('instagram-') || motivo === 'consulta-falhou')

/**
 * As três trilhas da busca. A fração existe só no mapa, o único com total conhecido. A trilha
 * que parou por bloqueio ou formato novo diz isso nela mesma, além do aviso.
 * @param {import('./estado.mjs').Estado} estado
 * @returns {Trilha[]}
 */
export function trilhas (estado) {
  const o = estado.opcoes ?? {}
  const { feitas, total } = estado.progresso
  const motivo = estado.relatorio?.motivo ?? null
  const ateOFim = estado.relatorio?.veredito === 'completo' || motivoDeEtapa(motivo)
  const mapaFeito = ateOFim || (total > 0 && feitas >= total)
  const c = contagens(estado)
  // a busca aberta de saida/ não tem progresso ao vivo: as consultas vêm do relatório
  const consultasFeitas = Number(estado.relatorio?.etapas?.consultas) || 0
  /** @param {boolean} feita @param {boolean} comecou @returns {Situacao} */
  const situacao = (feita, comecou) => {
    if (!estado.rodando) return ateOFim ? 'feita' : 'parada'
    if (feita) return 'feita'
    return comecou ? 'ativa' : 'espera'
  }
  /** @param {boolean} ligada @param {number} lidos @param {string} um @param {string} varios @returns {Pick<Trilha, 'situacao' | 'texto'>} */
  const leitura = (ligada, lidos, um, varios) => {
    if (!ligada) return { situacao: 'desligada', texto: 'Desligado' }
    const s = situacao(false, lidos > 0 || mapaFeito)
    return { situacao: s, texto: s === 'espera' ? 'Na espera do mapa' : plural(lidos, um, varios) }
  }
  /** @type {Trilha[]} */
  const todas = [
    {
      chave: 'mapa',
      rotulo: 'Mapa',
      situacao: situacao(mapaFeito, true),
      texto: total > 0
        ? `${dizerNumero(feitas)} de ${plural(total, 'consulta', 'consultas')}`
        : estado.rodando ? 'Começando' : consultasFeitas > 0 ? plural(consultasFeitas, 'consulta', 'consultas') : '—',
      fracao: ateOFim ? 1 : total > 0 ? Math.min(1, feitas / total) : 0
    },
    { chave: 'site', rotulo: 'Sites', fracao: null, ...leitura(o.lerSite !== false, c.sitesLidos, 'site lido', 'sites lidos') },
    { chave: 'perfil', rotulo: 'Instagram', fracao: null, ...leitura(o.instagram !== false, c.perfisLidos, 'perfil lido', 'perfis lidos') }
  ]
  const codigos = [...estado.codigos, ...(motivo === null ? [] : [motivo])]
  for (const trilha of todas) {
    if (trilha.situacao === 'desligada') continue
    const codigo = codigos.find((c) => FALHAS[c]?.[0] === trilha.chave)
    if (codigo === undefined) continue
    const palavra = FALHAS[codigo][1]
    trilha.situacao = 'falhou'
    trilha.texto = trilha.texto === '—' ? palavra : `${palavra} · ${trilha.texto}`
  }
  return todas
}

/**
 * O que a busca ao vivo acabou de fazer, numa frase; null com a busca parada.
 * @param {import('./estado.mjs').Estado} estado
 */
export function dizerAgora (estado) {
  if (!estado.rodando) return null
  const u = estado.ultimo
  const n = u?.id === undefined ? undefined : estado.negocios.get(u.id)
  if (u === null || (u.tipo !== 'progresso' && n === undefined)) return estado.retomada ? 'Retomando a busca' : 'Começando a busca'
  if (u.tipo === 'progresso') return `Consulta ${dizerNumero(estado.progresso.feitas)} de ${dizerNumero(estado.progresso.total)} feita`
  if (u.tipo === 'negocio') return `Achou ${n.nome}`
  if (u.tipo === 'site') return `Leu o site de ${n.nome}`
  return `Leu o perfil @${seloDoPerfil(n).arroba ?? ''}`
}

/** O espaço que não quebra a linha. */
const JUNTO = '\u00a0'

/**
 * Uma duração dita para gente: 42 s, 3 min 05 s, 1 h 12 min. O número e a unidade ficam juntos
 * (espaço que não quebra): a linha estreita não deixa o "s" sozinho embaixo.
 * @param {number} ms
 */
export function dizerDuracao (ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}${JUNTO}s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min}${JUNTO}min ${String(s % 60).padStart(2, '0')}${JUNTO}s`
  return `${Math.floor(min / 60)}${JUNTO}h ${String(min % 60).padStart(2, '0')}${JUNTO}min`
}

/**
 * Quanto a busca durou (a parada, pelo relatório) ou dura até agora (a ao vivo); null sem
 * como saber.
 * @param {import('./estado.mjs').Estado} estado
 * @param {number} agora
 */
export function duracao (estado, agora) {
  if (estado.rodando && estado.desde !== null) return agora - estado.desde
  const r = estado.relatorio
  const de = Date.parse(r?.inicio ?? '')
  const ate = Date.parse(r?.fim ?? '')
  return Number.isNaN(de) || Number.isNaN(ate) ? null : ate - de
}

const MARCA = 'garimpo'

/**
 * O título da aba: com a busca rodando, ela é um painel que se lê de outra aba; parada, é a
 * marca, ou o veredito, quando a busca acabou com a aba fora de vista.
 * @param {import('./estado.mjs').Estado} estado
 * @param {{ acabouLonge?: boolean }} [como]
 */
export function tituloDaAba (estado, { acabouLonge = false } = {}) {
  const negocios = plural(estado.ordem.length, 'negócio', 'negócios')
  if (estado.rodando) return `Buscando · ${negocios} — ${MARCA}`
  if (acabouLonge && estado.relatorio !== null) return `${dizerVeredito(estado.relatorio.veredito, estado.relatorio.motivo)} · ${negocios} — ${MARCA}`
  return MARCA
}

/**
 * O aviso do sistema quando a busca acaba.
 * @param {import('./estado.mjs').Estado} estado
 */
export function avisoDoFim (estado) {
  const o = estado.opcoes ?? {}
  const lugar = o.cidade ? `${o.cidade}${o.uf ? `, ${o.uf}` : ''}` : estado.nome ?? 'A busca'
  const r = estado.relatorio
  const titulo = r === null ? 'A busca parou' : `Busca ${dizerVeredito(r.veredito, r.motivo).toLowerCase()}`
  const filtro = estado.noFiltro === null ? '' : `, ${dizerNumero(estado.noFiltro.size)} no filtro`
  return { titulo, corpo: `${lugar}: ${plural(estado.ordem.length, 'negócio', 'negócios')}${filtro}.` }
}
