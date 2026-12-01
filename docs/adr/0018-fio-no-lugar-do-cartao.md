# 0018 · Fio no lugar do cartão

- **Estado:** aceita, 01/12/2026
- **Substitui:** da [0016](0016-chao-e-cartao-verde-do-achado.md), a superfície
  (o chão com grão, os cartões brancos e a ficha escura do número)
- **Onde mora:** `src/app/tela/pagina/tela.css` e `src/app/tela/pagina/resultado.css`

## Contexto

Com cartões, a tela empilhava superfícies: o chão com grão, o cartão branco da
busca, o do resultado e, dentro dele, uma ficha por trilha, uma por número, uma
por passo. Cada nível pedia canto, sombra e fundo próprios, e o número que
importa (quantos passaram no filtro) dividia o peso com a moldura em volta. A
tabela, que é o resultado, ficava dentro de um cartão dentro do chão.

## Decisão

- **Chão liso, sem grão e sem cartão.** Um fio cheio na cor do texto abre a
  folha embaixo do topo; um fio fino separa a busca do resultado. As trilhas são
  três colunas separadas por fio, os passos do estado vazio são linhas
  numeradas (01, 02, 03) e o relatório abre com fio cheio.
- **O rótulo, o cabeçalho da tabela e todo número em mono**, sem caixa alta.
- **O número do filtro é o principal:** vem primeiro, maior e no verde do
  achado, separado dos outros por um fio. Os outros são de apoio, menores. A
  nota da tabela alinha à direita, como número.
- **Dois raios e uma sombra.** O controle (campo, botão, seletor) usa o raio do
  controle; o detalhe, o único painel que flutua, usa o raio do painel e é o
  único com sombra. A situação do negócio continua em pílula, como selo.
- **O atalho da conversa é um link sublinhado** no verde do achado, sem fundo.
- **A busca de agora** se marca nas buscas anteriores com um fio verde à
  esquerda.

## Alternativas descartadas

- **Folha:** a tela inteira como um papel branco sobre o chão. Mantinha um
  cartão, só que maior.
- **Terminal:** o andamento como um bloco escuro em mono. Chamava mais atenção
  que a tabela, que é o resultado.
- **Denso:** linhas baixas, cabeçalho preso e o andamento numa faixa só. Cabia
  mais, mas o número do filtro perdia o destaque.

## Consequências

- A cor, o tipo e o movimento continuam vindo de `marca.css`; nenhum token
  mudou. Os papéis `cartao` (fundo do campo e do botão) e `superficie` seguem
  em uso; a ficha escura e o grão saem da tela.
- O estado vazio perde o crivo grande e os grãos dos passos; o crivo continua no
  logo, que peneira enquanto a busca roda.

## Quando reabrir

Se a tabela crescer a ponto de pedir cabeçalho preso e linhas mais baixas, ou se
o número do filtro deixar de ser o primeiro que se procura na tela.
