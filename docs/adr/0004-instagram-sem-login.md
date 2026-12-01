# 0004 · O Instagram se lê sem login, pela página pública do perfil e pela consulta de cada post que a página web faz

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `src/infra/fontes/instagram.mjs`, `src/infra/fontes/instagram-pagina.mjs` e `src/infra/fontes/codigo-do-post.mjs`

## Contexto

Do perfil do @ que o negócio aponta, o garimpo quer seguidores, bio, links da
bio e o engajamento dos posts recentes. Qualquer caminho com login põe uma conta
em risco.

## Decisão

1. **A página pública do perfil** (1 pedido) traz o nome, a bio, os links, os
   seguidores e os 12 posts mais recentes.
2. **A data de cada post sai do próprio código do post**, sem pedido: o id da
   mídia carrega o instante (conferido em 4 de 4 posts, diferença de 0 s, em
   08/11/2026).
3. **A consulta de cada post** entra só para curtidas e comentários, nos N mais
   recentes (padrão 3, de 0 a 12; com 0 não há consulta). É a consulta interna
   que a página web faz ao abrir um post (`/api/graphql`, com o identificador do
   app web), mandada com os cookies e o token anônimos que a página inicial
   entrega a qualquer visitante. Uma sessão anônima serve a execução inteira; se a
   consulta for recusada, ela se abre de novo uma vez por perfil. A consulta não
   se repete em erro passageiro.
4. **"Não existe" só se diz com controle.** Um perfil que sabidamente existe
   (`controleInstagram`) precisa responder certo no mesmo instante; sem isso, o
   perfil sai `nao-verificado`. Resposta em página onde se esperava dado é
   `formato-mudou` ou `bloqueio`, nunca "sem dado".
5. **O fixado não é adivinhado.** Nem a página do perfil (106 posts de 7 perfis)
   nem a consulta por post (51 posts) trazem sinal de fixado, medido em
   08/11/2026. Todo post sai com fixado `nao-verificado`, e as médias saem de
   três jeitos: com todos os posts, sem o primeiro (que costuma ser o fixado) e
   sem os que se sabe fixados.
6. **O que não se leu nunca vira zero.** Curtida escondida sai `oculto` e não
   entra na média; perfil privado não tem post.

O bloqueio do Instagram (volta ao login, 429, página casca) vale só para o
Instagram: os perfis que faltam saem não lidos com o motivo, o resto da busca
segue, e a execução termina `parcial` com o motivo `instagram-bloqueado`. A
consulta de post que para não para os perfis: ver
[ADR 0011](0011-consulta-de-post-que-para.md).

## Alternativas descartadas

- **Ler os 12 posts um a um.** Quatro vezes mais pedidos para a mesma decisão.
- **Qualquer caminho com login.** Põe conta em risco.
- **Marcar o fixado pela data fora de ordem.** Erra quando o post é republicado.

## Consequências

- O Instagram é a fonte mais sensível a bloqueio, e por isso tem o ritmo mais
  lento (ver [ADR 0005](0005-ritmo-por-host.md)).
- O perfil que não se leu (bloqueio, formato) é pedido de novo na próxima
  execução.
