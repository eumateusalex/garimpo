# 0005 · Ritmo por host, com intervalo mínimo e variação aleatória

- **Estado:** aceita, 08/11/2026; a frase do `Retry-After` foi substituída pela
  [0010](0010-espera-com-teto.md)
- **Onde mora:** `src/infra/http/ritmo.mjs`, `src/infra/http/cliente.mjs` e `src/app/motor-opcoes.mjs`

## Contexto

O garimpo fala com três tipos de host, cada um com a sua tolerância. Pedir
rápido demais gera bloqueio; pedir em intervalo fixo sincroniza e não se adapta.
O garimpo nunca tenta furar bloqueio: no mapa, espera a pausa, tenta uma vez e
para no segundo bloqueio seguido; no Instagram, para de ler perfis.

## Decisão

Cada host tem um intervalo mínimo entre pedidos e uma concorrência, com
variação aleatória de ±30% em cada espera. Em erro, o intervalo dobra, até 8
vezes o base, e volta a recuar depois de 10 sucessos seguidos.

| Host | Concorrência | Intervalo |
|---|---|---|
| Google Maps | 1 | 2,5 s |
| Instagram | 1 | 8 s |
| cada site | 1 por host, até 6 sites ao mesmo tempo | 1 s |

No bloqueio, o host fica pausado por 1 minuto, dobrando a cada bloqueio seguido,
até 15 minutos; um `Retry-After` maior é respeitado, e o que passa do teto encerra
a espera em vez de dormir ([0010](0010-espera-com-teto.md)). Quem usa a biblioteca pode
ajustar `ritmo` por host, mas os padrões existem para não sobrecarregar ninguém
(ver [uso responsável](../uso-responsavel.md)).

## Alternativas descartadas

- **Atraso fixo.** Sincroniza pedidos e não se adapta ao erro.
- **Balde de fichas.** Permite rajada, que é justamente o que dispara o bloqueio
  em quem conta pedidos por janela de tempo.

## Consequências

- O tempo de uma execução é dominado pelo ritmo, não pela rede.
- O intervalo do Instagram é o ponto mais incerto: 30 s foram medidos sem
  bloqueio em ~80 pedidos; 8 s é o padrão adotado, e o relatório de cada execução
  mostra bloqueios por host.
