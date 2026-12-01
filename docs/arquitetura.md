# Arquitetura

Como o garimpo funciona por dentro. Para usar, comece pelo
[README](../README.md); as palavras do projeto estão no
[glossário](glossario.md), e o porquê de cada escolha, nos [ADRs](adr/).

## Em uma frase

Um pacote Node 24, ESM puro, em JavaScript com tipos em JSDoc conferidos pelo
TypeScript, **sem dependência de produção e sem passo de compilação**. Três
fontes (o Google Maps, o site de cada negócio e o Instagram) ficam atrás de um
cliente HTTP único, e um motor junta as três numa linha de produção que grava
tudo numa pasta por execução.

## A linha de produção

```mermaid
flowchart LR
  E[cidade, UF, ramos] --> M[Mapa<br/>consultas por ramo]
  M -->|cada negócio achado| S[Site<br/>até 6 ao mesmo tempo]
  M -->|@ apontado pelo mapa| I[Instagram<br/>1 por vez]
  S -->|@ apontado pelo site| I
  M --> D[(pasta da execução)]
  S --> D
  I --> D
```

1. **O mapa** roda as consultas de cada ramo (a base, com o nome da cidade, e
   depois as quatro células da área: ver [ADR 0002](adr/0002-a-base-e-a-area.md)).
   Cada negócio sai uma vez só, com todos os ramos e consultas que o acharam.
2. **Cada negócio achado que a busca vai ler já entra na fila do site**, se
   tiver site próprio (perfil de rede social, página de links, WhatsApp e
   negócio sem site não geram pedido). Quem a busca lê está no parágrafo do fim
   desta seção.
3. **O @ apontado entra na fila do Instagram**: o do mapa, o que quem chama
   passou em `arrobas`, ou o que o site mostrou. Por isso o negócio com site
   próprio espera a etapa do site antes de ir para o Instagram. Cada @ é lido
   uma vez, mesmo que apareça em dois negócios.

As três filas andam juntas, cada uma no ritmo do seu host. Quem chama recebe um
iterador assíncrono de eventos (`garimpar`) ou uma promessa com o resultado
inteiro (`coletar`). A linha de comando (`src/app/cli.mjs`) é uma casca fina em
cima do mesmo iterador.

O site e o Instagram se leem só para quem passa no filtro e não está fora da área
da cidade (`naArea` verdadeiro, ou nulo no negócio sem coordenada; enquanto a
caixa não existe, ninguém); `lerForaDaArea` lê também os de fora. Quem não passa
continua na saída completa, com o que o mapa mostrou. `comArroba` e
`seguidoresMinimos` ficam de fora dessa decisão, porque dependem do que essas
etapas acham: eles só recortam o resultado no fim. Um negócio barrado no ramo em
que apareceu primeiro e achado depois num ramo que o filtro aceita entra nas
etapas nessa hora, uma vez só.

## As camadas

```
src/app            → dominio, infra, compartilhado
src/infra          → dominio, compartilhado
src/dominio        → compartilhado
src/compartilhado  → (nada)
```

| Camada | O que mora ali | Não conhece |
|---|---|---|
| `src/app` | o motor, as filas, a linha de comando, o `conferir`, a tela local (`tela/`) e a porta pública da biblioteca (`index.mjs`) | |
| `src/dominio` | regras puras: as consultas e a caixa da área, o negócio e a junção de campos, o perfil e as médias, o filtro, o relatório | rede, disco, relógio |
| `src/infra` | o que fala com fora: as fontes, o cliente HTTP, o cache, o diário, a saída em disco, o centro da cidade | o motor |
| `src/compartilhado` | o que todas usam: erros e códigos, tipos, URL, @, telefone, texto e o log com lista branca | qualquer outra camada |

A importação só anda no sentido das setas. Domínio puro é o que deixa as regras
testáveis sem rede nem disco.

## O cliente HTTP

Toda conversa com fora passa por `src/infra/http/cliente.mjs`. Ele cuida de:

- **Ritmo por host** (`ritmo.mjs`): intervalo mínimo entre pedidos, com
  variação aleatória de ±30%, e um atraso que só cresce em erro (até 8 vezes o
  intervalo base) e recua depois de 10 sucessos seguidos. Os padrões: o mapa,
  1 pedido por vez a cada 2,5 s; o Instagram, 1 por vez a cada 8 s; cada site,
  1 pedido por vez a cada 1 s, com até 6 sites ao mesmo tempo. Ver
  [ADR 0005](adr/0005-ritmo-por-host.md).
- **Tentativas**: no máximo três por pedido no mapa (duas no site e na página do
  perfil do Instagram; a consulta de cada post não se repete), contando a
  primeira, com espera que dobra a partir de 1 s, e um orçamento de 10% de novas
  tentativas por host depois dos primeiros 10 pedidos. Erro de certificado, corpo
  grande demais e destino recusado não se repetem.
- **Prazo**: 15 s por pedido por padrão, 10 s no site.
- **Bloqueio** (`classificar.mjs`): 429, 403, página de verificação ou resposta
  casca pausam o host por 1 minuto, com a pausa dobrando a cada bloqueio seguido, até
  15 minutos. No mapa, o segundo bloqueio seguido, ou a pausa pedida acima de 15
  minutos, para a busca com veredito `parcial`.
- **Espera com teto** ([ADR 0010](adr/0010-espera-com-teto.md)): o `Retry-After`
  acima de 30 s não se dorme na nova tentativa; o pedido desiste com o motivo
  `espera` e o log `http.espera_longa`. A consulta do nome do site obedece o prazo
  do pedido.
- **Destino** (`destino.mjs` e `transporte.mjs`): o endereço que vem de fora é
  conferido na mesma resolução de nome que abre a conexão; rede interna, loopback
  e credencial na URL são recusados, só as portas 80 e 443 passam, e
  redirecionamento segue no máximo 5 saltos, cada um conferido de novo.
- **Corpo** (`corpo.mjs`): teto de bytes por resposta (8 MB por padrão, 2 MB no
  site), com descompressão própria.
- **Cache** (`src/infra/cache.mjs`): a resposta crua, gravada só depois de
  validada, por 3 dias no mapa, 7 no site e 1 no Instagram. Bloqueio nunca entra
  no cache. Ver [ADR 0006](adr/0006-a-saida-e-a-retomada.md).

## A defesa contra o formato que muda

O Google Maps e o Instagram não têm contrato público: o formato da resposta muda
sem aviso. A defesa tem três partes:

1. **Marcador positivo.** Todo leitor exige achar o que espera (a consulta
   ecoada pelo mapa, o campo do usuário na página do perfil). Sem o marcador, o
   erro é `FORMATO_MUDOU`, nunca "não achei nada", e a busca para em vez de gravar
   leitura errada. O campo do usuário presente e nulo não é formato que mudou: é
   o perfil restrito a quem não está logado.
2. **Fixturas com a forma real e dado inventado.** As do mapa e do Instagram
   nascem de uma resposta real, capturada fora do repositório, que passa pelo
   anonimizador (`scripts/anonimizar.mjs`): ele troca todo texto e número por um
   valor inventado e mantém a estrutura, e o `--manter` serve só para a consulta,
   os dias da semana e os marcadores da estrutura. Depois dele, quem cria a
   fixtura põe à mão o que o teste precisa com a forma real: coordenada e código
   de post da lista de inventados, categoria genérica e horário inventado (ver
   `CONTRIBUTING.md`). As de site são escritas à mão. Um teste reprova o dado
   que não é inventado (telefone, @, link, e-mail, site, coordenada, categoria,
   código de post, nome e endereço de lugar, nome e bio de perfil). Ver
   [ADR 0008](adr/0008-testes-sem-rede.md).
3. **O comando `conferir`.** Pergunta ao mapa e ao Instagram, cada um com a sua
   consulta de controle, e diz por fonte: `ok`, `formato mudou`, `bloqueado` ou
   `sem resposta` (o erro 5xx do servidor também é sem resposta). O Instagram sai
   em duas linhas, a página do perfil e a consulta de post, porque uma pode
   parar sem a outra. Não lê negócio nem perfil de ninguém e não grava nada.

Oito consultas vazias seguidas no mapa disparam uma consulta de controle: se ela
também vier vazia, é bloqueio silencioso, e a busca para em vez de gravar "nada
encontrado".

## A retomada

A própria saída é o ponto de retomada. `lugares.jsonl`, `sites.jsonl` (por host)
e `perfis.jsonl` (por @) guardam o que foi lido, e rodar o mesmo comando de novo
pede só o que falta. O `diario.jsonl` guarda apenas as consultas concluídas e as
falhas, com a chave do negócio em hash. Cada escrita é uma linha inteira; uma
última linha cortada por interrupção é ignorada, e nenhuma linha anterior se
perde. Uma trava na pasta impede duas execuções ao mesmo tempo (`TRAVADO`,
código de saída 5).

## O log

`src/compartilhado/privacidade/log.mjs` escreve uma linha de JSON por evento,
com lista branca: além do instante, do nível, do evento e do id da execução, só
passam `negocioId`, `etapa`, `host`, `status`, `ms`, `tentativa`, `codigo`,
`contagem` e `pausaAte`. O valor também é conferido (um rótulo com oito dígitos
seguidos ou com @ é descartado), e a linha diz quantos campos foram descartados.
Nome, telefone, @, e-mail e endereço nunca chegam ao log. Ver
[ADR 0007](adr/0007-log-com-lista-branca.md).

## O modelo de dados

| Entidade | O que tem | Onde fica |
|---|---|---|
| **Negócio** | `esquema`, `id` (id do lugar), nome, ramos, consultas, categorias, endereço e cidade do endereço, coordenadas, `distanciaKm`, telefone (`e164`, `cru`, `normalizado`), site e o tipo dele, nota, avaliações, horário, `naArea`, link do mapa e `fontes` (de onde veio cada campo, e quando) | `negocios.jsonl` |
| **Site lido** | estado (`no-ar`, `fora-do-ar`, `redireciona`, `lento`, `certificado`, `recusou`), URL final, páginas lidas, @ achados com a página e a semelhança, e-mails, telefones, WhatsApp e outras redes | `sites.jsonl` |
| **Perfil** | @, origem (`mapa`, `site`, `quem-chama`), estado (`lido`, `nao-existe`, `nao-verificado`, `bloqueio`, `formato-mudou`) e motivo (`restrito` é o perfil que o Instagram não mostra a quem não está logado: vale só para ele, e cinco seguidos são bloqueio; ver [ADR 0012](adr/0012-perfil-restrito.md)), nome, seguidores, seguindo, posts, bio, links da bio, último post, posts recentes (curtidas, comentários, fixado), médias e `prova` | `perfis.jsonl` |
| **Diário** | consultas concluídas e falhas por etapa, com a chave em hash | `diario.jsonl` |
| **Relatório** | veredito (`completo`, `parcial`, `abortado`) e motivo, contagens por etapa (no Instagram: lidos, não existem, não lidos, bloqueados, restritos e sem @), pedidos, status, novas tentativas, bloqueios e latência por host, e uma linha por consulta; nenhum dado pessoal | `relatorio.json` |

O campo `esquema` (começa em 1) permite mudar a forma do negócio numa versão
futura sem confundir quem lê arquivo antigo. A pasta que o garimpo cria, ou
encontra vazia, ganha um `.gitignore` com `*`.

## As pastas de `src/`

```
src/
├── app/
│   ├── index.mjs            a porta da biblioteca: garimpar, coletar, filtrar, conferir
│   ├── cli.mjs              a linha de comando (buscar, conferir, tela)
│   ├── conferir.mjs         a conferência das fontes
│   ├── motor.mjs            o gerador de eventos: as fontes, a área, as filas e o relatório
│   ├── motor-mapa.mjs       a leitura do mapa: as consultas, a pausa depois do bloqueio, o diário e o controle
│   ├── motor-etapas.mjs     as etapas: montar as filas, entregar o negócio e somar ao relatório
│   ├── motor-fila.mjs       a fila de eventos com contrapressão e a fila de cada etapa
│   ├── motor-site.mjs       a etapa do site
│   ├── motor-instagram.mjs  a etapa do Instagram
│   ├── motor-opcoes.mjs     a validação das opções e os padrões de ritmo
│   ├── motor-pastas.mjs     a pasta da execução e a do cache
│   └── tela/                a tela local: servidor, sessão, busca, anteriores, anotações, opções, terminal
│       └── pagina/          a página (HTML, CSS e JavaScript, sem compilação)
├── dominio/
│   ├── consultas.mjs        as consultas de cada ramo e a caixa da área
│   ├── negocio.mjs          o negócio e a junção de campos com a fonte
│   ├── arroba-do-site.mjs   o quanto cada @ de um site se parece com o negócio
│   ├── whatsapp.mjs         o número de WhatsApp do negócio, o mesmo no CSV e na tela
│   ├── perfil.mjs           o perfil, as médias e a prova
│   ├── filtro.mjs           o filtro sobre o resultado
│   ├── contagens.mjs        as contagens da busca, as mesmas no relatório e na tela
│   └── relatorio.mjs        o relatório e o veredito
├── infra/
│   ├── fontes/              maps, maps-visao, site, site-extrair, html, instagram, instagram-pagina, codigo-do-post
│   ├── http/                cliente, ritmo, classificar, destino, transporte, corpo, navegador, apoio
│   ├── cache.mjs            o cache cru em disco
│   ├── centro.mjs           o centro da cidade
│   ├── diario.mjs           o diário e a trava da pasta
│   └── saida.mjs            JSONL e CSV (com o texto que viraria fórmula desarmado)
└── compartilhado/
    ├── erros.mjs            ErroGarimpo e os códigos
    ├── tipos.mjs            os tipos em JSDoc
    ├── url.mjs, arroba.mjs, telefone.mjs, texto.mjs
    └── privacidade/log.mjs  o log com lista branca
```

## Fora do escopo desta versão

- Um teste periódico automático contra as páginas reais, com aviso quando o
  formato mudar (hoje isso é o comando `conferir`, rodado à mão).
- Outras redes sociais além do Instagram.
- Login, proxy, troca de IP ou qualquer forma de contornar bloqueio: o garimpo
  para quando é bloqueado. Ele se apresenta como um navegador comum (o user-agent
  e os cabeçalhos) e, no Instagram, usa os cookies e o token anônimos que a página
  inicial entrega a qualquer visitante, como a página web faz (ver
  [uso responsável](uso-responsavel.md)).
- Procurar o @ de um negócio que não aponta nenhum.
- A ficha de detalhe de cada lugar (sem navegador ela não vem): o que só ela
  traz, como a descrição e a faixa de preço, fica de fora.
