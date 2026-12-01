# 0013 · A identidade mora em `marca/`, com os tokens como fonte única

- **Estado:** aceita, 25/11/2026; a cor foi substituída pela [0015](0015-um-acento-lapis.md),
  que a [0016](0016-chao-e-cartao-verde-do-achado.md) substituiu inteira, e o tipo pela 0016
- **Onde mora:** `marca/tokens.json`, `marca/desenho.json`, `scripts/marca.mjs` e `testes/marca/marca.test.mjs`

## Contexto

O garimpo vai ganhar uma tela local e uma página de apresentação, e as duas
precisam da mesma cor, do mesmo tipo, do mesmo raio e do mesmo movimento. Sem um
lugar só, cada superfície copia os valores e as cópias se afastam na primeira
mudança.

## Decisão

- **Fonte única.** `marca/tokens.json` guarda as cores (primitivas e papéis do
  claro e do escuro), o tipo, a escala de espaço, o raio, o movimento e a sombra.
  `marca/desenho.json` guarda a geometria do símbolo e o nome em curva.
- **O resto é gerado.** `node scripts/marca.mjs` escreve `marca/marca.css`, o
  `simbolo.svg`, o `logo.svg`, o `icone.svg` e o `icone-pequeno.svg`. O teste reprova o arquivo gerado
  que não bate com os tokens e cada par de texto e fundo abaixo do contraste
  mínimo (4,5:1 para texto; 3:1 para borda de controle, foco e o ponto do achado).
- **A identidade:** preto e branco puros e cinzas neutros. O único acento é o
  próprio preto (o branco, no escuro), e cor só aparece nos estados (certo,
  aviso, erro). O símbolo é o crivo: seis pontos num triângulo invertido, cinco
  cinza e um cheio embaixo, o negócio que passou no filtro. O ponto cheio é
  também o marcador do achado na tela. A 16 px os seis pontos viram borrão, e
  por isso o favicon (`icone-pequeno.svg`, para 16 e 32 px) usa só três pontos
  maiores, dois cinza em cima e o cheio embaixo; o `icone.svg` de seis pontos
  fica para 48 px e acima. O tipo é a Inter, vendorizada em
  `marca/fontes/` com a licença OFL, que permite redistribuir. O escuro tem fundo
  preto e superfícies em cinza muito escuro.
- **Movimento:** a curva de assentar (`cubic-bezier(0.22, 1, 0.36, 1)`) no que
  entra, uma curva curta no que sai, e 120, 220 e 360 ms. Com movimento reduzido,
  toda duração vira zero.

## Alternativas descartadas

Quatro direções foram postas lado a lado, com o mesmo pedaço de tela no claro e
no escuro:

- **Bateia** (aro com um ponto no fundo, acento azul): o azul é o acento comum
  das ferramentas, e o aro com o ponto, a 16 px, lê como botão de gravar.
- **Veio** (o "g" cortado por um fio, acento verde): o verde do botão é o mesmo
  do estado "certo", e a tela perde a diferença entre agir e informar.
- **Lista** (barras que encurtam, acento índigo, números em mono): as barras são
  o ícone de filtro de qualquer sistema, e o mono na tabela inteira pesa.
- **Cor ou CSS escritos à mão em cada superfície:** é a cópia que se afasta.

## Consequências

- Mudar uma cor é mudar `tokens.json` e rodar o gerador; o teste diz o que
  ficou para trás.
- `marca/` entra no pacote publicado, para a tela local servir o CSS e as fontes
  sem rede. As duas fontes somam cerca de 240 KB.
- O nome em curva não depende da Inter instalada; mudar o desenho do nome é
  regerar a curva a partir da fonte, fora do repositório.

## O que não decide

O layout da tela, os componentes e a página de apresentação: cada um usa as
variáveis daqui e decide a própria composição.

## Quando reabrir

Se a tela pedir um segundo acento, ou se um papel não passar no contraste num
tema novo.
