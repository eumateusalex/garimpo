// O diário da execução e a trava da pasta. O diário é uma linha de JSON por
// evento, só com ids e estados (nunca dado de negócio), e é o que deixa uma
// execução cortada retomar pulando o que já terminou. A trava impede duas
// execuções de escreverem na mesma pasta ao mesmo tempo.
import { createHash } from 'node:crypto'
import { appendFile, link, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { CODIGOS, ErroGarimpo } from '../compartilhado/erros.mjs'

// a consulta concluída e a falha: o que se leu de cada negócio mora nos arquivos da pasta, nunca aqui
const TIPOS = new Set(['consulta', 'falha'])
const CHAVE = /^[A-Za-z0-9_.:-]{1,100}$/
const ESTADO = /^[a-z0-9-]{1,40}$/
const SO_DIGITOS_LONGOS = /^\d{8,}$/

/**
 * A chave que o diário guarda no lugar de um id ou de um texto: o prefixo mais o começo do hash.
 * O prefixo importa: o hash só de algarismos o diário tomaria por telefone e recusaria.
 * @param {string} prefixo
 * @param {string} texto
 */
export const chaveDoDiario = (prefixo, texto) => `${prefixo}-${createHash('sha1').update(texto).digest('hex').slice(0, 16)}`

/** @param {any} e @param {string} codigo */
const temCodigo = (e, codigo) => e?.code === codigo

/**
 * @typedef {{ tipo: 'consulta' | 'falha', chave: string, estado: string }} EventoNovo
 */

/**
 * @param {unknown} linha
 * @returns {linha is { tipo: string, chave: string, estado: string }}
 */
function linhaValida (linha) {
  const l = /** @type {any} */ (linha)
  return typeof l === 'object' && l !== null && TIPOS.has(l.tipo) && typeof l.chave === 'string' && typeof l.estado === 'string'
}

/** @param {EventoNovo} evento */
function conferirEvento (evento) {
  if (!TIPOS.has(evento.tipo)) throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'tipo de evento desconhecido')
  if (!CHAVE.test(evento.chave) || SO_DIGITOS_LONGOS.test(evento.chave)) {
    throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'a chave do evento tem de ser só um id')
  }
  if (!ESTADO.test(evento.estado)) throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'o estado do evento tem de ser um rótulo')
}

/** @param {string} tipo @param {string} chave */
const marca = (tipo, chave) => `${tipo}\0${chave}`

/**
 * Lê o diário que já existe: o que terminou e quantas linhas não deram para ler.
 * @param {string} arquivo
 */
async function lerAntigo (arquivo) {
  /** @type {Set<string>} */
  const concluidos = new Set()
  let ignoradas = 0
  let texto = ''
  try {
    texto = await readFile(arquivo, 'utf8')
  } catch (erro) {
    if (!temCodigo(erro, 'ENOENT')) throw erro
  }
  for (const linha of texto.split('\n')) {
    if (linha === '') continue
    let lido
    try {
      lido = JSON.parse(linha)
    } catch {
      ignoradas += 1 // linha cortada por uma queda
      continue
    }
    if (!linhaValida(lido)) {
      ignoradas += 1
      continue
    }
    if (lido.tipo !== 'falha') concluidos.add(marca(lido.tipo, lido.chave))
  }
  return { concluidos, ignoradas, semQuebraNoFim: texto !== '' && !texto.endsWith('\n') }
}

/**
 * @param {string} pasta
 * @param {{ execId: string, agora: () => number }} opcoes
 */
export async function abrirDiario (pasta, { execId, agora }) {
  await mkdir(pasta, { recursive: true })
  const arquivo = join(pasta, 'diario.jsonl')
  const { concluidos, ignoradas, semQuebraNoFim } = await lerAntigo(arquivo)
  // Se a última linha ficou sem quebra, a próxima gravação grudaria nela.
  if (semQuebraNoFim) await appendFile(arquivo, '\n')

  let fila = Promise.resolve()
  return {
    /** @param {EventoNovo} evento */
    async registrar (evento) {
      conferirEvento(evento)
      const linha = JSON.stringify({
        t: new Date(agora()).toISOString(), execId, tipo: evento.tipo, chave: evento.chave, estado: evento.estado
      }) + '\n'
      const gravada = fila.then(() => appendFile(arquivo, linha))
      fila = gravada.catch(() => { /* silêncio declarado: o erro volta para quem registrou, e a fila segue para os próximos */ })
      await gravada
      if (evento.tipo !== 'falha') concluidos.add(marca(evento.tipo, evento.chave))
    },
    /** @param {string} tipo @param {string} chave */
    concluido: (tipo, chave) => concluidos.has(marca(tipo, chave)),
    linhasIgnoradas: ignoradas
  }
}

/** @param {number} pid */
function processoVivo (pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (erro) {
    return temCodigo(erro, 'EPERM') // existe, mas é de outro usuário
  }
}

/** As travas que este processo segura agora, pela pasta de verdade (a grafia e o atalho não contam): o pid sozinho não diz se a trava é desta vida dele. */
const travasDesteProcesso = new Set()

/**
 * Pega a pasta para esta execução. O arquivo `.trava` guarda o pid de quem
 * segura e nasce por `link` (atômico: nunca aparece pela metade). Trava de
 * processo que morreu é assumida, porque uma queda não pode travar a pasta
 * para sempre; a trava com o pid deste processo que ele não segura também é
 * velha (o sistema devolveu o pid a um processo novo, como no contêiner).
 * @param {string} pasta
 * @param {{ estaVivo?: (pid: number) => boolean, renomear?: (de: string, para: string) => Promise<void> }} [opcoes]
 */
export async function travar (pasta, { estaVivo = processoVivo, renomear = rename } = {}) {
  await mkdir(pasta, { recursive: true })
  const caminho = resolve(pasta, '.trava')
  // a chave é a pasta de verdade, tirada depois de ela existir: `C:` e `c:`, ou um atalho, são a mesma trava
  const chave = await realpath(pasta)
  const meu = String(process.pid)

  /** @returns {Promise<boolean>} */
  async function tentarCriar () {
    const provisorio = `${caminho}.${meu}.${Math.random().toString(36).slice(2)}`
    await writeFile(provisorio, meu)
    try {
      await link(provisorio, caminho)
      return true
    } catch (erro) {
      if (temCodigo(erro, 'EEXIST')) return false
      throw erro
    } finally {
      await rm(provisorio, { force: true })
    }
  }

  let assumida = false
  /** @type {number | null} */
  let pidAnterior = null
  if (!(await tentarCriar())) {
    const conteudo = (await readFile(caminho, 'utf8').catch(() => '')).trim()
    const pid = /^\d+$/.test(conteudo) ? Number(conteudo) : null
    const doutraVida = conteudo === meu && !travasDesteProcesso.has(chave)
    if (pid !== null && !doutraVida && estaVivo(pid)) {
      throw new ErroGarimpo(CODIGOS.TRAVADO, 'já há uma execução usando esta pasta', { pid })
    }
    assumida = true
    pidAnterior = pid
    // Sai de cena a trava velha e tenta de novo; se outro entrou nesse meio tempo, ele ganhou.
    const velha = `${caminho}.velha.${meu}`
    // só o sumiço da trava velha (ENOENT) se perdoa: o objetivo foi cumprido. Qualquer outra falha é a verdadeira
    await renomear(caminho, velha).catch((/** @type {unknown} */ erro) => { if (!temCodigo(erro, 'ENOENT')) throw erro })
    // o que saiu de cena tem de ser a trava velha que se leu: se outro assumiu entre a leitura
    // e a troca, a trava dele volta para o lugar e quem chegou depois perde
    const tirada = await readFile(velha, 'utf8').then((t) => t.trim(), () => null)
    if (tirada !== null && tirada !== conteudo) {
      await link(velha, caminho).catch(() => { /* silêncio declarado: se um terceiro já criou outra, a dele vale */ })
      await rm(velha, { force: true })
      throw new ErroGarimpo(CODIGOS.TRAVADO, 'outra execução pegou a pasta primeiro', { pid: null })
    }
    await rm(velha, { force: true })
    if (!(await tentarCriar())) {
      throw new ErroGarimpo(CODIGOS.TRAVADO, 'outra execução pegou a pasta primeiro', { pid: null })
    }
  }

  travasDesteProcesso.add(chave)
  let solta = false
  return {
    assumida,
    pidAnterior,
    async soltar () {
      if (solta) return
      solta = true
      travasDesteProcesso.delete(chave)
      const conteudo = (await readFile(caminho, 'utf8').catch(() => '')).trim()
      if (conteudo === meu) await rm(caminho, { force: true })
    }
  }
}
