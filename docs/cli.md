# Linha de comando

Tudo o que o comando `garimpo` aceita. Para começar, veja o [README](../README.md);
para o que acontece por dentro de cada etapa, [Como funciona](como-funciona.md);
para a interface no navegador, [A tela](#a-tela).

## Buscar

```
garimpo buscar --cidade "Barra do Chapéu" --uf SP --ramos padaria,mercado
```

O estado é obrigatório (a mesma cidade existe em estados diferentes). Os ramos
vêm de `--ramos a,b`, de `--ramos-arquivo <arquivo>` (um ramo por linha) ou dos
dois juntos; ramo repetido se pede uma vez.

| Opção | O que faz |
|---|---|
| `--cidade <nome>` | a cidade (obrigatória) |
| `--uf <UF>` | o estado, com a sigla de duas letras (obrigatório) |
| `--ramos <a,b>` | os ramos, separados por vírgula |
| `--ramos-arquivo <arquivo>` | um arquivo com um ramo por linha (soma com `--ramos`) |
| `--saida <pasta>` | onde gravar; padrão `saida/<uf>-<cidade>` na pasta de trabalho |
| `--csv` | grava também o CSV (separado por vírgula, em UTF-8 com a marca que preserva o acento; na planilha em português, abra pela importação de texto/CSV se as colunas vierem juntas) |
| `--sem-area` | só a consulta pelo nome da cidade, sem a passada pela área |
| `--do-zero` | esquece o que a pasta guardou (diário, lugares, sites, perfis e centro), não usa o cache e pede tudo de novo |
| `--nao-ler-site` | não lê o site de cada negócio; a busca fica só com o que o mapa mostra |
| `--ler-fora-da-area` | lê o site e o Instagram também dos negócios de fora da área da cidade (veja [A área](como-funciona.md#a-área)) |
| `--sem-instagram` | não lê o perfil do @ que cada negócio aponta |
| `--posts <N>` | posts recentes lidos por perfil, de 0 a 12; padrão 3; com 0 não há consulta de post |
| `--ajuda` | mostra o uso (também `-h` e `--help`) |
| `--versao` | mostra a versão instalada (também `--version`) |

O terminal mostra só contagens, em grupos: cada linha recuada é uma parte da
linha de cima, e as partes somam o todo (os negócios na área, fora dela e sem
localização; os com site próprio e os com rede social ou página de links; os
sites lidos por estado; os perfis do Instagram lidos, que não existem, não lidos,
sem @ apontado e fora da etapa). Depois vêm os com @ apontado (e quantos o site
achou), as consultas, os pedidos, o tempo e, com filtro, quantos passaram nele,
o veredito, o motivo (quando há) e o caminho da pasta. Um erro que ninguém
previu sai só com o tipo, sem a mensagem. Nome, telefone e @ de negócio ficam nos
arquivos, nunca na tela.

## Filtros

O filtro enxuga o resultado; a saída completa fica sempre inteira, e o recorte
vai para `filtrado.jsonl` (e `filtrado.csv` com `--csv`). O terminal diz quantos
passaram (`no filtro: N`).

O filtro também decide quem tem o site e o Instagram lidos: um negócio que não
passa nele continua na saída completa, com o que o mapa mostrou, mas não gasta
pedido de site nem de Instagram. A exceção são `--com-arroba` / `--sem-arroba`
(e `seguidoresMinimos`, na biblioteca), que dependem do que essas etapas acham
e por isso só recortam o resultado no fim. Um negócio barrado no ramo em que
apareceu primeiro e achado depois num ramo que o filtro aceita tem o site e o
Instagram lidos nessa hora.

| Opção | Passa quem |
|---|---|
| `--sem-site` / `--com-site` | não tem / tem site no mapa (um perfil de rede social conta como site) |
| `--sem-site-proprio` | não tem site próprio: sem site, ou só um perfil de rede social ou uma página de links no campo do site |
| `--so-ramos a,b` | foi achado nesses ramos |
| `--so-categorias a,b` | tem uma dessas categorias do mapa |
| `--nota-minima <0 a 5>` | tem nota igual ou maior |
| `--avaliacoes-minimas <N>` | tem N avaliações ou mais |
| `--distancia-maxima-km <km>` | está até essa distância do centro da cidade |
| `--com-arroba` / `--sem-arroba` | tem / não tem um @ do Instagram apontado (pelo mapa, pelo site ou por quem chama, em `arrobas`) |

Comparação de ramos e categorias ignora maiúscula e acento. Filtro que se
contradiz (`--sem-site` com `--com-site`) é entrada inválida.

## Códigos de saída

| Código | Quando |
|---|---|
| 0 | a busca terminou completa |
| 1 | um erro que o garimpo não previu (do disco, por exemplo) |
| 2 | entrada inválida: falta cidade, estado ou ramo, filtro torto, chave que não existe |
| 3 | terminou parcial ou foi cancelada (o mapa ou o Instagram bloqueou, a consulta de posts do Instagram parou, o mapa não respondeu, uma consulta não terminou, Ctrl+C, `SIGTERM` ou `SIGHUP`) |
| 4 | a página do mapa mudou de formato: a busca parou para não gravar leitura errada |
| 5 | outra execução está usando a pasta |

Com código 3 ou 4 o que deu para colher já está gravado, e rodar o mesmo comando
de novo continua de onde parou.

## A tela

`garimpo tela` abre no navegador a interface para montar a busca e acompanhar o
resultado. As opções (`--porta <N>` e `--nao-abrir`), o que ela faz e a
segurança estão em [Tela local](tela.md). Opção que a tela não tem ou porta fora
de 0 a 65535 sai com o código 2; a porta em uso, com o 1.

## Conferir as fontes

```
garimpo conferir
```

Pergunta ao mapa e ao Instagram, cada um com a sua consulta de controle, e diz
uma linha por fonte, três ao todo: `mapa`, `instagram` (a página do perfil) e
`instagram-posts` (a consulta de post). Cada uma sai `ok`, `formato mudou`,
`bloqueado` ou `sem resposta`, com o motivo entre parênteses; um erro 5xx do
servidor sai `sem resposta`. Não lê negócio nem perfil de ninguém, não grava nada e
não tem opções. O mapa só está ok se a consulta de controle devolve lugares (lista
vazia é bloqueio silencioso, não sucesso). A página do perfil de controle
diz o `instagram`, e a consulta de um post dele diz o `instagram-posts`.

| Código | Quando |
|---|---|
| 0 | as três fontes ok |
| 1 | alguma sem resposta (a conexão caiu) e nenhuma bloqueada nem com formato mudado, ou um erro que o garimpo não previu |
| 2 | entrada inválida (o `conferir` não tem opções) |
| 3 | alguma bloqueada |
| 4 | algum formato mudou; com mais de um desfecho vale o mais grave |

