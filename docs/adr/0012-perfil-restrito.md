# 0012 · O perfil restrito a quem não está logado vale só para ele

- **Estado:** aceita, 25/11/2026
- **Completa:** [0004](0004-instagram-sem-login.md) e [0011](0011-consulta-de-post-que-para.md)
- **Onde mora:** `src/infra/fontes/instagram-pagina.mjs`, `src/infra/fontes/instagram.mjs` e `src/app/motor-instagram.mjs`

## Contexto

Numa busca real de dez ramos numa cidade pequena, em 25/11/2026, depois do
conserto da [0011](0011-consulta-de-post-que-para.md), 29 perfis se leram, e a
etapa parou como `instagram-formato-mudou`, com 121 perfis não lidos. A página
que parou a etapa vinha `200`, com o título certo do perfil e a consulta do
usuário presente, mas com o usuário nulo e sem a página de erro de perfil que
não existe.

Medido sem login, no ritmo de um pedido a cada 8 s, em 25/11/2026:

| Medida | Resultado |
|---|---|
| 89 páginas de perfil de marcas conhecidas, em sequência | todas `200`, nenhum bloqueio |
| destas, as que vieram com o usuário nulo | 3, todas de bebida com restrição de idade |
| destas, as de erro de perfil que não existe | 3 |
| um perfil comum relido logo depois das nulas | lido normal |
| 15 dos perfis que a busca deu como não lidos, relidos | 14 leem normal, 1 vem nulo |

O usuário nulo, portanto, é o perfil que o Instagram não mostra a quem não está
logado, e não um formato novo da página. Como `formato-mudou` para a etapa, um
único perfil restrito deixava todos os seguintes sem leitura.

## Decisão

1. **A página com a consulta do usuário e o resultado nulo, sem a página de
   erro, é `restrito`.** O perfil sai não verificado, com o motivo `restrito`.
   Vale só para ele: a etapa segue, a execução não fica parcial por isso, e ele
   não fica guardado para a retomada (a próxima execução pede de novo).
2. **Cinco restritos seguidos são bloqueio disfarçado.** Sem nenhum perfil lido
   nem página de erro entre eles, o quinto sai `bloqueio`, com a parada e o
   aviso que o bloqueio já tem. O número mora numa constante da fonte.
3. **`formato-mudou` fica para a página sem a consulta do usuário** (a casca, o
   dado fora do bloco de JSON) e para o usuário que vem sem o nome.
4. **O relatório conta `perfisRestritos`**, que também entram em
   `perfisNaoLidos`.

## Alternativas descartadas

- **Tratar o nulo como bloqueio.** O perfil seguinte, pedido logo depois, lê
  normal: parar a etapa jogaria fora os perfis que vêm.
- **Tratar o nulo como "não existe".** O perfil existe e tem título na página;
  "não existe" só vale com a página de erro e o controle respondendo.
- **Nunca tratar a sequência como bloqueio.** Um bloqueio que se disfarça de
  restrição passaria a busca inteira pedindo páginas sem dado.

## Consequências

- O perfil restrito fica sem números; quem precisa dele abre logado.
- Se o Instagram passar a restringir muitos perfis seguidos de um mesmo ramo, a
  busca pode parar como `bloqueio` sem ser: o aviso diz o motivo, e o número da
  constante se revê com medida nova.
