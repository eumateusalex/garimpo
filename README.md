<h1 align="center"><img src="marca/logo.svg" alt="garimpo" width="240"></h1>

<p align="center">
  Os negócios de uma cidade, com o site e o Instagram de cada um.<br>
  Não usa a sua conta, não cobra por consulta, roda no seu computador.
</p>

<p align="center">
  <a href="https://github.com/eumateusalex/garimpo/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/eumateusalex/garimpo/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Licença: MIT" src="https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg"></a>
  <img alt="Node.js 24 ou mais novo" src="https://img.shields.io/badge/node-%E2%89%A5%2024-339933.svg">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/imagens/tela-escuro.webp">
    <img alt="A tela local do garimpo: a busca à esquerda e, à direita, os negócios com a nota, o telefone, o estado do site e o Instagram de cada um, com dado inventado" src="docs/imagens/tela-claro.webp" width="880">
  </picture>
</p>

Para quem prospecta negócio local. Você diz a cidade, o estado e os ramos. O garimpo acha os negócios no Google
Maps, lê o site de cada um e o perfil do Instagram que o negócio aponta, e grava
tudo num arquivo: cada campo do mapa diz de onde veio e quando, e cada perfil diz quando foi lido.

```
npm install --global github:eumateusalex/garimpo#v1.0.0
```

```
garimpo buscar --cidade "Barra do Chapéu" --uf SP --ramos padaria,mercado --csv
```

Precisa de [Node.js](https://nodejs.org) 24 ou mais novo. Não há dependência de
produção nem etapa de compilação: o que se instala é o código que roda.

## Um exemplo do resumo

No fim da busca, o terminal mostra só contagens, nunca dado de negócio. Os
números abaixo são **inventados**, para mostrar a forma; cada linha recuada é
uma parte da linha de cima, e as partes somam o todo:

```
negócios: 640
  na área: 628
  fora da área: 12
com site: 230
  próprio: 150
  rede social ou página de links: 80
sem site: 410
sites lidos: 140
  no ar: 104
  fora do ar: 22
  redireciona: 6
  lento: 3
  certificado inválido: 2
  recusou a leitura: 3
com @ apontado: 120 (45 achados no site)
perfis do Instagram:
  lidos: 98
  não existem: 9
  não lidos: 3 (restritos 2, bloqueados 1)
  sem @ apontado: 518
  fora da etapa: 12
consultas: 40
pedidos: 690
tempo: 1240,5 s
veredito: completo
pasta: saida/sp-cidade-exemplo
```

Quem dita o tempo é o ritmo do Instagram, um pedido a cada 8 s, de propósito, e
cada perfil pede mais de um (a página e a consulta dos posts). Só com o mapa e os
sites, a mesma busca acaba bem mais rápido.

> **Uso responsável.** O resultado pode ter dado pessoal (o telefone de um
> autônomo, a bio de um perfil), e o Google e o Instagram têm termos de uso
> próprios. Quem roda responde pelo uso. Leia
> [o guia de uso responsável](docs/uso-responsavel.md) antes da primeira busca.

## O que você recebe

Uma passada, três fontes, e cada negócio aparece uma vez só, com todos os ramos
em que foi achado.

| Fonte | O que sai |
|---|---|
| **Google Maps** | nome, endereço, telefone, site, nota, avaliações, horário, categorias, coordenada, distância do centro e o @ do Instagram que o próprio mapa aponta |
| **O site do negócio** | o @ que o site aponta, e-mails, telefones, WhatsApp, as outras redes e o estado do site (`no-ar`, `fora-do-ar`, `redireciona`, `lento`, `certificado`, `recusou`) |
| **O Instagram** | nome, bio, links, seguidores, posts, o último post e a **prova** de que o perfil é do negócio; as curtidas, os comentários e as médias dos posts recentes saem quando o Instagram deixa a consulta de cada post |

A prova diz por que o perfil é daquele negócio: o telefone da bio é um dos dele,
o nome do perfil se parece com o dele, ou o link da bio leva ao site dele.
Perfil sem nenhum desses sinais sai `sem-prova`, e você decide.

O que não se leu nunca vira zero. Curtida escondida sai `oculto`, perfil que não
se conseguiu ler sai `nao-verificado`, com o motivo. Cada campo do mapa diz de onde veio e
quando, e cada perfil diz quando foi lido.

## Por que assim

- **Custo zero por consulta.** Roda na sua máquina, com a sua conexão. Não há
  conta, chave, crédito nem plano.
- **Não usa a sua conta.** Nem no Google, nem no Instagram. O garimpo lê o que
  qualquer visitante vê e não usa conta, senha nem cookie de ninguém.
- **Para e continua.** Caiu a conexão, o mapa bloqueou, você apertou Ctrl+C: o
  que foi colhido já está gravado, e o mesmo comando continua de onde parou.
- **Ritmo educado.** Nos padrões de 25/11/2026, um pedido por vez ao mapa a
  cada 2,5 s, ao Instagram a cada 8 s, e no máximo um por vez a cada site (os
  valores de hoje estão em [Como funciona](docs/como-funciona.md#o-ritmo)). No
  bloqueio, ele para em vez de insistir.
- **Diz quando a fonte mudou.** `garimpo conferir` pergunta ao mapa, à página
  do Instagram e à consulta de posts se eles ainda respondem como o garimpo
  espera. Se a página do mapa
  mudar de formato no meio da busca, o garimpo para em vez de gravar leitura
  errada.
- **Dado pessoal fora do terminal e do log.** O terminal mostra só contagens;
  nome, telefone e @ ficam nos arquivos, numa pasta que já nasce fora do Git.
- **Tela, linha de comando e biblioteca.** O mesmo motor roda numa tela local
  no navegador, no terminal ou dentro do seu programa em Node, evento a evento.

## Comparado com o que se usa hoje

Quem prospecta negócio local costuma usar um raspador na nuvem que cobra por
resultado, uma extensão do navegador ou uma assinatura mensal. Eles têm
painel, suporte e infraestrutura própria, e alguns juntam as mesmas três fontes.
O garimpo troca isso por rodar na sua máquina, de graça e com o código à vista.

| | garimpo | raspador na nuvem | extensão ou assinatura |
|---|---|---|---|
| Custo | zero | crédito por resultado | mensalidade, com cota |
| Conta na plataforma | não | sim | sim |
| Onde roda | no seu computador | no servidor deles | no seu navegador ou no servidor deles |
| Maps, site e Instagram | numa passada só, com o perfil lido | o perfil do Instagram costuma ser cobrado à parte | o mapa e o site; do Instagram, o link |
| De onde veio cada campo, e quando | em cada campo | não informado | não informado |
| Código | aberto, MIT | fechado | fechado |

A comparação vale para as ferramentas consultadas em novembro de 2026, e a lista
não é exaustiva.

## Quando não usar

- **Volume grande e com pressa.** O garimpo pede devagar de propósito. Em
  25/11/2026, uma cidade com mil negócios levou cerca de 27 minutos, quase todos
  no ritmo do Instagram. Para milhares de cidades num dia, um serviço na nuvem
  com muitos IPs é outra categoria.
- **Sem instalar nada.** Ele precisa do Node.js 24, e até a tela abre por um
  comando, `garimpo tela`.
- **Quando a fonte muda.** O Google e o Instagram mudam as páginas sem aviso.
  O garimpo para quando percebe e diz no `garimpo conferir`, mas até sair uma
  versão nova aquela fonte fica parada.
- **Engajamento garantido.** Ele lê o que qualquer visitante vê, e o Instagram
  limita quem não está logado: a consulta de posts tem limite próprio, o perfil
  restrito sai com o motivo e, num bloqueio, os perfis que faltam saem não
  lidos. Nos três casos o resto da busca segue.

## Na tela

```
garimpo tela
```

Abre no navegador uma interface que roda só no seu computador (em
`127.0.0.1`): você monta a busca e acompanha cada etapa (mapa, sites e
Instagram) ao vivo, com o título da aba e um aviso no fim para quando estiver
em outra janela. Na lista, procura, ordena por nota, avaliações, seguidores ou
distância, fica só com os que passaram no filtro, copia o telefone com um
clique e abre a conversa no WhatsApp, sem mensagem pronta. O detalhe de cada
negócio traz a prova do perfil e guarda a situação da conversa (de "a contatar"
a "fechado") e uma nota, que saem junto no CSV; a busca se cancela e
se retoma, e o resultado sai em CSV ou JSONL. Claro, escuro e celular. O resto
está em [Tela local](docs/tela.md).

## Na linha de comando

```
garimpo buscar --cidade "Barra do Chapéu" --uf SP --ramos padaria,mercado
garimpo buscar --cidade "Barra do Chapéu" --uf SP --ramos-arquivo ramos.txt --sem-site --nota-minima 4
garimpo conferir
```

O estado é obrigatório (a mesma cidade existe em estados diferentes). Os filtros
enxugam o resultado e poupam pedido: quem não passa no filtro não tem o site nem
o Instagram lidos. A saída completa fica sempre inteira, e o recorte vai para
`filtrado.jsonl`.

| Filtro | Passa quem |
|---|---|
| `--sem-site` / `--com-site` | não tem / tem site no mapa |
| `--sem-site-proprio` | não tem site próprio: sem site, ou só um perfil de rede ou uma página de links |
| `--so-ramos`, `--so-categorias` | foi achado nesses ramos / tem essas categorias |
| `--nota-minima`, `--avaliacoes-minimas` | tem nota ou avaliações a partir disso |
| `--distancia-maxima-km` | está até essa distância do centro |
| `--com-arroba` / `--sem-arroba` | tem / não tem um @ do Instagram apontado |

Todas as opções, os códigos de saída e o `conferir` estão em
[Linha de comando](docs/cli.md).

## Na biblioteca

```
npm install github:eumateusalex/garimpo#v1.0.0
```

```js
import { coletar, garimpar } from 'garimpo'

// de uma vez: os negócios que passam no filtro e o relatório
const { negocios, relatorio } = await coletar({
  cidade: 'Barra do Chapéu', uf: 'SP', ramos: ['padaria', 'mercado'],
  filtro: { semSite: true, notaMinima: 4 }
})

// ou evento a evento, enquanto busca
for await (const evento of garimpar({ cidade: 'Barra do Chapéu', uf: 'SP', ramos: ['padaria'] })) {
  if (evento.tipo === 'negocio') console.log(evento.negocio.nome)
}
```

Os eventos, as opções e as chaves do filtro estão em
[Biblioteca](docs/biblioteca.md).

## O que fica na pasta

Cada execução grava numa pasta (padrão `saida/<uf>-<cidade>`):

| Arquivo | O que é |
|---|---|
| `negocios.jsonl` | um negócio por linha, com a fonte e o instante de cada campo |
| `negocios.csv` | os campos do mapa em planilha, com o WhatsApp, o estado do site, o @ e os seguidores (com `--csv`) |
| `filtrado.jsonl` | o recorte do filtro, quando há filtro |
| `relatorio.json` | o veredito, o motivo, as contagens e uma linha por consulta, sem dado pessoal |

O resto (a retomada, o cache e o log) e o que cada etapa faz estão em
[Como funciona](docs/como-funciona.md).

## Documentação

- [Tela local](docs/tela.md): a interface no navegador, o que ela faz e a segurança.
- [Linha de comando](docs/cli.md): as opções, os filtros, os códigos de saída e o `conferir`.
- [Biblioteca](docs/biblioteca.md): `garimpar`, `coletar`, `filtrar`, `conferir` e os eventos.
- [Como funciona](docs/como-funciona.md): o site, o Instagram, a área, o ritmo e o que fica na pasta.
- [Uso responsável](docs/uso-responsavel.md): os termos das plataformas e a LGPD.
- [Arquitetura](docs/arquitetura.md) e [registros de decisão](docs/adr/README.md): o desenho e o porquê.
- [Glossário](docs/glossario.md): os termos do código.

## Desenvolver

```
git clone https://github.com/eumateusalex/garimpo.git
cd garimpo
npm ci
npm run check
```

O `check` roda a checagem de tipos, o lint e os testes com o piso de cobertura.
Os testes não usam a rede: o mapa e o Instagram são servidores locais com
respostas de forma real e dado inventado. O guia está em
[CONTRIBUTING.md](CONTRIBUTING.md).

## Licença

[MIT](LICENSE).
