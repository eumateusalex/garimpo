# 0008 · Testes com o executor do Node, sem rede, e fixturas com a forma real e dado inventado

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `testes/`, `testes/fixturas/` e `scripts/anonimizar.mjs`

## Contexto

As fontes do garimpo são páginas de terceiros. Testar contra elas é lento,
instável e arrisca bloqueio. Testar contra fixturas montadas à mão só confirma o
que o leitor já acredita, não o que o mundo devolve. E fixtura copiada de uma
resposta real carrega telefone, @ e nome de negócio de verdade.

## Decisão

1. **O executor de testes é o do próprio Node** (`node --test`), sem dependência.
2. **Tudo que fala com fora é injetado.** O motor recebe o `fetch`, o relógio e o
   sorteio por parâmetro; os testes usam um relógio falso e servidores falsos.
   O teste de ponta a ponta da linha de comando sobe um servidor local que serve
   as fixturas. Essas portas são internas: a biblioteca pública não aceita um
   `fetch` próprio nem rede local, para não desligar a conferência de destino.
3. **As fixturas têm a forma real e dado inventado.** Uma resposta real do mapa
   ou do Instagram é capturada fora do repositório e passa por
   `scripts/anonimizar.mjs`, que troca cada texto e número por um valor
   inventado e determinístico, mantendo a estrutura (e o prefixo de proteção
   que a resposta do mapa traz). O `--manter` preserva o que se passa nele, e a
   política é usá-lo só para a consulta, os dias da semana e os marcadores da
   estrutura: horário e categoria nunca entram nele. O que o
   teste precisa com a forma real se põe à mão depois: coordenada e código de
   post da lista de inventados, categoria genérica e horário inventado. Só a
   versão anonimizada entra. As páginas de
   site são HTML curto escrito à mão, no formato que um site de negócio usa,
   porque cada site é diferente e o leitor procura padrões, não uma estrutura.
4. **Um teste guarda as fixturas.** Telefone, @ (com ou sem o sinal), link de
   perfil, e-mail, site (com ou sem esquema), coordenada, categoria ou código de
   post que não venha de `testes/fixturas/inventados.mjs` (site só no domínio
   reservado `.invalid` ou numa plataforma), e nome, endereço ou id de lugar, ou
   nome e bio de perfil, que não sejam "Texto inventado N", reprovam a suíte. O
   horário não se confere por máquina. O teste planta o
   defeito e prova que reprova.

## Alternativas descartadas

- **Um executor de teste de terceiros.** Peso e configuração num pacote sem
  dependência.
- **Teste contra a página real na suíte.** Lento, instável, e arrisca bloqueio.
  O contato com as páginas reais é o comando `garimpo conferir`.
- **Fixtura do mapa e do Instagram montada à mão.** Confirmaria a crença do
  leitor sobre uma estrutura que ninguém documenta, não o que a fonte devolve.

## Consequências

- Quando uma fonte muda de formato, o conserto começa por capturar a resposta
  nova, anonimizá-la e transformá-la em fixtura (ver
  [CONTRIBUTING](../../CONTRIBUTING.md)).
- A suíte roda inteira sem rede.
