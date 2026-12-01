// A porta da biblioteca: o que quem usa o garimpo de dentro de outro programa importa.
// O `fetch` e o `permitirRedeLocal` são dos testes e não entram por aqui: com o fetch de quem
// chama, o pedido do site perderia a conferência do endereço na resolução que conecta, e com a
// rede local permitida o site do negócio alcançaria a máquina e a rede dela. A etapa injetada
// também não: a porta chama o motor sempre sem etapa de fora. O `conferir` passa pela mesma
// recusa.
import { conferir as conferirPorDentro } from './conferir.mjs'
import { garimparComEtapas, coletarComEtapas } from './motor.mjs'
import { recusarOpcoesDeDentro } from './motor-opcoes.mjs'

export { filtrar } from '../dominio/filtro.mjs'
export { ErroGarimpo, CODIGOS } from '../compartilhado/erros.mjs'

/**
 * A busca, evento a evento. Entrada torta e pasta ocupada falham antes do primeiro pedido.
 * @param {import('./motor-opcoes.mjs').OpcoesDaPorta} opcoes
 * @returns {AsyncGenerator<any, void, undefined>}
 */
export async function * garimpar (opcoes) {
  recusarOpcoesDeDentro(opcoes)
  yield * garimparComEtapas(opcoes, { etapas: [] })
}

/**
 * Confere se o mapa e o Instagram ainda respondem como o código espera.
 * @param {Omit<NonNullable<Parameters<typeof conferirPorDentro>[0]>, 'fetch'>} [opcoes]
 */
export async function conferir (opcoes = {}) {
  recusarOpcoesDeDentro(opcoes)
  return conferirPorDentro(opcoes)
}

/**
 * A busca inteira de uma vez: os negócios que passam no filtro e o relatório.
 * @param {import('./motor-opcoes.mjs').OpcoesDaPorta} opcoes
 */
export async function coletar (opcoes) {
  recusarOpcoesDeDentro(opcoes)
  return coletarComEtapas(opcoes, { etapas: [] })
}
