// Cada tipo com os hosts que o identificam; vale o host e qualquer subdomínio dele.
/** @type {Array<[string, string[]]>} */
const HOSTS_POR_TIPO = [
  ['instagram', ['instagram.com', 'instagr.am']],
  ['facebook', ['facebook.com', 'fb.com', 'fb.me']],
  ['whatsapp', ['wa.me', 'whatsapp.com']],
  // páginas de agregador de links: o que importa está nos links dela, não nela
  ['links', ['linktr.ee', 'beacons.ai', 'bio.link', 'lnk.bio', 'linkin.bio', 'taplink.cc', 'solo.to', 'allmylinks.com']],
  // outras redes: não são o site do negócio
  ['outro', ['tiktok.com', 'youtube.com', 'youtu.be', 'twitter.com', 'x.com', 'linkedin.com', 'pinterest.com', 'threads.net', 't.me', 'kwai.com']]
]

const TEM_ESQUEMA = /^[a-z][a-z0-9+.-]*:/i
// "localhost:3000" parece esquema; com a porta numérica depois dos dois pontos é host
const HOST_COM_PORTA = /^[^/:?#]+:\d+(?:[/?#]|$)/

/**
 * Normaliza um endereço de site: https quando falta o esquema, sem fragmento.
 * null para esquema que não é http e https, host sem ponto e endereço com
 * usuário e senha (que não deve circular em arquivo nem em log).
 * @param {string} texto
 * @returns {string | null}
 */
export function normalizarUrl (texto) {
  if (typeof texto !== 'string') return null
  let bruto = texto.trim()
  if (bruto === '') return null
  if (bruto.startsWith('//')) bruto = 'https:' + bruto
  else if (!TEM_ESQUEMA.test(bruto) || HOST_COM_PORTA.test(bruto)) bruto = 'https://' + bruto

  let url
  try {
    url = new URL(bruto)
  } catch {
    // endereço que o parser recusa é entrada ruim, e a resposta é null
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null
  if (!url.hostname.includes('.')) return null
  url.hash = ''
  return url.href
}

/**
 * O host em minúsculo e sem `www.`, ou null quando o endereço não vale.
 * @param {string} url
 * @returns {string | null}
 */
export function hostDe (url) {
  const normal = normalizarUrl(url)
  if (normal === null) return null
  return new URL(normal).hostname.replace(/^www\./, '')
}

/**
 * Quem é o dono do endereço: o próprio negócio ou uma rede, uma página de links.
 * @param {string} url
 * @returns {'proprio' | 'instagram' | 'facebook' | 'whatsapp' | 'links' | 'outro' | null}
 */
export function tipoDeSite (url) {
  const host = hostDe(url)
  return host === null ? null : tipoDoHost(host)
}

/**
 * O dono pelo host já lido (minúsculo e sem o "www."), para quem já tem a URL na mão e não
 * precisa ler o endereço de novo.
 * @param {string} host
 * @returns {'proprio' | 'instagram' | 'facebook' | 'whatsapp' | 'links' | 'outro'}
 */
export function tipoDoHost (host) {
  for (const [tipo, hosts] of HOSTS_POR_TIPO) {
    if (hosts.some((h) => host === h || host.endsWith('.' + h))) {
      return /** @type {'instagram' | 'facebook' | 'whatsapp' | 'links' | 'outro'} */ (tipo)
    }
  }
  return 'proprio'
}

const IPV4_PONTUADO = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

/**
 * O IPv4 (já em notação pontuada) cai numa faixa que não é a internet pública?
 * Loopback, privados, link-local (a nuvem guarda os metadados em 169.254.169.254),
 * CGNAT, 0.0.0.0/8, documentação, benchmark, multicast e reservados.
 * @param {number[]} octetos os quatro, em ordem; só os três primeiros decidem
 */
function ipv4Interno (octetos) {
  const [a, b, c] = octetos
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  return a >= 224
}

/**
 * Os oito grupos de 16 bits de um IPv6 sem colchetes, ou null se o texto não é IPv6.
 * @param {string} texto
 * @returns {number[] | null}
 */
function gruposDoIpv6 (texto) {
  let corpo = texto
  const ponta = corpo.lastIndexOf(':')
  const v4 = IPV4_PONTUADO.exec(corpo.slice(ponta + 1))
  if (v4) {
    const [, a, b, c, d] = v4.map(Number)
    corpo = `${corpo.slice(0, ponta + 1)}${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`
  }
  const lados = corpo.split('::')
  if (lados.length > 2) return null
  const lado = (/** @type {string} */ t) => (t === '' ? [] : t.split(':'))
  const antes = lado(lados[0])
  const depois = lado(lados[1] ?? '')
  const faltam = 8 - antes.length - depois.length
  if (lados.length === 1 ? faltam !== 0 : faltam < 1) return null
  const grupos = [...antes, ...Array(lados.length === 1 ? 0 : faltam).fill('0'), ...depois]
  if (!grupos.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null
  return grupos.map((g) => parseInt(g, 16))
}

/** @param {number[]} g */
function ipv6Interno (g) {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g
  const zeroAteOQuinto = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0
  const doisV4 = (/** @type {number} */ x, /** @type {number} */ y) => [x >> 8, x & 255, y >> 8, y & 255]
  if (zeroAteOQuinto && g5 === 0) return true // :: , ::1 e o IPv4 compatível
  if (zeroAteOQuinto && g5 === 0xffff) return ipv4Interno(doisV4(g6, g7)) // IPv4 mapeado
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return ipv4Interno(doisV4(g6, g7)) // NAT64
  // NAT64 de uso local (64:ff9b:1::/48): o bloco inteiro não se alcança pela internet, e o prefixo
  // pode ter de /48 a /96, cada um com o IPv4 num lugar: interno, seja qual for o IPv4 dentro
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 1) return true
  if (g0 === 0x2002) return ipv4Interno(doisV4(g1, g2)) // 6to4
  if ((g0 & 0xfe00) === 0xfc00) return true // ULA
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true // link-local e site-local
  if ((g0 & 0xff00) === 0xff00) return true // multicast
  return g0 === 0x2001 && g1 === 0x0db8 // documentação
}

/**
 * O texto é um IP literal de rede interna, em qualquer grafia que o parser de URL entende
 * (2130706433, 0x7f.1, 127.1, [::ffff:7f00:1])? Nome de domínio dá false: o nome só se
 * conhece pelo endereço a que ele resolve, e quem resolve confere cada um com esta função.
 * @param {string} texto
 * @returns {boolean}
 */
export function ehEnderecoInterno (texto) {
  if (typeof texto !== 'string' || texto.trim() === '') return false
  const bruto = texto.trim()
  const comColchetes = bruto.includes(':') && !bruto.startsWith('[') ? `[${bruto}]` : bruto
  let hostname
  try {
    hostname = new URL(`http://${comColchetes}/`).hostname
  } catch {
    // o que o parser recusa não é IP literal: quem chama decide o que fazer com o nome
    return false
  }
  if (hostname.startsWith('[')) {
    const grupos = gruposDoIpv6(hostname.slice(1, -1))
    return grupos !== null && ipv6Interno(grupos)
  }
  const v4 = IPV4_PONTUADO.exec(hostname)
  return v4 !== null && ipv4Interno(v4.slice(1).map(Number))
}
