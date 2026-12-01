# 0003 · O site se lê com um leitor de HTML próprio, e o pacote não tem dependência de produção

- **Estado:** aceita, 08/11/2026
- **Onde mora:** `src/infra/fontes/html.mjs`, `src/infra/fontes/site.mjs` e `src/infra/fontes/site-extrair.mjs`

## Contexto

Do site de cada negócio o garimpo precisa de pouco: os links (para achar o @, o
WhatsApp e as outras redes), os dados estruturados (o `sameAs` traz redes) e o
texto (para telefone e e-mail). Os sites são escritos de qualquer jeito, com HTML
torto. E toda dependência de produção vira superfície de ataque para quem
instala o pacote.

## Decisão

Um varredor de caracteres tolerante, escrito no próprio pacote, que extrai só o
que interessa: o `href` de `a`, `link` e `area`, o `content` de `meta`, os blocos
JSON de dados estruturados e o texto visível. Pula comentário, `script` e
`style`, e cada regra (comentário, aspas, entidade) é um passo testado sozinho.

De cada site se lê a página inicial e, se ela não aponta um @, até três páginas
de contato do mesmo endereço (contato, quem somos, localização, atendimento). O
@ só vale quando vem de um link de perfil ou dos dados estruturados; um @ solto
no texto sai marcado como texto, com a semelhança ao nome do negócio, e só vira
o @ apontado quando se parece com ele (0,5 ou mais) e nenhum link aponta outro.

O estado do site (`no-ar`, `fora-do-ar`, `redireciona`, `lento`, `certificado`,
`recusou`) é um dado do negócio, nunca um erro da busca.

A mesma regra vale para o pacote inteiro: **nenhuma dependência de produção.**

## Alternativas descartadas

- **Um parser de HTML completo como dependência.** ~0,7 MB com 4 dependências
  transitivas, para usar quatro tipos de tag.
- **Expressão regular sobre o documento.** Erra em HTML torto sem avisar.

## Consequências

- O leitor cobre o que o garimpo usa, não o HTML inteiro; tag nova que interesse
  entra com teste.
- O `npm install` do garimpo não baixa nenhum pacote de terceiro.
