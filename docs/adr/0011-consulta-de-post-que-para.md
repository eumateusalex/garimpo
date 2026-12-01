# 0011 · A consulta de post que para não para a leitura dos perfis

- **Estado:** aceita, 25/11/2026
- **Completa:** [0004](0004-instagram-sem-login.md), no passo 3 (a consulta de cada post)
- **Onde mora:** `src/infra/fontes/instagram.mjs`, `src/app/motor-instagram.mjs` e `src/app/conferir.mjs`

## Contexto

Numa busca real de dez ramos numa cidade pequena, em 24/11/2026, o mapa achou
1010 negócios e 168 com @, mas só 1 perfil foi lido: a execução terminou como
`instagram-formato-mudou`. A página do perfil continuava respondendo certo. O
que mudou foi a consulta de post: ela voltava `200` com uma lista de erros e
sem dados, e o leitor tomava qualquer resposta sem dados por formato que mudou,
o que parava a etapa inteira.

Medido com poucos pedidos espaçados, sem login, em 25/11/2026:

| Pedido | Resposta |
|---|---|
| página inicial | `200`, com o token anônimo e os cookies `csrftoken` e `mid` |
| página do perfil | `200`, com o perfil e os 12 códigos de post |
| consulta de post, identificador em uso | `200`, `{"errors":[{"message":"Rate limit exceeded","code":1675004}]}` |
| a mesma, com os cabeçalhos `x-asbd-id`, `x-ig-www-claim` e `x-requested-with` | a mesma resposta: os cabeçalhos não mudam o limite |
| consulta com um identificador que não existe | `200`, `{"errors":[{"message":"The GraphQL document with ID … was not found."}]}` |

O identificador em uso, portanto, ainda existe, e o limite da consulta anônima é
separado do limite da página do perfil.

## Decisão

1. **Lista de erros sem dados é uma resposta que se entende.** O código `1675004`
   ou a mensagem de limite é `limite`; o identificador que não existe mais é
   `formato-mudou` (esperar não resolve, a troca do identificador resolve); o
   resto é `bloqueio`.
2. **A consulta que para fica parada até o fim da execução**, sem gastar pedido,
   e não renova a sessão anônima por causa de um limite.
3. **Os perfis seguem lidos pela página**, sem curtidas nem comentários, e a
   execução sai `parcial` com o motivo `instagram-consulta-<motivo>`.
4. **O `conferir` diz a página e a consulta em linhas separadas.**

## Alternativas descartadas

- **Abrir uma sessão anônima nova a cada limite.** O limite não é da sessão:
  só gasta pedidos e chama atenção.
- **Mandar mais cabeçalhos de navegador.** Medido: a resposta não muda.
- **Parar a etapa inteira.** Joga fora os dados da página, que continuam vindo.

## Consequências

- Em dia de limite, o perfil sai com seguidores, bio e links, e as médias de
  engajamento ficam vazias, nunca zero.
- O identificador da consulta ainda é um número fixo no código: quando ele sair
  de uso, o `conferir` mostra a linha da consulta como `formato mudou` e a da
  página como `ok`.
