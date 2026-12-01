# Instruções para agentes de código

Este arquivo é para assistentes de código que trabalham neste repositório. As
regras completas estão no [CONTRIBUTING.md](CONTRIBUTING.md); o essencial:

- **Antes de dizer pronto**, rode `npm run check` (tipos, lint e testes com
  cobertura) e deixe verde.
- **Camadas**: `app` → `dominio`, `infra`, `compartilhado`; `infra` → `dominio`,
  `compartilhado`; `dominio` → `compartilhado`; `compartilhado` não importa
  nada. Veja [docs/arquitetura.md](docs/arquitetura.md).
- **Sem dependência de produção** e sem etapa de compilação: JavaScript puro em
  `.mjs`, com os tipos em JSDoc.
- **Testes sem rede**, com `node:test` e os servidores falsos de
  `testes/auxiliares/`.
- **Nenhum dado real** em teste, fixtura, comentário ou commit: dado de teste sai
  de `testes/fixturas/inventados.mjs`. A pasta `saida/` nunca entra no Git.
- **Arquivo de `src/` com até 400 linhas.**
- **Português do Brasil** em nomes, comentários, mensagens e documentação.
- **Mudou o comportamento, muda a documentação**: o README e, se for decisão de
  arquitetura, um registro novo em `docs/adr/`.
