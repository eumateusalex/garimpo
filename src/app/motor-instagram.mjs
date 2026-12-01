// A etapa do Instagram do motor: lê o perfil do @ que cada negócio aponta (o do mapa, o de quem
// chamou, ou o que o site dele mostrou, e por isso ela espera a etapa do site), guarda o que leu
// para a retomada não pedir de novo e soma o perfil ao negócio. Cada @ é lido uma vez. Bloqueio
// ou formato que mudou da página valem só para o Instagram: os perfis que faltam saem não lidos
// com o motivo, a busca segue e a execução sai parcial. A consulta de posts que para (limite,
// bloqueio, formato) não para os perfis: eles seguem lidos pela página, sem os números dos
// posts, e a execução sai parcial com o motivo da consulta.
import { montarPerfil, perfilNaoLido } from '../dominio/perfil.mjs'
import { anexarPerfis, lerPerfis } from '../infra/saida.mjs'

/**
 * @typedef {import('../compartilhado/tipos.mjs').Negocio} Negocio
 * @typedef {import('../compartilhado/tipos.mjs').Perfil} Perfil
 * @typedef {import('../compartilhado/tipos.mjs').PerfilLido} PerfilLido
 */

// O host do Instagram dá o ritmo (um pedido por vez), então mais de um perfil em voo só fila.
const CONCORRENCIA = 1
const PARADAS = { bloqueio: 'instagram-bloqueado', 'formato-mudou': 'instagram-formato-mudou' }
const AVISOS = {
  bloqueio: 'o Instagram bloqueou os pedidos: os perfis que faltam saem não lidos e a busca segue',
  'formato-mudou': 'a página do Instagram mudou de formato: os perfis que faltam saem não lidos e a busca segue'
}

/**
 * Soma o perfil ao negócio sem mudar o de quem chamou. null é "nenhum @ apontado".
 * @param {Negocio} negocio
 * @param {Perfil | null} perfil
 * @returns {Negocio}
 */
export function juntarPerfil (negocio, perfil) {
  return { ...negocio, perfil }
}

/**
 * Com o Instagram ligado, o negócio que a busca atenderia e não tem @ apontado sai com
 * `perfil: null`, como o que a etapa leu e não achou @. O de fora da área e o que o filtro tirou
 * ficam sem perfil: a etapa nem os viu. Com a etapa do site ligada, o site próprio que ainda não
 * foi lido (a busca parou antes) também fica sem perfil: o site ainda podia dar um @.
 * @param {Negocio[]} negocios
 * @param {(negocio: Negocio) => boolean} atendido
 * @param {boolean} [lerSite] se a etapa do site rodou nesta busca
 * @returns {Negocio[]}
 */
export function marcarSemArroba (negocios, atendido, lerSite = true) {
  /** @param {Negocio} n */
  const siteAindaPodiaDar = (n) => lerSite && n.site?.tipo === 'proprio' && n.siteLido === undefined
  return negocios.map((n) => (n.perfil === undefined && (n.arrobaApontada ?? null) === null && !siteAindaPodiaDar(n) && atendido(n) ? juntarPerfil(n, null) : n))
}

/**
 * O perfil que vale guardar para a retomada: o lido por inteiro e o que se provou que não existe.
 * O que ficou pela metade ou sem leitura volta a ser pedido na próxima execução.
 * @param {PerfilLido} lido
 */
const vale = (lido) => lido.estado === 'nao-existe' || (lido.estado === 'lido' && lido.motivo === null)

/**
 * @param {object} opcoes
 * @param {{ lerPerfil: (arroba: string, opcoes?: { sinal?: AbortSignal }) => Promise<PerfilLido>, consultaParou: () => string | null }} opcoes.fonte
 *   a fonte diz, depois de cada leitura, se a consulta de posts parou e por quê
 * @param {string} opcoes.pasta onde moram os perfis já lidos
 * @param {(codigo: string, mensagem: string) => Promise<void>} opcoes.aviso o aviso de bloqueio ou de formato que mudou, uma vez
 * @param {AbortSignal} [opcoes.sinal]
 * @returns {Promise<import('./motor-fila.mjs').Etapa>}
 */
export async function criarEtapaDoInstagram ({ fonte, pasta, aviso, sinal }) {
  // O dado manda, não a marca do diário: @ sem o perfil no disco volta a ser lido.
  const guardados = await lerPerfis(pasta)
  /** @type {Map<string, Promise<PerfilLido>>} */
  const emVoo = new Map()
  /** @type {'bloqueio' | 'formato-mudou' | null} */
  let parou = null
  /** Se o aviso da consulta de posts que parou já saiu; o motivo mora na fonte. */
  let avisouAConsulta = false
  const motivoDaConsulta = () => {
    const motivo = fonte.consultaParou()
    return motivo === null ? null : `instagram-consulta-${motivo}`
  }

  /** @param {string} arroba @returns {Promise<PerfilLido>} */
  async function ler (arroba) {
    const lido = await fonte.lerPerfil(arroba, { sinal })
    const daPagina = lido.estado !== 'lido'
    if (daPagina && (lido.motivo === 'bloqueio' || lido.motivo === 'formato-mudou') && parou === null) {
      parou = lido.motivo
      await aviso(PARADAS[parou], AVISOS[parou])
    }
    const consulta = fonte.consultaParou()
    if (consulta !== null && !avisouAConsulta) {
      avisouAConsulta = true
      await aviso(`instagram-consulta-${consulta}`, `a consulta de posts do Instagram parou (${consulta}): os perfis seguem lidos pela página, sem curtidas nem comentários`)
    }
    if (vale(lido)) {
      await anexarPerfis(pasta, [{ arroba, perfil: lido }])
      guardados.set(arroba, lido)
    }
    return lido
  }

  return {
    nome: 'instagram',
    evento: 'perfil',
    concorrencia: CONCORRENCIA,
    depoisDe: 'site',
    aceita: (negocio) => (negocio.arrobaApontada ?? null) !== null || negocio.site?.tipo === 'proprio',
    async processar (negocio) {
      const apontado = negocio.arrobaApontada
      if (apontado === null || apontado === undefined) return null
      const { arroba, origem } = apontado
      let lido = guardados.get(arroba)
      if (lido === undefined) {
        if (parou !== null) return perfilNaoLido(arroba, origem, parou)
        let lendo = emVoo.get(arroba)
        if (lendo === undefined) {
          lendo = ler(arroba).finally(() => emVoo.delete(arroba))
          emVoo.set(arroba, lendo)
        }
        lido = await lendo
      }
      return montarPerfil({ lido, origem, negocio })
    },
    juntar: (negocio, resultado) => juntarPerfil(negocio, resultado),
    motivo: () => (parou !== null ? PARADAS[parou] : motivoDaConsulta())
  }
}
