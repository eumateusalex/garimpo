import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Roda `corpo` com uma pasta temporária nova e a apaga no fim, passe ou falhe.
 * @template T
 * @param {(pasta: string) => Promise<T>} corpo
 * @returns {Promise<T>}
 */
export async function comPasta (corpo) {
  const pasta = await mkdtemp(join(tmpdir(), 'garimpo-teste-'))
  try {
    return await corpo(pasta)
  } finally {
    await rm(pasta, { recursive: true, force: true })
  }
}
