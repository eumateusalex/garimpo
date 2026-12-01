// A lista única de dados inventados. Telefone, @, domínio, e-mail, coordenada de
// lugar, código de post e categoria de teste e de fixtura só podem sair daqui: o
// teste de regras (testes/regras/fixturas.test.mjs) reprova o que a fixtura trouxer
// de fora desta lista. O nome e o endereço de cada lugar nas fixturas do mapa são
// "Texto inventado N", o texto que o anonimizador escreve.
//
// As faixas: celular (11) 90000-0000 a (11) 90000-0099, fixo (11) 3000-0000 a
// (11) 3000-0099, @ no formato exemplo_<palavra>, domínio *.exemplo.invalid ou
// exemplo-N.invalid. O domínio .invalid é reservado e nunca existe. O Brasil não
// tem faixa de telefone reservada para exemplo, nem o Instagram uma de nomes de
// perfil: os números e os @ daqui foram escolhidos por serem improváveis, não por
// serem impossíveis, e nenhum teste liga para eles nem os abre.

/** @param {number} n @param {number} largura */
const zeros = (n, largura) => String(n).padStart(largura, '0')

/** Celulares inventados, como se escrevem na tela: (11) 90000-0000 a (11) 90000-0099. */
export const TELEFONES = Array.from({ length: 100 }, (_, i) => `(11) 90000-${zeros(i, 4)}`)

/** Fixos inventados: (11) 3000-0000 a (11) 3000-0099. */
export const FIXOS = Array.from({ length: 100 }, (_, i) => `(11) 3000-${zeros(i, 4)}`)

/** Os mesmos números só com dígitos, sem o 55: a forma em que se comparam. */
export const TELEFONES_DIGITOS = new Set([...TELEFONES, ...FIXOS].map((t) => t.replace(/\D/g, '')))

/** Os mesmos números em E.164. */
export const TELEFONES_E164 = [...TELEFONES_DIGITOS].map((d) => `+55${d}`)

const PALAVRAS = [
  'padaria', 'salao', 'oficina', 'mercado', 'clinica', 'estudio', 'academia', 'farmacia', 'pizzaria', 'barbearia',
  'floricultura', 'papelaria', 'otica', 'lavanderia', 'confeitaria', 'livraria', 'sorveteria', 'hortifruti',
  'costura', 'marcenaria'
]

/** Nomes de perfil de Instagram inventados, sem o sinal de arroba, em minúsculo. */
export const ARROBAS = PALAVRAS.map((p) => `exemplo_${p}`)

/** Nomes de negócio inventados. */
export const NOMES = PALAVRAS.map((p, i) => `${p[0].toUpperCase()}${p.slice(1)} Exemplo ${i + 1}`)

/** Domínios inventados, sem esquema. */
export const DOMINIOS = [
  ...PALAVRAS.slice(0, 10).map((p) => `${p}.exemplo.invalid`),
  ...Array.from({ length: 10 }, (_, i) => `exemplo-${i + 1}.invalid`)
]

/** E-mails inventados. */
export const EMAILS = DOMINIOS.map((d) => `contato@${d}`)

/**
 * Coordenadas inventadas dos lugares das fixturas do mapa, como "lat,lng". Cada
 * ponto da captura foi girado em torno do centro da cidade da consulta por um ângulo
 * próprio, sorteado de 60 a 300 graus: a distância ao centro continua a da captura
 * (é ela que os testes de raio medem), a direção é sorteada, e a posição de cada um
 * e o desenho do conjunto deixam de ser os de verdade. Dois pontos foram postos à mão.
 */
export const COORDENADAS = [
  // padaria em Barra do Chapéu, SP
  '-24.4707,-49.0274', '-24.473759,-49.018772', '-24.466964,-49.027894',
  // restaurante em Curitiba, PR
  '-25.4301,-49.2706', '-25.454353,-49.2904', '-25.456332,-49.266702', '-25.440217,-49.247408',
  '-25.448138,-49.24871', '-25.425179,-49.251197', '-25.433435,-49.272535', '-25.421979,-49.246433',
  '-25.423874,-49.27661', '-25.437501,-49.269582', '-25.421432,-49.233869', '-25.419135,-49.258878',
  '-25.447824,-49.266941', '-25.436175,-49.271698', '-25.433016,-49.258258', '-25.43914,-49.241971',
  '-25.421648,-49.281219', '-25.413804,-49.27361', '-25.405287,-49.253329', '-25.409397,-49.246476'
]

/** As cidades das consultas das fixturas: o único texto livre de lugar que não é inventado. */
export const CIDADES = ['Barra do Chapéu', 'Curitiba']

/** As categorias dos lugares das fixturas: genéricas, as de qualquer cidade. */
export const CATEGORIAS = ['Padaria', 'Restaurante', 'Restaurante brasileiro', 'Lanchonete', 'Cafeteria', 'Bar', 'Pizzaria', 'Doceria', 'Mercearia']

/** Centros de cidade, que são dado geográfico público e não de negócio. */
export const CENTROS = ['-24.473260999999997,-49.0244413']

/**
 * Códigos de post inventados: têm a forma de um código de verdade (o id da mídia em
 * base 64, com o instante nos bits de cima), com o instante e os bits de baixo
 * sorteados, e não abrem post nenhum.
 */
export const CODIGOS_DE_POST = [
  'DfZiUnFDXsz', 'DfVEpVvuCbd', 'DfTEgo9dKHu', 'DfPeozrqSOj', 'DfOyIQS1KAy', 'DfNuECnBQoG',
  'DfK7z5UBa1n', 'DfHtIjAGH_j', 'DfHKGR5fna_', 'DfECTtf1EOX', 'DfDGLyR2raZ', 'DfB_wAyOfxP'
]
