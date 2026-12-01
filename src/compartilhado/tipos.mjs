// Os contratos de dados do motor, só como tipos (JSDoc). O `tsc` os confere; em
// tempo de execução este módulo não exporta nada. O modelo de dados, em prosa, está
// em docs/arquitetura.md.

/**
 * De onde veio um campo e quando foi lido (instante em UTC, ISO 8601).
 * @typedef {{ fonte: string, em: string }} FonteDoCampo
 */

/**
 * @typedef {{ e164: string | null, cru: string, normalizado: boolean }} Telefone
 */

/**
 * @typedef {'proprio' | 'instagram' | 'facebook' | 'links' | 'whatsapp' | 'outro'} TipoDeSite
 */

/**
 * O que o mapa mostra de um lugar, com a fonte de cada campo.
 * @typedef {object} Negocio
 * @property {number} esquema versão da forma deste registro; começa em 1
 * @property {string} id id do lugar, único na execução
 * @property {string} nome
 * @property {string[]} ramos
 * @property {string[]} consultas
 * @property {string[]} categorias
 * @property {string} endereco
 * @property {string} cidadeDoEndereco
 * @property {{ lat: number, lng: number } | null} coordenadas
 * @property {number | null} distanciaKm distância do centro da busca
 * @property {boolean | null} naArea dentro da caixa da cidade (a de quem chama, ou a que sai das bases); null sem coordenadas ou sem caixa (a busca parou antes de ela sair)
 * @property {Telefone | null} telefone
 * @property {{ url: string, tipo: TipoDeSite } | null} site
 * @property {number | null} nota
 * @property {number | null} avaliacoes
 * @property {string | null} horario
 * @property {string | null} aviso texto do aviso de fechado, como o mapa o escreveu
 * @property {string | null} linkDoMapa
 * @property {{ arroba: string, origem: 'mapa' | 'site' | 'quem-chama' } | null} arrobaApontada o @ que o link do mapa aponta (ou, sem ele, o que o site aponta)
 * @property {SiteLido | null} [siteLido] o que o site próprio mostra, quando a etapa do site rodou
 * @property {Perfil | null} [perfil] o perfil do Instagram, quando a etapa rodou; null é "sem @ apontado"
 * @property {Record<string, FonteDoCampo>} fontes
 */

/**
 * @typedef {'no-ar' | 'fora-do-ar' | 'redireciona' | 'lento' | 'certificado' | 'recusou'} EstadoDoSite
 */

/**
 * O que o site do negócio mostra.
 * @typedef {object} SiteLido
 * @property {EstadoDoSite} estado
 * @property {string | null} motivo por que não foi lido ou não serviu (rede, prazo, certificado, bloqueio, http-404, formato, nao-e-html), ou null
 * @property {string | null} urlFinal
 * @property {string[]} paginas páginas lidas, até 4
 * @property {ArrobaDoSite[]} arrobas do que mais se parece com o negócio para o que menos
 * @property {string[]} emails
 * @property {string[]} telefones em E.164, só os que se provam brasileiros
 * @property {string[]} whatsapp números em E.164 dos links de conversa
 * @property {string[]} redes endereços de outras redes achados (sem o Instagram e o WhatsApp)
 */

/**
 * Um @ apontado pelo site. `link` e `sameAs` são o negócio apontando o perfil; `texto` é
 * um @ solto na frase, que só vale com a semelhança ao lado.
 * @typedef {object} ArrobaDoSite
 * @property {string} arroba
 * @property {string} pagina
 * @property {number} semelhanca de 0 a 1, com o nome do negócio ou o domínio do site
 * @property {'link' | 'sameAs' | 'texto'} origem
 */

/**
 * @typedef {'lido' | 'nao-existe' | 'nao-verificado' | 'bloqueio' | 'formato-mudou'} EstadoDoPerfil
 */

/**
 * Um post dos mais recentes. Curtidas ocultas são `'oculto'` (nunca zero); null é "não lido".
 * O fixado sai `nao-verificado`: nem a página do perfil nem a consulta pública do post trazem o sinal
 * (51 posts lidos em 08/11/2026). O tipo guarda 'sim' | 'nao' porque o domínio os aceita.
 * @typedef {object} PostRecente
 * @property {string} codigo
 * @property {string} data instante em UTC, ISO 8601
 * @property {number | 'oculto' | null} curtidas
 * @property {number | null} comentarios
 * @property {'sim' | 'nao' | 'nao-verificado'} fixado
 */

/**
 * Uma média de curtidas e de comentários; null quando nenhum post entrou na conta.
 * @typedef {{ curtidas: number | null, comentarios: number | null }} Par
 */

/**
 * As médias dos posts lidos, de três jeitos: com todos, sem o primeiro (que costuma ser o
 * fixado) e sem os que se sabe fixados. Curtida oculta ou não lida não entra na média de
 * curtidas, e `curtidasOcultas` diz quantas ficaram de fora por serem ocultas.
 * @typedef {object} MediaDosPosts
 * @property {Par} comTodos
 * @property {Par} semPrimeiro
 * @property {Par} semFixado
 * @property {boolean} fixadoVerificado todo post lido tem o fixado como sim ou não
 * @property {number} curtidasOcultas
 */

/**
 * O que a fonte leu do perfil de um @, antes de se ligar a um negócio.
 * @typedef {object} PerfilLido
 * @property {string} arroba minúsculo, só a-z, 0-9, ponto e sublinhado, até 30
 * @property {'lido' | 'nao-existe' | 'nao-verificado'} estado
 * @property {string | null} motivo por que não foi lido ou não se confirmou (rede, prazo, sem-controle, http-NNN), ou null
 * @property {string | null} nome
 * @property {number | null} seguidores
 * @property {number | null} seguindo
 * @property {number | null} posts a contagem de posts do perfil
 * @property {string | null} bio
 * @property {string[]} linksDaBio
 * @property {boolean} privado
 * @property {boolean} verificado
 * @property {string | null} ultimoPost o mais recente dos posts da página, em UTC
 * @property {PostRecente[]} recentes os N primeiros posts da página, com o que a consulta de cada um trouxe
 * @property {string} lidoEm instante em UTC, ISO 8601
 */

/**
 * O perfil do Instagram de um @ apontado.
 * @typedef {object} Perfil
 * @property {string} arroba minúsculo, só a-z, 0-9, ponto e sublinhado, até 30
 * @property {'mapa' | 'site' | 'quem-chama'} origem
 * @property {EstadoDoPerfil} estado
 * @property {string | null} motivo por que não foi lido (bloqueio, formato-mudou, rede, sem-controle...), ou null
 * @property {string | null} nome
 * @property {boolean} privado
 * @property {boolean} verificado
 * @property {number | null} seguidores
 * @property {number | null} seguindo
 * @property {number | null} posts
 * @property {string | null} bio
 * @property {string[]} linksDaBio
 * @property {string | null} ultimoPost
 * @property {PostRecente[]} recentes
 * @property {MediaDosPosts | null} media null sem nenhum post lido
 * @property {Array<'telefone' | 'nome' | 'dominio'> | 'sem-prova' | 'nao-lido'} prova nao-lido: o perfil não foi lido, não há o que provar
 */

/**
 * Uma linha do diário da execução: só ids e estados, nunca dado de negócio.
 * @typedef {object} EventoDoDiario
 * @property {string} t instante em UTC, ISO 8601
 * @property {string} execId
 * @property {'consulta' | 'falha'} tipo
 * @property {string} chave o prefixo mais o começo do hash (da consulta, ou do id do negócio na falha de etapa)
 * @property {string} estado
 */

/**
 * @typedef {object} RelatorioDoHost
 * @property {number} pedidos
 * @property {Record<string, number>} porStatus
 * @property {number} novasTentativas
 * @property {number} bloqueios
 * @property {number} pausas
 * @property {number | null} latenciaP50
 * @property {number | null} latenciaP95
 */

/**
 * O que a execução faz questão de dizer: sem nenhum dado pessoal.
 * @typedef {object} Relatorio
 * @property {string} execId
 * @property {string} inicio instante em UTC, ISO 8601
 * @property {string | null} fim
 * @property {'completo' | 'parcial' | 'abortado'} veredito
 * @property {Record<string, number>} etapas contagens por etapa
 * @property {Record<string, RelatorioDoHost>} hosts
 * @property {number} consultasVazias
 * @property {string | null} motivo por que não foi completo (mapa-bloqueado, formato-mudou, mapa-sem-resposta, erro, cancelado...), ou null
 * @property {RelatorioDaConsulta[]} consultas uma linha por consulta feita, sem o texto dela
 */

/**
 * @typedef {object} RelatorioDaConsulta
 * @property {string} ramo
 * @property {string} tipo base, ou celula-1 a celula-4
 * @property {number} paginas quantas páginas leu
 * @property {string} motivo por que parou: sem-novos, vazia, teto, falha ou retomada (já feita antes, nenhum pedido)
 * @property {number} lugares quantos lugares a consulta trouxe
 * @property {boolean} vazia
 */

export {}
