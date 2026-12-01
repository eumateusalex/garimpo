# 0007 · O log é uma linha de JSON por evento, com lista branca de campos

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `src/compartilhado/privacidade/log.mjs`

## Contexto

O garimpo manipula telefone, @, e-mail, nome e endereço de negócios. O log é o
lugar onde esse dado costuma vazar sem ninguém perceber: um campo novo, um erro
impresso inteiro.

## Decisão

Uma linha de JSON por evento, com o instante, o nível, o evento e o id da
execução, e só os campos da lista branca: `negocioId`, `etapa`, `host`,
`status`, `ms`, `tentativa`, `codigo`, `contagem` e `pausaAte`. O resto é
descartado, e a linha diz quantos campos caíram (`descartados`).

A chave permitida não basta: o valor também é conferido. Rótulo só passa em
minúsculo, sem espaço, sem acento e sem @; texto com oito dígitos seguidos (que
pode ser telefone) é recusado; número tem faixa; host tem formato de host.

O terminal da linha de comando segue a mesma regra: mostra só contagens, o
veredito e o caminho da pasta.

## Alternativas descartadas

- **Lista negra.** O campo novo vaza até alguém lembrar de bloqueá-lo.
- **Uma biblioteca de log.** Uma dependência de produção para poucas dezenas de
  linhas (ver [ADR 0003](0003-leitor-de-html-proprio.md)).

## Consequências

- Para depurar um negócio, cruza-se o `negocioId` do log com os arquivos de dado,
  na máquina de quem rodou.
- Um teste planta telefone, @ e e-mail nos dados e prova que nada disso sai.
