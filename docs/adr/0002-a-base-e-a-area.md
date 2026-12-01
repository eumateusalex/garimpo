# 0002 · A base e a área: cinco consultas por ramo, e a área da cidade delimita o que se lê a fundo

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `src/dominio/consultas.mjs` e `src/app/motor.mjs`

## Contexto

Uma consulta só ("padaria em Cidade, UF") não traz todos os negócios de uma
cidade: o mapa corta a lista e completa com o que há longe. Ler a fundo (site e
Instagram) tudo o que vem gasta o tempo da execução em cidade vizinha.

## Decisão

1. **A base.** Cada ramo faz primeiro a consulta pelo nome da cidade. Todo
   negócio que ela traz se guarda, de perto ou de longe, com a distância do
   centro e a cidade do endereço: cortar é filtro de quem chama.
2. **A caixa da cidade.** Quando as bases de todos os ramos terminam, sai delas,
   uma vez, a caixa da cidade: o menor retângulo dos negócios cujo endereço cita
   a cidade, com 1 km de margem. Quem chama pode passar a sua em `caixa`. Cada
   negócio ganha a marca `naArea`.
3. **A passada pela área.** Com a área ligada (o padrão), cada ramo faz mais
   quatro consultas, uma por quarto da caixa. Cada uma lê a página seguinte só
   enquanto a anterior trouxer negócio dentro da caixa que a execução ainda não
   tinha visto, e o que ela traz de fora da caixa não se guarda.
4. **O que se lê a fundo.** O site e o Instagram se leem, por padrão, só para os
   negócios da área; `lerForaDaArea` lê também os de fora.

Medido em 08/11/2026 contra uma lista de referência de duas cidades: a base e a
área juntas acharam 22 de 23 e 17 de 17 negócios, com ~105 pedidos e 6 a 7
minutos de mapa por cidade com 17 ramos. Numa cidade pequena, com as células
paginando sem freio, o mapa levou 13,9 minutos e trouxe 3.126 negócios, dos quais
145 no município, e a área acrescentou só 1: daí o freio da paginação.

## Alternativas descartadas

- **Só a consulta com a cidade.** Achou 91% e 94% (1 a 2 minutos por cidade).
  Continua disponível como busca rápida (`area: false`, `--sem-area`).
- **Grade 3 por 3.** O dobro de pedidos, nenhum negócio a mais.
- **Ler a fundo tudo o que vem.** O tempo vai para cidade vizinha.
- **Cortar a base pela distância.** Seria um corte fixo dentro do motor; o
  recorte é decisão de quem chama.
- **Um serviço de geocodificação para a caixa.** Mais um host de fora, mais um
  formato para quebrar.

## Consequências

- Sem `caixa` dada, o negócio só sai depois que todas as bases terminam, porque
  a marca `naArea` depende da caixa.
- Uma cidade cujo nome quase não aparece nos endereços gera uma caixa pequena; a
  caixa de quem chama resolve.
