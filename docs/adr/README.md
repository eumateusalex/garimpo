# Registros de decisão

Cada arquivo registra uma decisão de arquitetura: o contexto, o que se decidiu,
as alternativas descartadas e as consequências. Decisão que muda ganha um
registro novo, que diz qual substitui.

| # | Decisão |
|---|---|
| [0001](0001-mapa-sem-navegador.md) | O mapa se lê sem navegador, pela consulta que a própria página faz |
| [0002](0002-a-base-e-a-area.md) | A base e a área: cinco consultas por ramo, e a área da cidade delimita o que se lê a fundo |
| [0003](0003-leitor-de-html-proprio.md) | O site se lê com um leitor de HTML próprio, e o pacote não tem dependência de produção |
| [0004](0004-instagram-sem-login.md) | O Instagram se lê sem login, pela página pública do perfil e pela consulta de cada post que a página web faz |
| [0005](0005-ritmo-por-host.md) | Ritmo por host, com intervalo mínimo e variação aleatória |
| [0006](0006-a-saida-e-a-retomada.md) | A própria saída é a retomada, e o cache guarda a resposta crua validada |
| [0007](0007-log-com-lista-branca.md) | O log é uma linha de JSON por evento, com lista branca de campos |
| [0008](0008-testes-sem-rede.md) | Testes com o executor do Node, sem rede, e fixturas com a forma real e dado inventado |
| [0009](0009-instalacao-sem-compilacao.md) | Instalação de um comando, sem compilação |
| [0010](0010-espera-com-teto.md) | Toda espera tem teto: o `Retry-After` acima dele não se dorme |
| [0011](0011-consulta-de-post-que-para.md) | A consulta de post que para não para a leitura dos perfis |
| [0012](0012-perfil-restrito.md) | O perfil restrito a quem não está logado vale só para ele |
| [0013](0013-identidade-em-marca.md) | A identidade mora em `marca/`, com os tokens como fonte única e o CSS e os SVGs gerados |
| [0014](0014-tela-local.md) | A tela local é um servidor em `node:http` sobre a porta pública do motor, com chave de sessão e conferência de Host e Origin |
| [0015](0015-um-acento-lapis.md) | Um acento só, o lápis-lazúli, para o achado, a ação principal e o foco (substituída pela 0016) |
| [0016](0016-chao-e-cartao-verde-do-achado.md) | Chão cinza com cartões, a Manrope e a Geist Mono, e o verde do achado (substitui a 0015 e o tipo da 0013) |
| [0017](0017-falha-passageira-do-site.md) | A falha passageira do site vale para a busca e não se guarda |
| [0018](0018-fio-no-lugar-do-cartao.md) | Na tela, fio no lugar do cartão: chão liso, número em mono e o filtro como número principal (substitui a superfície da 0016) |
