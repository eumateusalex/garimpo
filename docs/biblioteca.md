# Biblioteca

Como usar o garimpo de dentro de outro programa em Node. A linha de comando
está em [Linha de comando](cli.md), e o que cada etapa faz, em
[Como funciona](como-funciona.md).

```js
import { garimpar, coletar, filtrar, ErroGarimpo, CODIGOS } from 'garimpo'

// de uma vez: os negócios que passam no filtro e o relatório
const { negocios, relatorio } = await coletar({
  cidade: 'Barra do Chapéu', uf: 'SP', ramos: ['padaria', 'mercado'],
  filtro: { semSite: true, notaMinima: 4 }
})

// ou evento a evento, enquanto busca
for await (const evento of garimpar({ cidade: 'Barra do Chapéu', uf: 'SP', ramos: ['padaria'] })) {
  if (evento.tipo === 'negocio') console.log(evento.negocio.nome)
  if (evento.tipo === 'progresso') console.log(`${evento.feitas}/${evento.total}`)
}
```

Os eventos: `negocio` (cada negócio, uma vez só, com a marca `naArea`; sem a
`caixa` dada ele sai quando as bases terminam, e com ela assim que é visto), `site` (o
que se leu do site de um negócio: `id` e `resultado`), `perfil` (o perfil do
Instagram de um negócio: `id` e `resultado`), `progresso` (uma por
consulta), `aviso` (código e mensagem) e `fim` (o relatório, a pasta e a lista
final). Sair do laço no meio cancela a busca e solta a pasta; um
`AbortSignal` em `sinal` faz o mesmo e termina com relatório `abortado`.

Além de `cidade`, `uf` e `ramos`, as opções da linha de comando valem em forma
de objeto (`area`, `lerSite`, `lerForaDaArea`, `instagram`, `posts`, `saida`,
`csv`, `doZero`, `filtro`), e há as que só a biblioteca tem: `caixa`
(`{ minLat, minLng, maxLat, maxLng }`, a área da cidade dada por quem chama),
`centro` (`{ lat, lng }`, pula a busca do centro), `ritmo` (por host:
`{ intervaloMs, concorrencia }`), `arrobas` (o @ que quem chama diz ser de cada
negócio, por id do lugar) e `controleInstagram` (o @ que sabidamente existe;
padrão `instagram`, e `null` desliga a confirmação, e então nada se diz
inexistente). Para testar contra servidores
locais há ainda `enderecos` (`{ mapa, instagram }`: para onde vão os pedidos do
mapa e do Instagram, no lugar do Google e do Instagram), `raiz` (a pasta de onde
sai o padrão da `saida`), `relogio`, `sorteio` e `agora` (o tempo e o acaso,
para um teste repetível). A opção `cache` diz a pasta do cache, para várias
buscas em pastas diferentes dividirem um só; sem ela, o cache fica em
`saida/.cache` sob a `raiz`, ou dentro da `saida` dada. O `conferir` recusa o
`fetch` e o `permitirRedeLocal` como a busca.

O `filtro` da biblioteca tem estas chaves; chave desconhecida ou valor torto é
entrada inválida:

| Chave | Tipo | Passa quem |
|---|---|---|
| `semSite` / `comSite` | verdadeiro ou falso | não tem / tem site no mapa |
| `semSiteProprio` | verdadeiro ou falso | não tem / tem site próprio (sem site, ou só um perfil de rede ou uma página de links no campo, conta como sem site próprio) |
| `ramos` | lista de textos | foi achado nesses ramos |
| `categorias` | lista de textos | tem uma dessas categorias do mapa |
| `notaMinima` | número de 0 a 5 | tem nota igual ou maior |
| `avaliacoesMinimas` | inteiro de 0 para cima | tem esse tanto de avaliações ou mais |
| `distanciaMaximaKm` | número maior que zero | está até essa distância do centro |
| `comArroba` | verdadeiro ou falso | tem / não tem um @ apontado |
| `seguidoresMinimos` | inteiro de 0 para cima | tem o perfil lido com esse tanto de seguidores ou mais |

Entrada torta é `ErroGarimpo` com código `ENTRADA_INVALIDA` antes de qualquer
pedido; `TRAVADO` diz que outra execução usa a pasta, e `FORMATO_MUDOU` que a
página do mapa mudou. `CODIGOS` traz também `BLOQUEIO`, mas a busca não o lança:
o bloqueio vira o veredito `parcial` do relatório, com o motivo.

A busca (`garimpar` e `coletar`) não aceita um `fetch` próprio nem a leitura de
sites na rede local: o pedido do site confere o endereço na mesma resolução de
nome que abre a conexão, e essas duas opções, que são só dos testes,
desligariam a conferência. O site só se lê nas portas 80 e 443, no primeiro
pedido e em cada redirecionamento, e a variável `GARIMPO_ENDERECOS` (dos testes
da linha de comando) não abre a rede local.

`conferir({ sinal })` devolve `{ fontes, saida }`: o estado e o motivo de cada
fonte (`fonte` é `mapa`, `instagram` ou `instagram-posts`) e o código de saída do
comando. Ele só pergunta ao mapa e ao Instagram,
nunca a um site, e por isso aceita também um `fetch` próprio.

