# 0015 · Um acento só, o lápis-lazúli, para o achado e a ação

- **Estado:** substituída pela [0016](0016-chao-e-cartao-verde-do-achado.md), 30/11/2026
- **Substitui em parte:** a [0013](0013-identidade-em-marca.md), no que ela diz da cor
- **Onde mora:** `marca/tokens.json`, `scripts/marca.mjs` e `testes/marca/marca.test.mjs`

## Contexto

A 0013 deixou o preto como único acento: o botão, o foco e o ponto do achado
eram todos preto (branco, no escuro). Com a tela pronta, isso apagou a coisa
mais importante dela. O negócio que passou no filtro tinha o mesmo peso de
qualquer texto, o botão principal competia com o título, e o símbolo, um crivo
com um ponto que passa, não tinha o que o distinguisse do cinza à volta.

## Decisão

- **Um acento só, o lápis-lazúli** (`#2F45E8` no claro, `#7C8CFF` no escuro).
  Ele marca três coisas e nada mais: o achado (o ponto do símbolo, o ponto e o
  número do filtro na tela), a ação principal e o anel de foco. O halo atrás do
  ponto do achado tem papel próprio (`achado-fundo`).
- **Cinzas próprios, levemente frios**, no lugar dos cinzas neutros de sistema:
  um papel e uma névoa quase brancos no claro, e uma escala de grafite no escuro.
- **Os estados continuam em verde, laranja e vermelho**, recalibrados para
  passar no contraste sobre os fundos novos. Eles informam, o lápis pede ação ou
  aponta o achado: os dois papéis não se misturam.
- **O símbolo se move**: `marca.css` traz o `peneirar` (os pontos de apoio
  descem em onda e o achado cresce e assenta), para quem quiser o crivo vivo,
  como o andamento da tela. Com movimento reduzido, a duração vira zero.

## Alternativas descartadas

- **Manter o preto:** é o que apagou o achado.
- **Azul de sistema:** é o acento comum das ferramentas (a mesma razão por que a
  0013 descartou a Bateia). O lápis é mais fundo e mais violeta, e fica longe
  do azul de link.
- **Verde ou âmbar como acento:** colidem com os estados "certo" e "aviso".
- **Dois acentos (um para a ação, outro para o achado):** a tela passa a ter
  duas cores pedindo atenção, e a 0013 já marcava isso como razão para reabrir.

## Consequências

- O teste de contraste cobre o achado sobre o fundo, a superfície e o halo
  novo (`achado-fundo`), com 3:1, no claro e no escuro. O `apoio` é decorativo e
  fica fora da conta.
- Toda superfície que lê `marca.css` (a tela e a página do produto) muda junto,
  sem cor escrita à mão.

## Quando reabrir

Se uma superfície pedir um segundo acento, ou se o lápis deixar de passar no
contraste num tema novo.
