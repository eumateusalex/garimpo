// O `conferir`: pergunta a cada fonte (o mapa e o Instagram) se ainda responde como o código
// espera, com a consulta de controle de cada uma, e diz por fonte o que achou. É a conferência
// que se roda antes de uma busca grande, ou quando uma busca saiu parcial, para saber se o que
// mudou foi a fonte. O Instagram sai em duas linhas: a página do perfil e a consulta de post,
// que param por razões diferentes (a consulta tem limite próprio). Não lê negócio nem perfil de ninguém: o controle do mapa é uma consulta fixa
// e o do Instagram é o perfil público de controle. Nada vai ao disco, e o resultado só traz
// estado e motivo, nunca o que a fonte mostrou.
import { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'
import { criarFonteDoInstagram } from '../infra/fontes/instagram.mjs'
import { criarFonteDoMapa } from '../infra/fontes/maps.mjs'
import { criarCliente } from '../infra/http/cliente.mjs'
import { criarRitmo, relogioReal } from '../infra/http/ritmo.mjs'
import { CONTROLE_DO_MAPA, resolverFontes } from './motor-opcoes.mjs'

/**
 * @typedef {'ok' | 'formato-mudou' | 'bloqueado' | 'sem-resposta'} EstadoDaFonte
 * @typedef {object} FonteConferida
 * @property {'mapa' | 'instagram' | 'instagram-posts'} fonte
 * @property {EstadoDaFonte} estado
 * @property {string | null} motivo null quando está ok
 */

// Do mais grave para o menos: formato que mudou pede conserto de código, bloqueio pede espera,
// e sem resposta (a conexão caiu) é problema de quem roda. O código de saída é o do mais grave.
const SAIDA_POR_ESTADO = /** @type {const} */ ({ 'formato-mudou': 4, bloqueado: 3, 'sem-resposta': 1, ok: 0 })
const ORDEM_DE_GRAVIDADE = /** @type {EstadoDaFonte[]} */ (['formato-mudou', 'bloqueado', 'sem-resposta', 'ok'])

/**
 * O código de saída de uma conferência: 0 tudo ok, 1 alguma sem resposta, 3 alguma bloqueada,
 * 4 algum formato mudou; com mais de um desfecho vale o mais grave.
 * @param {FonteConferida[]} fontes
 * @returns {number}
 */
export function codigoDeSaida (fontes) {
  if (fontes.length === 0) throw new Error('nenhuma fonte conferida: não há ok para dizer')
  const pior = ORDEM_DE_GRAVIDADE.find((estado) => fontes.some((f) => f.estado === estado))
  return SAIDA_POR_ESTADO[/** @type {EstadoDaFonte} */ (pior)]
}

/** @param {FonteConferida['fonte']} fonte @param {EstadoDaFonte} estado @param {string | null} [motivo] @returns {FonteConferida} */
const achado = (fonte, estado, motivo = null) => ({ fonte, estado, motivo })

/**
 * A fonte que não respondeu por falha de conexão ou erro do servidor não é bloqueio nem formato:
 * é "sem resposta".
 * @param {string | null | undefined} motivo
 */
const eConexao = (motivo) => motivo === 'rede' || motivo === 'prazo' || motivo === 'certificado' || (motivo ?? '').startsWith('http-')

/**
 * O mapa responde se a consulta de controle devolve ao menos um lugar. Consulta vazia não é
 * sucesso: o bloqueio que devolve página boa e lista vazia só se vê assim.
 * @param {ReturnType<typeof criarFonteDoMapa>} fonte
 * @param {AbortSignal | undefined} sinal
 * @returns {Promise<FonteConferida>}
 */
async function conferirMapa (fonte, sinal) {
  try {
    for await (const e of fonte.buscarConsulta({ consulta: CONTROLE_DO_MAPA.consulta, visao: CONTROLE_DO_MAPA.visao, sinal, semCache: true })) {
      if (e.tipo === 'lugar') return achado('mapa', 'ok')
      if (e.tipo === 'falha') return eConexao(e.motivo) ? achado('mapa', 'sem-resposta', e.motivo) : achado('mapa', 'bloqueado', 'consulta-recusada')
    }
    return achado('mapa', 'bloqueado', 'controle-vazio')
  } catch (erro) {
    if (erro instanceof ErroGarimpo && erro.codigo === CODIGOS.FORMATO_MUDOU) return achado('mapa', 'formato-mudou', 'formato-mudou')
    if (erro instanceof ErroGarimpo && erro.codigo === CODIGOS.BLOQUEIO) return achado('mapa', 'bloqueado', 'bloqueio')
    throw erro
  }
}

/**
 * O Instagram responde se o perfil de controle é lido por inteiro, e cada metade tem a linha dela:
 * a página do perfil e a consulta de um post (um post basta para provar a segunda). Perfil público
 * sem nenhum post, ou que a página diz não existir, é a leitura que deixou de enxergar o que
 * enxergava. Sem a página não há post para consultar: a consulta fica sem resposta.
 * @param {ReturnType<typeof criarFonteDoInstagram>} fonte
 * @param {string} controle
 * @param {AbortSignal | undefined} sinal
 * @returns {Promise<FonteConferida[]>}
 */
async function conferirInstagram (fonte, controle, sinal) {
  const lido = await fonte.lerPerfil(controle, { sinal })
  const pagina = lido.estado === 'lido' ? paginaLida(lido) : comoFonte('instagram', lido.motivo, 'controle-nao-responde')
  const posts = pagina.estado === 'ok' ? comoFonte('instagram-posts', lido.motivo, 'formato-mudou') : achado('instagram-posts', 'sem-resposta', 'sem-pagina')
  return [pagina, posts]
}

/**
 * A página lida do controle: o público sem post é a lista de posts que sumiu.
 * @param {import('../compartilhado/tipos.mjs').PerfilLido} lido
 */
const paginaLida = (lido) => (!lido.privado && lido.recentes.length === 0 ? achado('instagram', 'formato-mudou', 'controle-sem-posts') : achado('instagram', 'ok'))

/**
 * O estado de uma linha do Instagram pelo motivo da leitura; o que não é bloqueio, limite nem
 * conexão é o formato, com o motivo que se dá.
 * @param {'instagram' | 'instagram-posts'} nome
 * @param {string | null} motivo
 * @param {string} outro o motivo quando a leitura não diz um conhecido
 * @returns {FonteConferida}
 */
function comoFonte (nome, motivo, outro) {
  if (motivo === null) return achado(nome, 'ok')
  if (motivo === 'bloqueio' || motivo === 'limite') return achado(nome, 'bloqueado', motivo)
  if (motivo === 'formato-mudou') return achado(nome, 'formato-mudou', 'formato-mudou')
  if (eConexao(motivo)) return achado(nome, 'sem-resposta', motivo)
  return achado(nome, 'formato-mudou', outro)
}

/**
 * Confere o mapa e o Instagram, um depois do outro, e devolve o achado de cada um e o código de
 * saída. Uma fonte que falha não impede a conferência da outra.
 * @param {Pick<import('./motor-opcoes.mjs').OpcoesDoMotor, 'enderecos' | 'ritmo' | 'controleInstagram' | 'fetch' | 'relogio' | 'sorteio' | 'agora' | 'sinal'>} [opcoes]
 * @returns {Promise<{ fontes: FonteConferida[], saida: number }>}
 */
export async function conferir (opcoes = {}) {
  const fontes = resolverFontes(opcoes)
  // Sem o @ de controle não há como saber se o Instagram responde, e nenhum pedido sai antes disso.
  const controle = fontes.controleInstagram
  if (controle === null) throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o conferir precisa de um @ de controle para o Instagram')
  const relogio = opcoes.relogio ?? relogioReal()
  const agora = opcoes.agora ?? relogio.agora
  const ritmos = criarRitmo({ relogio, sorteio: opcoes.sorteio ?? Math.random, intervaloMs: fontes.intervaloPadraoMs, hosts: fontes.ritmo })
  const cliente = criarCliente({ fetch: opcoes.fetch, relogio, sorteio: opcoes.sorteio ?? Math.random, ritmos })

  /** @type {FonteConferida[]} */
  const achados = [await conferirMapa(criarFonteDoMapa({ cliente, enderecos: fontes.enderecos, agora }), opcoes.sinal)]
  const instagram = criarFonteDoInstagram({ cliente, relogio: { agora }, posts: 1, controle: null, endereco: fontes.enderecos.instagram })
  achados.push(...await conferirInstagram(instagram, controle, opcoes.sinal))
  return { fontes: achados, saida: codigoDeSaida(achados) }
}
