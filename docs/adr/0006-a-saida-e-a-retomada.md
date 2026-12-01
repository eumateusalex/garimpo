# 0006 · A própria saída é a retomada, e o cache guarda a resposta crua validada

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `src/infra/saida.mjs`, `src/infra/diario.mjs`, `src/infra/cache.mjs` e `src/app/motor-pastas.mjs`

## Contexto

Uma execução pode ser cortada no meio: bloqueio, queda de rede, Ctrl+C. Refazer
do zero desperdiça centenas de pedidos, e um bloqueio aos 80% perderia tudo.

## Decisão

1. **Os arquivos de dado são a retomada.** `lugares.jsonl`, `sites.jsonl` (por
   host) e `perfis.jsonl` (por @) guardam o que foi lido; rodar o mesmo comando
   de novo pede só o que não está neles.
2. **O diário é mínimo.** `diario.jsonl` guarda só a consulta concluída e a falha
   de uma etapa, com a chave do negócio em hash; nunca dado de negócio.
3. **Cada escrita é uma linha inteira.** A última linha cortada por interrupção é
   ignorada na leitura, e nenhuma linha anterior se perde.
4. **Uma trava por pasta.** Uma segunda execução na mesma pasta não começa
   (`TRAVADO`, código de saída 5).
5. **Cache da resposta crua, gravado só depois de validar a resposta**, com
   prazo por tipo: mapa 3 dias, site 7 dias, Instagram 1 dia. Bloqueio nunca
   entra. `--do-zero` (`doZero`) apaga o diário, os lugares, os sites, os perfis e o
   centro guardados na pasta, e a execução nem lê nem grava o cache (sem
   apagá-lo).
6. **A pasta fica fora do Git.** A pasta de saída que o garimpo cria, ou encontra
   vazia, ganha um `.gitignore` com `*` (a do cache também); numa pasta que já
   tem arquivos de quem chamou, ele não grava esse arquivo.

## Alternativas descartadas

- **Uma marca no diário para cada lugar, site e perfil.** Duplicava o dado, e a
  marca podia dizer "feito" sem o dado estar no disco.
- **Banco local.** Quebra o "sem banco" e a instalação de um comando só.
- **Cachear o resultado já interpretado.** O conserto de um leitor deixaria de
  valer para o que já foi baixado.
- **Sem cache.** Toda retomada repetiria centenas de pedidos.

## Consequências

- A pasta de saída e o cache guardam dado pessoal: ver
  [uso responsável](../uso-responsavel.md).
- O cache pode ser apagado a qualquer hora; o custo é pedir de novo.
