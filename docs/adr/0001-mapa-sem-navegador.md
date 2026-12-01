# 0001 · O mapa se lê sem navegador, pela consulta que a própria página faz

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `src/infra/fontes/maps.mjs` e `src/infra/fontes/maps-visao.mjs`

## Contexto

O garimpo precisa trazer todos os negócios de uma cidade do Google Maps, com ou
sem site, em poucos minutos por cidade, sem custo e instalando com um comando
só. A página do mapa, aberta num navegador, faz por baixo um pedido de busca que
devolve os resultados em JSON, 20 por página.

## Decisão

O garimpo faz esse mesmo pedido direto, com `fetch`, sem navegador:

1. Uma vez por execução, abre a página de busca do mapa e lê dela o modelo do
   pedido que a página embute no cabeçalho (o parâmetro de visão, `pb`). Tira do
   modelo a sessão e a consulta.
2. Em cada pedido, troca só a visão (centro, alcance, zoom) e o deslocamento da
   página, e põe a consulta no parâmetro `q`. Cada consulta lê no máximo 12
   páginas de 20.
3. Cada leitura exige um marcador positivo (a consulta ecoada na resposta). Sem
   ele, o erro é `FORMATO_MUDOU`, nunca "não achei nada".
4. Quando a página não traz o modelo, vale um modelo de reserva, lido dela em
   08/11/2026, e a execução registra um aviso (`modelo-de-reserva`).

Medido em 07 e 08/11/2026, de IP residencial no Brasil: cerca de 1.100 pedidos,
nenhum bloqueio, ~0,6 s por página e nenhuma tela de consentimento.

## Alternativas descartadas

- **Navegador automatizado.** Custa centenas de MB para instalar, quebra a
  instalação de um comando só e varre uma cidade inteira muito mais devagar.
- **Montar o parâmetro de visão inteiro à mão.** Cada campo desconhecido é um
  palpite que o servidor pode recusar sem avisar.
- **Copiar um parâmetro pronto de um exemplo público.** Envelhece junto com o
  exemplo, e ninguém sabe dizer o que cada campo pede.
- **Um serviço pago de raspagem.** Tem custo por cidade.

## Consequências

- O formato do pedido e o da resposta mudam sem aviso. A defesa é o marcador
  positivo, as fixturas com a forma real e dado inventado e o comando
  `garimpo conferir` (ver [arquitetura](../arquitetura.md#a-defesa-contra-o-formato-que-muda)).
- O garimpo depende do ritmo para não ser bloqueado (ver
  [ADR 0005](0005-ritmo-por-host.md)). O segundo bloqueio seguido, ou oito
  consultas vazias com o controle também vazio, param a busca com veredito
  `parcial`, e ela nunca é gravada como vazia.
- A ficha de detalhe de cada lugar não vem sem navegador: o que só ela traz
  (descrição, faixa de preço) fica de fora.
- Reabrir quando a página deixar de embutir o modelo e a reserva também parar de
  responder (o `conferir` acusa `formato mudou` no mapa).
