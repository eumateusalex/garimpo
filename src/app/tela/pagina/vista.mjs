// O estado que os módulos da página dividem: a busca ao vivo, a que a tela mostra (a ao vivo
// ou uma anterior aberta da lista) e a lista de anteriores.
import { estadoInicial } from './estado.mjs'

const aoVivo = estadoInicial()

export const tela = {
  /** A busca que roda agora (ou a última que rodou), alimentada pelos eventos. */
  aoVivo,
  /** O que a tela mostra. @type {import('./estado.mjs').Estado} */
  vista: aoVivo,
  /** @type {any[]} */
  anteriores: []
}
