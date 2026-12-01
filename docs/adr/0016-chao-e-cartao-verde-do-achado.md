# 0016 · Chão e cartão, a Manrope e o verde do achado

- **Estado:** aceita, 30/11/2026; a superfície (chão e cartão) foi substituída
  pela [0018](0018-fio-no-lugar-do-cartao.md)
- **Substitui:** a [0015](0015-um-acento-lapis.md) inteira e, da
  [0013](0013-identidade-em-marca.md), o tipo
- **Onde mora:** `marca/tokens.json`, `marca/desenho.json`, `scripts/marca.mjs`
  e `testes/marca/marca.test.mjs`

## Contexto

A 0015 deu ao achado uma cor própria, mas a superfície continuou a mesma: fundo
branco, painéis com borda fina e a Inter, o desenho de qualquer ferramenta. A
tela e a página do produto não tinham como separar o que é moldura do que é
resultado, e o número que importa (quantos negócios, quantos com site, quantos
com @) tinha o peso de qualquer linha.

## Decisão

- **Chão e cartão.** A página é um chão cinza-claro frio (`#E8E9EC`), e o que
  se lê pousa nele em cartões brancos de canto largo (20 e 24 px). O cartão
  escuro (`inverso`) destaca um número por vez. No escuro, o chão é quase preto
  e o cartão sobe um tom.
- **A Manrope no texto e a Geist Mono no código**, as duas vendorizadas em
  `marca/fontes/` com a licença (OFL 1.1). O título grande vai leve (300), com o
  trecho que importa em negrito, na mesma cor. O nome do logo foi redesenhado
  em curva com a Manrope 700.
- **Um acento só, o verde do achado**, em dois tons: o escuro (`#0D7334`) no
  texto do achado e no foco, com 4,5:1 sobre o chão e o cartão; o vivo
  (`#4BE07A`) só no preenchimento (`acento`), no ponto do ícone e no brilho
  (`sombra-brilho`). A ação principal é a tinta (quase preto), não o acento.
- **O certo divide o verde com o achado.** O negócio que passou no filtro e a
  etapa que deu certo são a mesma boa notícia; laranja e vermelho seguem só nos
  estados.
- **Papéis novos:** `cartao`, `acento` e `sobre-acento`, `inverso`,
  `sobre-inverso` e `apagado-inverso`; tamanho `exibicao`, peso `leve`,
  espacejamento `rotulo` e as sombras `cartao` e `brilho`.

## Alternativas descartadas

- **Manter o lápis:** a cor resolvia o achado, mas não a superfície, que era o
  problema maior.
- **Verde só no acento, com o certo em outra cor:** o certo teria de virar azul
  ou violeta, e a tela passaria a ter duas cores pedindo atenção.
- **O verde vivo também no texto:** sobre o chão claro ele fica em 1,6:1.
- **Geist no texto:** mais estreita e mais comum nas ferramentas de
  desenvolvimento; a Manrope tem o desenho mais largo que o número grande pede.

## Consequências

- O teste de contraste cobre o cartão em todo par de texto, o achado com 4,5:1
  (ele agora é texto, não só ponto), o texto sobre o acento e os dois textos do
  cartão escuro.
- O servidor da tela serve as quatro fontes novas, e o pacote publica as
  licenças delas.
- Toda superfície que lê `marca.css` muda junto; a tela e a página do produto
  precisam do chão e do cartão no próprio CSS.

## Quando reabrir

Se o certo e o achado passarem a se confundir na tela, ou se o verde deixar de
passar no contraste num tema novo.
