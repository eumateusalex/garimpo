// As pastas do motor: a de saída e a do cache. O que o motor grava lá (negócios, perfis, o HTML cru
// dos sites e dos perfis) é dado de negócio, e quem usa o garimpo de dentro de outro repositório não
// pode vê-lo no `git status`. Por isso a pasta que o motor cria, ou que encontra vazia, ganha um
// `.gitignore` com `*`, como faz um ambiente virtual. A pasta que já tem coisa de quem chamou fica
// como está: o motor não esconde arquivo que não é dele.
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Cria a pasta (e as de cima) e, se ela está vazia, deixa nela o `.gitignore` que ignora tudo.
 * @param {string} pasta
 */
export async function prepararPasta (pasta) {
  await mkdir(pasta, { recursive: true })
  if ((await readdir(pasta)).length === 0) await writeFile(join(pasta, '.gitignore'), '*\n')
}
