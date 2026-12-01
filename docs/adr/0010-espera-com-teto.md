# 0010 · Toda espera tem teto: o `Retry-After` acima dele não se dorme

- **Estado:** aceita, 15/11/2026
- **Substitui em parte:** [0005](0005-ritmo-por-host.md), na frase "um `Retry-After` maior é respeitado"
- **Onde mora:** `src/infra/http/cliente.mjs`, `src/infra/http/destino.mjs` e `src/app/motor-mapa.mjs`

## Contexto

Em 15/11/2026 a busca de uma cidade ficou mais de uma hora parada, sem log e sem
conexão aberta, com o processo vivo e a trava na pasta. A causa: o site de um
negócio respondeu `503` com `Retry-After: 86400`. A nova tentativa do cliente
dormia o maior entre a espera sorteada e o `Retry-After`, sem teto, e por isso
dormiu um dia inteiro num temporizador. A etapa do site só acaba quando o último
site acaba, e a busca só acaba quando a etapa acaba: a busca inteira esperou o
dia que um único site pediu.

A pausa do bloqueio do mapa tinha o mesmo desenho (`max(pausa dobrada,
Retry-After)`, sem teto), e a consulta do nome do site antes do pedido não
obedecia o prazo do pedido: um DNS que não responde também segurava a etapa.

## Decisão

Toda espera do garimpo tem teto, e o que pede mais que o teto desiste em vez de
esperar, com um código que diz onde parou:

- **Nova tentativa** (`cliente.mjs`): o `Retry-After` até o teto da espera entre
  tentativas (30 s) se respeita como antes. Acima dele, o pedido desiste na hora,
  sem pedir de novo, com o motivo `espera` e a linha de log `http.espera_longa`
  (nível aviso, com `ms` e `codigo: 'espera'`). No site isso vira `fora-do-ar`,
  com o motivo `http-<status>`.
- **Pausa do mapa** (`motor-mapa.mjs`): o bloqueio cuja pausa passa do teto da pausa
  do host (`PAUSA_TETO_MS`, 15 minutos) não se dorme: a busca para na hora com o
  veredito `parcial`, o motivo `mapa-bloqueado` e o aviso `pausa-longa`. O host
  continua pausado o que o servidor pediu, e por isso nenhum pedido sai para ele.
- **Consulta do nome** (`destino.mjs`): a conferência do destino corre contra o
  sinal do prazo do pedido; o prazo que estoura durante ela dá o motivo `prazo`.

## Alternativas descartadas

- **Teto na espera, dormindo o teto e pedindo de novo.** Volta a pedir a quem
  pediu para não voltar tão cedo, o que fere o [uso responsável](../uso-responsavel.md).
- **Prazo por etapa no motor.** Encobre a causa: a etapa cortada não diz qual
  espera a segurou, e o pedido que dorme continua dormindo até o processo sair.

## Consequências

- Um site que pede para voltar amanhã sai `fora-do-ar` na mesma execução, e o
  log diz que foi a espera. A retomada pede de novo ([ADR 0017](0017-falha-passageira-do-site.md)).
- Um mapa que pede pausa maior que 15 minutos encerra a busca como `parcial`, e
  a retomada continua de onde parou quando quem chama rodar de novo.
- O limite por cidade que quem chama põe por fora continua valendo como rede de
  segurança, mas deixa de ser o que destrava a busca.
