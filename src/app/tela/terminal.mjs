// O `garimpo tela` no terminal: abre a tela, diz o endereço, abre o navegador e espera o sinal
// para fechar. O terminal só mostra o endereço e a contagem de cada busca, nunca dado de negócio.
import { spawn } from 'node:child_process'
import { garimpar } from '../index.mjs'
import { abrirTela } from './servidor.mjs'

/** O comando que abre um endereço no navegador padrão de cada sistema. */
const ABRIDORES = /** @type {Record<string, string>} */ ({ win32: 'explorer.exe', darwin: 'open' })

/**
 * Abre o endereço no navegador padrão, sem esperar e sem falhar: se não abrir, o endereço já
 * está no terminal.
 * @param {string} url
 * @param {{ plataforma?: string, executar?: typeof spawn }} [como]
 */
export function abrirNavegador (url, { plataforma = process.platform, executar = spawn } = {}) {
  try {
    const filho = executar(ABRIDORES[plataforma] ?? 'xdg-open', [url], { detached: true, stdio: 'ignore' })
    filho.on('error', () => { /* silêncio declarado: sem o abridor, quem abre é a pessoa, pelo endereço do terminal */ })
    filho.unref()
  } catch {
    // silêncio declarado: sem o abridor, quem abre é a pessoa, pelo endereço do terminal
  }
}

/**
 * @param {Record<string, unknown>} v as opções já lidas da linha de comando
 * @param {object} ambiente
 * @param {string} ambiente.cwd onde fica a pasta saida/
 * @param {(texto: string) => void} ambiente.saida
 * @param {(texto: string) => void} ambiente.erro
 * @param {AbortSignal} [ambiente.sinal] fecha a tela
 * @param {(url: string) => void} [ambiente.abrir]
 * @returns {Promise<number>} o código de saída
 */
export async function rodarTela (v, { cwd, saida, erro, sinal, abrir = abrirNavegador }) {
  const sobra = Object.keys(v).find((chave) => chave !== 'porta' && chave !== 'nao-abrir')
  if (sobra !== undefined) {
    erro(`garimpo: a tela não tem a opção --${sobra} (garimpo --ajuda mostra o uso)\n`)
    return 2
  }
  let porta = 0
  if (v.porta !== undefined) {
    porta = Number(v.porta)
    if (!/^\d+$/.test(String(v.porta)) || porta > 65535) {
      erro('garimpo: --porta pede um número de 0 a 65535 (garimpo --ajuda mostra o uso)\n')
      return 2
    }
  }
  let tela
  try {
    tela = await abrirTela({ garimpar, raiz: cwd, porta, dizer: (t) => erro(`${t}\n`) })
  } catch (falha) {
    const codigo = /** @type {any} */ (falha)?.code ?? 'erro'
    erro(`garimpo: não deu para abrir a tela na porta ${porta} (${codigo === 'EADDRINUSE' ? 'a porta está em uso' : codigo})\n`)
    return 1
  }
  saida(`garimpo tela: aberta em ${tela.endereco}\no endereço leva a chave desta sessão: não compartilhe. Ctrl+C fecha.\n`)
  if (v['nao-abrir'] !== true) abrir(tela.endereco)
  await new Promise((resolver) => {
    if (sinal === undefined || sinal.aborted) return resolver(undefined)
    sinal.addEventListener('abort', () => resolver(undefined), { once: true })
  })
  await tela.fechar()
  saida('garimpo tela: fechada\n')
  return 0
}
