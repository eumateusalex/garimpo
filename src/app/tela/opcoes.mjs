// O formulário da tela vira as opções do motor. Aqui só se confere a forma de cada campo
// que a tela oferece, e se recusa o resto: a pasta, os endereços, o ritmo e o que só os
// testes usam nunca vêm do navegador. O que a forma não diz (a UF que não existe, a chave
// desconhecida do filtro) quem confere é o motor, que recusa antes do primeiro pedido.
import { ErroGarimpo, CODIGOS } from '../../compartilhado/erros.mjs'
import { semAcento } from '../../compartilhado/texto.mjs'

/** @param {string} mensagem */
const invalida = (mensagem) => new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, mensagem)

const TETO_DE_RAMOS = 50

/** @type {Record<string, (v: unknown) => boolean>} */
const CAMPOS = {
  cidade: (v) => typeof v === 'string',
  uf: (v) => typeof v === 'string',
  ramos: (v) => Array.isArray(v) && v.length <= TETO_DE_RAMOS && v.every((r) => typeof r === 'string'),
  filtro: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
  area: (v) => typeof v === 'boolean',
  lerSite: (v) => typeof v === 'boolean',
  lerForaDaArea: (v) => typeof v === 'boolean',
  instagram: (v) => typeof v === 'boolean',
  posts: (v) => typeof v === 'number',
  csv: (v) => typeof v === 'boolean'
}

/**
 * As opções do motor, a partir do corpo que o navegador mandou.
 * @param {unknown} corpo
 * @returns {import('../motor-opcoes.mjs').OpcoesDaPorta}
 */
export function opcoesDaTela (corpo) {
  if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) throw invalida('a busca precisa ser um objeto')
  /** @type {Record<string, unknown>} */
  const opcoes = { filtro: {} }
  for (const [chave, valor] of Object.entries(corpo)) {
    if (!Object.hasOwn(CAMPOS, chave)) throw invalida(`a tela não tem a opção "${chave}"`)
    if (!CAMPOS[chave](valor)) throw invalida(`a opção "${chave}" veio com o tipo errado`)
    opcoes[chave] = valor
  }
  for (const chave of ['cidade', 'uf', 'ramos']) if (!(chave in opcoes)) throw invalida(`faltou a opção "${chave}"`)
  return /** @type {any} */ (opcoes)
}

/** @param {number} n */
const dois = (n) => String(n).padStart(2, '0')

/**
 * A pasta de uma busca da tela: a UF, a cidade sem acento e o instante em UTC. Cada busca
 * tem a sua, para as anteriores não se misturarem e a retomada achar a dela.
 * @param {string} cidade
 * @param {string} uf
 * @param {Date} quando
 */
export function nomeDaPasta (cidade, uf, quando) {
  const lugar = semAcento(cidade).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'busca'
  const d = quando
  const carimbo = `${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}-${dois(d.getUTCHours())}${dois(d.getUTCMinutes())}${dois(d.getUTCSeconds())}`
  return `${uf.trim().toLowerCase().replace(/[^a-z]/g, '')}-${lugar}-${carimbo}`
}

/**
 * O nome de pasta que vem do navegador: começa com letra ou algarismo e não tem barra, dois
 * pontos nem espaço. Com isso ele nunca sai da pasta de saída nem aponta para a do cache.
 * @param {string} nome
 */
export function nomeValido (nome) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(nome)
}
