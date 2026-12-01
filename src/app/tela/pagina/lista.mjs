// A lista de negócios, sem DOM: a ordem em que aparecem e a busca dentro dela. Roda no
// navegador e no Node, onde é testada.
import { seloDoPerfil } from './estado.mjs'

/**
 * As ordens da lista. Cada uma tem a direção que faz sentido para quem procura cliente: a nota
 * e os números maiores primeiro, a distância menor primeiro, o nome de A a Z. Quem não tem o
 * valor vai sempre para o fim.
 * @type {Record<string, { rotulo: string, valor: (n: any) => number | string | null | undefined, direcao: 1 | -1 }>}
 */
export const ORDENS = {
  chegada: { rotulo: 'Ordem de chegada', valor: () => null, direcao: 1 },
  nota: { rotulo: 'Maior nota', valor: (n) => n.nota, direcao: -1 },
  avaliacoes: { rotulo: 'Mais avaliações', valor: (n) => n.avaliacoes, direcao: -1 },
  seguidores: { rotulo: 'Mais seguidores', valor: (n) => (n.perfil?.estado === 'lido' ? n.perfil.seguidores : null), direcao: -1 },
  distancia: { rotulo: 'Mais perto', valor: (n) => n.distanciaKm, direcao: 1 },
  nome: { rotulo: 'Nome, de A a Z', valor: (n) => n.nome, direcao: 1 }
}

const COLADOR = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** @param {unknown} v */
const temValor = (v) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v !== '')

/**
 * Os ids na ordem pedida, sem mexer na lista que veio. O empate fica na ordem de chegada; na
 * nota, quem tem mais avaliações vem antes.
 * @param {string[]} ids na ordem de chegada
 * @param {Map<string, any>} negocios
 * @param {string} chave uma das ORDENS; a desconhecida é a de chegada
 */
export function ordenar (ids, negocios, chave) {
  const ordem = ORDENS[chave]
  if (ordem === undefined || chave === 'chegada') return [...ids]
  /** @param {any} v @param {any} w */
  const comparar = (v, w) => (typeof v === 'string' ? COLADOR.compare(v, w) : v - w)
  return ids
    .map((id, i) => ({ id, i, n: negocios.get(id) }))
    .sort((a, b) => {
      const va = ordem.valor(a.n)
      const vb = ordem.valor(b.n)
      if (!temValor(va) || !temValor(vb)) return temValor(va) === temValor(vb) ? a.i - b.i : temValor(va) ? -1 : 1
      const d = comparar(va, vb) * ordem.direcao
      if (d !== 0) return d
      if (chave === 'nota') return (b.n.avaliacoes ?? -1) - (a.n.avaliacoes ?? -1) || a.i - b.i
      return a.i - b.i
    })
    .map((x) => x.id)
}

/**
 * O texto como a busca o compara: sem acento, sem caixa, sem espaço sobrando.
 * @param {unknown} texto
 */
export const normalizar = (texto) => String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** @param {unknown} texto */
const digitos = (texto) => String(texto ?? '').replace(/\D/g, '')

/**
 * O negócio casa com o que a pessoa digitou: no nome, no ramo, na categoria, no endereço, no
 * @, no site ou no telefone (pelos dígitos, de qualquer jeito que se digite). Vazio casa com
 * todos.
 * @param {any} negocio
 * @param {string} termo
 */
export function casa (negocio, termo) {
  const t = normalizar(termo)
  if (t === '') return true
  const arroba = seloDoPerfil(negocio).arroba
  const campos = [negocio.nome, ...(negocio.ramos ?? []), ...(negocio.categorias ?? []), negocio.endereco, arroba && `@${arroba}`, negocio.site?.url]
  if (campos.some((c) => normalizar(c).includes(t))) return true
  const d = digitos(t)
  return d.length >= 3 && d.length === t.replace(/[\s()+.-]/g, '').length && digitos(negocio.telefone?.cru).includes(d)
}

const CONTAR = new Intl.NumberFormat('pt-BR')

/**
 * A mensagem de quando nada aparece, dizendo quem esconde: a procura, o filtro, ou o filtro com
 * negócios fora dele que casam com a procura.
 * @param {{ termo: string, soFiltro: boolean, foraDoFiltro: number }} quadro
 */
export function dizerNadaAchado ({ termo, soFiltro, foraDoFiltro }) {
  const t = termo.trim()
  if (t === '') return 'Nenhum negócio passou no filtro.'
  if (soFiltro && foraDoFiltro > 0) return `Nenhum no filtro casa com “${t}”. Fora dele, ${CONTAR.format(foraDoFiltro)} ${foraDoFiltro === 1 ? 'casa' : 'casam'}.`
  return `Nada na lista casa com “${t}”.`
}

/**
 * O que a lista vazia diz: enquanto a busca procura, que os negócios entram ali assim que
 * aparecem; depois do fim, por que ficou vazia, com o convite a outra busca.
 * @param {{ rodando: boolean, relatorio: Record<string, any> | null }} estado
 * @returns {{ texto: string, novaBusca: boolean }}
 */
export function dizerListaVazia ({ rodando, relatorio }) {
  if (rodando && relatorio === null) return { texto: 'Procurando no mapa. Cada negócio entra aqui assim que aparece.', novaBusca: false }
  if (relatorio?.veredito === 'completo') return { texto: 'A busca terminou sem nenhum negócio. Tente outros ramos ou uma cidade vizinha.', novaBusca: true }
  return { texto: 'A busca parou antes de achar um negócio.', novaBusca: true }
}
