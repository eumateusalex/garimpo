# 0014 · A tela local é um servidor em `node:http` sobre a porta pública do motor

- **Estado:** aceita, 25/11/2026
- **Onde mora:** `src/app/tela/`, `src/app/tela/pagina/` e `testes/app/tela-*.test.mjs`

## Contexto

A linha de comando pede decorar as opções e ler o JSONL depois. Uma tela
que monta a busca, mostra o andamento e abre o resultado torna o garimpo usável
por quem não vive no terminal. Ela não pode trazer dependência de produção, etapa
de compilação nem uma segunda cópia da lógica de busca, e um servidor local que
dispara buscas é alvo de qualquer página aberta no mesmo navegador.

## Decisão

- **O servidor é `node:http`**, só em `127.0.0.1`, numa porta livre (ou a de
  `--porta`). Ele chama `garimpar`, a mesma porta pública da biblioteca, e
  repassa os eventos por Server-Sent Events. A tela acrescenta só `inicio`,
  `erro` e `encerrada`. Uma busca por vez.
- **A página é HTML, CSS e JavaScript puros** em módulos, sem compilação, com o
  CSS e as fontes de `marca/`. O dado de negócio entra só como texto. O
  movimento usa Web Animations e View Transitions do próprio navegador, e some
  com o movimento reduzido.
- **Segurança em três conferências**, nesta ordem: o `Host` é o da tela, o
  `Origin` (quando vem) também, e a chave da sessão. A chave é sorteada a cada
  execução, chega no endereço que o comando abre e vira um cookie `HttpOnly` e
  `SameSite=Strict`. Política de conteúdo `default-src 'none'`, só com o que a
  tela serve.
- **A retomada pela tela** usa as opções que ela grava em `busca.json`, na pasta
  da busca. A busca da linha de comando aparece na lista, mas não se retoma por
  lá. O nome de pasta que vem do navegador passa por uma conferência antes de
  virar caminho.
- **O terminal** escreve só o nome da pasta, a contagem e o veredito.

## Alternativas descartadas

- **Um framework de servidor ou de interface:** dependência de produção e etapa
  de compilação para uma tela de uma pessoa.
- **WebSocket:** a tela só recebe eventos; para mandar, bastam pedidos comuns.
  O SSE reconecta sozinho e retoma do último evento visto.
- **Biblioteca de animação:** o navegador já anima o que a tela precisa.
- **Servidor sem chave, confiando no `127.0.0.1`:** qualquer página aberta no
  navegador alcança o `127.0.0.1`, e o DNS rebinding faz o navegador aceitar a
  resposta.

## Consequências

- `src/app/tela/pagina/` entra no pacote publicado.
- A página tem a própria configuração de tipos (`tsconfig.pagina.json`), com os
  tipos do navegador, separada da do Node.
- Retomar a busca da linha de comando pela tela exigiria as opções que ela não
  grava.

## Quando reabrir

Se a tela precisar de mais de uma busca ao mesmo tempo, de acesso por outra
máquina, ou de lógica que não caiba nos eventos do motor.
