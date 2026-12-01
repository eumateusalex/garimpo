# A tela local

`garimpo tela` abre no navegador uma interface para montar a busca, acompanhar o
andamento ao vivo, ver os negócios chegando e baixar o resultado. Ela roda só no
seu computador: o servidor escuta em `127.0.0.1`, e nada sai dele além das
consultas que a própria busca faz.

```bash
garimpo tela
garimpo tela --porta 4800
garimpo tela --nao-abrir
```

| Opção | O que faz |
|---|---|
| `--porta <N>` | a porta local (de 0 a 65535). Sem ela, o sistema escolhe uma livre |
| `--nao-abrir` | não abre o navegador: o endereço sai só no terminal |

O comando escreve o endereço, com a chave da sessão, e abre o navegador nele.
**Não compartilhe esse endereço**: quem o tem abre a tela enquanto ela roda.
`Ctrl+C` fecha a tela; uma busca em andamento é cancelada e grava o que já leu.

As buscas se gravam em `saida/`, na pasta em que o comando rodou, como na linha
de comando.

## O que a tela faz

- **Nova busca**: cidade, UF e ramos (separados por vírgula). Em "Filtros e
  opções" ficam os mesmos filtros e opções da linha de comando: site, @, nota,
  avaliações, distância, ramos e categorias aceitos, a área, a leitura do site e
  do Instagram, os posts por perfil (0 a 12), a leitura fora da área e o CSV.
- **Ao vivo**: três trilhas, uma por etapa (mapa, sites e Instagram), que correm
  juntas. Só o mapa tem total ("3 de 6 consultas"); os sites e os perfis entram
  na fila conforme os negócios chegam, então a trilha deles diz quantos já leu,
  sem inventar porcentagem. Embaixo, uma linha diz o que a busca acabou de fazer
  ("Leu o site de…") e, no fim, o desfecho ("Busca completa. Curitiba, PR: 14
  negócios, 8 no filtro."); o título diz há quanto tempo ela roda. Os números
  (negócios, com site, com @, no filtro) contam até o valor novo, e cada negócio
  entra na tabela. Numa busca anterior aberta, a trilha do mapa conta as
  consultas pelo relatório. A trilha que parou por bloqueio, formato novo ou
  falta de resposta diz isso nela mesma, na cor do erro ("Bloqueado · 12 perfis
  lidos"); se foi o Instagram, o mapa e os sites seguem até o fim e fecham
  prontos. Enquanto nenhum negócio chegou, a lista diz que a busca procura; se ela
  acaba vazia, diz por quê e oferece "Nova busca", que leva ao campo dos ramos.
- **Quando algo falha**: o erro do que foi digitado fica junto do formulário. A
  falha da própria tela (o pedido que não chegou, a busca anterior que não abriu)
  aparece em cima do resultado; se a tela parou de responder, ela pede para
  olhar o terminal onde o `garimpo tela` roda. O erro que parou uma busca diz onde
  fica o registro dela (`saida/<nome>/log.jsonl`). O pedido que demora mais de
  200 ms mostra a espera ("Começando…" no botão, "abrindo…" na busca anterior); o
  rápido não pisca nada.
- **Longe da tela**: o título da aba acompanha a busca ("Buscando · 12
  negócios") e, se ela acabar com a aba fora de vista, guarda o veredito até você
  voltar. "Avisar no fim" pede ao navegador um aviso do sistema para quando a
  busca acabar; sem a permissão, o título da aba avisa sozinho.
- **Detalhe**: um clique no nome abre o que veio do mapa, do site e do
  Instagram, com a prova de que o perfil é do negócio e os links para o site e o
  perfil. O site ou o perfil que a busca não chegou a ler aparece como "Não
  lido", nunca como "Na fila" de uma busca que já parou. Aberto durante a busca,
  o detalhe acompanha: o site e o perfil lidos entram nele sem fechar. Ao fechar,
  o foco volta ao nome do negócio na tabela.
- **Procurar na lista**: acha pelo nome, ramo, categoria, endereço, @, site ou
  telefone (com ou sem pontuação, a partir de três dígitos), sem acento e sem
  caixa. A tecla `/` leva ao campo, e `Esc` limpa. Quando nada casa com "No
  filtro" escolhido, a tela diz quantos casam fora do filtro.
- **Ordem**: chegada, maior nota (o empate vai para quem tem mais avaliações),
  mais avaliações, mais seguidores, mais perto ou nome. Quem não tem o valor vai
  para o fim. Enquanto a busca roda, a linha que já está na tela não muda de
  lugar: só a que chega entra no lugar da ordem.
- **Filtro**: quando a busca tem filtro, os que passaram ganham o ponto cheio, e
  a escolha "Todos / No filtro", com a contagem de cada um, mostra só os que
  passaram.
- **Copiar o telefone**: um clique no número (na tabela ou no detalhe) copia, e o
  botão diz "Copiado".
- **Abrir a conversa no WhatsApp**: quando o negócio tem um número de WhatsApp,
  a linha e o detalhe ganham o atalho, que abre a conversa com ele, sem mensagem
  pronta. O número vem do link de WhatsApp que o site aponta ou, sem ele, do
  telefone do mapa quando é celular; o detalhe diz de onde veio. A tela nunca
  manda nada: quem escreve é você, um negócio por vez.
- **Acompanhamento**: no detalhe de uma busca parada, cada negócio ganha uma
  situação (a contatar, contatado, conversando, fechado ou descartado) e uma nota
  livre, de até 2.000 caracteres. A situação grava no clique; a nota, quando você
  para de digitar ou sai do campo, e a linha de baixo diz a hora. A situação
  aparece na linha da tabela. Tudo fica no `anotacoes.json` da pasta da busca,
  que o motor nunca lê; com alguma anotação, o CSV baixado ganha as colunas
  `situacao` e `anotacao`, e o JSONL, o campo `anotacao`.
- **Cancelar e retomar**: "Cancelar" para a busca e grava o que já foi lido. A
  busca da tela que não terminou completa ganha "Retomar", que continua da mesma
  pasta, com as mesmas opções. Depois de cancelar, o foco vai para "Retomar".
- **Relatório**: o veredito (completa, parcial ou cancelada), o motivo e os
  números da execução.
- **Buscas anteriores**: as buscas de `saida/`, da mais nova para a mais velha,
  inclusive as da linha de comando. Um clique abre a busca inteira. Só as buscas
  feitas pela tela se retomam por lá, porque só elas guardam as opções (no
  `busca.json` da pasta).
- **Baixar**: CSV (o mesmo da linha de comando, com as duas colunas do
  acompanhamento quando há anotação) e JSONL, de todos ou só dos que passaram no
  filtro, conforme a escolha "Todos / No filtro".
- **Tema**: sistema, claro ou escuro, guardado no navegador. A tela funciona no
  celular, pelo teclado, e com o movimento reduzido do sistema ligado os
  movimentos somem. Em telas médias (de 961 a 1279 px) a tabela esconde o ramo e,
  até 1099 px, também a nota, que o detalhe mostra, para não rolar de lado; no
  celular ficam o negócio, o telefone e o Instagram.

## Segurança

- O servidor escuta só em `127.0.0.1`.
- Todo pedido confere o `Host` e, quando vem, o `Origin`: precisam ser
  `127.0.0.1` ou `localhost` na porta da tela. Isso barra uma página de fora que
  aponte um nome próprio para o seu computador (DNS rebinding).
- A chave da sessão é sorteada a cada `garimpo tela`. Ela chega uma vez, no
  endereço que o comando abre, e vira um cookie `HttpOnly` e `SameSite=Strict`,
  com a porta no nome (o navegador manda o cookie de `127.0.0.1` a toda porta, e
  duas telas abertas não trocam a chave uma da outra); o endereço é limpo em
  seguida, também quando o cookie já existia. Pedido sem a chave recebe `401`.
- A busca retomada pela tela usa as opções guardadas no `busca.json`, que passam
  pela mesma conferência do formulário: um arquivo com opção que a tela não
  oferece (outro endereço, outro ritmo) faz a busca aparecer como ilegível,
  sem "Retomar".
- A página tem uma política de conteúdo que só aceita os arquivos da própria
  tela, e não pode ser aberta dentro de outra página.
- O dado dos negócios entra na página só como texto, e um link só vira link se
  for `http` ou `https`.
- O terminal mostra só o nome da pasta, a contagem e o veredito de cada busca:
  nome, telefone e @ de negócio nunca vão para o log.

## A interface por dentro

A tela é o mesmo motor da linha de comando: o servidor chama `garimpar` e
repassa os eventos ao navegador por Server-Sent Events. Não há lógica de busca
duplicada nem etapa de compilação: a página é HTML, CSS e JavaScript puros, em
`src/app/tela/pagina/`, com o CSS e as fontes de `marca/`.

| Rota | O que faz |
|---|---|
| `GET /api/eventos` | os eventos da busca atual (ou da última), ao vivo; reconecta do último visto |
| `GET /api/buscas` | a busca que roda e as buscas anteriores |
| `POST /api/buscas` | começa uma busca (`202`); `409` se outra já roda |
| `POST /api/cancelar` | cancela a busca que roda |
| `GET /api/buscas/<nome>` | uma busca anterior inteira |
| `POST /api/buscas/<nome>/retomar` | retoma uma busca da tela |
| `POST /api/buscas/<nome>/anotar` | grava a situação e a nota de um negócio da busca (`400` no pedido torto, `404` no negócio de fora) |
| `GET /api/buscas/<nome>/exportar?formato=csv\|jsonl[&so=filtrados]` | o arquivo para baixar |

Além dos eventos do motor (`negocio`, `progresso`, `site`, `perfil`, `aviso`,
`fim`), a tela envia `inicio`, `erro` e `encerrada`, sempre o último.

Uma busca por vez. Use a tela com o mesmo cuidado da linha de comando: leia o
[uso responsável](uso-responsavel.md).
