# Uso responsável

O garimpo lê o que qualquer visitante vê, sem usar a sua conta: o Google Maps, o site de
cada negócio e o perfil público do Instagram. Público, porém, não quer dizer livre de regras.
Este documento diz o que o garimpo faz para ajudar e o que fica com quem roda.

> Este texto não é aconselhamento jurídico. Em caso de dúvida sobre o seu uso,
> consulte um profissional.

## Quem roda é responsável

O garimpo é uma ferramenta. Quem decide o que buscar, com que ritmo e o que fazer
com o resultado é quem roda, e é essa pessoa que responde pelo uso.

## Os termos das plataformas

Os termos de uso do Google e do Instagram restringem a coleta automatizada de
dados das suas páginas. Ler esses termos e decidir se o seu uso cabe neles é
responsabilidade de quem roda. O que o garimpo faz, para você decidir com os fatos:

- Se apresenta como um navegador comum (o user-agent e os cabeçalhos de um
  navegador), porque as páginas recusam outro tipo de cliente.
- No Instagram, faz o mesmo pedido que a página web faz ao abrir um post: abre a
  página inicial, guarda os cookies e o token anônimos que ela entrega a qualquer
  visitante e manda com eles a consulta interna da página (`/api/graphql`, com o
  identificador do app web). Se a consulta for recusada, abre a página inicial de
  novo uma vez por perfil.
- Não usa conta, senha, cookie de ninguém, proxy nem troca de IP.
- Quando o mapa bloqueia no meio de uma consulta, espera a pausa (um minuto, ou o
  que o servidor pedir no `Retry-After`, se for mais), tenta a mesma consulta uma
  vez e para no segundo bloqueio seguido, ou na hora, se a pausa pedida passar de
  15 minutos; o bloqueio na busca do centro da cidade
  ou na consulta de controle para na hora. Quando o Instagram bloqueia, para de
  ler perfis e segue com o resto. O servidor que pede mais de 30 segundos até a
  nova tentativa não recebe nova tentativa: o pedido desiste. Esse é o
  comportamento, não uma opção.

## O ritmo

Os intervalos padrão (um pedido por vez ao mapa a cada 2,5 s, ao Instagram a cada
8 s, e a cada site a cada 1 s) existem para não sobrecarregar ninguém. A
biblioteca permite ajustar o `ritmo` por host, e a variável `GARIMPO_ENDERECOS`
permite zerá-lo, mas isso serve para testes contra servidores locais (ela troca
os endereços do mapa e do Instagram e não abre a rede local para o site). Contra
os serviços de verdade, não acelere.

## Dados pessoais e a LGPD

O resultado de uma busca pode conter **dados pessoais**: o telefone e o nome de
um MEI ou de um profissional autônomo, a bio de um perfil, um e-mail. No Brasil,
o tratamento desses dados está sujeito à Lei Geral de Proteção de Dados (Lei
13.709/2018). Na prática, isso significa:

- **Ter uma base legal.** Todo tratamento precisa se apoiar numa das hipóteses do
  art. 7º da lei. Dado tornado público pelo titular não dispensa as demais
  obrigações.
- **Ter uma finalidade clara** e usar o dado só para ela.
- **Coletar o mínimo.** Os filtros e as opções (`--sem-instagram`,
  `--nao-ler-site`, `--sem-area`) existem para trazer só o que você precisa.
- **Atender o titular.** O art. 18 garante ao titular, entre outros, o direito de
  saber se você trata dados dele, de corrigi-los e de pedir a eliminação. Tenha
  como encontrar e apagar o registro de alguém quando pedirem.
- **Guardar com segurança** e apagar quando a finalidade acabar.
- **Não revender nem repassar listas.** Esta é uma recomendação nossa, não uma
  regra da lei: repassar dado pessoal exige base legal própria, e a lista vendida
  quase nunca a tem.

## O que o garimpo faz para ajudar

- **O resultado fica fora do Git.** A pasta de saída que o garimpo cria, ou
  encontra vazia, ganha um `.gitignore` com `*`, e o cache também.
- **O terminal e o log não mostram dado pessoal.** O terminal mostra só
  contagens, o veredito e o caminho da pasta; o log passa por uma lista branca
  que descarta telefone, @, e-mail e nome (ver
  [ADR 0007](adr/0007-log-com-lista-branca.md)).
- **O relatório não tem dado pessoal**: é o que se pode mostrar.
- **O cache tem prazo** (3 dias no mapa, 7 no site, 1 no Instagram): vencido,
  deixa de ser usado, mas fica no disco até você apagar a pasta `.cache` (em
  `saida/.cache`, o mesmo da tela, ou dentro da pasta dada em `--saida`). Apague quando a busca
  acabar.

## O que não fazer

- Enviar mensagens em massa, spam ou contato sem consentimento onde a lei ou a
  plataforma exigirem consentimento prévio.
- Usar o resultado para assediar, perseguir ou expor alguém.
- Publicar o resultado bruto de uma busca.
