# Glossário

As palavras do garimpo, com o sentido que têm no código e na documentação. Um
conceito tem um nome só, e o código usa o mesmo.

**Negócio**
Um lugar que o mapa mostra, identificado pelo id do lugar, com tudo o que o
garimpo leu sobre ele e a fonte e o instante de cada campo.
_Não confundir com_: categoria (o que o mapa diz do negócio).

**Ramo**
O tipo de negócio que se procura numa cidade, como "padaria" ou "salão de
beleza". É o que se passa em `--ramos`.
_Não confundir com_: categoria, que é o que o mapa diz de cada negócio
(`--so-categorias` filtra por ela).

**Consulta**
Um pedido de busca ao mapa: a base (o ramo com o nome da cidade) ou uma célula da
área. Cada consulta lê até 12 páginas de 20 resultados.

**Área**
A caixa da cidade: o menor retângulo dos negócios cujo endereço cita a cidade,
com 1 km de margem, ou a caixa que quem chama passa. Cada negócio sai com a marca
`naArea`, dentro ou fora dela (nula no negócio sem coordenada). Ver [ADR 0002](adr/0002-a-base-e-a-area.md).

**Execução**
Uma busca para uma cidade e uma lista de ramos, com pasta própria. Rodar o mesmo
comando de novo retoma de onde parou.

**@ apontado**
O @ do Instagram que o próprio negócio mostra: no link do mapa, no site dele, ou
o que quem chama informa em `arrobas`. O garimpo só lê perfil de @ apontado;
procurar o @ de quem não aponta fica fora.

**Prova**
O que liga um perfil ao negócio: o telefone da bio (ou do link de conversa) é um
dos dele, o nome do perfil se parece com o dele, ou o link da bio leva ao site
dele. Sem nada disso, o perfil sai com `sem-prova`.

**Controle**
Uma consulta ou um perfil que sabidamente existe, usado para separar "não
existe" e "vazio" de bloqueio silencioso. O mapa tem a sua consulta de controle;
o Instagram, o seu perfil de controle (`controleInstagram`).

**Marcador positivo**
O sinal que cada leitor exige achar na resposta para considerá-la válida. Sem
ele, o erro é `FORMATO_MUDOU`, nunca "não achei nada".

**Veredito**
O desfecho de uma execução, no relatório: `completo`, `parcial` ou `abortado`,
com o motivo (por exemplo, `mapa-bloqueado` ou `instagram-bloqueado`).

**Filtro**
O recorte que quem chama aplica sobre o resultado completo, para enxugar. A saída
completa fica sempre inteira, e o recorte vai para `filtrado.jsonl`. Ele também
decide quem tem o site e o Instagram lidos (menos `comArroba` e
`seguidoresMinimos`, que dependem dessas etapas e só recortam no fim).

**Motor**
A parte que junta as etapas (mapa, site, Instagram) e entrega os eventos:
`garimpar` e `coletar` na biblioteca, `garimpo buscar` na linha de comando.
