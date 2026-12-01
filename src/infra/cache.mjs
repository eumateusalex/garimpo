// O cache de respostas em disco, um arquivo por pedido. A chave é o hash do tipo
// e do pedido, então o nome do arquivo não mostra o endereço lido. O prazo é por
// tipo porque as fontes mudam em ritmos diferentes: o perfil do Instagram em um
// dia, o site em uma semana. Só entra resposta 2xx: erro e bloqueio guardados
// fariam a próxima execução repetir a falha sem nem perguntar de novo. O cache é ajuda, não
// dependência: arquivo que não se lê vale como ausente, e gravação que falha só deixa de guardar.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { CODIGOS, ErroGarimpo } from '../compartilhado/erros.mjs'

const DIA_MS = 24 * 60 * 60 * 1000

/** Validade padrão de cada tipo, em ms. */
export const PRAZOS_PADRAO = Object.freeze({ mapa: 3 * DIA_MS, site: 7 * DIA_MS, instagram: 1 * DIA_MS })

/**
 * @param {object} opcoes
 * @param {string} opcoes.pasta
 * @param {() => number} opcoes.agora
 * @param {Record<string, number>} [opcoes.prazos] validade por tipo, em ms; o que faltar vem do padrão
 * @param {boolean} [opcoes.ligado] desligado, o cache nunca lê nem grava
 * @returns {import('./http/cliente.mjs').Cache}
 */
export function criarCache ({ pasta, agora, prazos = {}, ligado = true }) {
  /** @type {Record<string, number>} */
  const validade = { ...PRAZOS_PADRAO, ...prazos }

  /** @param {string} tipo */
  function conferirTipo (tipo) {
    if (!Object.hasOwn(validade, tipo)) {
      throw new ErroGarimpo(CODIGOS.ENTRADA_INVALIDA, 'tipo de cache desconhecido')
    }
  }

  /**
   * @param {string} tipo
   * @param {string} pedido
   */
  function caminho (tipo, pedido) {
    const hash = createHash('sha256').update(tipo).update('\0').update(pedido).digest('hex')
    return join(pasta, `${hash}.json`)
  }

  return {
    async obter (tipo, pedido) {
      conferirTipo(tipo)
      if (!ligado) return null
      let bruto
      try {
        bruto = await readFile(caminho(tipo, pedido), 'utf8')
      } catch {
        return null // ausente, sem permissão ou não é arquivo: a resposta se pede de novo
      }
      let guardado
      try {
        guardado = JSON.parse(bruto)
      } catch {
        return null // gravação cortada por uma queda: vale como ausente, e a próxima gravação conserta
      }
      const r = guardado?.resposta
      if (typeof guardado?.em !== 'number' || typeof r?.status !== 'number' || typeof r?.texto !== 'string') return null
      if (agora() - guardado.em >= validade[tipo]) return null
      return { status: r.status, cabecalhos: r.cabecalhos ?? {}, texto: r.texto, ...(typeof r.url === 'string' ? { url: r.url } : {}) }
    },

    async gravar (tipo, pedido, resposta) {
      conferirTipo(tipo)
      if (!ligado) return
      if (resposta.status < 200 || resposta.status > 299) return false
      const destino = caminho(tipo, pedido)
      // um nome por gravação: dois pedidos iguais em voo não escrevem no mesmo provisório
      const provisorio = `${destino}.${randomUUID()}.tmp`
      try {
        await mkdir(pasta, { recursive: true })
        await writeFile(provisorio, JSON.stringify({ em: agora(), resposta }))
        await rename(provisorio, destino)
        return true
      } catch {
        await rm(provisorio, { force: true }).catch(() => { /* silêncio declarado: sem o provisório gravado, não há o que limpar, e o cache só deixa de guardar esta resposta */ })
        return false
      }
    }
  }
}
