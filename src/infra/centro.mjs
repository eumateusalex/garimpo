// O centro da cidade, guardado na pasta da busca: uma retomada não pede ao mapa de novo o que
// já sabe, e as consultas da área (que dependem do centro) saem iguais, com a mesma chave no diário.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { semAcento } from '../compartilhado/texto.mjs'

/** @param {string} cidade @param {string} uf */
const chaveDe = (cidade, uf) => `${semAcento(cidade).toLowerCase().trim()}|${uf.toUpperCase()}`

/**
 * O centro guardado para esta cidade, ou null quando não há ou é de outra cidade.
 * @param {string} pasta
 * @param {string} cidade
 * @param {string} uf
 * @returns {Promise<{ lat: number, lng: number } | null>}
 */
export async function lerCentro (pasta, cidade, uf) {
  try {
    const lido = JSON.parse(await readFile(join(pasta, 'centro.json'), 'utf8'))
    if (lido?.cidade !== chaveDe(cidade, uf) || !Number.isFinite(lido.lat) || !Number.isFinite(lido.lng)) return null
    return { lat: lido.lat, lng: lido.lng }
  } catch {
    return null // sem arquivo, ou cortado por uma queda: vale como ausente, e o mapa responde de novo
  }
}

/**
 * @param {string} pasta
 * @param {string} cidade
 * @param {string} uf
 * @param {{ lat: number, lng: number }} centro
 */
export async function gravarCentro (pasta, cidade, uf, centro) {
  await mkdir(pasta, { recursive: true })
  await writeFile(join(pasta, 'centro.json'), JSON.stringify({ cidade: chaveDe(cidade, uf), lat: centro.lat, lng: centro.lng }) + '\n')
}
