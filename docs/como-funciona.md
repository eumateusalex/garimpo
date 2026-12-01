# Como funciona

O que o garimpo faz em cada etapa da busca e o que ele grava. O desenho do
código está na [Arquitetura](arquitetura.md), e o porquê de cada escolha, nos
[registros de decisão](adr/README.md).

## O que fica na pasta

| Arquivo | O que é |
|---|---|
| `negocios.jsonl` | um negócio por linha; cada campo do mapa diz de onde veio e quando, e o perfil diz quando foi lido |
| `negocios.csv` | um recorte em planilha (só com `--csv`): os campos do mapa, mais os ramos, as consultas, a distância e a marca de área, o WhatsApp (o número que o site aponta ou, sem ele, o celular do mapa), o estado do site, o @ e os seguidores do perfil lido; o resto do que o site mostrou e do perfil fica no `negocios.jsonl` |
| `filtrado.jsonl`, `filtrado.csv` | o recorte do filtro (só quando há filtro) |
| `relatorio.json` | o veredito, o motivo, as contagens, os pedidos e a latência por servidor, e uma linha por consulta |
| `lugares.jsonl`, `sites.jsonl`, `perfis.jsonl`, `centro.json` | o que a retomada usa para não pedir de novo: os lugares lidos, o que cada site mostrou (por host), o perfil lido de cada @ e o centro da cidade |
| `diario.jsonl` | só as consultas concluídas e as falhas (a falha de uma etapa num negócio, com a chave dele em hash e a etapa), nunca dado de negócio |
| `log.jsonl` | o log: só ids, contagens e estados, nunca dado de negócio |
| `.cache/` | as respostas cruas, que valem por três dias as do mapa, sete as dos sites e um as do Instagram; vencidas, deixam de ser usadas, mas ficam no disco até você apagar a pasta. Sem `--saida`, o cache fica em `saida/.cache` e vale para todas as cidades, e as buscas da tela usam o mesmo; com `--saida`, fica dentro da pasta dada (a biblioteca escolhe outro lugar com a opção `cache`) |

A pasta de saída guarda dado de negócio real e não deve ir para o Git. A que o
garimpo cria, ou encontra vazia, ganha um `.gitignore` com `*` (a do cache também),
então nem um repositório alheio a mostra no `git status`; numa pasta que já tem
coisa de quem chamou, o garimpo não grava nada disso.

## O site de cada negócio

Só o site próprio é lido: perfil de rede social, página de links, WhatsApp e
negócio sem site não geram pedido. De cada site se lê a página inicial e, se ela
não aponta um @, até três páginas de contato do mesmo endereço (contato, quem
somos, localização, atendimento). O @ só vale quando vem de um link de perfil ou
dos dados estruturados da página; um @ solto no texto sai marcado como texto,
com a semelhança ao lado, e só passa a ser o @ apontado do negócio quando se
parece com ele (0,5 ou mais) e nenhum link aponta outro. O @ que quem chama
passou em `arrobas` ganha de todos; depois dele, o que o mapa apontou ganha do
site, e o do site fica com a origem `site`.

O estado do site (`no-ar`, `fora-do-ar`, `redireciona`, `lento`, `certificado`,
`recusou`) é um dado do negócio, nunca um erro da busca; `recusou` é o site que
respondeu 403 ou uma página de verificação. Seis sites são lidos ao mesmo
tempo, um pedido por vez em cada endereço, com um segundo entre eles e dez
segundos de prazo. A página se lê no conjunto de caracteres que o cabeçalho
diz, ou, sem ele, no que a própria página declara no começo; sem nenhum, em
UTF-8. Cada site lido vai para `sites.jsonl`, e uma retomada não pede de novo o
que já está lá. A falha passageira (a rede, o prazo, a espera longa, o 408, o
429, o 5xx e a recusa) vale para a busca em que aconteceu e não se guarda: a
retomada lê aquele site de novo ([ADR 0017](adr/0017-falha-passageira-do-site.md)).

## O perfil do Instagram

Lê-se o perfil do @ apontado: o do mapa, o que quem chama passou em `arrobas` ou o
que o site do negócio mostrou (e por isso o negócio com site próprio espera a
etapa do site dele). Cada @ é lido uma vez, mesmo em dois negócios. A página do
perfil dá o nome, a bio, os links, os seguidores e os primeiros posts, e uma
consulta por post dá as curtidas e os comentários dos N mais recentes.

Para as curtidas e os comentários, o garimpo faz o mesmo pedido que a página web
do Instagram faz ao abrir um post: abre a página inicial, guarda os cookies e o
token anônimos que ela entrega a qualquer visitante e manda com eles a consulta
interna da página (`/api/graphql`, com o identificador do app web). Não usa
conta, senha nem cookie de ninguém.

O que não se leu nunca vira zero. Curtida escondida pelo dono sai `oculto` e não
entra na média; post fixado sai `nao-verificado` (nem a página nem a consulta do post trazem o sinal). As
médias saem de três jeitos (com todos os posts, sem o primeiro, que costuma ser
o fixado, e sem os que se sabe fixados), e o perfil diz quantas curtidas
ocultas ficaram de fora. Perfil privado não tem post. O campo `prova` diz por que
o perfil é do negócio: o telefone da bio (ou do link de conversa) é um dos dele,
o nome do perfil se parece com o dele, ou o link da bio leva ao site dele.

O estado do perfil é `lido`, `nao-existe`, `nao-verificado`, `bloqueio` ou
`formato-mudou`, e `motivo` diz por quê. "Não existe" só se diz quando o perfil de
controle responde certo no mesmo instante; sem isso o perfil sai
`nao-verificado`. Uma resposta em página onde se esperava dado é `formato-mudou`
ou bloqueio, nunca "sem dado".

O bloqueio do Instagram (volta ao login, 429, página casca) vale só para o
Instagram: os perfis que faltam saem não lidos com o motivo, o resto da busca
segue e a execução sai `parcial` com o motivo `instagram-bloqueado` (ou
`instagram-formato-mudou`). O perfil `restrito`, que o Instagram não mostra a
quem não está logado, vale só para ele; cinco restritos seguidos contam como
bloqueio, e o relatório conta `perfisRestritos`.

A consulta de posts (curtidas e comentários) tem limite próprio. Quando ela
para, os perfis seguem lidos pela página, sem curtidas nem comentários, e a
execução sai `parcial` com o motivo `instagram-consulta-<motivo>` (`limite`,
`formato-mudou` ou `bloqueio`). O bloqueio do mapa continua mandando no motivo do
relatório. O Instagram recebe um pedido por vez, a cada 8 segundos (variando
30%), a página e a consulta de post dividindo o ritmo. Cada perfil lido vai para
`perfis.jsonl`, e uma retomada não pede de novo o que já está lá;
o perfil que não se leu (bloqueio, formato) se pede de novo na próxima execução.

## A área

Cada ramo faz primeiro a consulta pelo nome da cidade (a base). Todo negócio que
ela traz se guarda, de perto ou de longe: cortar é filtro de quem chama. Quando
as bases de todos os ramos terminam, sai delas uma vez a caixa da cidade (o
retângulo dos negócios cujo endereço cita a cidade, com 1 km de folga), a menos
que quem chama passe a sua em `caixa`. Cada negócio ganha a marca `naArea`:
dentro ou fora dessa caixa, ou `null` quando não tem coordenada (ou quando a
busca parou antes de a caixa sair).

Com a área ligada, cada ramo faz então mais quatro consultas, uma por quarto da
caixa. Cada uma lê a página seguinte só enquanto a anterior trouxer negócio
dentro da caixa que a busca ainda não tinha visto, e o que ela traz de fora da
caixa não se guarda: a pergunta dela era sobre a cidade.

O site e o Instagram se leem por padrão só para os negócios que não estão fora
da área: os de dentro e os sem coordenada. Enquanto a caixa não existe (a busca
parou antes dela), a área é desconhecida e nenhum negócio entra nessas etapas.
`lerForaDaArea` (ou `--ler-fora-da-area`) lê também os de fora.

## O ritmo

O mapa recebe um pedido por vez, com 2,5 segundos entre eles (variando 30% para
cima ou para baixo); cada consulta lê uma página de vinte resultados por vez.

Uma resposta lenta ou um erro passageiro ganha nova tentativa: até duas no mapa
e uma no site e nas páginas do Instagram, a inicial e a do perfil (a consulta de
cada post não se repete), com um teto de 10% de novas tentativas por servidor.
Se o mapa não responder ao primeiro pedido, o do centro da cidade, a busca para
com o veredito `parcial` e o motivo `mapa-sem-resposta`. O servidor que pede no
`Retry-After` mais de 30 segundos até a nova tentativa não é esperado: o pedido
desiste na hora (no site, ele sai `fora-do-ar` nessa busca, e a retomada tenta de novo), e o log diz `http.espera_longa`
([ADR 0010](adr/0010-espera-com-teto.md)).

Se o mapa bloquear no meio de uma consulta, a busca espera a pausa (um minuto, ou
o que o servidor pedir no `Retry-After`, se for mais) e tenta a mesma consulta uma
vez; no segundo bloqueio seguido, ou se a pausa pedida passar de 15 minutos, ela
para com o veredito `parcial` e o motivo `mapa-bloqueado`. O bloqueio na busca do centro da cidade ou na consulta de
controle para a busca na hora, pelo mesmo motivo. Oito consultas vazias em
seguida disparam a consulta de controle: se ela também vier vazia, a busca para
pelo mesmo motivo, em vez de gravar "não achei nada" por engano.

