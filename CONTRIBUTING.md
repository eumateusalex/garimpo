# Como contribuir

Obrigado pelo interesse. Este guia diz como preparar o ambiente, o que o código
espera de uma mudança e como ela chega ao repositório.

## Preparar o ambiente

Precisa de Node.js 24 ou mais novo (a versão está em `.nvmrc`).

```
git clone https://github.com/eumateusalex/garimpo.git
cd garimpo
npm ci
npm run check
```

| Comando | O que faz |
|---|---|
| `npm test` | roda os testes |
| `npm run test:coverage` | roda os testes com o piso de cobertura de `src/` |
| `npm run lint` | roda o ESLint |
| `npm run typecheck` | confere os tipos do JSDoc com o TypeScript, sem gerar nada |
| `npm run check` | o `typecheck`, o `lint` e o `test:coverage`, nessa ordem: é o que o CI roda |

## Como o código está organizado

O código fica em `src/`, em quatro camadas, e a importação só anda num sentido:

| Camada | O que tem | Pode importar |
|---|---|---|
| `app/` | a linha de comando, a biblioteca e o motor que orquestra a busca | `dominio`, `infra`, `compartilhado` |
| `infra/` | rede, disco, cache e a leitura de cada fonte | `dominio`, `compartilhado` |
| `dominio/` | as regras do negócio, sem rede nem disco | `compartilhado` |
| `compartilhado/` | tipos, erros, normalização de texto, telefone, @ e URL | nada |

O teste `testes/regras/camadas.test.mjs` reprova importação fora dessa direção.
A [arquitetura](docs/arquitetura.md) explica cada parte, e os
[registros de decisão](docs/adr/README.md) dizem por que cada escolha é a que é.

## O que uma mudança precisa ter

- **Nenhuma dependência de produção.** O pacote roda só com o Node. Ferramenta
  de desenvolvimento entra em `devDependencies`, com a versão fixa.
- **Teste junto.** Mudança de comportamento chega com o teste que falharia sem
  ela. Os testes usam o executor do próprio Node (`node:test`) e ficam em
  `testes/`, espelhando as pastas de `src/`.
- **Nenhum teste usa a rede.** O mapa, o Instagram e os sites são servidores
  locais (`testes/auxiliares/`) que servem as fixturas de `testes/fixturas/`.
- **Nenhum dado real.** Dado de teste sai só de `testes/fixturas/inventados.mjs`.
  Nas fixturas, `testes/regras/fixturas.test.mjs` reprova telefone, @ (com ou sem
  o sinal), link de perfil, e-mail, site (com ou sem esquema, fora das
  plataformas e do domínio reservado `.invalid`), coordenada, categoria e código
  de post que não estejam na lista, e o nome, o endereço e o id de lugar, ou o
  nome e a bio de perfil, que não sejam "Texto inventado N". O horário não tem
  como ser conferido por máquina: é inventado à mão. Fora das fixturas, a regra é
  a mesma e quem confere é a revisão. A captura original nunca entra no Git, nem
  a pasta `saida/` de uma busca.
- **Arquivo curto.** Um arquivo de `src/` tem no máximo 400 linhas (o lint
  cobra). Passou disso, é hora de separar.
- **Tipos no JSDoc.** O código é JavaScript puro (`.mjs`), com os tipos em
  comentário, conferidos pelo `npm run typecheck`.
- **Português.** Nomes, comentários, mensagens e documentação estão em
  português do Brasil.
- **Documentação em dia.** Mudou uma opção, um campo da saída ou um código de
  saída, o README muda junto. Decisão de arquitetura nova ganha um registro em
  `docs/adr/`.
- **A marca se gera.** O CSS e os SVGs de `marca/` saem de `marca/tokens.json`
  e `marca/desenho.json`: mudou um dos dois, rode `node scripts/marca.mjs`. O
  teste reprova o arquivo gerado que ficou para trás.

## Criar uma fixtura

Quando uma fonte muda de formato, o conserto começa por uma fixtura com a forma
nova.

- **Mapa e Instagram.** Capture a resposta real fora do repositório e passe pelo
  anonimizador, que troca cada texto e número por um valor inventado e mantém a
  estrutura. Ele aceita JSON puro (o Instagram) e a resposta da busca do mapa,
  com o prefixo `)]}'` antes do JSON:

  ```
  node scripts/anonimizar.mjs <captura> testes/fixturas/<fonte>/<nome>
  ```

  `--manter a,b` preserva só o que precisa ficar: a consulta do mapa, os dias da
  semana e os marcadores da estrutura. Horário e categoria nunca se mantêm.
  `--semente` muda a troca.

  O anonimizador troca tudo, então o que o teste precisa com a forma real se põe
  à mão na saída dele, antes do commit:

  - a coordenada de cada lugar e o código de cada post, tirados de
    `testes/fixturas/inventados.mjs` (acrescente lá os novos: coordenada girada
    em torno do centro da cidade, código com o instante que o teste quer e os
    bits de baixo sorteados);
  - a categoria, uma das genéricas da lista;
  - o horário, inventado (em quartos de hora, na ordem que o teste precisa).

  Rode `npm test`: o teste das fixturas reprova o que tiver ficado de fora da
  lista.
- **Site.** Cada site é diferente, então não há uma resposta para capturar: as
  fixturas de `testes/fixturas/site/` são páginas curtas escritas à mão, uma
  por jeito de mostrar o contato (link de perfil, dados estruturados, rodapé,
  texto solto), com dado da lista de inventados.

## Testar contra um servidor local

A variável `GARIMPO_ENDERECOS` troca o endereço do mapa e do Instagram por um
servidor local e pode zerar o intervalo entre pedidos. Ela não libera a leitura
de sites na rede local: isso só se liga por dentro, na chamada `principal(argv,
{ permitirRedeLocal: true })` que os testes fazem, e o programa publicado nunca
liga. No bash, zsh ou Git Bash:

```
GARIMPO_ENDERECOS='{"mapa":"http://127.0.0.1:8080","instagram":"http://127.0.0.1:8081","ritmoMs":0}' garimpo conferir
```

No PowerShell:

```
$env:GARIMPO_ENDERECOS = '{"mapa":"http://127.0.0.1:8080","instagram":"http://127.0.0.1:8081","ritmoMs":0}'
garimpo conferir
Remove-Item Env:GARIMPO_ENDERECOS
```

Ela existe para os testes. Contra os serviços de verdade, não acelere o ritmo
(veja o [uso responsável](docs/uso-responsavel.md)).

## Enviar a mudança

1. Abra uma issue antes de uma mudança grande, para combinar o caminho.
2. Crie um branch a partir do `main`.
3. Deixe o `npm run check` verde.
4. Escreva a mensagem do commit dizendo o que mudou e por quê, no presente.
5. Abra o pull request contando o problema, a solução e como você testou.

Vulnerabilidade não se reporta em issue: veja o [SECURITY.md](SECURITY.md).
