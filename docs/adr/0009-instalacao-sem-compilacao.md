# 0009 · Instalação de um comando, sem compilação

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `package.json` e `testes/app/instalar.test.mjs`

## Contexto

O garimpo é usado como linha de comando e como biblioteca dentro de outros
projetos. A instalação precisa ser um comando só e não pode falhar em silêncio.

## Decisão

O código que roda é o código que se instala: JavaScript ESM (`.mjs`) com os
tipos em JSDoc, conferidos pelo TypeScript só no desenvolvimento
(`tsc --noEmit` com `checkJs`). A instalação é:

```
npm install github:eumateusalex/garimpo#vX.Y.Z
```

O pacote leva só `src/`, `marca/`, `docs/` (sem `docs/imagens/`), o README e a
licença. Um teste empacota o
projeto (`npm pack`), instala o pacote numa pasta vazia, sem rede, e roda a
ajuda e uma busca contra um servidor local.

## Alternativas descartadas

- **TypeScript compilado na instalação.** Quem instala baixaria as ferramentas
  de desenvolvimento e compilaria a cada instalação, que pode falhar sem barulho.
- **Publicar num registro de pacotes desde o início.** Conta e token a mais
  antes de a interface estabilizar; o `package.json` já está pronto para isso.

## Consequências

- Exige Node 24 ou mais novo em quem instala (`engines`).
- Fixar a tag de uma versão (`#vX.Y.Z`) é o jeito de instalar uma versão
  estável; sem a tag, instala-se o que estiver na branch principal.
