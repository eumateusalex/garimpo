# 0017 · A falha passageira do site vale para a busca e não se guarda

- **Estado:** aceita, 30/11/2026
- **Onde mora:** `src/app/motor-site.mjs` (`leituraEstavel`) e `src/infra/fontes/site.mjs`

## Contexto

Cada site lido vai para `sites.jsonl`, e a retomada não pede de novo o que já
está lá. Isso valia também para a leitura que falhou: o site que estava fora do
ar por um minuto, que demorou além do prazo ou que pediu para voltar depois
ficava `fora-do-ar` para sempre naquela pasta, e a retomada nunca o lia de novo.
O site que recusou a leitura (403 ou página de verificação) também saía
`fora-do-ar`, o que dizia sobre o negócio uma coisa que não era verdade: o site
estava no ar.

## Decisão

- A recusa ganha estado próprio, `recusou`.
- A falha passageira (a rede, o prazo, a espera longa, o orçamento de novas
  tentativas, o 408, o 429, o 5xx e a recusa) vale para a busca em que
  aconteceu, no resultado e nas contagens, e não se grava em `sites.jsonl`.
- O que diz algo sobre o site e não muda em minutos (o 404, o certificado
  inválido, a página que não é HTML, o site lido) se grava como antes.

## Alternativas descartadas

- **Gravar a falha com prazo.** Pede um relógio a mais em cada linha e uma regra
  de vencimento; a retomada que lê de novo já resolve, sem estado novo.
- **Ler de novo na mesma busca.** O cliente já faz a nova tentativa que cabe no
  ritmo; insistir mais fere o [uso responsável](../uso-responsavel.md).

## Consequências

- A retomada de uma busca lê de novo os sites que falharam por motivo
  passageiro, e só eles.
- Um site que recusa sempre é pedido a cada retomada, no ritmo de sempre.
