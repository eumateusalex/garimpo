# Histórico de versões

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), e
as versões seguem o [versionamento semântico](https://semver.org/lang/pt-BR/).

## [Não publicado]

### Mudado

- A tela mostra a falha na trilha que parou: o mapa ou o Instagram bloqueado,
  com página nova ou sem resposta, na cor do erro e com o que já foi lido.
- A lista vazia diz se a busca ainda procura ou por que acabou sem negócio, e a
  busca parada oferece "Nova busca".
- A falha da própria tela (o pedido que não chegou, a busca anterior que não
  abriu) aparece em cima do resultado, longe do erro do formulário, e o erro que
  parou uma busca diz onde fica o registro dela.
- O pedido que demora mais de 200 ms mostra a espera; o rápido não pisca nada.
- O detalhe abre com um movimento só.

## [1.0.0] - 2026-12-01

A primeira versão.

### Adicionado

- `garimpo buscar`: os negócios de uma cidade no Google Maps, ramo por ramo,
  pela consulta com o nome da cidade e pela área dela. Um negócio achado em dois
  ramos sai uma vez, com os dois.
- A leitura do site de cada negócio: o @ apontado, e-mails, telefones, WhatsApp,
  as outras redes e o estado do site (`no-ar`, `fora-do-ar`, `redireciona`,
  `lento`, `certificado` ou `recusou`).
- A leitura do perfil público do Instagram que o mapa ou o site apontam, sem
  login: o perfil, os posts recentes, as curtidas e os comentários quando o
  Instagram deixa, e a prova de que o perfil é do negócio.
- Filtros por site, site próprio, ramo, categoria, nota, avaliações, distância,
  @ e seguidores.
- Uma pasta por busca: o `negocios.jsonl`, com a fonte e o instante de cada campo
  do mapa; o CSV, com os dados do mapa, o WhatsApp, o estado do site, o @ e os
  seguidores; e o relatório da execução.
- A retomada: o mesmo comando continua de onde parou, e a falha passageira de um
  site não se guarda (ADR 0017).
- Ritmo por servidor, novas tentativas com orçamento e parada no bloqueio ou
  quando a página de uma fonte muda.
- `garimpo conferir`, que diz se o mapa e o Instagram ainda respondem como o
  garimpo espera.
- `garimpo tela`: a interface local no navegador, só em `127.0.0.1`, para montar
  a busca, acompanhar o mapa, os sites e o Instagram enquanto rodam, abrir cada
  negócio, marcar a situação da conversa com uma nota, abrir o WhatsApp e baixar
  CSV e JSONL. Claro, escuro e celular, e respeita o movimento reduzido. Veja
  `docs/tela.md`.
- A biblioteca, com `garimpar`, `coletar`, `conferir` e `filtrar`.
- A identidade visual em `marca/`, de onde a tela lê cor, tipo e movimento.
- `garimpo --ajuda` (também `-h` e `--help`) e `garimpo --versao` (também
  `--version`).

[Não publicado]: https://github.com/eumateusalex/garimpo/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/eumateusalex/garimpo/releases/tag/v1.0.0
