# Changelog

All notable changes to this project are documented here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [6.5.1] - 2026-12-29

- Em `senado_discursos_senador`, uma consulta sem falas devolve uma lista vazia quando a fonte confirma o código do parlamentar e envia `Pronunciamentos` nulo. A ausência dessa chave ou a divergência de identidade continuam sinalizando falha de leitura.
- Incorporamos a proposta do [PR 53 de Sidney Bissoli](https://github.com/DataSenado/senado-br-mcp/pull/53) para `senado_ecidadania_sugerir_tema_enquete`. Cada sugestão indica a unidade da participação, a situação e a origem do resumo. Votos e apoios têm significados diferentes.
- A seleção aplica os cortes aos votos antes de arredondar e considera os destaques disponíveis antes de limitar as sugestões a dez. Apoios ausentes, inválidos ou zeros históricos ambíguos ficam de fora. Em caso de falha de acesso a uma origem, confira o aviso e `baseDosTotais`. Os totais e a ordem podem representar apenas a fonte que respondeu.

## [6.5.0] - 2026-12-29

- Em `senado_reuniao_comissao`, confira o total de itens da pauta por parte, espécie e resultado. Uma matéria pode aparecer mais de uma vez. A indicação de apreciação vem da fonte. Na consulta por data, use `argumentosReunioesAnteriores` em `senado_reunioes_comissao` para continuar a busca quando oferecido.
- Em `senado_discursos_plenario`, envie `incluirIndexacao: false` para dispensar o campo `indexacao` por fala. O padrão inclui esse campo. A continuação conserva a escolha.
- Ao buscar matérias e processos por ano, confira o aviso sobre a numeração e as datas de apresentação e deliberação. Em ideias, diferencie a referência da projeção, as coletas de cada registro e o horário em que o servidor gerou a resposta. A ordenação por data ou apoios explicita o desempate.
- Consulte `senado://guia` para identificar os recursos disponíveis no seu perfil e exemplos de argumentos.

## [6.4.0] - 2026-12-29

- Em `senado_ceaps`, confira o ano, o mês, o período de referência e os filtros aplicados junto dos valores. O mês é nulo na consulta anual. Filtros de texto indicam presença, sem reproduzir o texto pesquisado.
- Em `senado_discursos_plenario`, a contagem de oradores distintos considera os códigos parlamentares em todo o recorte lido. Confira a cobertura da identificação antes de tratar o número como definitivo.
- Em `senado_ecidadania_consultas_votos` por matéria, `reconciliacaoUf` compara as 27 UFs com a apuração nacional, separa códigos adicionais e sinaliza dados insuficientes. A comparação usa a mesma coleta, inclusive ao selecionar uma UF.
- Em buscas de matérias e processos, o catálogo distingue aprovação terminativa em comissão da aprovação em Plenário. Uma busca vazia com tipo de decisão orienta a conferir a sigla aceita pela fonte.

## [6.3.2] - 2026-12-28

- No painel do aplicativo, endereços longos da fonte oficial continuam na linha seguinte em telas estreitas.
- Nas consultas do e-Cidadania, consenso e polarização usam as contagens de votos antes de ordenar, paginar e arredondar para exibição. Dois percentuais iguais na tela podem representar proporções diferentes. O detalhe conserva a apuração com aviso quando a série não está disponível. No painel, confira primeiro o placar, as datas das coletas e os vínculos oficiais, depois os pontos mais recentes da série.
- Em receitas próprias, use `modo=por-ano` para o total previsto no exercício e `modo=detalhe` para conferir o mês de lançamento. O mês pode variar conforme o exercício. O cálculo permanece o mesmo.

## [6.3.1] - 2026-12-28

Primeira implantação prevista da série 6.3. Encurtamos descrições de cinco ferramentas para manter o catálogo compacto abaixo de 160 KiB, sem retirar campos das respostas. As recusas de identificação de veto distinguem a falta de dados inequívocos na fonte e entradas que o cliente pode corrigir.

## [6.3.0] - 2026-12-28

Atualize o catálogo dos clientes atuais. O DataSenado dispensa compatibilidade com clientes MCP antigos. As instruções iniciais dos dois perfis orientam a validação de séries, a escolha de identificadores e a cobertura mensal. A projeção compacta institucional inclui resultados do Plenário e matérias nos dois perfis, além de votação em comissão e detalhe de veto no completo.

- Agendas de comissões e discursos aceitam AAAAMMDD e AAAA-MM-DD. As consultas de votos do e-Cidadania aceitam `materia` em texto ou inteiro positivo seguro. Preserve zeros iniciais usando texto.
- Os pronunciamentos indicam a continuação. Nas CPIs, a próxima parte é distinta da próxima página possível. Mudar o limite pode deslocar a leitura. Entradas acima do teto recebem orientação de correção.
- Na busca de matéria ou norma, um único resultado com código válido pode oferecer `argumentosDetalhe`. Em vetos, o detalhe aceita o código ou número e ano com identificação inequívoca. A apuração separa vetos totais, parciais, dispositivos e unidades e informa se há lacunas.
- Incorporamos as contribuições de Sidney Bissoli nos PRs #49 e #50. O total por matéria pode excluir emendas. Uma votação listada por senador exige confirmação no registro nominal. As listas em cache respeitam a origem e o índice de pesquisa respeita a idade das fontes e recuos do relógio.

## [6.2.1] - 2026-12-28

Quando a API de processos recusa com HTTP 400 uma busca com termo, o MCP orienta a conferir os filtros e tentar mais tarde. Se conhecidos, use sigla, número e ano para localizar uma matéria específica. A recusa não permite afirmar que a busca retornaria zero registros. O serviço preserva o erro da fonte e não repete a consulta automaticamente.

## [6.2.0] - 2026-12-28

O DataSenado adota os contratos atuais nos dois perfis e dispensa retrocompatibilidade com clientes MCP antigos. Atualize o catálogo. As bases e os leitores de dados conservam seus formatos.

- Use a entrada de continuação completa em `argumentosProximaPagina` quando disponível. A paginação de matérias e processos indica em `trecho` as posições inclusivas da lista. Na tramitação da PEC 45/2019 com 176 informes e limite 120, os blocos trazem 57 a 176 e 1 a 56, nessa ordem. Mudar o limite para 100 na segunda página repete 20 informes. A consulta é aberta novamente em cada página. Se a fonte mudar, recomece.
- Para `senado_resultado_plenario`, confira `totalPaginas` e siga a continuação inclusive em sessões divididas. Ao resumir uma matéria, preserve o último turno e o destino quando constarem do texto oficial. `sinteseTurnos` reúne decisões explícitas de dois turnos. O campo `resultado` conserva o texto original.
- Em `senado_vetos`, diferencie a lista de `{"ano":2019,"apuracao":true}`. Os totais anuais se repetem nas páginas. Cite uma vez e confira `totaisCompletos`. O serviço confere a soma na apuração e valida os placares das consultas públicas, inclusive os limites inferiores conhecidos por UF. Dados ausentes continuam desconhecidos.
- Os parâmetros continuam estritos. Leia a orientação em português na rejeição de entrada. Para votos históricos, envie `materia` como texto. Para ideias por data de proposta, use `ordenarPor="data"`. Para os três maiores fornecedores na CEAPS, use `limiteGrupos=3`. Respeite os limites de 35 discursos por senador, 25 votações de comissão e 80 vetos. Listar comissões e consultar reuniões dispensam `limite`.

## [6.1.0] - 2026-12-28

Atualize o catálogo MCP dos dois perfis. O DataSenado dispensa a compatibilidade com clientes antigos. O acervo persistido continua legível.

- Em `senado_ecidadania_listar_ideias`, troque `dataPublicacao` por `prazoApoios`. Use `dataProposta` para ordenar pela data real. Por exemplo, com `{"ordenarPor":"data","ordem":"desc","limite":3}` a ideia 271156 tem proposta em 23/12/2026 e prazo em 22/04/2027. Se falta a proposta, o campo fica nulo e a estimativa é separada. Apoio desconhecido é nulo. O detalhe e o armazenamento mantêm seus campos próprios.
- Em `senado_ceaps`, use `{"ano":2025,"mes":1,"estatisticas":true,"agruparPor":"fornecedor","limiteGrupos":3}` para receber os três maiores de 784 grupos, mantendo os totais da seleção. O limite vai de 1 a 50 e vale 50 por padrão. O filtro textual precede o agrupamento. `topN` continua destinado aos extremos individuais.
- Em `senado_vetos`, use `{"ano":2019,"apuracao":true}` ou `{"status":"encerrados"}`. A apuração de 2019 conta 21 vetos totais e 619 dispositivos dos vetos parciais, 640 unidades. Confira `totaisCompletos`, `naoLidos` e `vetosSemTipo` antes de concluir. Os totais da apuração são globais entre os lidos. Use `proximaPagina` para continuar a lista sem somar totais repetidos.
- Em `senado_resultado_plenario`, cada item conserva o resultado publicado. Textos inequívocos permitem apresentar turnos, placares e encaminhamento. Com `{"data":"20261202","escopo":"sf"}`, a matéria 166999 tem dois turnos, 59 a 1 e 63 a 0. O escopo mensal refere-se ao mês civil. Confira página e aviso. A pauta de `senado_encontro_plenario` informa `totalItensPauta` quando identificável.
- A busca vazia orienta tentativas com vocabulário alternativo. A CPI distingue resposta sem corpo de ausência comprovada. No detalhe de processo, use `{"idProcesso":8503515}`. São fluxos de leitura e não há repetição automática de POST.
- No catálogo compacto do Prodasen há esquemas de saída seletivos. O primeiro bloco de texto de sucesso traz o mesmo JSON do conteúdo estruturado com origem, atribuição e avisos. As operações `search` e `fetch` conservam o texto de Deep Research. Erros continuam no fluxo próprio.

## [6.0.1] - 2026-12-28

O CSV Arquimedes deixa uma das parcelas de votos em branco quando a outra
já soma o TOTAL da linha. Nesse caso o zero é verificável. O coletor exige
o total publicado e rejeita duas parcelas vazias, números malformados ou
somas divergentes. A versão 6.0.0 recusava também os brancos verificáveis.
O ajuste é exclusivo do coletor e mantém os contratos MCP da 6.0.0.

## [6.0.0] - 2026-12-28

Integra as contribuições de Sidney Bissoli nos PRs #25 a #48 do DataSenado.
Atualize o catálogo do cliente. As respostas podem divergir das versões 5.x.

- No e-Cidadania, diferencie contagens ausentes (`null`) de zero publicado.
  A ordenação das ideias por data usa a proposta. O prazo para coletar apoios
  não representa a data de publicação. Há ressalvas sobre os zeros históricos.
  A data de conferência do vínculo não garante que a lista de autores esteja atualizada.
  Uma leitura parcial de processos não deve substituir uma autoria íntegra.
  Na pesquisa histórica por código, a leitura agora seleciona a matéria e suas UFs na mesma coleta.
  Quando o detalhe está indisponível, o histórico pode orientar outra consulta sem substituir o detalhe.
- Em matérias, a ausência de autor, número ou ano não produz autor, número ou ano fictícios.
  `MEM S/NRO/1960` tem número nulo no resumo e no detalhe.
  Verifique avisos e partes não lidas antes de concluir que a busca está vazia.
  Apresentação e deliberação são datas diferentes.
- Os placares preservam o número publicado, inclusive zero, e contagens desconhecidas.
  Confira reunião, processo, colegiado, prazo, veto e a origem dos documentos.
  As páginas de textos desempatam documentos sem data. Pautas e inscrições
  preservam a continuação e a orientação para consultar usos da palavra.
  A listagem histórica da Câmara aceita a resposta maior antes do corte.
- Em requerimentos de CPI, confira `situacaoFonte`. Uma resposta sem corpo não
  comprova inexistência e pode ser consultada novamente. Discursos preservam
  resultados de períodos disponíveis com aviso de cobertura parcial.
- Na CEAPS, uma máscara não identifica sozinha um fornecedor. Os filtros administrativos
  examinam valores, preservam as máscaras e distinguem seções e tipos de contratos.
  Os suprimentos separam totais declarados de somas das linhas. Os percentis não
  indicam a porcentagem exata de observações até o valor, sobretudo com empates.
  Arquivos financeiros inválidos e leituras parciais não justificam totais nulos ou zerados.

## [5.0.2] - 2026-12-25

Em `senado_ecidadania_consultas_votos`, o filtro e o detalhe por UF agora usam a mesma coleta do total da matéria. Se uma UF sair do CSV, seu último valor fica no histórico e deixa de compor a resposta atual. No corte de 24/12/2026, por exemplo, `{"materia":"134775"}` já não inclui o antigo registro `N/INF`.

## [5.0.1] - 2026-12-25

Em `senado_empresas_contratadas`, `idVinculo` preserva o identificador recebido da empresa. Apenas CT oferece `idContratacao` para abrir o detalhe diretamente. Para RP e NE esse campo é nulo, pois o mesmo número de identificação pode apontar para outro documento. Por exemplo, a ata RP-RP/20120096 tem `idVinculo: 2624`, mas a lista específica usa 2624 para a ata 20210011. Consulte `senado_contratacoes_lista` com o tipo do vínculo e confirme número e empresa antes de usar o ID dessa lista.

## [5.0.0] - 2026-12-25

A versão incorpora as contribuições de Sidney Bissoli nos PRs #13 a #24 do DataSenado.
Atualize o catálogo no cliente antes de usar as ferramentas. Os contratos abaixo mudaram.

### Identificação e autoria

- Em `search` e `fetch`, repasse o identificador completo. `com:34x` deixa de abrir a comissão 34. O servidor confere a identidade antes de guardar fichas e documentos. Em `senado_obter_legislacao`, use diretamente `{"codigo":"33382036"}` recebido na busca da Lei 14.133/2021. O número equivalente continua válido.
- Em `senado_obter_materia` com `{"codigoMateria":158930}`, leia `autoriaIniciativa` e `autoriaDocumento` separadamente. A PEC 45/2019 identifica Baleia Rossi na iniciativa e a Câmara dos Deputados no documento. Em resumos parciais, `totalAutores: null` indica total desconhecido e `autoresIdentificados` é um mínimo. Uma sigla partidária sem UF é preservada.
- Em `senado_listar_senadores`, `{"legislatura":57,"uf":"PI"}` inclui os vínculos de mandato. Use os exercícios publicados para confirmar posse. Em `senado_senador_historico`, `tipo: "licencas"`, uma previsão isolada aparece em `dataFimPrevista` com `dataFim: null`. Nas lideranças, a UF é recuperada quando disponível e `codigoDeputado` identifica o parlamentar na Câmara. As Mesas recuperam cargos publicados em `TipoCargo`.
- Em consultas de estrutura e servidores, especifique a sigla quando o nome indicar mais de uma unidade, como SECINT e SERCOINT.

### Totais e continuação

- Nas horas extras mensais, o agrupamento por nome distingue registros pela chave da fonte. No ano, a grafia ainda pode reunir homônimos. Em suprimento de fundos, os atos são agrupados pelo código de suprido. Concessões não comprovam despesas executadas.
- A CEAPS exige código positivo quando informado. Empresas e contratos rejeitam documentos vazios ou malformados. Em notas e atas, use `ordenarPor: "assinatura"` para ordenar pela data antes da paginação. Em `senado_empresas_contratadas`, `totalContratos` conta ocorrências CT e `totalVinculos` inclui as demais subespécies. Para o detalhe, repasse `tipo` e `idContratacao` do vínculo. Exemplo de aditivos em `senado_contratacao_detalhe` com `{"tipo":"contratos","id":7900,"secao":"aditivos"}`. Reúna os trechos de uma empresa sem somar seus totais novamente.
- As sugestões de enquete informam origem e tamanho de cada conjunto em `baseDosTotais`. Com `apenasEmTramitacao: false`, `ideias.paginaComFalha` indica um bloqueio atual e `ideias.paginasARevisitar` conta posições puladas ainda pendentes. Uma contagem nula indica informação indisponível ou fora do recorte. Eventos usam a sigla inteira. Votos por UF distinguem falha de leitura e acervo vazio.
- Nas notas, siga `proximaSequencia` em `sequenciaInicio` mesmo se a janela atual vier vazia. Uma menção não comprova autoria. Pronunciamentos distinguem tipos, sessões e períodos indisponíveis mesmo em respostas paginadas.
- Em `senado_requerimentos_cpi`, comece com `{"siglaCpi":"CPIVD","pagina":0,"tamanho":20}`. Com `total: null`, conclua primeiro as partes da página via `proximaParte`. Reúna os fragmentos de um registro antes de interpretar o JSON. Depois tente `proximaPaginaPossivel` com `parte: 1`. Uma página vazia não comprova o fim.

### Cache e operação

- A validade em memória respeita o tempo restante desde a coleta. As respostas do portal usam chaves distintas conforme a via de acesso. As métricas separam idas lógicas, invocações e reenvios sinalizados pela fila, inclusive em erro. Os reenvios já entram em `upstreamRetries`.


## [4.5.1] - 2026-12-17

### Fixed

- **O servidor do Senado apontava para o domínio do projeto original.** O `serverInfo` do handshake (site e ícone que
  os clientes MCP exibem), o `server.json`, o domínio do widget do app da OpenAI e o aviso do e-Cidadania que indica
  onde está o acervo completo usavam o domínio do autor. Passam a anunciar a URL de produção aprovada pelo Senado
  (`https://mcp.senado.leg.br/transparencia`, `SITE_URL` em `src/institutional.ts`). A publicação está em curso.
  O ícone usa o caminho `/transparencia/icon.jpg` e o widget usa a origem `https://mcp.senado.leg.br`.

## [4.5.0] - 2026-12-15

### Added

- **`senado_listar_senadores` com `legislatura` traz o partido da época.** Cada item ganha `partidosNaLegislatura`
  (filiações com data dentro dela) e, quando houver, `partidosSemData` (as que a fonte publica sem data, comuns até a
  48ª legislatura).

### Fixed

- **O filtro `partido` com `legislatura` deixava nomes de fora sem avisar.** Ele usava o partido atual da lista, que as
  legislaturas antigas nem trazem: ARENA na 45ª respondia 0 (são 62) e PSD na 57ª trazia 21 de 25. Agora usa as
  filiações, devolve as datas em `filiacoes`, conta em `semPartidoNaFonte` quem não tem partido publicado e explica as
  ressalvas em `aviso`. Um resultado vazio lista os partidos que existem na seleção.
- **Siglas antigas são reconhecidas** (PMDB, PPS, PRB, PR e outras): a fonte publica até as filiações antigas com a
  sigla atual. O filtro também deixa de depender de acento (`UNIAO` acha `UNIÃO`).

## [4.4.1] - 2026-12-15

### Fixed

- **Evento em aberto deixa de sair com a situação velha quando uma leitura do portal trava.** Cada tentativa de leitura ao
  vivo passa a ter 4 s e a se repetir uma vez; antes, uma leitura travada gastava 10 s e a resposta caía na cópia do banco.

## [4.4.0] - 2026-12-15

### Added

- **Situações `sem data prevista` e `suspenso` nos eventos do e-Cidadania** (decisão do dono), com as palavras do portal,
  na lista, no detalhe e na coleta. Saíam como "agendado", o oposto do que o portal diz de um evento sem data.
- **O filtro `status` de `senado_ecidadania_listar_eventos` aceita todas as situações**, inclusive `cancelado`, que a
  descrição citava e o filtro recusava.

### Changed

- **`status: "agendado"` deixa de trazer os eventos sem data prevista e os suspensos.** Quem quer tudo o que ainda vai
  acontecer soma os três.
- Em `sem data prevista`, a `data`, quando vem, é a que a página do evento ainda mostra, não um dia marcado.

## [4.3.0] - 2026-12-15

### Added

- **Evento retirado do portal sai com a situação `removido`**, em `senado_ecidadania_listar_eventos` (também no
  filtro `status`) e `senado_ecidadania_obter_evento`, com os últimos dados conhecidos, como a `removida` das ideias.
  O evento 41551 sumiu da listagem, a página dele responde 404, e ele seguia "agendado" para 08/12/2026. A ausência
  sozinha não basta: é a página que decide.

### Fixed

- **Evento remarcado ou adiado saía com a data velha.** A data vem da página do evento, relida em rodízio de alguns
  dias: o 41390 saía com 01/12/2026, e o portal dizia 16/12 às 14h. A coleta diária passa a reler a página de todo evento em aberto (15 páginas,
  21 s em 15/12/2026), e as ferramentas conferem situação, data e hora no portal a cada pedido (em cache).
- **Evento cancelado no dia seguia "agendado" até a coleta da madrugada.** Os cancelados ficam nas últimas páginas da
  listagem; agora o evento em aberto que falta na primeira página tem a página dele lida na hora.

### Changed

- `senado_ecidadania_obter_evento` lê na hora a página inteira do evento em aberto (`origemDetalhe`: `ao-vivo`), porque
  local, pauta e convidados também mudam até o dia. Com o portal fora do ar, fica o que a coleta viu.

## [4.2.0] - 2026-12-15

### Added

- **Situação `em andamento` nos eventos do e-Cidadania** (decisão do dono), em `senado_ecidadania_listar_eventos`
  (também no filtro `status`) e `senado_ecidadania_obter_evento`. O evento que está acontecendo saía como
  "encerrado" na lista lida ao vivo (o portal o marca com a situação 3) e como "agendado" no detalhe e na coleta
  diária (a classe `EM_ANDAMENTO` tem sublinhado, que os leitores não aceitavam). A tradução passa a ser uma só,
  em `src/scraper/evento-situacao.ts`.
- **A situação dos eventos em aberto é relida no portal em dia de evento.** A cópia do banco é da madrugada, quando
  nada está acontecendo: sozinha, diria "agendado" durante a audiência e depois dela. Havendo evento em aberto com data
  até hoje, uma leitura da primeira página da listagem (em cache) dá a situação de agora; `statusLidoEm` diz quando, e a
  proveniência atribui `status` a essa leitura. Com o portal fora do ar fica a situação da coleta; o filtro
  `em andamento`, nesse caso, dá erro em vez de um zero falso.

### Fixed

- **Evento cancelado saía como "agendado" na lista lida ao vivo** (situação 5 do portal).

### Changed

- **Limite do job das observações sobe de 120 para 240 min:** o leitor novo faz o job reler o arquivo inteiro uma
  vez (63 min em 01/12/2026, com 60% das linhas de hoje).

## [4.1.6] - 2026-12-15

### Fixed

- **Senador fora de exercício saía sem UF, e o filtro por estado o perdia sem avisar.** A fonte só traz a UF na
  identificação de quem está em exercício; para os demais ela está no mandato, que `senado_listar_senadores` com
  `legislatura` e `senado_obter_senador` não liam. Na legislatura 57, 162 de 245 nomes saíam com `uf` vazia, e o
  filtro `uf: "PI"` devolvia 2 senadores, sem o titular afastado em 10/12/2026 nem os suplentes. Medido em
  15/12/2026 em 5.409 registros de 56 legislaturas: a UF está sempre no mandato. No detalhe, a proveniência passa a
  atribuir `uf` à leitura dos mandatos quando ela vem de lá. Vale também para o `fetch` de senador.

### Changed

- **Override `ws` removido, que o sentinela achou redundante no PR do Dependabot #260:** o miniflare passou a
  fixar o `ws` 8.23.1, dentro da faixa consertada que o override garantia (`^8.23.0`, GHSA-37g9-w4hg-h9qr; override
  de 02/12/2026). Só o miniflare puxa o `ws`; dev-only. O lock só realoca o `ws` sob `miniflare/node_modules`
  (374 entradas, 22 com libc, antes e depois).

## [4.1.5] - 2026-12-07

### Added

- **`sigla: "requerimentos"` traz TODOS os requerimentos** em `senado_buscar_materias` e `senado_search_processos`
  (decisão do dono: quem pede requerimentos recebe todos). A fonte tem 31 siglas de requerimento: três em uso, RQS
  (Senado), REQ (comissões, desde 2019) e RQN (Congresso), e 28 históricas, uma por comissão ou órgão, usadas até 2018
  (RAS, RQJ, RQE, RMA, RRA, RQI, RTG…). A leitura vai em 8 idas (RQS e REQ sozinhas, as outras em grupos de 5; medido com
  `termo=saúde`: até 1,5 s e 0,4 MB por grupo). Aceita também "requerimento", sem acento ou em maiúsculas. A contagem por
  partido recusa a família com a explicação.

### Changed

- **A busca ampla (só palavra-chave ou autor) deixa de fora TODOS os requerimentos**, não só RQS e REQ: as 8 siglas
  históricas que entravam na 4.1.3 saem (uma ida a menos, 15 no total). O aviso de cobertura diz que nenhum requerimento
  entra e manda repetir com `sigla: "requerimentos"`; antes, 21 siglas de requerimento ficavam de fora sem aviso.

## [4.1.4] - 2026-12-07

### Fixed

- **Aviso de cobertura da busca ampla lido ao contrário.** Na prova 4b da 4.1.3, o modelo escreveu que "outros tipos de
  requerimento que não RQS e REQ" não entravam, quando são justamente RQS e REQ que ficam fora. O aviso agora diz
  "NÃO entram as encerradas dos requerimentos (siglas RQS e REQ) nem as de outros tipos fora dessa lista; para
  buscá-las, repita a busca informando `sigla`".

## [4.1.3] - 2026-12-07

### Fixed

- **Busca por palavra-chave ou autor: as encerradas de tipos que não são proposição faltavam.** A 4.1.2 trazia as
  encerradas só dos 10 tipos de proposição. Medido em 07/12 (varredura ano a ano, que cobre as 184 siglas): com
  `termo=saúde`, 52% das encerradas eram de outros tipos; com `termo=educação`, 36%. Agora `senado_buscar_materias`
  e `senado_search_processos` leem também, em 5 idas a mais, os tipos médios: PLN (sozinho: `termo=crédito` dá
  1,3 MB e 8 s) e MSG, MSF, RAS, RDH, INS, VET, AVS, OFS, SUG, SCD, RCE, RMA, RQE, RCT, PDN, RRE, RDR, VETDF, ECD e
  MCN, em grupos de 5 (cerca de 1 s cada). Os requerimentos (RQS, REQ) ficam fora da busca ampla, por decisão do
  dono: com uma palavra comum (`termo=informações`), a ida dos RQS dá 8,7 MB e 29 s, acima da guarda de 5 MB e dos
  10 s por tentativa. A resposta diz isso e indica `sigla` RQS ou REQ para buscá-los. Varrer ano a ano ficou
  descartado: 81 idas, 40 s, e a fonte responde 429 em seguida.

### Tests

- Caso novo com gravação, `buscar_materias-zika-vetos` (VET 25/2016, encerrado); as gravações de
  `buscar_materias-obsolescencia-programada` e `search_processos-autor-encerrados` foram refeitas (idas a mais);
  pergunta 4b `a-buscar_materias-encerradas-outros-tipos`.

## [4.1.2] - 2026-12-06

### Fixed

- **Busca de matérias por palavra-chave ou autor só achava o que tramita HOJE.** Relato do dono: um projeto de lei
  sobre "obsolescência programada" não era encontrado. Causa medida na fonte: `termo` e `autor` não estão entre os
  parâmetros "obrigatórios" do `/processo`, e sem nenhum deles a API devolve só as matérias em tramitação, calada —
  `termo=obsolescência` dava 2, todas em tramitação; o PL 805/2024 (aprovado em comissão e enviado à Câmara) e o
  PL 2833/2019 ficavam de fora. A mesma regra recusava com erro `termo`/`autor` com período de apresentação acima de
  um ano e `tramitando: false` com `termo`/`autor`. Agora `senado_buscar_materias` e `senado_search_processos`,
  quando só têm palavra-chave ou autor, leem também as encerradas dos tipos PL, PLS, PLC, PEC, PLP, PDL, PDS, PRS,
  MPV e PLV (uma ida por tipo: medido, cinco tipos grandes numa ida só não respondem em 40 s), filtram o período
  longo localmente e dizem na resposta quais tipos foram cobertos. "Obsolescência programada" passa a achar os dois
  PLs. `tramitando: false` sem outro filtro é recusado com a explicação (a fonte exige um). A dica de busca vazia diz
  que a fonte exige TODAS as palavras do termo.

### Tests

- Casos novos com gravação: `buscar_materias-obsolescencia-programada` e `search_processos-autor-encerrados`;
  planos de leitura novos em `tests/utils/processo-fatiado.test.ts`; pergunta 4b `a-buscar_materias-encerradas`.

## [4.1.1] - 2026-12-06

### Fixed

- **`ano` de `senado_buscar_materias` e `senado_search_processos` dizia "Ano da matéria" e filtra o ano do NÚMERO,
  não o da apresentação no Senado.** Achado ao escrever as perguntas das lacunas (e) e (d) da varredura de
  30/11: "quantas matérias foram apresentadas ao Senado em 2023?" por `ano: 2023` dava 5.455, as numeradas em 2023,
  inclusive as que a Câmara mandou depois (uma chegou em 04/12/2026), e o número cresce; pelo período de
  apresentação, 5.559, passado fixo. A descrição sugeria `ano` para "matérias recentes", e no modo por partido o
  mesmo `ano` é o de apresentação, então a resposta errada saía com confiança. A descrição do parâmetro nas duas
  tools agora diz o que ele filtra e manda o período de apresentação para contar o que foi apresentado; o exemplo
  de "matérias recentes" passou a usar o período. O `ano` de `senado_search_votacoes` ganhou o mesmo esclarecimento
  (é o da matéria, não o das votações). Nenhum comportamento muda: só o texto que o modelo lê.

### Tests

- **Duas perguntas novas na avaliação de respostas (4b), as que faltavam às lacunas da varredura de 30/11:**
  `a-buscar_materias-ano-inteiro` (lacuna (e), o ano inteiro lido mês a mês desde a 3.37.0, e o `ano` acima: exige
  5.559 e reprova 5.455) e `a-ecidadania_listar_consultas-total` (lacuna (d), amostra apresentada como conjunto,
  #200: exige o total do acervo, na casa dos milhares, e reprova "5 consultas").

### Security

- **Override `glob` ^14.0.6** (alerta Dependabot #56, GHSA-c6wh-w8c3-cv3g, médio, só
  desenvolvimento). O `exceljs` 4.4.0 prende `glob@^7` (via `archiver-utils` e `rimraf`), e o Dependabot falhava ao
  tentar subir sozinho. Só a planilha mensal de uso usa o `exceljs`; gerada e relida com o `glob` 14.0.7 (novembro
  de 2026, 6 abas). Override no nível de cima, não escopado sob `exceljs` como o do `minimatch` (PR #164): o npm 10
  (Node 22 do CI) não aplica o escopado a este caso e o `npm ci` recusa o lock; só o `exceljs` puxa `glob`, então o
  efeito é o mesmo.

### Changed

- **Sentinela dos `overrides` do npm**, pela peça comum (`@sbissoli/mcp-tool-tests` 0.6.0, `suiteDosOverrides`): o teste `overrides-sentinela.test.ts` reprova, dizendo qual remover, quando o terceiro consertou e um override ficou redundante, ou ninguém mais puxa a dependência. Substitui o teste próprio deste repositório (PR #243), de onde a peça comum foi extraída: os 5 overrides seguem necessários, o mesmo veredito.
- **Sentinela dos overrides** (`tests/overrides-sentinela.test.ts`, em `npm test`). Todo override é um remendo
  sobre um terceiro que ainda pede a faixa vulnerável, e continua correto quando o terceiro conserta: só fica
  inócuo, e ninguém o tira. O teste lê no lockfile a faixa que cada pacote declara para a dependência (no override
  aninhado, toda a subárvore do pai; peer opcional e a raiz fora da conta) e reprova quando todas já cabem na faixa
  do override, dizendo qual remover. Roda no PR do Dependabot que traz o pai consertado.
- **Quatro overrides removidos, que o sentinela achou redundantes na estreia:** `undici` (wrangler, miniflare e
  workers-utils pinam 7.30.2), `postcss` (vite pede ^8.5.33), `sharp` (miniflare pina 0.35.5) e `picomatch` (todos
  pedem ^4.0.4 ou mais; o fdir só como peer opcional). Versões instaladas iguais ou dentro da faixa antiga; o lock
  só realoca o sharp sob `miniflare/node_modules` (377 entradas, 22 com libc, antes e depois).

## [4.1.0] - 2026-12-04

MINOR: a resposta muda, mas a chave que sai (`retrieval`) já era declarada opcional no esquema publicado desde a
4.0.0.

### Changed

- **Liga o contrato de proveniência 2.0: a medição de obtenção sai da resposta e fica só na telemetria.** Decisão
  do dono (04/12/2026): a resposta ao usuário leva só proveniência — de onde o dado veio, quando, como conferir. O
  servidor passa a emitir `contractVersion: "2.0"`, e o bloco `retrieval` (idas, tentativas, anomalias) deixa de
  sair no `structuredContent`, no espelho em `_meta` e no rodapé de texto. A medição continua sendo feita e segue
  gravada na telemetria (`blob11`/`double4`/`double5`), como desde a 4.0.0. A descrição do bloco no esquema de saída
  deixa de citar `retrieval`; trava de superfície, `server.json` e ficha do LobeHub regravadas. README e LEIA-ME
  deixam de listar `retrieval` entre os campos da resposta.

## [4.0.0] - 2026-12-04

MAJOR porque o esquema publicado do bloco de proveniência deixou de garantir `retrieval` (preparação do contrato
2.0): um cliente que dependia do campo como obrigatório pelo esquema perde essa garantia. O fio não muda — o
`retrieval` continua em toda resposta.

### Changed

- **Subiu para as bibliotecas do contrato de proveniência 2.0 — tempo 1, fio inalterado.**
  `@sbissoli/mcp-provenance` ^0.5.0, `@sbissoli/mcp-upstream` ^0.5.3 e `@sbissoli/mcp-telemetry` ^0.2.0. O servidor
  continua emitindo o contrato 1.3 e o `retrieval` continua na resposta; o que muda no `tools/list` é só o esquema
  publicado do bloco, que passa a declarar `retrieval` sem exigi-lo (é como a 0.5.0 descreve os blocos 1.x e 2.0
  juntos). Trava de superfície e ficha do LobeHub regravadas.

### Added

- **A telemetria passou a gravar a medição de obtenção em `blob11`/`double4`/`double5`.** A dificuldade de chegar
  à origem (anomalias superadas, idas, tentativas) é de quem mantém o servidor, não de quem lê a resposta; no
  contrato 2.0 ela sai do fio e mora na linha da chamada de tool do Analytics Engine, nas posições fixas do
  portfólio (`colunasDeObtencao` do `@sbissoli/mcp-telemetry`). `instrumentTool` lê `currentRetrieval()` ainda
  dentro do coletor da chamada (o `finally` que grava já roda fora dele), inclusive quando a tool lança. Chamada sem
  ida à origem e linhas de protocolo gravam `""`, 0, 0. `double2`/`double3` (cache) ficam como estavam.

## [3.39.0] - 2026-12-04

MINOR porque a superfície publicada muda: uma descrição de tool.

### Changed

- **A descrição de `senado_ecidadania_listar_ideias` deixa de contar história.** O campo `proposicoes` era
  apresentado como "desde a 3.21.0, ausente até o backfill ler a ideia"; agora só "ausente até o backfill ler a
  ideia". Fica, de propósito, o "desde 14/06/2026" de `senado_ecidadania_obter_ideia`: é o início da série de
  status guardada, um fato do dado, não da versão. Nenhum comportamento mudou.

### Fixed

- **O aviso de retentativa do D1 nos jobs diz o motivo, não `} | }`.** O `queryD1` dos jobs imprimia as duas
  últimas linhas da mensagem de erro, e com `--json` o wrangler põe o erro no stdout como um objeto em várias
  linhas: o que saía eram as chaves que o fecham (fase C de 02 e 03/12/2026). `motivoDaFalhaDoWrangler` lê as
  notas do objeto ("no such column…", "D1 DB is overloaded…"), com a primeira linha de texto como reserva. O leitor
  do D1 do dataset (`scripts/build-dataset/d1-read.ts`) descartava o stdout inteiro e falhava com um "Command
  failed" sem motivo; agora o erro leva o mesmo motivo.

- **Arquivo bruto do e-Cidadania: página no balde sem linha em `ecidadania_arquivo_pagina` já não derruba a fase C.**
  Em 02/12/2026 o executor da coleta de eventos foi desligado às 06:08:56, 55 s depois de gravar três páginas `.zst`
  no R2 e antes de descarregar o lote que leva as linhas delas ao D1. Em 03/12 a coleta achou os objetos, tratou
  "existe no balde" como "está registrada" e gravou só as linhas do índice; o reprocessador leu "sem linha" como gzip
  antigo e parou ("página … (gzip) ausente do balde", run 47154015592). Agora a página `.zst` que a rodada não gravou
  tem o formato lido do metadado do objeto (HEAD; `ClienteR2.metadados`) e a linha vai de novo, no mesmo lote e antes
  da linha do índice (`INSERT OR IGNORE`: a já registrada não muda). Sem metadado legível, o formato se prova pelos
  bytes: só vale a descompressão (sem dicionário ou com a referência que o balde já tem) que volta aos bytes
  baixados; nenhuma voltando, o run para. As três linhas que faltavam foram reparadas no D1 com o mesmo critério
  (descompressão que volta ao sha do índice).

### Internal

- **A avaliação de respostas (camada 4b) passa a rodar pelo `@sbissoli/mcp-evals/answers` 0.3.0**, extraído daqui e
  do medical; `evals/run-answers.ts` fica com a configuração deste servidor. De passagem, a pergunta
  `a-tabelas_referencia` deixou de ser instável: "quantas cadeiras o Senado tem" se responde de memória, e o modelo
  pulava o servidor (passou 1 vez em 3 com o executor antigo e falhou 3 em 3 no novo, o que provou não ser o
  executor). Agora ela pede a tabela de UFs dos dados abertos: 3 em 3 com a ferramenta certa.

- **O núcleo das quatro camadas de teste passa a vir do `@sbissoli/mcp-tool-tests` 0.1.0** (mcp-br-commons),
  extraído daqui: gravação e reprodução pelo `fetch`, cliente de teste, tipo dos casos e ajudantes, portões de
  tamanho e teto e as guardas estáticas de `total` e de parâmetro de modo. Os módulos de `tests/support/`
  reexportam com os nomes de sempre; os 1.739 testes passam sem alteração. Só testes; nada muda no servidor.

- **A guarda de cobertura (camada 1) passa a ser a do `@sbissoli/mcp-tool-tests` 0.3.0**: `problemasDeCobertura`
  (casos, consultas 4a, perguntas 4b e casos amplos contra o `tools/list`), `problemasDeGravacao` (gravação da
  mesma chamada, órfãs e `.json` E `.json.gz` — a checagem que nasceu aqui e agora vale para todo o portfólio) e
  `limiteSemPaginador`. `tests/tool-coverage.test.ts` só diz quais tabelas e quais exceções. Só testes.

## [3.38.5] - 2026-12-02

### Changed

- **A leitura do envelope para a telemetria passa a vir do `@sbissoli/mcp-telemetry` 0.1.0** (mcp-br-commons). Os
  sete servidores copiavam o mesmo `src/envelope.ts`, e as cópias já divergiam. O pacote é a cópia única, com o prazo
  de leitura que estreou aqui na 3.38.3. `src/envelope.ts` fica como adaptador: liga a regra de classe deste servidor
  (`call-shape.ts`) ao pacote e mantém os mesmos nomes. Nada muda no comportamento: os 35 testes do envelope passam sem
  alteração.

## [3.38.4] - 2026-12-01

**Publicada no npm e no MCP Registry.** É a primeira publicação desde a 3.27.0: as versões 3.28.0 a 3.38.3 foram
numeradas e implantadas no Worker do projeto original, mas não publicadas. Quem instala pelo npm recebe
tudo o que está nas seções abaixo, até a 3.28.0.

### Changed

- **Guarda de `total` em todos os modos.** A guarda do replay só via o modo do caso gravado de cada tool, e 79
  valores de modo, tipo, seção e status das tools paginadas não tinham caso. A guarda nova
  (`tests/tool-total-estatico.test.ts`) lê o código das tools e reprova qualquer objeto com `count` e sem `total`
  dentro do handler de uma tool que anuncia `limite`, em qualquer modo. Hoje nenhum caminho falha. Provado por
  mutação: tirar o `total` de `senado_buscar_materias` reprova, apontando arquivo, linha e tool.
- Redação do aviso de parâmetro sem efeito: os textos de onde o parâmetro vale não têm mais parênteses dentro dos
  parênteses do aviso (orçamento, horas extras, suprimento). Um teste prende a regra.

## [3.38.3] - 2026-12-01

### Fixed

- **Fim dos avisos `waitUntil() tasks did not complete` nos logs do Worker** (9 a 22 por hora). Medido com o
  `wrangler tail` em 01/12: a causa é o `subscriptions/listen` do protocolo MCP 2026-07-28 (cliente Cowork), um
  POST cujo stream fica aberto enquanto o cliente quiser ouvir (272 s no caso visto). A leitura do envelope da
  resposta, que roda depois dela para gravar o desfecho na telemetria, esperava o fim de um stream sem fim e era
  cortada pela Cloudflare, e a linha de telemetria dessa chamada nunca era gravada. Agora a leitura tem prazo de
  20 s (`PRAZO_LEITURA_ENVELOPE_MS`): para antes do corte, grava com o que leu e solta o ramo de leitura. O ramo do
  cliente não muda. Nenhum dado, cache ou gravação do e-Cidadania dependia desse ramo.

## [3.38.2] - 2026-12-01

### Fixed

- **Telemetria de retentativas conta só as tentativas de cada ida.** Com idas em paralelo numa chamada
  (agenda em fatias, horas extras do ano, busca anual mês a mês), o `retries` do log `upstream` e a métrica
  `upstreamRetries` liam a diferença no contador da CHAMADA inteira. Assim somavam as tentativas das idas
  vizinhas: visto "retries 4" numa ida de 316 ms. Agora cada ida conta as próprias falhas pelo `retryOn` da ida,
  que o `@sbissoli/mcp-upstream` chama uma vez por tentativa que falha. A decisão de repetir é a mesma, e o pacote
  não precisou mudar. Só telemetria: resposta e bloco `retrieval`, que soma a chamada de propósito, não mudam.

## [3.38.1] - 2026-12-01

### Fixed

- **Percentuais das consultas do e-Cidadania com uma casa decimal também fora da cópia diária.** As descrições
  dizem "uma casa decimal", e a cópia do dataset (camada 3) cumpre. Mas a consulta lida do corpus ou ao vivo
  (canal stdio/npm, D1 indisponível, consulta que ainda não entrou na cópia) saía arredondada para inteiro:
  67 onde a cópia dá 66,7. Isso valia para a lista, o detalhe e as análises de consenso e polarização. A resposta
  agora recalcula com a mesma conta do dataset. O valor gravado no D1 segue inteiro de propósito: mudar o
  arredondamento na gravação mudaria a impressão digital de todas as linhas e encheria o histórico. Varredura
  de lacunas, item 3.

## [3.38.0] - 2026-12-01

### Added

- **Parâmetro informado num modo em que não vale agora vem com aviso na resposta.** Várias tools têm modos
  (`tipo`, `modo`, `estatisticas`), e alguns parâmetros só um deles lê. Passado no modo errado, o parâmetro
  sumia em silêncio e a resposta parecia atendê-lo: `codigoParlamentar` em `senado_distribuicao_materias` com
  `tipo=relatoria` devolvia o ranking da comissão inteira. Agora a resposta traz `parametrosSemEfeito`
  (`parametro`, `valeEm`) e `avisoParametros`, também em texto. Nada é recusado nem muda nos dados. O mecanismo
  é um só, no registro comum das tools (`src/utils/parametros-de-modo.ts`). Ele cobre 9 tools e 36 parâmetros:
  `senado_orcamento_parlamentar`, `senado_distribuicao_materias`, `senado_notas_taquigraficas`,
  `senado_search_votacoes` (`dias` com datas) e os modos de estatísticas de `senado_execucao_orcamentaria`,
  `senado_ceaps`, `senado_remuneracoes_servidores`, `senado_horas_extras` e `senado_suprimento_fundos`. O valor
  padrão do esquema não conta como informado. Portão novo derivado de `tools/list`: todo parâmetro cuja
  descrição diz depender do modo precisa de regra ou de exceção com motivo, e cada regra é provada pelo próprio
  exemplo. Varredura de lacunas, padrão (c).

## [3.37.0] - 2026-12-01

### Fixed

- **Busca de matérias e de processos de um ano inteiro não fica mais rente aos tetos.** Sem filtro que estreite
  (sigla, número, palavra-chave, autor), a fonte entrega a busca numa ida só: um ano de apresentação pesava 4,4 a
  4,7 MB (2023 = 4,67 MB, contra a guarda de 5 MB) e levava até 9,3 s (contra 10 s por tentativa) — um ano mais
  cheio daria erro. Agora `senado_buscar_materias` e `senado_search_processos` leem período maior que um mês mês a
  mês (o mês mais cheio medido: 0,6 MB) e `ano` sozinho em duas idas, em tramitação e fora dela; a lista é juntada
  na ordem da fonte, sem repetir. Período sem filtro acima de 24 meses é recusado pedindo um filtro (hoje já
  falhava na guarda). Mês que falha deixa a lista com aviso de incompleta. Conferido: os totais por fatias batem
  com a ida única (1960: 333; mar–abr/2023: 1.155). Achado no F02.

## [3.36.0] - 2026-12-01

### Added

- **`senado_buscar_materias` conta matérias por partido.** Com `agruparPor: "partido"` e `ano` (o ano de apresentação
  no Senado), devolve quantas matérias cada partido apresentou, quantas teve como primeiro autor e a divisão por
  tipo (`porSigla`), mais as matérias sem autor com partido (comissões, Câmara, Presidência) em `outrosAutores`.
  Combina com `sigla`, `palavraChave`, `autorNome` e `tramitando`. Antes não havia agregação: o gabarito da bateria
  era declarar o limite (varredura de lacunas de 30/11, F02). O partido vem do texto de autoria da fonte
  ("Senador X (PL/RJ)"); coautoria conta uma vez para cada partido presente; "PODE" e "PODEMOS", que a fonte usa
  para o mesmo partido, saem juntos; "(S/Partido/UF)" sai como sem partido; lista cortada pela fonte ("e outros")
  é contada e avisada. O ano é lido mês a mês, 4 por vez: o ano inteiro numa ida pesa até 4,7 MB (2023), rente à
  guarda de 5 MB, e leva até 9 s; o mês mais cheio medido pesa 0,6 MB. Medido: PLs de 2025 em 4 s em janela
  fria — 1.121 projetos, PL com autor em 156 (primeiro autor em 135), REPUBLICANOS em 119.

## [3.35.0] - 2026-12-01

### Added

- **`senado_vetos` apura o ano numa chamada.** Com `ano` e `apuracao: true`, o servidor lê o resultado de cada
  veto do ano e devolve quantos foram derrubados, derrubados em parte, mantidos, prejudicados ou não apreciados,
  a contagem de dispositivos por situação e a lista enxuta dos vetos, cada um com o desfecho e a última sessão
  que o votou (varredura de lacunas de 30/11, F08). Antes eram a lista do ano mais uma chamada a
  `senado_resultado_veto` por veto (49 a 65 por ano) e a conta à mão. O desfecho vem dos dispositivos já
  votados: derrubar um dispositivo é derrubar o veto naquele ponto, e veto parcial com parte derrubada e parte
  mantida sai `derrubadoEmParte`; dispositivos pendentes contam à parte. Os resultados são lidos 4 por vez,
  dentro do limitador global, esperando a vez quando ele recusa; veto cujo resultado falha sai em `naoLidos`,
  com aviso de totais incompletos. Medido: 62 vetos de 2019 em 12 s em janela fria, resposta de 28 mil
  caracteres; 2019 dá 13 derrubados, 8 derrubados em parte e 41 mantidos. Cada resultado fica no cache só com a
  contagem (o bruto de um veto da LOA passa de 500 KB).

## [3.34.0] - 2026-12-01

### Added

- **`senado_horas_extras` responde o ano inteiro numa chamada.** Sem `mes`, devolve a série mensal do ano
  (`modo: "serie"`: por mês de pagamento, servidores, linhas, valor e horas; totais do ano) — antes eram 12
  chamadas e a soma à mão (varredura de lacunas de 30/11, B03). Com `estatisticas=true` e sem `mes`, a
  distribuição e o ranking valem sobre o ano (`agruparPor: "nome"` = quem mais recebeu no ano); `nome` filtra a
  série a um servidor. Os 12 meses são lidos com no máximo 4 idas por vez, esperando a vez quando o nosso
  próprio limitador recusa; mês com 404 sai nomeado como fora da cobertura; mês que falha deixa a resposta
  parcial com aviso. Medido ao vivo, em janela fria: 2–3 s por ano, resposta de ~2 mil caracteres. Cada mês
  fica no cache já sem o dia a dia (doze meses crus passariam de 15 MB no cache em memória).

### Fixed

- **Horas extras: linhas que a fonte reparte não inflam mais o total.** A API às vezes devolve UMA linha de
  pagamento (mesmo servidor, competência, pagamento e valor) em várias, cada uma com parte do dia a dia e o
  valor inteiro repetido; o número de cópias muda de uma leitura para outra (jan/2025, um servidor: 2 cópias em
  30/11, 5 em 01/12, com a mesma união de 9 dias). O total de jan/2025 lia 755.299,57 num dia e 764.580,48 no
  outro; agora as cópias são fundidas antes de contar e somar (dias juntados) e o mês dá 750.900,85 nas duas
  leituras. Em 2025, o excesso era 0,4% do ano e até 2,5% num mês (out/2025). A resposta diz quantas linhas
  fundiu em `linhasRepartidasFundidas`. Vale para o modo mensal (lista e estatísticas) e para o anual.

### Changed

- **Ingestões gravam no D1 sem bloquear as leituras.** `scripts/apply-d1.sh` (os sete pontos de escrita das
  ingestões e a projeção da camada 3) agora aplica cada arquivo pela API de consulta do D1 (`/query`), em pedidos
  de ~1 MB (`scripts/aplicar-d1.ts`), e não mais pelo import do `wrangler d1 execute --file`, que deixava o banco
  recusando as leituras do Worker durante cada arquivo — a causa da falha de 30/11. Medido em produção com uma
  carga de ~4 MB e leituras concorrentes: pior resposta da lista caiu de 2,9 s para 1,6 s (com a espera da
  3.33.2 nenhuma das duas errou). Cada pedido é atômico (medido); o arquivo não — os geradores já deixam a
  linha de run, o cursor e o controle da camada 3 por último, e a reconstrução completa de uma tabela da
  camada 3 agora apaga o controle antigo antes do DROP, para o Worker não ler a tabela pela metade como
  completa.

## [3.33.2] - 2026-11-30

### Fixed

- **Banco ocupado pela ingestão não derruba mais as listas do e-Cidadania.** Causa da falha de 30/11 provada
  pelos logs do Worker: as 6 leituras que falharam (18:22:52–53 BRT) voltaram com "D1 DB is overloaded. Too
  many resources consumed within a 10 second window" — exatamente a janela em que a ingestão agendada aplicava
  um arquivo com `wrangler d1 execute --file`, que deixa o banco recusando leituras por alguns segundos (~16
  janelas por run, 6 ingestões por dia). Não teve relação com o deploy. A retentativa única e imediata da
  3.33.1 caía dentro da mesma janela. Agora, erro passageiro do D1 (sobrecarga, indisponível, conexão
  perdida) espera e repete — 0,5 s, 1 s, 2 s, 3 s, mais que a janela medida — e isso vale também para as
  leituras da camada 3, que antes desistiam na primeira falha e caíam para a leitura mais pesada do acervo.
  Erro que esperar não conserta (SQL, tabela ausente) tenta uma vez mais, sem espera, como antes.

## [3.33.1] - 2026-11-30

### Fixed

- **Amostra ao vivo do e-Cidadania não passa mais por universo.** Logo depois do deploy da 3.33.0, uma falha de
  leitura do D1 fez `senado_ecidadania_listar_consultas` e `_listar_ideias` responderem com os 5 destaques do
  portal — e o `total` novo da 3.33.0 dizia "Exibindo 3 de 5 consultas" (são 7.776), com o aviso de amostra
  parcial enterrado em `meta`. Na amostra ao vivo (`meta.amostraParcial`) as listas, a análise e o acervo de
  votos agora respondem `total: null`, com o aviso da amostra no topo da resposta.
- **Falha do D1 tem uma retentativa e deixa rastro.** Os `catch` das leituras do D1 (`resolveList`, `readCurrentStatus` e as nove
  leituras da camada 3) eram mudos — não houve como saber por que o D1 falhou. Cada falha agora vai ao log
  persistido do Worker (`d1_leitura_falhou`, com a mensagem do erro); a leitura do corpus tenta de novo uma vez
  antes de cair para a amostra ao vivo; e a falha sai com `motivo: "d1-falhou"` (era `d1-vazio`, falso) e um
  aviso que manda repetir a chamada.

## [3.33.0] - 2026-11-30

### Changed

- **Tetos de `limite` medidos, e página onde o teto corta.** O portão de tamanho da 3.31.0 media o `limite`
  PADRÃO; pedido o máximo (o que o modelo faz quando quer "todos"), 22 tools passavam dos ~80 mil caracteres
  que o cliente recebe — `senado_pessoal_tabelas` com 2000 dava 1,1 milhão; `senado_contratos`, 423 mil;
  `senado_ceaps` em detalhe, 410 mil. Cada teto agora sai do tamanho medido por item (≈ 65 mil no pior caso):
  agenda/resultado do plenário 15; autores 400; legislação 120; matérias 80 (padrão 100 → 50); detalhe de
  contratação 300; atas/empenhos 100; contratos 80; apartes/discursos do senador 60; horas extras 250;
  lideranças 120; tramitação/textos da matéria 120; tabelas de pessoal 120; detalhe do processo 100;
  remunerações 180; busca de processos 100; servidores 100; tabelas do plenário 50 (padrão 100 → 50); tabelas
  do processo 240; terceirizados 200; vetos 80 (padrão 100 → 50); vídeos 110; CEAPS 150; execução
  orçamentária 120; organograma 500.
- **`pagina` em toda lista com `limite`.** Teto menor sem página deixaria dado inalcançável: ganharam `pagina`
  (página comum `{ total, count, pagina, aviso? }`) autores, matérias, tramitação/textos (na tramitação a
  página 1 traz os eventos mais recentes), contratos, detalhe de contratação, terceirizados, empresas,
  servidores (inclusive `subordinadasA`), remunerações em detalhe, tabelas de pessoal, do plenário e do
  processo, vetos, vídeos, busca e detalhe de processos, CEAPS e execução orçamentária (detalhe e modos
  agregados) e os eventos, as análises e o acervo de votos do e-Cidadania. O aviso de corte por data
  (matérias, processos) descreve a página pedida e aponta a seguinte.

### Fixed

- **Lista cortada sem `total`.** Cinco listas diziam só quantos itens vieram (`count`), nunca quantos havia:
  `senado_ecidadania_listar_eventos`, `_listar_consultas`, `_listar_ideias`, `_consultas_analise` e
  `_consultas_votos` — "quantas consultas têm consenso acima de 85%?" era respondido com o tamanho da página
  (10). Nos modos agregados de `senado_ceaps` e `senado_execucao_orcamentaria` a lista de grupos era cortada no
  `limite` sem aviso ("quantos fornecedores" lia o corte como o universo). Todas trazem `total` agora (nas
  ideias, um COUNT na camada 3); o ranking de autores de emendas ganhou `total` ao lado de `totalAutores`.

### Tests

- **Portão de TETO** (`tests/live/tamanho.live.test.ts`, semanal): o caso amplo de cada tool pedido com o
  `limite` máximo que ela anuncia em `tools/list` — derivado do schema, tool nova entra sozinha.
- **Guarda de página** (`tests/tool-coverage.test.ts`): tool com `limite` tem `pagina`, `offset` ou
  `sequenciaInicio`, ou uma exceção com motivo medido (só o organograma).
- **Guarda de `total`** (`tests/tools/tool-replay.test.ts`): no replay, tool com `limite` que responde `count`
  responde `total` — pegou o ranking de autores.

## [3.32.0] - 2026-11-30

### Changed

- **`senado_processo_detalhe` recusa o filtro passado na seção em que ele não vale.** Até a 3.31.0 cada seção
  montava o pedido só com os filtros dela e o resto caía em silêncio: `secao: emendas` com `codigoParlamentar`
  (o filtro de RELATOR) devolvia as 837 emendas da PEC 45/2019 em vez das 32 do senador, e o modelo as
  apresentava como dele. Agora vem um erro que nomeia o filtro certo (`codigoParlamentarAutor` em emendas,
  `codigoParlamentar` em relatorias, `codigoColegiado` só em relatorias, `dataReferencia` só em
  relatorias/prazos), que o modelo corrige na chamada seguinte.

### Fixed

- **O filtro `cargo` de `senado_servidores` acha a carreira.** Ele olhava só `cargo.nome`, que no cadastro é a
  especialidade ("ANALISTA DE PROCESSO LEGISLATIVO"); a carreira — técnico legislativo, analista legislativo,
  consultor legislativo — está em `categoria`. "Quantos técnicos legislativos há?" dava 0 em silêncio (707
  ativos). Agora casa cargo, categoria ou especialidade, e quando zera a resposta diz que o vazio não é
  ausência e lista as categorias que existem.

## [3.31.0] - 2026-11-30

### Changed

- **Doze tools deixam de devolver respostas maiores do que o cliente recebe** (varredura de lacunas de
  30/11/2026, padrão (b)). Medido ao vivo com argumentos plausíveis, antes → depois (caracteres):
  `senado_encontro_plenario` `secao: resultado` 722 mil → 16 mil (os usos da palavra, 127 falas repetidas
  em cada item da pauta, saem e vêm contados em `usosDaPalavraOmitidos`, com `aviso` apontando
  `senado_discursos_plenario`); `senado_horas_extras` 288 mil → abaixo de 80 mil (na lista, o dia a dia
  vira `dias`/`horas`/`setores`; com o filtro `nome` continua o detalhe); `senado_liderancas`,
  `senado_buscar_legislacao`, `senado_search_votacoes`, `senado_votacao_comissao`, `senado_agenda_plenario`,
  `senado_resultado_plenario` e `senado_discursos_senador` passam a paginar (`limite`/`pagina`, com `total`
  e `aviso`); `senado_licitacoes` (padrão 20, máx. 30), `senado_suprimento_fundos` (padrão 50, máx. 90) e
  `senado_orcamento_parlamentar` (máx. 200; ofícios com `incluirEmendas` em páginas de até 15) ganham
  tetos que cabem. Em todas, `count` é o tamanho da PÁGINA e `total`, o da lista filtrada.
- **`senado_discursos_plenario`: página padrão 20 (máx. 35), não 50.** A 3.28.0 paginou em 50, e o portão
  de tamanho novo mostrou que 50 discursos de um dia cheio ainda davam 106 mil caracteres.

### Internal

- **Portão de tamanho.** Toda resposta da reprodução (`npm test`) tem de ficar abaixo de 80 mil caracteres;
  e `tests/support/casos-amplos.ts` guarda o pior caso plausível de CADA tool, medido ao vivo no cron
  semanal (`tests/live/tamanho.live.test.ts`) — o guarda de cobertura exige a entrada para toda tool.
- **Queda da fonte não pinta o cron de vermelho.** O erro transitório de uma tool (`retryable: true`) chega
  ao teste sem a causa da origem; o helper de chamada a reconstrói (`UpstreamError`) e o
  `@sbissoli/mcp-live-source` passa a ler tempo-limite/5xx/429 do Senado como fonte indisponível (aviso).

## [3.30.0] - 2026-11-30

### Added

- **`senado_orcamento_parlamentar` ranqueia autores de emendas (`agruparPor: "autor"`, `topN`).** Com
  `tipo: emendas` e `ano`, o servidor soma `quantidadeEmendas` por autor e devolve o ranking (`ranking`,
  com `totalLotes`, `totalEmendas`, `totalAutores`), com proveniência derivada. Antes, "quem mais
  apresentou emendas ao orçamento de 2024" obrigava o modelo a somar à mão 1.110 lotes em várias páginas.
  Nenhuma ferramenta nova: dois parâmetros opcionais na existente.

### Changed

- **A descrição de `senado_orcamento_parlamentar` diz que a fonte NÃO publica o valor (R$) das emendas**
  — nem nos lotes nem no detalhe dos ofícios. Sem o aviso, a pergunta natural ("quanto?") levava o
  modelo a procurar o número onde ele não existe, com risco de inventá-lo. A avaliação de respostas ganhou
  uma pergunta que exige essa resposta e proíbe qualquer valor em R$.

## [3.29.0] - 2026-11-30

### Changed

- **`senado_orcamento_parlamentar` com `tipo: emendas` filtra por `ano` e pagina.** Até a 3.28.1 `ano`,
  `limite` e `pagina` só valiam para `tipo: oficios` (estava no schema), e "emendas de 2023" devolvia os
  7.513 lotes da base, de oito anos de orçamento, numa resposta só. Agora `ano` filtra os lotes pelo ano
  do ORÇAMENTO (`anoExecucao` — o mesmo sentido que já tinha em `oficios`; a `LOA 29/2023` é o orçamento
  de 2024), `limite` (padrão 50) e `pagina` paginam, e a resposta passa a ser
  `{ tipo, ano, count, total, pagina, aviso?, emendas }`: `count` é o tamanho da PÁGINA e `total`, os
  lotes que passam no filtro. Achado da calibração do plano de quatro camadas de teste.

## [3.28.1] - 2026-11-30

### Fixed

- **A amostra ao vivo do e-Cidadania não passa mais por conjunto completo.** Sem o acervo do projeto
  (canal stdio / pacote npm, que não tem D1; ou acervo vazio/desatualizado no Worker), as listas e
  análises do e-Cidadania caem na leitura ao vivo do portal, que só traz os ~5 itens em destaque — e até
  aqui vinham com `possivelDesatualizacao: false` e nada mais: "consultas abertas" eram 5 de ~7,7 mil,
  encerradas/convertidas saíam vazias e consenso/polarização/rankings corriam sobre essa amostra, tudo
  com cara de resposta completa. Agora o `meta` dessas respostas traz `amostraParcial: true` e um `aviso`
  que diz o que fica de fora (e, no canal stdio, que o servidor hospedado lê o conjunto completo).
  `senado_ecidadania_consultas_votos` no canal stdio deixa de dizer "primeira carga pendente" (não há
  carga nesse canal) e passa a dizer que a lista vazia não significa ausência de votos. Achado da
  camada 2 do plano de quatro camadas de teste.

## [3.28.0] - 2026-11-30

### Changed

- **`senado_discursos_plenario` pagina (`limite`, padrão 50, máx. 200; `pagina`) e informa o `total` do
  período.** Até a 3.27.0 a tool devolvia o período inteiro: um único dia de plenário cheio (08/11/2023,
  118 pronunciamentos) dava 228 mil caracteres, o cliente recusava a resposta e o modelo não conseguia
  dizer nem quantos discursos houve. `count` passa a ser o tamanho da PÁGINA; o número de discursos do
  período está no campo novo `total`, e `aviso` aponta a próxima página quando há mais. Achado da
  avaliação de respostas (camada 4b) do plano de quatro camadas de teste.

### Internal

- **Quatro camadas de teste por tool (#198).** Guarda de cobertura, 69 casos com conteúdo conferido ao vivo
  (no cron semanal) e reproduzidos offline contra respostas gravadas das fontes (no `npm test`), 22
  consultas novas de escolha de tool (71, todas as tools) e avaliação de respostas contra a produção
  (`npm run eval:answers`, 68/69 na 1ª rodada; a falha é a corrigida acima).

## [3.27.0] - 2026-11-26

Primeira versão publicada no npm desde a 3.25.3. As versões 3.25.4, 3.26.0 e 3.26.1 foram numeradas
no código (e servidas pelo Worker) mas nunca publicadas: tudo o que está abaixo, até a 3.25.3, entra
nesta. Destaques: as ferramentas do e-Cidadania leem a camada 3 do dataset (3.26.0) e `obter_consulta`/
`obter_ideia` mostram a matéria oficial e os autores com código e papel (3.27.0).

### Added

- **`obter_consulta` e `obter_ideia` mostram a matéria oficial e os autores (E1.d do ROADMAP, 3.27.0).**
  Campo novo `materiasOficiais`: para a consulta (o id já é o código da matéria) e para cada proposição
  gerada pela ideia (pelo link publicado), a Casa, o código oficial, a identificação, o método do vínculo,
  a situação da leitura na fonte oficial e os autores com `papel` (`iniciativa`/`texto`/`camara`),
  `codigoParlamentar` (para `senado_obter_senador`) ou `idDeputado`, UF e partido. Nenhuma ferramenta
  nova (decisão 6). A proveniência ganha uma sub-fonte por matéria lida, com a URL da API oficial e o
  instante da leitura, e a nota de derivação do vínculo. Lido das tabelas `c3_vinculos_materias` e
  `c3_vinculos_autores`, que a projeção no D1 passa a copiar **só no que as ferramentas mostram**: sem
  os vínculos do acervo de votos por UF (~60% das linhas; medido 26/11/2026, os autores iriam de ~13 MB a
  ~25 MB de SQL na carga completa), sem o texto do portal (já em `c3_consultas`) e sem o sha. Para isso
  a projeção aceita `filtro` (linhas excluídas por valor) e `somenteCom` (linhas cuja chave aparece em
  outra tabela projetada). Sem as tabelas (canal stdio, cópia ainda não projetada) o campo não aparece.
- **Tabelas de vínculos no dataset 3.0.0 (E1.c do ROADMAP).** O job das observações lê as respostas
  da autoria oficial guardadas pela E1.b (`scripts/observacoes/fatos-autoria.ts`, entidade `autoria`,
  num módulo próprio para não mudar a versão do leitor das outras entidades) e publica
  `vinculos/materias` (derivada: item do e-Cidadania × matéria oficial, com método e situação) e
  `vinculos/autores` (cópia: autores na ordem oficial, com papel `iniciativa`/`texto`/`camara`, código
  do parlamentar e a página de origem) — `scripts/publicacao/vinculos.ts`, dicionário e Frictionless.
  Vigia: nas consultas, `documento.resumoAutoria` tem de ser a autoria do portal ou começar por ela
  seguida de vírgula (o portal mostra só o primeiro autor, cortado na 1ª vírgula; 120 consultas
  medidas em 25/11/2026, todas conferem); vínculo que não confere fica fora e é avisado no run.
- **Coletor da autoria oficial das matérias (E1.b do ROADMAP, vínculos com códigos oficiais).**
  Job novo `ingest-ecidadania-autoria.yml` (diário, 17:00 UTC, runner `ecidadania`): para cada consulta,
  proposição das ideias e matéria do acervo de votos por UF, lê `/processo?codigoMateria` e `/processo/{id}`
  no Senado, ou `/proposicoes/{id}/autores` na Câmara, e guarda TODA resposta no arquivo bruto antes de
  lê-la. O estado de cada matéria (`ecidadania_autoria_estado`, migration 0006) só é gravado depois de o
  índice do arquivo ser descarregado, e falha não marca nada (volta no run seguinte). O job recusa rodar
  com o arquivo desligado. Medido em 25/11/2026 (30 consultas ao acaso): 1 processo por matéria, detalhe
  de 39 KB em média; no 1º run (1.500 matérias) ~3 KB por matéria no arquivo; carga inicial ~18,5 mil matérias (~56 MB, ~2 semanas
  em fatias de 1.500), depois só as novas. No arquivo, um pedaço numérico do caminho vira `id` no tipo da
  resposta (uma referência por endpoint, não por matéria) e o id da leitura sai também das URLs da API.
- **As ferramentas do e-Cidadania leem a camada 3 (D3 do ROADMAP, 3.26.0).** O job das observações
  copia no D1, todo dia, as tabelas publicadas que o servidor usa (`c3_*`, 12 tabelas; a DDL sai do
  dicionário 3.0.0) gravando só as linhas que mudaram: um retrato chave × hash da última cópia aplicada
  fica no balde privado, e a cópia seguinte compara com ele (`scripts/publicacao/projetar-d1.ts`).
  Carga inicial em 22/11/2026: 1.137.124 linhas em ~5 min; o banco foi de 645 MB a 962 MB. A coluna
  `sha` das séries não vai ao D1 (nenhuma ferramenta a mostra; −55 MB) e a chave é um hash de 16
  caracteres em tabela `WITHOUT ROWID`. Comentários dos eventos (~268 mil) e a situação atual do portal
  ficam fora: nenhuma ferramenta os lê. Decisões do dono de 22/11/2026: sempre as tabelas novas (o
  corpus só responde por item que ainda não entrou nelas, marcado `corpus`); toda resposta diz de onde
  e de quando veio cada bloco de página (`origemResumo`/`coletadoEmResumo`, `origemDetalhe`/
  `coletadoEmDetalhe`, `origemComentarios`/`coletadoEmComentarios` — os nomes do dicionário); séries
  dentro do `obter_*`, sem ferramenta nova: `obter_ideia` ganha `serieApoios` e `situacaoNoTempo`
  (situação do portal e status do corpus, separados), `obter_consulta` ganha `serieVotos` (pares
  SIM/NÃO) — só os pontos de mudança, até 60, os mais recentes, com `avisoSeries` quando corta.
  `listar_ideias` filtra, ordena e pagina no banco (antes trazia as ~123 mil ideias a cada chamada);
  `consultas_votos` lê os votos por UF só da UF pedida e das matérias da página.

### Fixed

- **Leitura do D1 nos jobs off-Worker (`queryD1`): erro com texto e retentativa com pausa.** O job das
  observações de 25/11/2026 parou ao ler o histórico do corpus com a mensagem vazia ("Command failed"):
  com `--json`, o wrangler escreve o erro no stdout, que não entrava na mensagem. Agora entram stderr e
  stdout, cada tentativa falha deixa um aviso no log, e são 3 tentativas com pausa de 5 s e 15 s (antes,
  2 seguidas). A mesma consulta respondeu em 9 s minutos depois.

- **Ideia adotada por vários parlamentares: nome e UF não se misturam mais.** O leitor da linha do
  tempo (`lerIdeiaDetalhe`) supunha um parlamentar por adoção; com coautoria (ideia 127858, 28
  senadores), o nome virava a lista sem o primeiro cargo e a UF era a do último. Agora
  `adotantesDaIdeia` devolve, em coautoria, o texto inteiro como publicado e UF nula (decisão 5 do E1:
  os coautores com código oficial vêm da autoria da matéria, não de um recorte desta lista). Como o
  hash do leitor muda, o próximo run das observações refaz as ideias do zero.
- **Linha do tempo da ideia: o item do topo não some mais se vier colado no `<ol>`.** O leitor
  (`lerIdeiaDetalhe`) descartava o primeiro pedaço do corte supondo que fosse espaço; com o `<li>` sem
  nada antes, o acontecimento mais recente sumia calado. Nas páginas servidas até 21/11/2026 sempre há
  o espaço (nenhuma perda medida); achado ao montar a fase C.
- **Observações dos eventos guardam a ordem da pauta e dos convidados.** Cada item virava um fato
  solto, e a fusão ordena os fatos pelo valor, então a ordem da página se perdia. O fato agora leva a
  posição (`{posicao, texto}`), o que muda a versão do leitor dos eventos e refaz a cópia deles
  inteira na rodada seguinte. Achado ao montar a D1.
- **Observações do acervo de votos guardam ementa, autoria e o carimbo do CSV.** A C5 guardava só
  matéria, situação e votos por UF; o dataset 2.0.0 publica os três, e a camada 3 os perderia. Muda a
  versão do leitor do acervo (refeito na rodada seguinte; é uma linha do índice).
- **Tabelas em Parquet: instante opcional aceita null.** A coluna de instante saía obrigatória mesmo
  marcada opcional; nenhuma tabela da C3 tinha instante nulo, mas o `firstSeenAt` de um registro sem
  histórico quebraria a gravação. Também ganhou o tipo decimal.

### Changed

- **`obter_ideia` lê ao vivo o detalhe que o arquivo ainda não leu (3.26.1, decisão do dono de
  22/11/2026).** Na 3.26.0, as ~78 mil ideias com detalhe do corpus saíam sem linha do tempo, autor e
  data da proposta — menos do que a ferramenta dava antes. Agora, para elas, o detalhe vem da página
  (`origemDetalhe: "ao-vivo"`, `coletadoEmDetalhe` = a leitura), e título, apoios e séries seguem da
  cópia. Portal fora ou ideia removida: fica o detalhe do corpus, com `avisoDetalhe`. Vale até o
  arquivo ler a ideia (B3, ~31/12/2026), sem mudança de código.
- **e-Cidadania: `obter_ideia`, `obter_consulta` e `obter_evento` deixam de raspar o portal a cada
  chamada no servidor hospedado** — leem a cópia diária (os destaques que o portal atualiza ao longo do
  dia podem aparecer com até 1 dia de atraso, dito em `avisoCamada3`). A leitura ao vivo fica para o
  item que ainda não entrou na cópia, e o canal stdio (sem D1) segue como era. Percentuais das
  consultas com uma casa decimal (o inteiro escondia 50,4 × 49,6). Ideia cujo detalhe o arquivo do
  projeto ainda não leu (o corpus não guarda a linha do tempo) sai sem `linhaDoTempo`, autor e data da
  proposta, com `origemDetalhe: "corpus"`, até o arquivo chegar a ela; o link da Sugestão sai `null`
  (a camada 3 não o guarda). Sem `ordenarPor`, `listar_ideias` lista as mais novas primeiro.

- **Observações do e-Cidadania, camada 2 (fase C do ROADMAP, C1 + C2 das ideias), sem mudança de
  superfície.** Reprocessador `scripts/observacoes/` (job diário `observacoes-ecidadania.yml`, runner
  comum): lê o arquivo bruto (só leitura), extrai os fatos de cada página — listagem: situação, título,
  apoios; detalhe: status HTTP, os campos de `lerIdeiaDetalhe`, um fato por acontecimento da linha do
  tempo e por proposição — e funde as leituras seguidas iguais em uma linha por valor (visto
  primeiro/último, número de leituras, primeira e última página). Formato longo, em Parquet
  (`hyparquet-writer` + `hyparquet`, instantes em UTC), uma cópia no balde privado novo
  `ecidadania-observacoes`, com o cursor e a versão do leitor nos metadados do próprio arquivo:
  incremental igual ao completo (teste), e refaz tudo sozinho quando o leitor muda.
- **Fase C completa para as ideias e estendida a consultas, eventos e acervo de votos (C3, C4, C5),
  sem mudança de superfície.** A série da listagem passa a ser por ideia × situação (`listagem-sN`): o
  portal lista a mesma ideia em duas situações ao mesmo tempo, e a série única alternava a situação
  todo dia. C4: invariantes sobre o conjunto (prazo = proposta + 120 dias, uma Sugestão, apoios que não
  diminuem na mesma série) em `ideias/invariantes.json`; violação nova faz o job falhar depois de
  gravar a cópia. C3: `ideias/serie-apoios.parquet` e `ideias/historico-situacao.parquet`, arquivo
  (desde 30/10) e corpus (`ecidadania_history`, desde 14/06, um ponto por mudança, sem a restauração
  A3) lado a lado, com a origem de cada linha. C5: cópias próprias de consultas (votos SIM/NÃO),
  eventos (listagem, detalhe com pauta e convidados, comentários um a um) e do CSV de votos por UF
  (um fato por UF), cada uma com a versão do leitor dela.
- **Tabelas publicadas do e-Cidadania, camada 3 (D1 do ROADMAP), sem mudança de superfície.** O job
  das observações monta, depois de cada cópia, as tabelas tidy de cada entidade em
  `publicacao/<entidade>/*.parquet` no balde privado (`scripts/publicacao/`): ideias (+ proposições,
  linha do tempo e situação atual do portal — a(s) vista(s) no dia da avistagem mais recente, com a
  data, marcada calculada; duas ao mesmo tempo = duas linhas), consultas (+ série de votos SIM/NÃO, arquivo e histórico do corpus), eventos (+
  pauta, convidados e comentários, um por linha) e o acervo de votos por UF (matérias, com ementa,
  autoria, carimbo e totais; e os votos em formato longo, matéria × UF × intervalo de versões do CSV).
  Dicionário do esquema 3.0.0 em fonte única (`scripts/publicacao/dicionario.ts` →
  `docs/dataset-dictionary-v3.md`, `npm run dataset:dictionary:v3`), amarrado por teste às colunas
  gravadas. Empacotador da D2 (`npm run dataset:pacote`, `scripts/publicacao/empacotar.ts`): lê as 14
  tabelas do balde (ou de uma pasta), grava cada uma em Parquet e em CSV (RFC 4180, UTF-8, null =
  vazio) e escreve o `datapackage.json` Frictionless (recurso tabular por tabela, tipos, formatos,
  chave primária, fonte e marca de calculada por coluna) e o `dicionario.md`. Ensaiado em dado real:
  14 tabelas, ~1,6 milhão de linhas, validadas pelo `frictionless validate` 5.18.1. Decisões do dono de 22/11/2026: valor da camada 2 quando ela já o leu,
  senão o do corpus (540 consultas encerradas, a autoria antiga e as ideias removidas só existem nele);
  origem e `coletadoEm` por bloco de página (resumo, detalhe e, nos eventos, comentários); colunas
  calculadas mantidas e marcadas, com os percentuais em uma casa decimal e null sem votos (0/0 não é
  0%). Provado em dado real: nas 44.957 ideias com detalhe no arquivo, título, descrição e prazo batem
  com o corpus em 100%, e a UF em todas menos 2 (páginas que hoje não publicam a localidade). A
  edição pública (D2) sai na edição anual de janeiro/2027.

- **Arquivo bruto ligado em consultas, eventos e no CSV de votos por UF (B4, 15/11/2026), sem mudança
  de superfície nem de versão.** Os três jobs passam a guardar toda resposta antes de lê-la, no formato
  zstd com referência: consultas (listagem, detalhe das novas e o `/processo` que decide o status),
  eventos (listagem, detalhe e fragmento de comentários da fatia rotativa) e o CSV Arquimedes (bytes
  como baixados, antes do decode windows-1252; versão repetida não se regrava). `ECIDADANIA_ARQUIVO`
  obrigatório em todos os coletores; `verify-consultas-votos` em Node 24 com as credenciais do balde.
  O job do arquivo do CSV chama-se `csv-votos`: com `consultas-votos`, o passo que aplica
  `out-consultas-votos-*.sql` reaplicaria os lotes do índice e duplicaria as linhas.

- **Arquivo bruto do e-Cidadania em zstd com página de referência (decisão do dono, 15/11/2026), sem
  mudança de superfície nem de versão.** Medido em 15/11: o arquivo das ideias gravava ~105 MB/dia,
  porque cada página é quase toda o esqueleto do portal, e esse esqueleto muda a cada versão publicada
  pelo Senado (27/10, 11/11) e a cada `DC.date.modified` do site — a releitura de uma página com o
  mesmo dado virava página nova inteira (a da situação 99, com 30 ideias congeladas, saiu em 9 versões
  em 17 dias, diferindo só nessa data). Agora cada página vai em zstd usando como dicionário a 1ª
  página com HTTP 200 do mesmo tipo e da mesma versão do portal (`referencias/<sha>.html.gz`, em gzip,
  apontada por `referencias/<tipo>/<versão>.sha`, relido depois de gravado): detalhe de ideia real
  medido em 634 bytes contra ~49 KB. O hash continua sendo dos bytes exatos, sem normalização; o que
  já estava em gzip fica e é reconhecido. Tabela nova `ecidadania_arquivo_pagina` (migration 0005)
  registra formato e referência de cada página gravada; o manifesto ganha `formato`/`referencia`.
  O cliente R2 ganha GET. Os jobs de ingestão passam a Node 24 (a opção `dictionary` do zlib é de
  24.6), com autoprova no início do job: sem dicionário, o job para antes de coletar.

### Fixed

- **`senado_tabelas_referencia` `tabela=legislatura-atual` lê a legislatura vigente da fonte (3.25.4).**
  Antes, o número vinha do `PrimeiraLegislaturaDoMandato` do PRIMEIRO senador da lista em exercício e o
  período era a conta `2023 - (57 - n) * 4`, com fallback fixo na 57ª. Medido em 15/11/2026: 54 dos 81
  senadores trazem a 56ª ali (eleitos em 2018) — a resposta só saía certa porque o primeiro da lista
  (AC) foi eleito em 2022; e a partir de 01/02/2027 o fallback responderia a 57ª sem erro. Agora a
  ferramenta lê `/plenario/legislatura/{hoje em Brasília}` — número, início e fim publicados pela fonte
  (que já responde a 58ª para 01/02/2027) — com cache chaveado pela data; o servidor só compõe o
  rótulo `periodo` (nota de derivação reescrita). Sem a legislatura na resposta, a ferramenta falha com
  erro de formato em vez de chutar. Saem `deriveLegislaturaAtual`, a nota
  `NOTA_DERIVACAO_LEGISLATURA_PADRAO` e o teste-fusível do número fixo; entram fixture e bloco de
  contrato para o endpoint novo. Superfície (`tools/list`) inalterada.

- **Achados do code scanning (CodeQL ligado em 13/11/2026), sem mudança de superfície nem de versão.**
  `textoDoHtml` (detalhe das ideias) repete a remoção de tags até estabilizar; a célula do dicionário
  do dataset escapa `\` antes de `|`; os dois `decodeEntities` dos crawlers decodificam `&amp;` por
  último (antes, o texto `&amp;lt;` virava `<`; nenhuma página guardada traz entidade duplamente
  codificada, então o corpus não muda); o cabeçalho do `usage-report` deixou de imprimir o começo do
  id da conta.

### Security

- Dez workflows (`ci`, `mcpscore`, `publish`, `probe-ecidadania`, `verify-consultas-votos` e os cinco
  `ingest-ecidadania-*`) declaram `permissions: contents: read` no topo
  (`actions/missing-workflow-permissions`).

### Added

- **Arquivo bruto de páginas do e-Cidadania — fases B1 e B2 das ideias** (só os jobs off-Worker, o
  workflow reutilizável e uma migração; nada em `src/`, sem versão). Desenho aprovado pelo dono em
  30/10/2026, uma decisão por vez. Os três coletores de ideias (listagem viva, transições e fatia da s7
  em `index-ideias.ts`; detalhe em `index-ideias-detalhe.ts`) guardam cada resposta final do portal —
  200, 404, 410 — ANTES de lê-la, pelo observador de respostas de `http.ts`: a página inteira, em gzip,
  no balde R2 privado `ecidadania-arquivos` (Europa Ocidental, sem URL pública, trava permanente contra
  apagar/sobrescrever), endereçada pelo sha256 dos bytes originais — página idêntica é guardada uma vez
  só. Cada leitura vira uma linha da tabela nova `ecidadania_arquivo_indice` (migração 0004: url × id ×
  instante × status HTTP × sha256 × bytes × leitor × rodada × nova), aplicada em lotes de 250 durante
  o run, e cada rodada deixa as mesmas linhas como manifesto no balde. Balde fora (depois de 4
  tentativas) = a página não é lida e conta como falha de transporte no disjuntor. O cliente R2 é próprio
  (`scripts/ingest-ecidadania/r2.ts`, assinatura V4 sobre `node:crypto`, testada contra o exemplo
  oficial da AWS) — sem dependência nova. Obrigatório nos jobs `ideias` e `ideias-detalhe`
  (`ECIDADANIA_ARQUIVO=obrigatorio`: sem os secrets `ECIDADANIA_R2_ACCESS_KEY_ID`/
  `ECIDADANIA_R2_SECRET_ACCESS_KEY` o job falha no início); consultas e eventos entram na B4. A
  releitura completa (B3) vem de carona no cursor do detalhe, que já relê todas as ideias (~1 volta/mês).
- **A listagem da situação 99 ("Ideias arquivadas ao final da legislatura") entra no crawl vivo** —
  1 página, 30 ideias (medido 30/10/2026), nunca percorrida; as 30 já estavam no D1 pela s7, como
  `encerrada`. Entra para que a página dessa categoria, que só o portal publica, fique no arquivo todo dia.

### Fixed

- **Rota que já respondeu e passa a dar 404 "No static resource" sai como deriva, não como defeito
  nosso** (só o refresh do tier de contrato; nada em `src/`, sem versão). Na noite de 02/11/2026 (run
  41478280273) as três rotas da API administrativa renomeadas pelo Senado saíram como "Falha alheia à
  origem (defeito nosso)", com três idas inúteis cada: o `upstreamFetch` levanta o 404 de rota
  inexistente como `UpstreamError` local sem `cause`, e o `@sbissoli/mcp-live-source` arquiva erro sem
  origem como `alheio`. `scripts/contract/rota-sumida.ts` reclassifica esse 404 como
  `RotaSumiuNaFonteError` quando a fixture do spec está commitada (ela só existe porque a rota já
  respondeu), e o refresh passa `deriva` à retentativa e ao `Relatorio`: sai `::error title=Deriva de
  formato::`, em UMA ida, com a mensagem mandando conferir o `/v3/api-docs`. Spec novo sem fixture
  segue `alheio`. Provado ponta a ponta contra a fonte viva (spec `escritorios` apontado de propósito
  para a rota antiga: `FALHOU [respondeu] (838ms, 1 ida)`, `Deriva de formato`, fixture intacta) e em
  `tests/scripts/contract-refresh.test.ts` (5 casos, inclusive a noite de 02/11 reencenada).
- **Página da s7 que falha sempre não prende mais a varredura das encerradas** (só o job off-Worker
  `index-ideias.ts`; nada em `src/`, sem versão). Desde 30/10/2026 a página 951 da listagem das ideias
  encerradas sem apoio suficiente (s7) responde HTTP 500: medido, a causa é UMA ideia dela, a 133378, que
  o portal não consegue mais renderizar (o detalhe dela dá o mesmo 500, `AttributeError`; a vizinha
  133379 abre). Como a fatia da s7 só anda em sequência a partir do cursor, a página prendia o cursor
  `ideias-s7` em 950 todo dia, e as 184 páginas seguintes (~18 mil ideias) nunca eram percorridas.
  Decisão do dono (30/10): a página que falha em 3 dias distintos seguidos é pulada, o pulo é registrado
  e a fatia segue; a próxima volta tenta de novo, porque recomeça da página 1. A contagem fica em
  `ecidadania_detalhe_cursor` (`ideias-s7-falha`: página × dias × instante da última falha; zera quando a
  página volta a responder) e cada pulo vira uma linha `ideias-s7-pulo-p<N>` (com a volta em que pulou),
  sem migração. Dias, não runs: um dispatch manual no mesmo dia não acelera o pulo. Regra pura em
  `contarFalhaArquivo` (`ideias-incremental.ts`), com testes.
- **O `release.json` do dataset nasce com os DOIs, não com `PENDENTE`** (só o pipeline de release do
  dataset, off-Worker; nada em `src/` publicado, sem versão). O `release.json` publicado do
  `dataset-v1.0.0` diz `conceptDoi`/`versionDoi` = `10.5281/zenodo.PENDENTE`: o freeze gravava o
  manifesto (avulso e dentro do tarball) ANTES do passo do Zenodo, que só conhecia os DOIs depois do
  envio — e um release publicado não aceita troca de arquivo. Agora `release:zenodo` tem duas etapas:
  `--reserve` (antes do freeze) cria o rascunho, apaga os arquivos herdados da versão anterior (o
  `newversion` os copia; os nomes colidiriam no envio, defeito latente que nunca rodou) e devolve o
  concept-DOI e o version-DOI reservado; `--draft <id>` (depois) recusa enviar um `release.json` cujos
  DOIs não sejam os reservados daquele rascunho. `release-dataset.yml` reordenado (reserva → freeze
  com os DOIs → tarball → GitHub Release → envio). Lógica pura e testada em `src/dataset/release.ts`
  (`doisDaDeposicao`, `conferirDoisDoManifesto`; o placeholder, que tem forma de DOI, é recusado).
  O v1.0.0 fica como está (imutável); nota na entrada dele no `CHANGELOG-dataset.md`.

### Changed

- **Os jobs de eventos e de detalhe das ideias gravam em lotes e dizem onde estão** (só os jobs
  off-Worker e o workflow reutilizável; nada em `src/`, sem versão). É a extensão, decidida pelo dono em
  18/10/2026 e liberada pela prova de 20/10 (PR #143, consultas), aos dois laços que ainda acumulavam o
  chunk inteiro em memória e só gravavam no fim: uma falha no meio (portal fora, teto de tempo) jogava
  fora ~90 min de ideias ou ~1 h de eventos. Agora cada lote de 250 itens (`INGEST_IDEIAS_DETALHE_LOTE`,
  `INGEST_EVENTOS_LOTE`) sai em `out-<job>-lote-NNN.sql` e é aplicado na hora pelo `apply-d1.sh`, com o
  upsert do cursor na cauda do seu último arquivo — o run seguinte retoma do último lote gravado. A
  fatia dos eventos passa a ser lida em ordem de id (o cursor de cada lote é o maior id lido até ali,
  então um run interrompido não pula ninguém), e os comentários do lote vão no mesmo lote, antes dos
  eventos. **O vigia muda de lógica:** em vez de uma medição sobre o chunk inteiro no fim, mede as
  leituras de CADA lote antes de gravá-lo (mínimo de 50 guardados por campo, o `N_MINIMO` de
  `vigiarCampos`); lote reprovado não é gravado, o run para com `anomalo` e os anteriores ficam, com o
  cursor no fim do último gravado. Uma linha `[<job>][andamento]` por lote (lidos, gravados, ritmo,
  término previsto em UTC e Brasília, cursor), visível ao vivo na página do job. O passo final do
  workflow não reaplica os lotes: para o detalhe das ideias passa a aplicar só a linha de run de falha
  (`out-ideias-detalhe-[0-9]*.sql`); para eventos continua aplicando só `out-eventos.sql` (corpus da
  listagem + run row + cursor). Módulo puro `scripts/ingest-ecidadania/lotes.ts` (`fecharLote`,
  `LoteReprovadoError`) com teste `tests/scraper/ingest-lotes-eventos-ideias.test.ts`.

### Fixed

- **Contrato de `/legislacao/{codigo}` aceita norma sem indexação e fixa a amostra** (só o tier de
  contrato e o manifesto; sem versão). A primeira rodada do `contract-tests` depois da 3.21.2 (dispatch
  de 22/10/2026, 18:38 UTC) reprovou no tier "live": a lista `/legislacao/lista?tipo=LEI&ano=2024`
  veio em OUTRA ordem para o runner (primeiro item Lei 15.080, a LDO; de um laptop minutos depois,
  Lei 15.081), e o detalhe da 15.080 chegou naquele instante SEM o bloco `indexacao` — minutos depois,
  de outro endereço, veio com ele. O parser já tolera a ausência (`indexacao: null`, como a descrição
  da tool promete); o teste é que exigia a frase. Agora o teste trata `indexacao` como opcional (se
  presente, lista ou texto; o parser devolve texto ou `null`) e o manifesto fixa a amostra pela Lei
  15.081/2024 (a da fixture commitada) em vez de `docs[0]`, com recuo para o primeiro item só se a lei
  sumir da lista. Provado: recaptura ao vivo resolve o id 40035193 (15.081) e o tier passa. Junto,
  `@sbissoli/mcp-live-source` ^0.1.1: a linha do log do refresh passa a dizer quantas idas o script
  fez (`(36008ms, 3 idas)`), porque o motivo da origem conta as tentativas de UMA ida.
- **Contrato da CEAPS aceita valor negativo** (só o tier de contrato e a fixture; sem versão; PR #152).
  Mesma classe do item acima: a origem reordena a lista e a fixture guarda as 3 primeiras linhas. Em
  27/10/2026 elas vieram −2.991,74, −2.991,74 e 1.449,26, e as asserções `total > 0` (da amostra e de
  cada grupo) reprovaram sem deriva nenhuma. Valor negativo é dado real: em 2025, 90 de 23.826 linhas
  (74 de passagens aéreas, 16 de consultoria), −R$ 126.588,32 no total, nenhum senador com total ≤ 0
  no ano; em 2024, 58; em 2023, 69. As asserções passam a ser sem sinal (número finito), com os totais
  por grupo conciliados com as linhas (soma e contagem); a fixture com as duas negativas fica como
  regressão — o teste antigo reprova nela, o novo passa.

## [3.25.3] - 2026-11-02

Tudo o que mudou no pacote publicado desde a 3.25.2. Os itens "sem versão" do [Unreleased] acima
(jobs off-Worker, tier de contrato) não entram no pacote e seguem lá. Superfície inalterada (nomes,
descrições, enums e esquemas iguais; `surface.lock.json` não mudou).

### Fixed

- **Três rotas da API administrativa renomeadas pelo Senado** (entre 27/10 e 02/11/2026; as antigas
  passaram a dar 404 "rota inexistente" e as consultas quebraram no ar; PR #168). `senado_senadores_admin`:
  `tipo: 'auxilio-moradia'` lê `/senadores/auxilio-moradia-imoveis-funcionais` (era
  `/senadores/auxilio-moradia`) e `tipo: 'escritorios-apoio'` lê `/senadores/escritorios-apoio` (era
  `/senadores/escritorios`); `senado_pessoal_tabelas`: `tabela: 'estagiarios'` lê
  `/colaboradores/estagiarios` (era `/servidores/estagiarios`; as outras listas nominais seguem em
  `/servidores/`). Achado pelo contrato noturno de 02/11 (run 41478280273, rotulado "Falha alheia à
  origem" porque o 404 de rota inexistente é lido como caminho mal montado). Medido antes de trocar: a
  documentação da API (`/v3/api-docs`, 103 rotas) lista os nomes novos; as respostas novas têm a MESMA
  forma das fixtures de 27/10 (comparação recursiva das chaves), com 85, 81 e 486 registros; varredura de
  todas as rotas da API administrativa usadas em `src/` contra a documentação: só estas três faltavam.
  Manifesto do contrato, as três fixtures, a proveniência e o mapeamento de rotas do README/LEIA-ME
  atualizados. No ar desde o deploy de 02/11 (provado pela rota de uso próprio; contrato
  41480386000 verde); esta versão leva o conserto ao canal npm/stdio.

### Changed

- **Snapshot da árvore organizacional de 01/11/2026** (`src/data/estrutura-organizacional.ts`, gerado
  por `ingest:estrutura`; lido por `senado_estrutura_organizacional` e pelo filtro `subordinadasA` de
  `senado_servidores`): 821 → 820 unidades. Saem o Gabinete do Senador Rodrigo Pacheco (GSRPACHE) e o
  Escritório de Apoio Nº 01 dele; entra o Gabinete da Senadora Leany Lemos (GSLLEMOS).
- **Dependências** (PR #166): `@modelcontextprotocol/server` 2.3.1 → 2.4.0 no lock (a única de execução
  do pacote; a faixa `^2.0.0` não mudou); no Worker e no desenvolvimento, `agents` 0.30 → 0.32,
  `@modelcontextprotocol/client` 2.4.0, `@sbissoli/mcp-live-source` 0.5.0, `wrangler` 4.156.0 e
  `@cloudflare/workers-types`. Override `minimatch` ^11.0.1 sob `exceljs` (PR #164; só o pipeline do
  dataset, GHSA-g3hv-75wg-m249).
- **Deploy do Worker serializado** (PR #167): grupo de concorrência fixo `deploy-production`, depois
  que dois merges seguidos num servidor irmão deixaram código velho no ar (o deploy mais antigo
  terminou por último).

## [3.25.2] - 2026-10-30

### Fixed

- **`senado_reunioes_comissao`: dia cheio da agenda estourava o guarda de 5 MB.** Provado no ar
  após a 3.25.1: CCJ em 02/02–03/03/2026 voltou com 0 reuniões e 2 dias em `diasNaoLidos`
  (05/02 e 26/02), ambos "Resposta upstream excede o limite de 5 MB" — 7,7 MB e 6,8 MB. A entrada
  da 3.25.0 dizia "0,2–1,2 MB por dia": era uma amostra de 8 dias, e não vale para o dia cheio. A
  leitura de UM dia da agenda (`/comissao/agenda/{data}`, também em `senado_agenda_comissoes`) passa
  a usar o teto dos datasets grandes (20 MB): um dia é a menor unidade que a fonte serve e não se
  divide mais. Sem mudança de superfície.

## [3.25.1] - 2026-10-30

### Fixed

- **`senado_reunioes_comissao` perdia dias no ar para o NOSSO limitador.** Provado no ar logo
  após o deploy da 3.25.0: numa janela fria de 30 dias, 14 a 16 dias voltavam em `diasNaoLidos`. A
  causa, reproduzida localmente pelo mesmo caminho: as 4 leituras em paralelo esvaziam a rajada de 12
  do balde global em menos de 1 s, e o balde recusa na hora ("Taxa de requisições excedida") — 12 de
  30 dias, nenhum deles falha da fonte. A recusa do limitador do próprio servidor passa a ter tipo
  (`LimiteLocalError`, subclasse de `UpstreamError` com a mesma mensagem, status e classe), e a
  leitura em fatias (`lerFatias`, usada também por discursos, plenário e votações) espera a vez e
  tenta de novo (250 ms × tentativa, até 8) só nesse caso; falha da fonte continua saindo nomeada.
  Reproduzido de novo: 30 de 30 dias lidos, em ~3 s. Sem mudança de superfície.

## [3.25.0] - 2026-10-30

Janelas de período: o que o selo diz e o que a fonte entrega. Medido no ar em 30/10/2026, nas dez
tools que montam o `data_vintage` a partir de `dataInicio`/`dataFim`; sete decisões do dono, uma
por vez. Utilitário comum novo: `src/utils/janela.ts`.

### Fixed

- **`senado_reunioes_comissao` subcontava em silêncio.** A fonte documenta "Máximo de 30 dias" para
  `/comissao/agenda/{di}/{df}` e, acima disso, entrega só ~30 dias A PARTIR DO INÍCIO, com HTTP 200 e
  metadados sem aviso (01/08→até 01/09; 02/08→até 02/09; início em 01/01 = vazio até abril, porque
  janeiro é recesso). A CCJ saía com 0 reuniões em jan–jun e só a de 01/07 em jul–out. Agora a janela
  vai até 30 dias (acima disso, erro de contrato que diz o limite e manda dividir) e a agenda é lida
  UM DIA POR VEZ, em `/comissao/agenda/{data}` (0,2–1,2 MB por dia, sob o guarda de 5 MB; a mesma
  entrada de cache de `senado_agenda_comissoes`). Um dia que a fonte não entregar sai em
  `diasNaoLidos`, com `aviso`. Reuniões depois de hoje saem à parte, em `agendaPrevista` (`count`,
  `reunioes`, `aviso`): são previsão — em set/2026, 9 de 37 reuniões marcadas não ocorreram como
  previsto. A mesma reunião listada em dois dias conta uma vez. O filtro pela comissão criadora
  (`colegiadoCriador.sigla`) não mudou: estava certo.
- **`senado_discursos_senador` perdia discursos em silêncio acima de 1 ano.** A fonte guarda só os
  últimos 12 meses, contados do fim (2024–2026 voltava a partir de 11/11/2025; o senador 5672 tem 19
  discursos em 2024). Agora o período é lido um ano do calendário por vez e juntado; um ano que falhar
  sai em `periodosNaoLidos`, com `aviso`. O conselho da descrição ("desde o início do mandato") passa
  a valer.
- **`senado_discursos_senador` com `tipo=apartes` ignorava o período.** A fonte devolve o histórico
  inteiro qualquer que seja a janela (um aparte de 2021 numa consulta de 2024–2026, com o selo dizendo
  2024–2026). Com período, a tool agora mantém só os apartes dentro dele; sem período, segue trazendo
  o histórico inteiro.
- **Janela invertida (fim antes do início) passava calada.** Em 9 das 10 tools voltava lista vazia,
  com o selo repetindo a janela invertida; em `senado_discursos_plenario`, um 400 genérico da fonte.
  Agora é recusada antes de ir à fonte, com erro de contrato que mostra as duas datas, em
  `senado_reunioes_comissao`, `senado_discursos_senador`, `senado_discursos_plenario`,
  `senado_buscar_materias`, `senado_search_processos`, `senado_processo_detalhe`,
  `senado_votacoes_senador`, `senado_votacao_comissao`, `senado_search_votacoes`,
  `senado_orientacao_bancada` e na agenda do Congresso (`senado_agenda_plenario`, `escopo=cn`).
- **Limites da fonte que viravam erro genérico.** `senado_discursos_plenario` (a fonte recusa mais de
  1 mês: fim ≤ início + 1 mês) passa a ler um mês do calendário por vez; `senado_search_votacoes` e
  `senado_votacoes_senador` (`/votacao` recusa mais de 1 ano), um ano por vez — fatia que falhar sai em
  `periodosNaoLidos`. Emendas (`senado_processo_detalhe`, `secao=emendas`) acima de 1 ano são
  recusadas antes da fonte, com o limite e como dividir: um ano de emendas já pesa ~5 MB.
- **`senado_resultado_plenario` e `senado_agenda_plenario` com `escopo=mes` carimbavam um dia** para
  uma leitura do mês inteiro; agora o selo é o mês (`AAAA-MM`).

### Changed

- **Selo de período (`data_vintage`) em ISO e cortado em hoje.** Formato único `AAAA-MM-DD/AAAA-MM-DD`
  (reuniões de comissão, discursos e orientação de bancada saíam `AAAAMMDD/AAAAMMDD`; datas únicas
  também em ISO). Nas tools de coisas já acontecidas, um fim no futuro não entra mais no selo: ele
  para em hoje e diz o pedido — `2026-09-01/2026-10-30 (pedido até 2027-12-31)`; a consulta à fonte
  não muda. A agenda do plenário, que é por natureza futura, não é cortada.
- **Aviso de lista cortada pelo `limite` diz o que foi entregue** (`senado_buscar_materias`,
  `senado_search_processos`, `senado_processo_detalhe`). O selo continua a janela consultada (é dela
  o `total`); o aviso diz o período entregue — "os mais recentes, de 23/04/2026 a 29/10/2026" —
  SÓ quando a lista inteira está em ordem de data (medido na lista, não presumido da fonte), e marca o
  dia de fronteira cortado no meio. Fora de ordem, diz que as entregues não cobrem um trecho contínuo.
- **Superfície:** descrições de `senado_reunioes_comissao` (limite de 30 dias, leitura dia a dia,
  `agendaPrevista`, `diasNaoLidos`) e `senado_discursos_senador` (`periodosNaoLidos`, apartes com
  período), e a descrição do parâmetro `dataFim` de `senado_reunioes_comissao`; é toda a diferença do
  dump stdio contra a 3.24.0.

## [3.24.0] - 2026-10-30

### Fixed

- **`senado_listar_senadores`: o filtro `emExercicio` passa a filtrar.** Ele era declarado (padrão
  `true`), mas não mudava a lista lida: `emExercicio: false` devolvia os mesmos 81 senadores em
  exercício. Decisão do dono (30/10/2026): fazê-lo funcionar, em vez de tirá-lo (os esquemas são
  estritos, e tirar faria falhar toda chamada que ainda o manda). "Em exercício" é a situação de HOJE.
  Sem `legislatura`, `true` (padrão) lê `/senador/lista/atual` e `false` lê `/senador/afastados`, a
  mesma lista e a mesma entrada de cache de `senado_senadores_afastados` (medido 30/10: 81 e 44
  pessoas, sem ninguém nas duas; os 44 são 11 titulares licenciados e 33 suplentes fora da vaga). Com
  `legislatura`, omitido continua trazendo a legislatura inteira, e `true`/`false` filtra cruzando-a
  com a lista atual. **Mudança de superfície:** o parâmetro perde o `default: true` do esquema (o
  padrão sem `legislatura` continua `true`, agora dito na descrição), e a descrição da ferramenta e a
  do parâmetro mudam. É a única diferença no dump `--stdio` contra a 3.23.0.
- **O campo `emExercicio` de cada senador da lista deixa de sair `true` para todos.** O leitor buscava
  `DescricaoParticipacao`/`DataFim` no topo do registro, onde a fonte nunca os põe (a participação
  fica dentro de `Mandato` e só diz titular/suplente). Na lista atual o erro acertava por acaso; com
  `legislatura: 57`, os 163 suplentes saíam como em exercício. O campo agora vem da lista oficial lida
  (atual → `true`, afastados → `false`) ou, com `legislatura`, do cruzamento com a lista atual. Nesse
  caso a proveniência registra `/senador/lista/atual` como sub-fonte do campo e marca o bloco como
  derivado (nota `NOTA_DERIVACAO_EM_EXERCICIO`). O teste de contrato passa a reprovar a fixture que
  trouxer a participação no topo.

## [3.23.0] - 2026-10-27

MINOR porque a superfície publicada muda: o `outputSchema` comum das 69 tools ganha duas descrições
(`surface.lock.json`, `server.json` e `lhm.plugin.json` regravados). Nenhum campo, tipo ou valor muda.

### Fixed

- **As duas propriedades de topo do envelope de saída passam a ter `description`.** O mcpscore 1.29
  acrescentou a regra `tools_output_properties_documented` (LOW, 1 ponto): toda propriedade de topo do
  `outputSchema` precisa de descrição não vazia. O envelope comum não descrevia `provenance` nem
  `attribution`, e como as 69 tools anunciam o mesmo schema a regra contou 138 propriedades sem
  descrição; produção caiu para 206/207. Agora `provenance` descreve o bloco concise do contrato
  (chaves, `retrieval` como diagnóstico da ida à origem ou `null`, lista de blocos no `search`) e
  `attribution` diz o que ela é: a lista das `source_url` distintas dos blocos, para linkar a citação
  — não um texto de crédito. Descritas uma vez só, no envelope de `src/server.ts`; o bloco continua o
  schema importado do `@sbissoli/mcp-provenance`, sem transcrição. `tests/output-contract.test.ts`
  passa a exigir descrição em toda propriedade de topo. Medido no stdio: a regra passa e nenhuma outra
  reprova.

## [3.22.0] - 2026-10-27

Primeira publicação desde a 3.21.1: leva também a 3.21.2 (abaixo), numerada e nunca publicada.
Esta mudança saiu numerada como 3.21.3 no PR #153 e foi para o ar no Worker com esse número, mas a
regra deste arquivo é MINOR quando a superfície publicada muda, e uma descrição de tool é superfície;
a 3.21.3 nunca foi publicada no npm nem no registro, e o número certo é este.

### Changed

- **`senado_ceaps` avisa que a fonte publica valores negativos.** A descrição não dizia, e a
  estatística sem agrupamento devolvia −2.991,74 como mínimo e no `bottom`, que um assistente leria
  como erro ou como "a menor despesa". Agora a descrição diz que existem lançamentos negativos sem
  rótulo próprio na fonte (a maioria em passagens aéreas, com jeito de crédito ou estorno — a fonte
  não os nomeia), que eles entram nas somas e totais como desconto e onde aparecem nas estatísticas.
  Medido no ano de 2025: 90 de 23.826 linhas. Só texto: nenhum cálculo mudou. Superfície: muda a
  descrição de uma tool; `surface.lock.json` e `server.json` regravados.

## [3.21.2] - 2026-10-22

### Fixed

- **Fonte fora do ar não é deriva (contrato noturno).** Em 22/10/2026 o job `contract-tests` ficou
  vermelho três vezes porque UM endpoint (vídeos da taquigrafia) respondeu 502 nas três tentativas,
  com os outros 63 capturados; o painel do portfólio abriu "a fonte mudou". A causa: o classificador
  local lia o erro TRADUZIDO, cujo `transport` é falso num 5xx, então o 502 contava como "chegou
  resposta" (falha genérica, `exit 1`) e ainda ZERAVA o disjuntor — uma noite de 502 em tudo
  caminhava o manifesto inteiro até o teto de 30 min. Agora o `UpstreamError` local carrega o erro do
  pacote em `cause` (corpo vazio e JSON inválido ganham uma causa `malformed_body` sintética), e o
  script relata pelo repórter do portfólio, `@sbissoli/mcp-live-source` 0.1.0 (extraído deste
  `outage.ts`, que sai): veredito pelo `kind` da origem, disjuntor em que 5xx/429 contam,
  retentativa que não repete dependência nem 404, e a política decidida pelo dono — só fonte fora
  (com ≥ 1 captura) = **verde** com `::warning title=Fonte indisponível::<specs>` e resumo
  "deriva NÃO medida em N"; nada respondeu = `exit 3`; 404/4xx, corpo inesperado persistente ou
  defeito nosso = `exit 1` rotulado. O YAML deixa de escrever o resumo (o script escreve, pelo
  `$GITHUB_STEP_SUMMARY`); o retry automático segue só em `failure`. `mcp-upstream` ^0.5.1
  (`entregaDaOrigem` segue `cause`). Teste `tests/scripts/contract-refresh.test.ts` reescrito sobre
  a costura que este repositório possui (todo `kind` traduzido lê o veredito certo; o caso de 22/10
  sai 0 com o aviso nomeando a spec; nada respondeu sai 3 na 5ª). Provado em rodada local
  (`tsx` com o build do pacote): 1 de 3 capturadas, duas em timeout, saída 0, aviso e resumo
  escritos. Superfície intacta (`surface.lock.json` não muda). Política documentada em
  `docs/contract-tests.pt-BR.md`.

- **Consultas encerradas também recebem a autoria** (só o job diário; sem versão). A listagem do
  portal só traz consultas em tramitação, e o detalhe era buscado só para as consultas da listagem:
  uma consulta que encerrava antes de ser lida (fila acima do teto por execução, leitura que falhou,
  um conserto futuro de leitor) nunca mais era lida. Medido em 18/10/2026 depois do primeiro run da
  3.21.1: 390 das 455 encerradas sem autoria, e a página publica o autor (12 de 12 amostradas). As
  guardadas fora da listagem sem autoria agora entram na mesma fila, depois das abertas e dentro do
  teto, pela etapa que já tratava as encerradas (`selectNaoListadasSemDetalhe` + `buildRestatusRecords`
  com os detalhes: um registro só quando a situação e a autoria mudam juntas; leitura vazia não apaga
  nem gera versão).

### Changed

- **Job das consultas grava o detalhe em lotes e diz onde está** (só o job; sem versão). Até aqui o job
  acumulava as leituras de detalhe em memória e só gravava no fim: uma falha no meio (portal fora, teto
  de tempo, erro inesperado) perdia tudo, e o run de 18/10/2026 (3.000 detalhes, 2 h 23) passou inteiro
  sem uma linha de andamento. Agora, a cada 250 detalhes, o lote vai para o D1 pelo `apply-d1.sh`
  (mesmas retentativas) e o log mostra uma linha `[consultas][andamento]` com quantas foram lidas e
  gravadas, o ritmo medido e o término previsto em UTC e em Brasília (visível ao vivo na página do
  job). O run seguinte relê o D1 e não busca de novo o que já gravou. Para nenhum lote gravar antes
  das travas, o piso catastrófico passou para antes do detalhe (só depende do tamanho da listagem). Os
  lotes e a gravação final montam o registro pela mesma função (`registroConsultaListada`), então o que
  um lote gravou não vira segunda versão no histórico; a troca de situação das encerradas é decidida
  antes, para sair no mesmo registro. O run row continua sendo só o da gravação final. Provado em
  18/10/2026 com o job real em tamanho mínimo (6 detalhes, lotes de 3): 2 lotes aplicados, 6 autorias
  no D1, gravação final sem repetir as 6.

## [3.21.1] - 2026-10-18

Autoria das consultas presa e relator que a fonte não publica. Medido em 18/10/2026 no corpus das
consultas: 4.780 das 8.145 consultas estavam sem `autoria`, embora a página de detalhe a publique
(42 de 42 páginas reais amostradas, de anos e situações diferentes); e `relator` estava vazio em
100%: 0 de 8.145 consultas e 0 de 40.548 versões do histórico. Na mesma amostra a página publica
só "Autoria" e "Ementa"; o rótulo de relatoria não existe. PATCH: nenhum campo muda de tipo ou de
nulidade.

### Fixed

- **Autoria das consultas volta a ser lida**: o job diário decidia que uma consulta "já foi
  enriquecida" pela presença da CHAVE `autoria` no payload, mas o builder canônico sempre grava a
  chave, mesmo `null`. As consultas que ficaram fora do teto do primeiro backfill (3.000 por
  execução), e as que nasceram pelo splice de 2 h, entraram com `"autoria":null` e nunca mais foram
  relidas (o log contava "pendentes no total: 9"). O critério agora é o VALOR (`consultaPrecisaDetalhe`):
  sem autoria, a consulta volta à fila, respeitando o teto por execução; uma falha de leitura também
  fica pendente para o dia seguinte. A autoria lida segue imutável.

### Changed

- `senado_ecidadania_obter_consulta`: a descrição diz que `relator` vem `null` porque a página da
  consulta não publica relatoria, e aponta `senado_obter_materia` (mesmo número) para o relator da
  matéria, que vem da API legislativa. O campo continua no formato.
- Dicionário do dataset: `relator` documentado como sempre null pela fonte (não significa matéria
  sem relator); `autoria` ganha a ressalva das linhas que ficaram vazias até a 3.21.0.
- O teste do leitor da página de consulta passa a conferir os valores da página real (autoria lida,
  relator null), e não só a existência das chaves; o HTML sintético com "Relatora:" fica marcado
  como tal.

## [3.21.0] - 2026-10-18

O corpus passa a guardar em que projetos a ideia foi transformada. Até aqui o projeto (PL, PEC,
Indicação…) só aparecia na consulta ao vivo de uma ideia; o banco que alimenta
`senado_ecidadania_listar_ideias` e o dataset guardava só `plConvertido`, que, apesar do nome,
traz desde a 3.20.0 a Sugestão gerada na CDH ("SUG 12/2017"), e não o projeto de lei. Medido em
18/10/2026 nas 119.198 ideias: 278 tinham `plConvertido`; 267 eram Sugestões, 7 projetos e 4 lixo
com ano impossível ("PL 1/0674"), sobras do leitor anterior a 12/10. MINOR: um campo novo,
aditivo; nenhum campo existente muda de tipo ou de nulidade.

### Added

- **`proposicoes` no corpus das ideias**: a lista das proposições da linha do tempo, na ordem
  dela, com o mesmo formato da consulta ao vivo (tipo, número, ano, quem transformou, parlamentar e
  UF, data, link). Uma ideia pode ter várias (até 3 medidas). O campo fica ausente até o backfill
  diário de detalhe ler a ideia; `[]` = lida, sem proposição. A chave ausente, e não `null`, mantém
  byte-idêntico o payload das linhas ainda não lidas, então o `_history` não ganha 119 mil versões
  de uma vez.
- `mesclarLista`: lista vazia lida conta como "lida, nenhuma", mas nunca apaga uma lista guardada
  com itens (mesma regra de `mesclarCampo`). O vigia por campo passa a conferir `proposicoes`.
- Texto oficial das proposições (nome do parlamentar e do tipo) passa pela sanitização silenciosa,
  na listagem e no detalhe ao vivo.

### Changed

- Dicionário do dataset e descrição de `senado_ecidadania_listar_ideias`: `plConvertido` é a
  Sugestão, não o projeto; `proposicoes` documentado. O dicionário gerado
  (`docs/dataset-dictionary.md`) estava defasado desde a 3.20.0 e foi regenerado.

## [3.20.1] - 2026-10-18

O autor de ideia que mora fora do país deixa de sair sem localidade. A página da ideia escreve
"Ideia proposta por NOME (Exterior)", mas o leitor só aceitava uma sigla de duas letras no
parêntese: o "(Exterior)" ficava fora e o nome se esticava até engoli-lo. Na tool, o texto aparecia
colado ao nome; no corpus, em que o nome é descartado, a localidade sumia e `autorUf` ficava `null`.
O corpus nunca guardou "Exterior". Medido em 18/10/2026 nas 2.968 ideias gravadas sem UF: o
parêntese só traz as 27 siglas ou "Exterior" (26 ideias); 176 páginas não publicam localidade
nenhuma. PATCH: o campo mantém tipo e nulidade; só a descrição de
`senado_ecidadania_listar_ideias` mudou (`surface.lock.json` regravado).

### Fixed

- **`autorUf` guarda a localidade como o portal a publica**: uma das 27 siglas ou "Exterior";
  parêntese vazio continua `null`. Qualquer outro valor torna a página "fora do molde": nada é
  gravado, e o vigia por campo a conta, em vez de um valor desconhecido entrar no corpus.
- **O nome do autor em `senado_ecidadania_obter_ideia` sai limpo**, sem o "(Exterior)" colado.
- Dicionário do dataset (`autorUf`) e descrição de `senado_ecidadania_listar_ideias` dizem que o
  campo nem sempre é uma UF.

## [3.20.0] - 2026-10-18

O detalhe das ideias legislativas volta a ser lido. Em 12/10/2026 o portal redesenhou a página da
ideia: a seção "Situação da Ideia" virou uma "Linha do Tempo" de acontecimentos datados. Desde
então, `senado_ecidadania_obter_ideia` devolvia sempre `status: "aberta"` e uma data qualquer da
página, e a coleta diária não reconhecia a situação de nenhuma ideia que saía das listas vivas.
Esta versão junta a recuperação inteira: a listagem volta a ser lida (#131), a leitura vazia deixa
de apagar valor guardado (#133), os valores apagados são restaurados do histórico (#134), e o leitor
novo da página (#132) passa a servir a tool, a coleta das transições e o crawler de detalhe (A4).
MINOR porque é aditiva: os campos que já existiam mantêm tipo e não-nulidade, e só as descrições de
`senado_ecidadania_listar_ideias` e `senado_ecidadania_obter_ideia` mudaram (`surface.lock.json`
regravado). Dump da superfície (stdio da 3.20.0 contra a produção na 3.19.0): só essas duas
descrições diferem; as outras 67 tools, os 4 prompts e os 5 resources são idênticos.

### Changed

- **`senado_ecidadania_obter_ideia` lê a página redesenhada** (`lerIdeiaDetalhe`). Campos que já
  existiam: `status` agora é a categoria do portal guardada no corpus (o bucket da listagem em que
  a ideia aparece) e, para ideia fora do corpus, é classificado pela linha do tempo, caso em que a
  proveniência sai `derived` com nota própria (`NOTA_DERIVACAO_STATUS_IDEIA`) e o campo novo
  `origemStatus` diz de onde veio; `dataPublicacao` volta a ser a data limite (era a primeira data
  qualquer da página); `autor` é "NOME (UF)", como o portal publica; `dataEncerramento`, sempre
  `null` até aqui, traz o fim do período de apoio quando encerrado; `plConvertido` é a Sugestão
  gerada ("SUG n/ano"). `descricao`, `apoios` e `status` continuam não nulos (`""`, `0` com aviso, e
  a classificação pela linha do tempo, respectivamente). A situação no corpus é lida a cada chamada
  e entra como sub-fonte da proveniência. A chave de cache passa a `ecidadania_ideia_v2`.
- **Transições das ideias pelo leitor novo** (`scripts/ingest-ecidadania/index-ideias.ts`). A ideia
  `aberta` que sai das listas vivas tem a página lida pelo leitor novo; o status é a categoria da
  listagem quando a ideia aparece na fatia da situação 7 da mesma rodada e, só na falta dela, o
  derivado da linha do tempo (`statusDaTransicao`: o derivado nunca sobrescreve uma categoria
  publicada). O log conta as duas origens (`status da listagem: n; status da linha do tempo: n`).
  Página fora do molde conta como não reconhecida, entra no vigia como leitura vazia e não grava.
- **Crawler de detalhe das ideias pelo leitor novo** (`index-ideias-detalhe.ts`; o workflow segue
  desligado). Com isso o leitor antigo (`parseIdeiaDetalheCorpus`, `extractSituacaoIdeia`,
  `statusFromSituacaoIdeia`, o `obterIdeiaInternal` por regex) sai do código.
- **Descrição de `senado_ecidadania_listar_ideias`** diz quais situações do portal caem em cada
  `status` (`aberta` = "Aberta", "Na comissão", "Aguardando envio à CDH"; `encerrada` = "Encerrada –
  sem apoio suficiente", "Não acatada"; `convertida` = "Transformada em proposição") e aponta
  `dataProposta` em `obter_ideia` como a data real de proposição. O `avisoDatas` da lista diz o mesmo.

### Added

- **Campos novos em `senado_ecidadania_obter_ideia`**, todos copiados da linha do tempo:
  `autorNome`, `autorUf`, `dataProposta` (a data em que a ideia foi proposta, publicada pela fonte;
  `dataCriacaoEstimada` fica por compatibilidade), `prazoApoios`, `dataMeta`, `meta`, `sugestao`,
  `decisaoCdh`, `encerramento`, `oficina`, `proposicoes` (cada proposição em que a ideia virou, pela
  CDH ou adotada por senador(a) ou deputado(a)), `linhaDoTempo` e `avisos`. O texto de cidadão
  (`autorNome`, o `texto` de cada acontecimento e os avisos) é demarcado como os demais.
- **Leitor da página de detalhe redesenhada das ideias** (`src/scraper/ideia-detalhe.ts`,
  `lerIdeiaDetalhe`). Em 12/10/2026 a página `visualizacaoideia` trocou a seção "Situação da
  Ideia" por uma "Linha do Tempo" de acontecimentos datados. O leitor novo classifica cada item
  num vocabulário FECHADO de dez tipos, medido em 340 ideias de 2013 a 2026 (proposta, prazo,
  oficina legislativa, meta de 20 mil, período encerrado, Sugestão, decisão da CDH com e sem
  proposição, adoção por senador(a) ou deputado(a), transformação sem autor). Dele saem as etapas
  datadas, as proposições (quem transformou, parlamentar e UF, sigla, nome, número, ano,
  complemento, link), a oficina e o nome e a UF do autor como o portal publica. Um item fora do
  vocabulário é copiado verbatim com aviso. Deriva parcial (item reconhecido sem os seus campos)
  ou segunda Sugestão ou decisão da CDH lança `IdeiaDetalheForaDoMoldeError`, em vez de gravar um
  campo adivinhado. Ligado nesta versão à tool, às transições e ao crawler de detalhe (A4, acima). Testes sobre 20 capturas reais, uma
  por caminho, mais a página de ideia removida.
- **`statusDaLinhaDoTempo`** (`src/scraper/ideia-detalhe.ts`): classificação da situação pela linha
  do tempo, medida sobre 336 ideias com categoria conhecida; acerta 335. A divergência é
  irredutível: 103929 e 136304 têm a mesma linha do tempo, e o portal as classificou de forma
  diferente. Por isso a categoria da listagem sempre prevalece.

### Fixed

- **UFs e datas das ideias apagadas desde 12/10 restauradas do histórico** (#134, script único
  `restaurar-ideias-a3.ts`, aplicado em 18/10/2026 no D1 de produção): `autorUf` vazio de 24.242
  para 2.977 e `dataPublicacao` vazia de 23.189 para 1.654; o que sobra vazio nunca teve valor no
  histórico.

- **Ingestão das ideias do e-Cidadania parada de 12 a 17/10/2026.** Em 12/10 o portal trocou a
  marcação da listagem `pesquisaideia` (`<article class="resumo-ideia">` → `<li>`, título em
  `<h4>`, apoios em `span.contabilizacao` "N apoios confirmados"); o parser achava 0 itens em
  páginas de tamanho normal e o gate do crawl vivo, corretamente, recusou gravar — seis runs
  diários falharam e o cursor da situação 7 ficou parado. O parser agora divide os blocos pela
  classe, não pela tag, e lê as duas formas (fixture real de cada uma). Deriva PARCIAL também
  passa a falhar alto: um bloco com id mas sem título ou sem contagem lança erro (→ retry →
  falha de página → gate), em vez de gravar título vazio e 0 apoios. `src/dataset/schema.ts`
  e o dicionário do dataset descrevem a origem nova dos campos `titulo` e `apoios`.
- **Leitura vazia nunca mais apaga valor guardado no corpus do e-Cidadania.** O crawler de detalhe
  das ideias gravava `detail ? detail.x : prev.x`: uma página lida com sucesso mas com o campo
  vazio substituía o valor guardado. Com a página redesenhada de 12/10/2026, isso apagou 21.265
  UFs e 21.535 datas em cinco dias, com o workflow verde (medido no `ecidadania_history`: de 01/09 a
  12/10 nenhum campo preenchido virou null; de 13/10 em diante, 98–99% por rodada). Agora todos os
  escritores do corpus passam cada campo por uma regra só, `mesclarCampo` (`src/scraper/mesclar.ts`):
  leitura vazia mantém o valor guardado, e apagar exige pedido explícito com motivo. Os escritores
  cobertos: crawler de detalhe e crawl do corpus das ideias (listagem, transições, fatia do arquivo),
  splice de 2 h das três entidades, ingestão de consultas e enriquecimento de eventos. Esse último
  também apagava os seis campos de detalhe quando o fetch falhava, e trocava a contagem canônica de
  comentários pela da listagem, que é a degradada. Contagem ausente deixou de virar 0: um destaque
  REST sem `apoiamentos` ou sem placar, ou um bloco da listagem de consultas sem o gráfico de votos,
  agora dá `null` (`lerBrNum`), e o valor guardado fica.
- **Vigia de taxa de leitura por campo em cada rodada.** A mesclagem impede o apagão, mas também
  esconderia a deriva, porque o valor velho fica no lugar. Por isso cada job agora mede, por campo,
  quantos dos valores que o corpus já tinha a leitura desta rodada ainda trouxe. Se essa taxa fica
  abaixo de 90% com pelo menos 50 valores guardados, o job reprova a rodada (`anomalo`, nada gravado;
  no detalhe, o cursor também não avança). O limiar vem da medição: retenção de 100% no regime são
  das ideias, de 1% a 2% na quebra de 12/10 e de 96% ou mais nos eventos ao longo de todo o
  histórico. Nas transições das ideias, a reprovação descarta só a fase, porque as fases 2 e 3
  nunca bloqueiam o crawl vivo; até o leitor novo ser ligado (nesta versão), ela disparava ali todo dia, no log. O
  vigia não cobre o splice de 2 h, que lê uns 5 itens e fica abaixo do mínimo de 50.


## [3.19.0] - 2026-10-15

A marca de cálculo do contrato 1.3 deixa de valer só para os modos `estatisticas` e passa a
cobrir TODA resposta em que o servidor calcula em vez de copiar. Na 3.18.5, a soma da CEAPS
(`valorTotal`, e o modo `por-senador`, que é o padrão), os agregados da execução orçamentária
(o `por-ano`, também padrão), o `bruto` das remunerações e os percentuais do e-Cidadania saíam
com cara de número da fonte. MINOR porque a descrição de `senado_votacao_comissao` mudou
(`surface.lock.json` regravado).

### Changed

- **`derived` + `derivation_note` na classe inteira**, com uma nota em português por TIPO de
  cálculo (o rodapé ganha a linha "Valores calculados pelo servidor…" com ela):
  - somas, contagens e médias por grupo: `senado_ceaps` fora de `estatisticas` (todo modo leva
    o `valorTotal` somado), `senado_execucao_orcamentaria` nos modos agregados (receitas e
    despesas; `detalhe` fica sem a marca), `senado_remuneracoes_servidores` `modo=resumo`
    (nota das somas + a do bruto), `senado_horas_extras` fora de `estatisticas`
    (`valorTotal`), `senado_distribuicao_materias` `tipo=relatoria` (a fonte manda uma linha
    por parlamentar e unidade; `autoria` é o número da fonte), `senado_tabelas_referencia`
    `partidos` e `ufs`, `senado_ecidadania_consultas_votos` (totais nacionais somados das
    linhas por UF do CSV);
  - o `bruto` das remunerações (`modo=detalhe`), soma das sete verbas;
  - `senado_servidores` com `subordinadasA`: atribuição de cada lotação ao organograma e a
    contagem, um piso;
  - placar contado dos votos nominais, só quando a fonte não publica o total: votação aberta
    no plenário (`senado_obter_votacao`, `senado_votos_materia`, `senado_search_votacoes`; a
    marca sai quando algum item da resposta foi contado) e votação de comissão sem totais;
  - e-Cidadania: percentuais (e o total, quando a fonte não o traz) em
    `senado_ecidadania_listar_consultas` e `senado_ecidadania_obter_consulta`; consenso,
    polarização e ordem por participação em `senado_ecidadania_consultas_analise` e
    `senado_ecidadania_sugerir_tema_enquete`; a data de criação estimada em
    `senado_ecidadania_listar_ideias` e `senado_ecidadania_obter_ideia`;
  - período e datas da legislatura atual (`senado_tabelas_referencia`), com nota própria
    quando a fonte não informa o número e o servidor assume a 57ª.
  
  Fica sem a marca o que é número da fonte: listas cruas, o `detalhe` da execução, placares
  publicados, a contagem de registros devolvidos.

### Fixed

- **`senado_votacao_comissao` passa a copiar o placar que a fonte publica**
  (`TotalVotosSim`/`TotalVotosNao`/`TotalVotosAbstencao`) em vez de recontar sempre os votos.
  Medido ao vivo na CCJ em 15/10/2026: as 395 votações trazem os totais, e em 5 a recontagem
  saía diferente (a lista nominal vem repetida em duas, 24/25 contra 12/13 publicados; em três
  há um voto "A" que a fonte não conta como abstenção). A recontagem fica só para a votação
  sem totais, marcada com `placarComputado: true` e com `derived`. A descrição da tool, que
  dizia "totais computados dos votos", foi corrigida.

## [3.18.5] - 2026-10-15

Tempo 2 do contrato de proveniência 1.3: o que a 3.17.0 passou a ACEITAR no esquema
passa a SAIR nas respostas, como manda o rollout em dois tempos. O `tools/list` não muda
(`surface.lock.json` idêntico).

### Changed

- **O servidor emite o contrato 1.3.** O bloco `concise` leva `revision` em toda resposta
  (`current` em todas as fontes; nas fontes administrativa e orçamentária, a nota de que o
  Senado pode corrigir o dado publicado, a mesma frase das instructions). Nenhuma fonte do
  Senado publica aviso junto com o dado, então `notices` não sai; o rodapé de texto do caso
  comum não muda.
- **Os modos `estatisticas` dizem que são cálculo do servidor.** Em
  `senado_remuneracoes_servidores`, `senado_horas_extras`, `senado_ceaps`,
  `senado_execucao_orcamentaria` e `senado_suprimento_fundos`, o bloco leva `derived: true`
  + `derivation_note` fixa (distribuição, agregados e rankings computados pelo servidor; os
  valores individuais seguem os do Senado), e o rodapé ganha a linha "Valores calculados
  pelo servidor…". Nos atos de concessão com nomes, a marca vem por cima das sub-fontes, que
  ficam como estavam. Fora desses modos, `derived` fica ausente.

### Documentation

- README e LEIA-ME: a tabela do bloco `concise` passa a listar todas as chaves do contrato
  1.3 (`retrieval`, `field_sources`, `derived`/`derivation_note`, `revision`).

## [3.18.4] - 2026-10-14

### Fixed

- **O corpo da resposta não tinha prazo.** As idas à API do Senado (`upstreamFetch`) e ao
  e-Cidadania (`fetchPage`, `fetchEcidadaniaJson`) usam o `@sbissoli/mcp-upstream` no modo
  `response`, que desarma o cronômetro quando chegam os CABEÇALHOS. O corpo, lido depois
  aqui, ficava sem prazo nenhum: uma fonte que mandasse os cabeçalhos e travasse no corpo
  pendurava a chamada (e o cron do e-Cidadania) até o Worker morrer. Agora `PrazoDoCorpo`
  lê o corpo sob o que sobra do orçamento de 10 s da ida (cabeçalhos + corpo, como o
  cabeçalho do módulo sempre disse), inclusive o corpo do 404 que separa rota inexistente
  de chave ausente. Estourado, sai o MESMO erro de timeout de antes (504, `retryable`,
  `transport`; no e-Cidadania, "timeout (10s) ao acessar …"). O sinal só é abortado depois
  dos cabeçalhos, então a classificação e a contagem do `retrieval` feitas pelo pacote não
  mudam. Achado em 13/10/2026 numa varredura dos irmãos, ao subir o nock do
  `medical-terminologies-mcp`. Superfície inalterada.

## [3.18.3] - 2026-10-13

### Fixed

- **Lista do e-Cidadania buscada ao vivo saía com o instante do corpus velho.** Quando o
  corpus em D1 está vazio, indisponível ou desatualizado, `resolveList` cai na raspagem ao
  vivo do portal (`meta.fonte: "ao-vivo"`), mas repassava em `meta.lastScrapedAt` o instante
  que tinha acabado de ler do D1 — o do corpus velho, ou `null` com o D1 vazio. As listas
  (`provLista`) e as sub-fontes de `senado_ecidadania_obter_evento` e
  `senado_ecidadania_sugerir_tema_enquete` leem esse campo, então a proveniência dizia que o
  dado recém-raspado era tão velho quanto o corpus (ou não dizia instante nenhum); o `meta`
  devolvido ao cliente dizia o mesmo. Agora a busca ao vivo carimba o instante da raspagem.
  Lista ao vivo VAZIA não carimba nada (`null`): nada foi extraído — e o caminho "ao vivo" do
  acervo de votos (`senado_ecidadania_consultas_votos`) é um `[]` sem rede. Conserto na
  origem (`src/scraper/store.ts`), não em cada tool. Superfície inalterada.

## [3.18.2] - 2026-10-13

### Fixed

- **Cinco tools fundiam um campo lido de uma 2ª fonte e descartavam o instante dessa
  leitura.** O `retrieved_at` do bloco saía o da 1ª leitura, e quando a 2ª estava em cache
  havia mais tempo o bloco dizia que o campo era mais novo do que era (a lib não tinha como
  reclamar: nenhuma sub-fonte era declarada). Agora cada uma declara as duas leituras em
  `field_sources` e o topo é o mais antigo (contrato §3, derivado pelo adaptador):
  - `senado_obter_senador` e o `fetch` `senador:` do Deep Research — `mandatos` e
    `emExercicio` vêm de `/senador/{codigo}/mandatos`, outra entrada de cache;
  - `senado_reunioes_comissao` com janela que cruza o ano — um recorte por ano, e o topo
    era sempre o do 1º;
  - `senado_suprimento_fundos` com `estatisticas` em `atos-concessao` — os nomes dos
    beneficiários vêm do cadastro `/supridos/{ano}`;
  - `senado_ecidadania_obter_evento` — `comentarios` vem do corpus em D1;
  - `senado_ecidadania_sugerir_tema_enquete` — o instante do corpus de ideias era ignorado.
- **`served_from_cache` saía `null` em toda sub-fonte.** A camada de cache já sabia
  (`fromCache`); agora cada sub-fonte lida por ela diz `true`/`false`, inclusive nas duas
  tools que já fundiam leituras (`senado_obter_materia` detalhe, `senado_servidores` com
  `subordinadasA`). Snapshot embutido e corpus do D1 seguem `null` — não são cache.

### Documentation

- A regra decidida em 13/10/2026: só é sub-fonte a leitura que vira campo da resposta;
  leitura só de resolução ou checagem (sigla → código, confirmação do pai) fica de fora,
  para que uma tabela de siglas em cache não faça a resposta inteira parecer velha. No
  comentário de `withFieldSources`, no README e no LEIA-ME. O README também deixa de dizer
  que `field_sources` não sai no bloco `concise` (sai desde a 3.17.0).
- Superfície inalterada (`tools/list` idêntico; trava `surface.lock` verde).

## [3.18.1] - 2026-10-11

### Documentation

- **Comparativo com as alternativas.** `docs/comparativo-alternativas.md` mede, no código de
  cada projeto em 11/10/2026, o que mcp-brasil (26 tools do Senado), mcp-dados-br (3),
  mcp-senado e congressbr cobrem do Senado, área por área, ao lado das 69 tools daqui; traz
  dois exemplos lado a lado com números reais, quando preferir cada um e como remedir.
  README e LEIA-ME ganham a seção curta "Compared with the alternatives" / "Comparação com
  as alternativas", com links absolutos (o README é a página do npm).
- `package.json` ganha `keywords` (estava sem nenhuma).
- Superfície inalterada (sem mudança em tools, resources ou prompts). O master também leva
  `@sbissoli/mcp-surface` ^0.6.0 (dependência de desenvolvimento, #123).

## [3.18.0] - 2026-10-09

### Fixed

- **A "data de publicação" de uma ideia legislativa era a data limite dos apoios.** A
  página de detalhe do e-Cidadania publica UMA data só, "Data limite para receber 20.000
  apoios", e é ela que o campo `dataPublicacao` sempre guardou (o dicionário do dataset já
  dizia isso; as descrições de `senado_ecidadania_listar_ideias` e
  `senado_ecidadania_obter_ideia` não). Para ideia aberta a data cai no futuro (ideia
  223676 → `2026-11-04`) e o leitor conclui que o servidor errou. Decisão do dono
  (09/10/2026): manter o nome do campo — é o payload persistido do corpus e o esquema v2
  do dataset no Zenodo — e dizer a verdade ao lado dele. As duas tools passam a devolver
  `dataCriacaoEstimada` (data limite − 120 dias) e `avisoDatas` (o que cada data é, e que
  a criação é estimativa); as descrições, o esquema do dataset (`src/dataset/schema.ts`),
  o dicionário e as tabelas do README/LEIA-ME dizem o mesmo. O prazo é de **120 dias
  exatos, não "4 meses" de calendário**: medido contra a data de proposição de 4 ideias
  convertidas de 2017-2020 (base de Pereira, UFPE 2024) — 4 meses de calendário erraria em
  2 a 3 dias em todas. A derivação (`estimarCriacaoIdeia`) é pura, em UTC, e devolve
  `null` para data ausente ou inválida; o corpus e o write-through do detalhe não mudam
  (o campo derivado entra só na resposta, para não reescrever ~118 mil linhas como
  "alteradas"). Teste com as 4 ideias medidas, bissexto e datas inválidas.

## [3.17.0] - 2026-10-08

Proveniência: tempo 2 do contrato v1.2 e tempo 1 do v1.3 (`@sbissoli/mcp-provenance`
0.4.0, `@sbissoli/mcp-upstream` 0.4.2).

### Fixed

- **Duas tools cairiam ao ligar a v1.2.** A partir da v1.2 a lib exige que o
  `retrieved_at` do bloco seja o MAIS ANTIGO entre as sub-fontes (`field_sources`) e
  lança `ProvenanceContractError` quando não é — o erro derrubaria a tool. Montavam o
  topo à mão: `senado_servidores` com `subordinadasA` (topo = instante da folha, mais
  novo que o snapshot do organograma) e `senado_obter_materia` na seção `detalhe`
  (topo = leitura de `/processo/{id}`, feita DEPOIS da ementa e da relatoria). Conserto
  na causa: o adaptador (`src/utils/provenance.ts`, `oldestRetrievedAt`) deriva o topo
  como o mais antigo das sub-fontes em todo caminho que monta `field_sources`, e
  nenhuma tool escolhe mais esse instante. A parte que era o topo (a folha; o detalhe
  do processo) passa a ser sub-fonte própria, para que o seu instante não suma do
  bloco. O instante do organograma continua o da extração real no portal
  (`extraidoEm` do crawler), não `null` nem o da folha.

### Changed

- **Contrato v1.2 emitido** (`contractVersion: "1.2"`): as respostas que fundem
  sub-fontes (as duas acima) passam a levar `field_sources` no bloco concise. As
  demais seguem com as mesmas 7 chaves.
- **Esquema declara as chaves da v1.3** (`notices`, `derived`, `derivation_note`,
  `revision`), opcionais, vindas do `ConciseBlockSchema` do pacote — o servidor ainda
  não as emite.
- **`revision` informada por fonte** (vai ao fio quando o servidor emitir a v1.3):
  `current` em todas; nas fontes administrativas (folha, CEAPS, contratos, execução
  orçamentária) com a nota que as instructions já publicam — "podem ser corrigidos
  depois"; nas demais, `note: null`.
- Superfície declarada nova: trava, `server.json` e `lhm.plugin.json` regravados.

## [3.16.0] - 2026-10-08

O que cada número é, e até quando. Um leitor do artigo do bcb no dev.to (Daniel
Oliveira, sobre os dados XBRL da SEC) apontou que o período de cada número precisa vir
com ele, inclusive quando ele é acumulado no ano, e que o servidor tem de dizer se o
número pode ser revisto. Medido aqui, contra os feeds do Arquimedes:

### Fixed

- **`senado_execucao_orcamentaria`: o `data_vintage` não dizia até quando.** As despesas
  são uma linha por ação no exercício, com dotação, empenhado, liquidado e pago
  ACUMULADOS até a data de posição do arquivo (em 08/10/2026 o exercício 2026 trazia
  empenhado abaixo da dotação); o corpo não traz a data, e o vintage dizia só "2026".
  Agora ele traz a posição lida do `Last-Modified` do feed, em horário de Brasília:
  `2026 (posição de 2026-10-07)`. O `upstreamFetch` ganhou o gancho opcional
  `onHeaders`; o valor em cache passa a guardar corpo + `Last-Modified` (chave nova
  `v: 2`, para não ler entrada antiga sem a data).

### Changed

- A descrição de `senado_execucao_orcamentaria` diz o que cada número é: despesas
  acumuladas no exercício até a posição (o exercício corrente é parcial e cresce);
  `arrecadada` é o valor do mês e `prevista` vem lançada inteira no mês 1. A hipótese de
  previsão anual repetida por mês (somada 12 vezes) foi medida e NEGADA.
- `senado_remuneracoes_servidores`: o `campo` padrão diz que a remuneração bruta é
  calculada por este servidor, como soma das 7 verbas.
- `instructions`: dados administrativos (CEAPS, remunerações, execução) são os que o
  Senado publica no instante da extração e podem ser corrigidos depois.
- Superfície declarada nova: trava, `server.json` e `lhm.plugin.json` regravados.

## [3.15.3] - 2026-10-07

A impressão digital da superfície passa a ir **na entrada do MCP Registry**, para o
cliente conferir. **Nenhuma tool, resource, prompt ou resposta muda** — os dois
perfis conferem com a trava de 3.15.0 (`full` `49fa35df0589`, `openai-app`
`586481daa5c8`), medido ao vivo em 07/10/2026. Esta release também leva as
limpezas de dependência que estavam em Unreleased (abaixo).

### Added

- `server.json` publica, sob `_meta["io.modelcontextprotocol.registry/publisher-provided"]`,
  o sha256 da superfície declarada do perfil `full` (o servido em `/mcp`, o endpoint
  dos `remotes`) e quem responde sem credencial ali (forma `mcp-surface/1`, SPEC.md
  do `@sbissoli/mcp-surface` 0.5.0). Um host pode recalcular na primeira conexão e
  recusar, ou pedir nova aprovação, se divergir. Ideia de dois leitores do artigo do
  replay (Mike Dabydeen e Valentina Koniukhova, dev.to).
- `npm run surface:lock` grava o bloco (`mcp-surface registro --perfil full`); o teste
  da trava reprova `server.json` que publique outra coisa que a trava.
- `publish.yml`: depois do `mcp-publisher publish`, `mcp-surface conferir-registro` lê
  a entrada desta versão no registro e a compara com o endpoint no ar, como um
  cliente faria, sem ler a trava.
- README / LEIA-ME: como conferir por conta própria (`verify.mjs`, sem dependência).

### Removed

- **devDependency `@modelcontextprotocol/sdk` (v1).** Declarada desde o commit
  inicial só para satisfazer o peer do `agents`, nunca importada; com o
  `legacy-peer-deps` da 3.15.2 ela deixa de ser necessária. Saem 78 pacotes
  da árvore (express, hono, ajv e o resto do fecho dela; nenhum outro muda de
  versão) e, com eles, a segunda implementação do protocolo que convivia com
  o `/server` v2. Só desenvolvimento: o pacote publicado e o Worker não a
  carregavam — o `wrangler deploy --dry-run` empacota sem resolvê-la, e o
  dump de superfície segue idêntico.
- **Seis `overrides` órfãos:** `fast-uri`, `hono`, `@hono/node-server`,
  `express-rate-limit`, `ip-address` e `qs`. Cada um corrigia um alerta de uma
  dependência do sdk v1 (o `qs`, por exemplo, via sdk → express) e, com ele
  fora, nenhum casa mais pacote algum da árvore. O lock não muda e o
  `npm audit` segue com 0 vulnerabilidades.
- **`overrides` de `lodash` e `js-yaml`**, de 25/06/2026 (#41), para
  transitivas profundas do sdk e do `agents` que já tinham saído da árvore
  antes mesmo do sdk v1: nenhum pacote os instala nem depende deles.

## [3.15.2] - 2026-10-06

Só dependências: SDK do MCP 2.0.0 → 2.3.0 e `agents` 0.24.0 → 0.26.0.
**Nenhuma resposta e nenhum esquema mudam** — o dump de superfície
(`scripts/dump-surface.mjs --stdio`) saiu idêntico byte a byte entre o master
anterior e o PR (956 683 bytes).

### Security

- **GHSA-6qxp-vccf-f47h (high)** em `@modelcontextprotocol/client` 2.0.0
  e em `@modelcontextprotocol/sdk` 1.30.0 ("OAuth client could send
  credentials to an authorization server chosen by the MCP server"): sobem a
  2.3.0 e 1.32.0. Os dois são devDependencies, importados só pelos testes e
  pelo juiz do eval (nenhum `src/` de runtime), sem OAuth — o pacote
  publicado e o Worker nunca os carregaram.
- `sharp` 0.35.4 → 0.35.5 (GHSA-wq5f-xc86-pv6w, librsvg), transitivo do
  `wrangler`/`miniflare`, só de desenvolvimento.

### Changed

- **`@modelcontextprotocol/server` 2.0.0 → 2.3.0 e `agents` 0.24.0 →
  0.26.0**; `wrangler` 4.140.0 → 4.147.0.
- **`.npmrc` com `legacy-peer-deps=true`** (#114). O `agents` declara o SDK
  2.0.0 e o `sdk` 1.30.0 como peers EXATOS; sem a flag, o PR de grupo do
  Dependabot se dizia "server 2.0.0 → 2.3.0" mas o lock só subia o `agents`
  e deixava o SDK travado em 2.0.0 — mesclar não curaria o alerta acima. Com
  a flag o SDK vem do que o `package.json` declara e o `agents` resolve a
  MESMA cópia 2.3.0, conferido em runtime antes do merge (mesma decisão do
  ilo e do uis).


Primeira publicação no npm desde a 3.14.0. A **3.15.0 foi numerada e nunca
publicada** (subiu só para o Worker): quem atualiza da 3.14.0 recebe as duas
seções, esta e a de baixo — o crawl incremental de ideias, o status
`removida` e este conserto.

### Fixed

- **O erro de ideia removida (410) ainda mandava "verificar os parâmetros".**
  Medido no ar logo após o deploy da 3.15.0: a mensagem nova saía certa, mas
  o campo `hint` ao lado continuava o genérico ("verifique os parâmetros …
  a fonte oficial pode estar indisponível"), e a junção com o sufixo da
  `ecidadaniaError` produzia ponto duplo. Causa: `errorFrom` herdava o
  `retryable` da exceção, mas nunca o `hint`. Agora herda os dois, e o 410
  traz o seu: não repetir nem corrigir o id; o último estado está em
  `listar_ideias` com `status: "removida"`. O teste passa o erro real pelo
  mesmo caminho da tool e confere o envelope inteiro (falha no código
  anterior). Sem mudança de superfície.

## [3.15.0] - 2026-10-06

Muda a superfície: `senado_ecidadania_listar_ideias` ganha o valor
`removida` no filtro `status`, e a descrição dela muda (cadência diária,
~118 mil ideias, o significado de `removida`). Mudança aditiva: nenhum valor
antigo deixa de valer.

### Added

- **Status `removida` para ideias retiradas do portal.** O primeiro run do
  crawl incremental (abaixo) leu o detalhe de 110 ideias que tinham saído das
  listas vivas, e 32 responderam **HTTP 410**, de forma estável, com "Ideia
  Legislativa não encontrada!". O crawl antigo nunca percebia isso: uma ideia
  que sumia de todas as listas ficava `aberta` no D1 para sempre, e a
  `listar_ideias` a servia como aberta. Agora o 410 é tratado como
  **resposta** do portal (não como falha a repetir):
  - as transições do crawl diário gravam `removida` na hora;
  - o backfill de detalhe (que passa por todas as ~118 mil ideias, 3×/dia)
    também grava `removida` ao encontrar 410, cobrindo as encerradas
    removidas, que as transições nunca veem;
  - registro e histórico ficam no banco com o último estado conhecido
    (decisão do dono: ideias retiradas são dado de pesquisa que só este
    banco preserva). O 410 é reconhecido pelo tipo e código do erro
    (`ehRecursoRemovido`), não pelo texto.
- O dicionário do dataset (`status`) passa a documentar o valor.

### Fixed

- **`senado_ecidadania_obter_ideia` numa ideia removida** dizia "erro não
  recuperável; verifique os parâmetros" e que "a fonte pode estar
  indisponível". As duas coisas eram falsas. O 410 agora produz uma
  mensagem própria: o recurso existiu e foi removido do portal (classe
  `nao_encontrado`, sem repetição).

- **Ingestão das ideias do e-Cidadania parada desde 02/10/2026.** O crawl
  relia as ~1185 páginas da listagem todo dia, 1126 delas da situação 7
  (encerradas sem apoio suficiente). O portal ficou ~6× mais lento para
  montar página fria: em 06/10, 60 páginas da s7 deram média de 23,7 s
  (julho: ~3,9 s), 23% acima de 30 s (média dessas 81,8 s, máx. 111,8 s), e
  toda página lenta respondia em <0,75 s na repetição (cache do servidor).
  Não é bloqueio de IP (o IP residencial vê o mesmo) nem crescimento do
  corpus (+4% de páginas desde julho). A s7 sozinha passou a custar ~7,5 h
  num job de 200 min: 03/10 e 05/10 cancelados no teto, 04/10 com o portal
  fora (disjuntor, correto). O crawl passa a ser **incremental**:
  - as situações vivas (5, 6, 8, 9, 10; ~60 páginas) seguem lidas inteiras
    todo dia, então a trajetória diária de apoios em `_history` continua
    completa;
  - ideia `aberta` no D1 que sumiu das listas vivas tem a página de detalhe
    lida (total final de apoios + situação); falha de leitura se repete no
    run seguinte, sem estado extra;
  - a s7 é varrida por cursor de página (`ideias-s7` em
    `ecidadania_detalhe_cursor`), 100 páginas por run, só upsert;
  - o piso catastrófico passa a comparar as abertas lidas com as abertas do
    próprio D1; e se o portal cair depois do crawl vivo completo, o vivo é
    gravado mesmo assim (antes um run era tudo ou nada sobre o acervo).
- **`senado_ecidadania_obter_ideia` dizia "aberta" para ideia "Não
  acatada"** (situação 9, que a listagem trata como encerrada). A tool e o
  crawl passam a usar um só mapeamento, `statusFromSituacaoIdeia`, testado
  contra os seis textos reais do portal (antes os testes usavam textos
  inventados). `parseIdeiaDetalheCorpus` passa a devolver também `apoios` e
  `status`.

## [3.14.0] - 2026-10-05

Muda a superfície (o `outputSchema` das 69 tools, nos dois perfis), mas
NENHUMA resposta muda. É o tempo 1 da subida para o contrato v1.2 da
proveniência: o schema passa a aceitar a versão nova; ligá-la é o tempo 2.

### Changed

- **Proveniência 0.3.0 (contrato v1.2) no tempo 1.**
  `@sbissoli/mcp-provenance` sobe de `^0.2.0` para `^0.3.0` e
  `@sbissoli/mcp-upstream` de `^0.3.0` para `^0.4.0` (que aceita a
  proveniência 0.2 ou 0.3; cópia única no `npm ls`). O pacote 0.3.0 continua
  EMITINDO a v1.1 por padrão, byte a byte o que a 0.2.0 emitia, e o servidor
  não liga `contractVersion: "1.2"`: o bloco concise segue com as mesmas 7
  chaves e o `field_sources` que `senado_obter_materia` já calcula continua
  só no bloco canônico validado, como antes.
- O que muda é o schema publicado: o `ConciseBlockSchema` importado do pacote
  passa a declarar a chave OPCIONAL `field_sources` (itens com `fields`,
  `source_url`, `dataset_id`, `data_vintage`, `retrieved_at` e
  `served_from_cache` opcional). Ela não entra em `required`, então toda
  resposta atual continua válida. Na `surface.lock.json`, a única diferença
  além da versão e do sha256 são essas 192 inserções (69 tools no perfil
  `full` e 27 no `openai-app`, nas variantes objeto e lista do bloco); no
  `lhm.plugin.json`, regenerado pelo script, as mesmas 138 do perfil `full`.
- O bloco canônico em memória (não emitido: o servidor só emite `concise`)
  passa a carregar `served_from_cache: null` em cada item de `field_sources`;
  o teste que prende esse bloco foi ajustado. Conferido byte a byte contra a
  0.2.0: `result()` e rodapé idênticos, com e sem `field_sources`.
- Ligar a v1.2 (emitir `field_sources` no concise e acertar o `retrieved_at`
  de topo de `senado_obter_materia`) fica para o tempo 2.

### Added

- **Server card em `/.well-known/mcp/server-card.json`** (antes 404), público
  como o `/status`. Gerado por `@sbissoli/mcp-surface/card` (devDependency
  subiu para `^0.3.0`) a partir do `initialize` e das listagens reais do mesmo
  `createServer` que a trava captura (perfil `full`), no formato da Smithery
  (`serverInfo` com a versão); `authentication.required` sai da seção
  `semToken` do `surface.lock.json`, a única parte da trava que entra no bundle.
  `tests/server-card.test.ts` prova que o card normalizado tem o mesmo sha256 do
  perfil `full` na seção `declarada`. Rota fora do MCP: a superfície e a trava
  não mudam.

## [3.13.0] - 2026-10-04

Muda a superfície: o `outputSchema` das 69 tools (os dois perfis). Os dados
continuam sem contrato de forma; o que passa a ser contrato é o envelope que
toda resposta de sucesso já carregava.

### Changed

- **O schema de saída é o ENVELOPE COMUM, não mais um objeto vazio.** Até a
  3.12.1 as 69 tools anunciavam `z.object({}).passthrough()`, sem campo
  obrigatório nenhum, e o teste de contrato de saída não tinha o que quebrar
  além de "structuredContent ausente". Agora o schema continua ABERTO no nível
  de cima (a forma dos dados de cada tool segue sem contrato, como decidido
  antes), mas exige `provenance` (o bloco concise do `@sbissoli/mcp-provenance`,
  objeto com uma fonte e lista quando a chamada passa várias, como o índice do
  Deep Research) e `attribution` (lista de URLs). O bloco é o schema IMPORTADO
  do pacote (`ConciseBlockSchema`), nunca transcrito: a cópia à mão de um bloco
  selado derrubou quatro irmãos quando o contrato ganhou `retrieval`. Decisão
  do dono em 04/10/2026, entre envelope, envelope + schemas por tool nas mais
  usadas, só as tools de dinheiro, e não mexer.
- Consequência em runtime: o SDK v2 valida a saída do servidor, então
  resultado de sucesso sem proveniência vira `isError`. Auditado antes:
  todo sucesso das 69 passa por `resultWithProvenance` (92 chamadas) ou por
  `provenanceExtras` (`search`/`fetch`); nenhum módulo de tool chama
  `toolResult()`, e um teste agora prende isso.

### Tests

- `tests/output-contract.test.ts` prende o envelope: UM schema nas 69 tools e
  nos dois perfis, exatamente `provenance` + `attribution` obrigatórios, nível
  de cima aberto, e o bloco de `provenance` igual ao do pacote convertido pelo
  mesmo zod (deriva da fonte; subir o contrato muda os dois lados juntos).
- Os controles negativos passam de 1 quebra para 7: `provenance` e
  `attribution` ausentes, `attribution` de tipo errado, um bloco de
  proveniência sem `citation` e um campo a mais dentro do bloco selado, além de
  `structuredContent` ausente e da armadilha do `tools/list`.
- Prova de que o portão pode falhar: trocar o `resultWithProvenance` de
  `senado_tabelas_referencia` por um resultado sem proveniência faz o próprio
  servidor responder `isError` ("provenance: Invalid input, attribution:
  expected array, received undefined") e dois testes ficarem vermelhos.
- Baseline de superfície `baselines/surface-stdio-3.13.0.json` (substitui o da
  3.11.0); `surface.lock.json` e `lhm.plugin.json` regravados pelos scripts.

### Tests — contrato com forma de cliente (mesclado depois da 3.12.1)

- **O contrato de saída tem forma de cliente** (ideia de leitor,
  https://dev.to/arhancanli/comment/3g4i4). `tests/output-contract.test.ts`
  conecta o servidor de verdade (`createServer`) ao `Client` do SDK pelo
  `@sbissoli/mcp-surface/cliente` 0.2.0, comum aos sete servidores: `tools/list`
  antes do `tools/call`, cada mensagem do servidor passando por JSON como na
  rede, e o resultado reprovado contra o schema LISTADO, como a sessão do
  usuário reprovaria. As chamadas que têm de dar certo passam por
  `chamarComoCliente`; entra um caso no perfil `openai-app`, cujo
  `structuredContent` é reescrito pelo minimizador depois do handler.
- Controles negativos em `senado_tabelas_referencia` (na época só
  `structuredContent` ausente e a armadilha do `tools/list`; o envelope acima
  os ampliou). Prova de que o portão pode falhar: anunciar no schema listado
  `tabela` como número (só no JSON Schema, sem o zod do servidor ver) faz o
  próprio `Client` recusar o resultado.

## [3.12.1] - 2026-10-02

Só documentação e empacotamento; superfície inalterada (`surface.lock.json`
intacto).

### Fixed

- **A página do npm mostrava o README em PORTUGUÊS** (`readmeFilename:
  README.pt-BR.md` no registro). O npm empacota SEMPRE todo `README*` da raiz,
  ignorando o campo `files` (a negação `!README.pt-BR.md` foi testada e não
  funciona), e entre dois escolheu o par traduzido. O par em português passa a
  se chamar `LEIA-ME.md`, na mesma raiz (os links relativos dele seguem
  valendo); o link do `README.md` e as constantes de
  `tests/contagem-nos-textos.test.ts` acompanham.

### Added

- `tests/pacote-npm-readme.test.ts`: prende o tarball real (`npm pack
  --dry-run`) a um README só, o `README.md`. Provado vermelho com uma cópia
  `README.pt-BR.md` de volta na raiz.

## [3.12.0] - 2026-10-02

Bump MINOR porque `search` e `fetch` passam a RECUSAR parâmetro que não
existe — a única mudança de superfície desde a 3.11.0 (última publicada no
npm; nenhuma versão foi numerada sem ser publicada). O resto é telemetria do
canal hospedado e uma trava de CI que torna toda mudança de superfície
afirmada por teste (`surface.lock.json`).

### Changed

- **`search` e `fetch` estritas: chave desconhecida vira erro que a NOMEIA**
  (`@sbissoli/mcp-search` 0.9.0, `searchInputSchema`/`fetchInputSchema` como
  `z.strictObject`). Eram as duas exceções da classe fechada em 11/09/2026
  para as outras 67 tools: abertas por serem contrato da OpenAI, descartavam
  em silêncio o que não conheciam — `search({ query: "reforma", ano: 2023 })`
  buscava sem o ano e respondia como se o filtro tivesse valido. Agora
  publicam `additionalProperties: false` e respondem `Unrecognized key:
  "ano"` antes do handler. Aqui a estrição se perdia DUAS vezes: o registrador
  passa só a `.shape` do contrato e o funil `esquemaDeEntrada` isentava os
  dois nomes (`TOOLS_DE_CONTRATO_ALHEIO`); a isenção saiu, e o funil aplica
  `.strict()` a todas as 69. `surface.lock.json`: só `search`/`fetch` do
  perfil `full` ganham `additionalProperties: false` (o mesmo em
  `lhm.plugin.json`, regenerado). Gate invertido em
  `tests/output-contract.test.ts` (reprova com a isenção de volta).

### Added

- **Impressão digital da superfície: mudou sem subir a versão = build vermelho
  e deploy recusado** (`@sbissoli/mcp-surface`). `surface.lock.json` trava o
  sha256 de `initialize` (instructions, capabilities, identidade sem a versão)
  + tools/resources/templates/prompts dos DOIS perfis (`full` e `openai-app`)
  e, numa segunda seção, QUAIS MÉTODOS RESPONDEM SEM TOKEN nas quatro rotas
  MCP, com e sem `API_KEY` — este é o único servidor do portfólio em que a
  chave é uma possibilidade real de configuração. O `deploy-worker.yml` passou
  a rodar a suíte ANTES do wrangler (até aqui só checava tipos) e termina
  conferindo os dois perfis no ar contra a trava (`mcp-surface verificar
  --perfil`). Replay das versões publicadas em
  `docs/replay-superficie-2026-10-02.md`: o ar (3.11.0) serve a superfície da 3.11.0
  publicada; nenhuma remoção fora de major; e as **1.1.0 e 1.1.2 do npm não
  sobem** (`Dynamic require of "events" is not supported`, bundle do esbuild).
  Proposta de um leitor (dev.to, 3g5m4 e 3g607); molde no bcb-br-mcp.

### Fixed

- **Falha da origem gravada como erro de classe `outro`.** Medido em
  30/09/2026 rodando o classificador sobre as mensagens de falha: "Erro de
  rede: ..." (base legislativa), o 429 do nosso próprio balde ("Taxa de
  requisições excedida") e, no e-Cidadania, "falha de rede ao acessar" e
  "retornou HTTP 429/400/403" caíam em `outro`. O tipo existia no `catch`; só
  o texto chegava ao `instrumentTool`. Agora `UpstreamError` e o erro do
  e-Cidadania nascem com a classe (404 → `nao_encontrado`, o resto →
  `fonte`; rota inexistente segue `defeito` e corpo vazio segue
  `nao_encontrado`, explícitos), `errorFrom`/`ecidadaniaError` a anexam numa
  chave-símbolo fora do fio e `instrumentTool` a lê antes da frase. Mesmo
  conserto do bcb-br-mcp (#45), ilo-mcp-server (#24), uis-mcp-server (#22),
  ibge-br-mcp (#62) e medical-terminologies-mcp (#58). Gate em
  `tests/classe-do-erro.test.ts`.

## [3.11.0] - 2026-09-27

Bump MINOR porque o bloco de proveniência de TODA resposta ganha uma chave:
`retrieval` — o diagnóstico da ida à origem, contrato v1.1 do portfólio
(`@sbissoli/mcp-provenance` 0.2.0). É a sexta adoção do fetch comum
`@sbissoli/mcp-upstream` (depois de bcb, ibge, ilo, uis e medical), e a
resposta ao item "Diagnóstico de origem na proveniência" do roadmap técnico:
um sucesso obtido depois de duas respostas anômalas da fonte deixa de ser
indistinguível de um sucesso de primeira. A superfície de `tools/list` NÃO
muda (`baselines/surface-stdio-3.11.0.json` é byte-idêntico ao dump da
3.10.0): as 69 tools anunciam um `outputSchema` permissivo.

### Added

- **`provenance.retrieval` em toda resposta** — `{ requests, attempts,
  anomalies, unstable }`: quantas idas à fonte a chamada fez, quantas
  tentativas somaram (repetições incluídas), que classes de anomalia foram
  vistas (`timeout`, `network`, `http_4xx`, `http_5xx`, `rate_limited`,
  `malformed_body`) e se a resposta é instável. **Medido, nunca inventado**:
  o coletor abre em `instrumentTool` — o único lugar em que uma chamada de
  tool começa, stdio e Worker — e toda ida pelo `upstreamFetch` cai nele.
  Resposta servida inteira do cache (nenhuma ida) sai `retrieval: null`, como
  o contrato manda; fora de uma chamada de tool (cron do e-Cidadania) a ida
  ganha um coletor descartável e a política vale igual. Um servidor com UMA
  origem não precisa do coletor por origem do medical: os dois blocos do
  `search` (senadores + colegiados, mesma API) carregam a medição da chamada.
- **Os três `fetch` crus entram no funil.** `senado_requerimentos_cpi`
  (`/comissao/cpi/{sigla}/requerimentos`), `senado_discurso_texto`
  (`/discurso/texto-integral/{codigo}`, o único endpoint que só fala
  `text/plain` — `upstreamFetch` ganhou `accept` e `text`) e o scraper do
  e-Cidadania (`fetchPage`/`fetchEcidadaniaJson`, 10 sítios) faziam a ida por
  conta própria, sem retry e fora de qualquer contagem — o `retrieval` mentiria
  por omissão. Agora passam pelo mesmo fetch comum, com a mesma política. O
  e-Cidadania continua fora do token bucket (é outro host, e nunca passou por
  ele); as mensagens de erro e o `retryable` que `ecidadaniaError` lê são os
  mesmos.

### Changed

- **A ida à origem é feita pelo `@sbissoli/mcp-upstream` 0.3.0**, no modo
  `response`: timeout, retry, `Retry-After`, orçamento e contagem são do
  pacote; o corpo continua sendo lido no senado — guardas de 5/20 MB, os DOIS
  404 da fonte (`rotaInexistente` × chave ausente, `on404`), corpo vazio e
  JSON inválido são semântica medida deste servidor e ficam nele. O pacote
  classifica; o servidor decide. Token bucket e limite de 6 em voo continuam
  ANTES da ida, fora do pacote — o balde passa a ser consumido uma vez por
  ida, não por tentativa (as repetições já são limitadas em número e em
  orçamento). A classe `UpstreamError` local, as mensagens ("Timeout na
  requisição upstream (10s)", "Erro de rede: …", "Upstream retornou HTTP N",
  "Resposta upstream vazia", "não é JSON válido") e a flag `transport` que o
  disjuntor do contrato noturno lê não mudam.
- **Política MEDIDA em 27/09/2026** (`curl` com o User-Agent do portfólio): a
  API legislativa responde em 0,3–1 s (uma cauda fria de 7,4 s na busca de
  matérias por palavra-chave, depois 0,4–1 s); a administrativa entrega 2,7 MB
  de contratos em 1,5 s e 9 MB de CEAPS em 1,9 s; o texto integral de um
  discurso sai em 0,35 s; o detalhe do e-Cidadania em 1,3 s. Nenhuma origem
  chegou perto dos 10 s. Números preservados: teto de uma tentativa =
  orçamento total da ida = **10 s** (cada tentativa recebe o que sobra),
  2 retries, backoff 1 s → 2 s → 4 s + jitter de até 500 ms.
- **500 e 502 genéricos passam a repetir.** Até a 3.10.0 o servidor marcava
  todo 5xx como `retryable: true` para o agente mas só repetia 429 e 503 — o
  agente pagava a repetição. Agora 429, 503, demais 5xx e falha de rede
  repetem (paridade com os cinco irmãos). **Timeout continua NÃO repetindo**
  (a tentativa pendurada gastou o orçamento inteiro), 4xx não repete, e
  **corpo vazio e JSON inválido continuam sem repetir**: há endpoint em que o
  corpo vazio é determinístico (`/comissao/reuniao/{codigo}` inexistente —
  `ehReuniaoInexistente`), e repetir só atrasaria a resposta certa.
- **A proveniência do `search` é montada por chamada**, não guardada com o
  índice de 24 h: um bloco guardado repetiria por um dia a contagem de idas
  da chamada que construiu o índice. Quem só acha o índice pronto recebe
  `retrieval: null` nos dois blocos.
- Dependências: `@sbissoli/mcp-provenance` `^0.1.0` → `^0.2.0` (contrato
  1.0 → 1.1), `@sbissoli/mcp-upstream` `^0.3.0` (nova).

### Tests

- `tests/throttle/upstream.test.ts`: os testes de `parseRetryAfterMs` e
  `computeRetryWaitMs` saem (a lógica vive no pacote, provada lá por 42 testes
  offline) e entram os da política DESTE servidor — 503 repete, 500 passa a
  repetir, rede repete, timeout não, 4xx não, corpo vazio não — e os do
  coletor (`retrieval` medido dentro de `withUpstreamCall`, `null` fora,
  chamada aninhada reusa, 404 conta como ida e não como anomalia).
  `upstreamIo.sleep`/`random` são o ponto de injeção para calar esperas e
  jitter. Os dois `vi.mock` do módulo (`deep-research`, `comissoes`) viraram
  parciais. 1049 testes.

## [3.10.0] - 2026-09-25

Numerada em 24/09 e publicada em 25/09; a tag leva o master inteiro, então a
seção "Também nesta tag", no fim, cobre o que entrou depois do bump.

Bump MINOR porque a superfície publicada muda: cinco descrições, dois esquemas
de entrada e dois formatos de saída (item `mcp:zero-em-sub-recurso` do
portfólio). O item nasceu como "duas ferramentas devolvem `count: 0` para id
inexistente"; a medição de 24/09/2026 mostrou que uma delas estava **quebrada
para a entrada que ela própria documentava** e que a outra tinha a causa na
borda da rede, herdada por 16 pontos de chamada.

### Fixed

- **`senado_obter_votacao` respondia `count: 0` para votação que EXISTE.** A
  API do Senado publica DOIS códigos no mesmo item de `/votacao` —
  `codigoSessao` (581816, a sessão plenária) e `codigoSessaoVotacao` (7101, a
  votação dentro dela) — e o handler enfiava o parâmetro `codigoVotacao` no
  filtro `codigoSessao`. Como só o primeiro é filtrável, quem casava nome com
  nome e passava 7101 recebia `{count: 0, votacoes: []}`, com bloco de
  proveniência completo, para o PLP 124/2022 (12/08/2026, 69 Sim x 0 Não).
  Pior que zero calado: **indistinguível do zero de um id inventado**.

  O funil medido em produção era total. Três portas entregam um campo chamado
  `codigoVotacao`, e as três alimentavam essa tool com um valor que ela
  recusava em silêncio:

  | porta | campo que ela chamava de `codigoVotacao` | valor (PLP 124/2022) |
  |---|---|---|
  | `senado_search_votacoes` | `codigoSessaoVotacao` (expõe também `codigoSessao`) | 7101 |
  | `senado_votacoes_senador` | `codigoSessaoVotacao` | 7101 — **48 de 48** |
  | `senado_orientacao_bancada` | `codigoVotacaoSve` (TERCEIRO espaço) | 13059 |

  `senado_votacoes_senador` ainda dizia na descrição "para detalhes use
  `senado_obter_votacao`": 100% do que ela entregava era recusado.

  Consertos: `codigoVotacao` **aceita os dois espaços** (resolve o código de 4
  dígitos varrendo a janela temporal, com `ano` opcional para votação antiga) e
  código de nenhum dos dois retorna **erro classificável**, nunca lista vazia;
  `senado_votacoes_senador` passa a emitir o **par** `codigoSessao` +
  `codigoVotacao`, o que faz a resolução acertar de primeira; e
  `senado_orientacao_bancada` renomeia sua saída para `codigoVotacaoSve`, o
  nome da fonte — é um identificador do sistema de votação eletrônica que não
  aparece uma vez em `/votacao`, e chamá-lo de `codigoVotacao` convidava ao
  erro.

- **`treat404AsEmpty` transformava TODO 404 da API administrativa em `[]`, em
  16 pontos de chamada.** A flag existia desde sempre, com o comentário "some
  collections 404 instead of returning an empty array". A medição derrubou a
  premissa: a fonte responde **`200 []`** quando a chave é válida e ainda não
  há dado (`/servidores/horas-extras/2026/10`, mês futuro), então o 404 só
  sobra para chave **fora da cobertura publicada** — e aí o `[]` virava uma
  afirmação falsa. `/supridos/2005` e `/senadores/despesas_ceaps/2007`
  respondem 404, e o servidor dizia `count: 0`: leia-se "o Senado não gastou
  nada".

  A medição também achou um discriminador que existia e era jogado fora, igual
  nas duas APIs: o 404 de **rota inexistente** traz `detail: "No static
  resource …"` no corpo, enquanto o de **chave ausente** vem com corpo vazio ou
  problem+json sem `detail`. A borda (`src/throttle/upstream.ts`) passa a
  separar os três casos: rota inexistente é **defeito nosso** e falha alto
  (classe `defeito`); chave ausente é ausência tipada (`nao_encontrado`); e
  `[]` só sai onde alguém pedir explicitamente.

- **`senado_contratacao_detalhe` não distinguia contratação inexistente de
  seção vazia** — e não tinha como, porque a fonte usa o MESMO 404 de corpo
  vazio para os dois (`/contratos/99999999/itens` e `/contratos/541/itens`, pai
  real com seção vazia; 17 de 20 pares contrato × seção dão 404, então o caso
  ambíguo é a norma, não a exceção). Não existe rota de item único: conferido
  no Swagger, `/contratos/632` dá 404 e `?id=632` é ignorado. A tool agora
  confere o `id` na **lista-pai que `senado_contratos` /
  `senado_contratacoes_lista` já baixam e cacheiam** — acerto de cache, custo
  zero na prática — e só paga essa conferência quando a seção veio vazia. Pai
  ausente vira erro; pai presente faz do `count: 0` uma verdade.

- **`senado_suprimento_fundos` anunciava `ano >= 2010` para uma fonte que
  publica de 2013 em diante** (medido: 2009 a 2012 respondem 404). Com a flag
  antiga, pedir 2011 devolvia `count: 0`. O limite do esquema passa a 2013,
  fechando a porta antes da rede.

### Unchanged, e de propósito

- As duas ferramentas de `taquigrafia` continuam devolvendo resultado vazio no
  404, porque **o zero delas fala**: vem com um `aviso` que nomeia os buracos
  estruturais da cobertura (sessões conjuntas do CN, canceladas, algumas
  solenes) e manda conferir o `tipo`. Elas herdam de graça a proteção nova
  contra rota montada errada.

### Superfície

Descrições: `senado_obter_votacao`, `senado_votacoes_senador`,
`senado_orientacao_bancada`, `senado_contratacao_detalhe`,
`senado_suprimento_fundos`. Entrada: `senado_obter_votacao` ganha `ano`
(opcional) e reescreve `codigoVotacao`; `senado_suprimento_fundos` sobe o
mínimo de `ano` para 2013. Saída: `senado_votacoes_senador` ganha
`codigoSessao`; `senado_orientacao_bancada` renomeia `codigoVotacao` para
`codigoVotacaoSve`.

### Tests

18 guardas novas (1021 → 1039). A borda não tinha **nenhum** teste cobrindo o
`treat404AsEmpty` — foi por isso que o defeito sobreviveu. As novas fixam os
três casos de 404 com corpos copiados literalmente da fonte, e a de votações
fixa o **par** (7101 e 581816 levam à mesma votação), não o valor. Uma delas
pegou um defeito real durante a escrita.

### Também nesta tag (depois do bump)
- **A recusa de esquema não era contada — nem como chamada nem como erro
  (só o Worker; o canal stdio não muda).** A reconciliação entre a
  `instrumentTool` e a camada HTTP era por status e supunha que 200 implica
  linha gravada; a recusa do zod é respondida pelo SDK antes do callback,
  então o `finally` que grava nunca rodava. Medido em produção em 24/09/2026
  pela rota do dono. Agora a reconciliação é por NOME contra o recibo da
  própria `instrumentTool`, e o desfecho sai do envelope da resposta casado
  por `id` JSON-RPC — erro JSON-RPC dentro de um 200 deixa de sair `ok`.
  Sexto e último dos seis servidores (conserto nascido no ilo-mcp-server).
- **A ficha do LobeHub passa a ser presa por teste.**
  `tests/lhm-manifest.test.ts` compara `lhm.plugin.json` com o servidor real
  (`npm run manifest:lhm` o regenera). Medido em 25/09/2026: a ficha publicada
  estava na 3.7.0 com o npm em 3.9.0 — o LobeHub só ingere o que
  `lhm plugin update` publica.

## [3.9.0] - 2026-09-24

Bump MINOR porque a superfície publicada muda: a descrição de
`senado_obter_senador` passa a documentar `emExercicio` e a dizer que código
inexistente retorna erro. A tag leva o master inteiro, e a **3.8.0 foi numerada
no `package.json` e nunca virou release** — quem estiver na 3.7.0 do npm recebe
as duas entradas abaixo de uma vez.

### Fixed

- **`senado_obter_senador` inventava um senador para código inexistente, e
  afirmava `emExercicio: true` sobre gente real.** Duas faces do mesmo defeito,
  medidas em 24/09/2026 (item `mcp:ausencia-com-200` do portfólio):

  1. **Ausência com HTTP 200.** Para `/senador/999999` o upstream responde
     **200 com 304 bytes**: o envelope `DetalheParlamentar` e os `Metadados`
     estão lá, o nó `Parlamentar` não. O código fazia
     `response.DetalheParlamentar || response` e deixava o parser montar um
     registro inteiro a partir do nada — `codigo: 0`, `nome: ""`, bloco de
     proveniência e tudo. Quem perguntasse por um código errado recebia uma
     **afirmação falsa**, não um erro. A defesa foi para a BORDA, com a peça
     que o repo já tinha: `digObjectRoot`, que num detalhe por identificador
     único trata nó ausente como ausência e nunca como "vazio legítimo". A
     mensagem (`Senador com código N não encontrado.`) é classificável — cai
     em `nao_encontrado` na telemetria, não em `outro`.
  2. **`emExercicio` estava FIXO em `true` no código.** O detalhe
     `/senador/{codigo}` não carrega exercício nenhum (medido: só
     `IdentificacaoParlamentar`, `DadosBasicosParlamentar` e
     `OutrasInformacoes`), então o campo era invenção. O servidor se
     contradizia sobre a **mesma pessoa real**: o código 6358 saía
     `emExercicio: true` aqui e `false` em `senado_senadores_afastados`. Agora
     é derivado do dado, pelo sub-endpoint `/mandatos` que a tool **já
     buscava**: está em exercício quem tem um `Exercicio` já iniciado e ainda
     não encerrado. A regra foi validada contra as duas listas oficiais —
     `/senador/lista/atual` (81) e `/senador/afastados` (42): **123 de 123
     acertos**. Quando os mandatos não podem ser lidos o campo vem `null`,
     nunca `false` — campo que não se sabe não pode sair afirmado.

  `fetch` do Deep Research traduz a nova exceção no `null` do contrato
  ("documento não encontrado"), que já era a forma de ausência dali.
  **Mudança de superfície:** a descrição de `senado_obter_senador` passa a
  documentar `emExercicio` e a dizer que código inexistente retorna erro.

## [3.8.0] - 2026-09-23

O que estava acumulado em `[Unreleased]` desde a 3.7.0 sai nesta versão: a tag
leva o master inteiro, e o endpoint hospedado já vinha recebendo estas mudanças
por deploy contínuo enquanto o pacote continuava dizendo 3.7.0.

### Added

- **Classe `defeito` na telemetria, e `classifyThrown()`.** `classifyError`
  classifica pela MENSAGEM, e a frase de uma exceção de runtime não casa com
  padrão nenhum do vocabulário: um `TypeError` ia para `outro`, a classe que a
  própria definição do tipo descreve como alarme — *se esta classe crescer, é
  sinal de que falta uma classe*. O sinal honesto é o TIPO do erro (`TypeError`,
  `RangeError`, `ReferenceError`, `SyntaxError` são bug NOSSO, não condição da
  fonte); caçar por texto fossilizaria a mensagem do V8, que muda entre versões
  de Node. `classifyThrown(e)` entra só no `catch` de `instrument.ts`, onde o
  objeto do erro existe; o sítio do `isError` continua em `classifyError`,
  porque ali só há o texto do envelope. **`classifyError` fica INTACTA.** Sem
  mudança de superfície: nenhuma tool, nenhum esquema e nenhuma resposta mudam.
  Conserto nascido no `ibge-br-mcp` 5.1.2 e portado igual aos cinco irmãos.

### Fixed

- **`senado_buscar_materias` com palavra-chave sem achado devolvia zero,
  calado.** A busca por `palavraChave` é remota: casa contra as palavras-chave
  que o próprio Senado atribui a cada processo, no vocabulário dele. Medido na
  produção em 16/09/2026: "maconha" e "cannabis" acham as mesmas 6 matérias (o
  tesauro do Senado cobre), mas "remédio" acha **0** contra 16 de
  "medicamento" e "carro" acha 5 contra 151 de "veículo". É a mesma classe
  consertada com tabela de tradução no ilo, uis, ibge, medical e bcb (item
  `mcp:vocabulario-da-pergunta` do portfólio) — aqui, como o casamento é da
  fonte, o conserto é a saída: zero resultado por palavra-chave vem com
  `dica` dizendo que o vocabulário é o do Senado, com os pares medidos e a
  alternativa (`ano`/`sigla`). Sem mudança de superfície.

### Changed

- **Telemetria: sessão e cliente (blobs 9 e 10).** O servidor passa a emitir
  `Mcp-Session-Id` (UUID v4 aleatório) na resposta ao `initialize` e a gravar,
  em cada linha da telemetria, o id que o cliente devolve — o elo que faltava
  para o funil de sessão do painel contar sessões de verdade, e não a razão
  "chamadas por initialize". O handler continua stateless (o SDK não valida
  o cabeçalho nesse modo, conferido em 16/09/2026 nos sete servidores); nada é
  armazenado e o id não identifica pessoa nem máquina. O nome do software
  cliente declarado no `initialize` (`clientInfo.name`, normalizado) vai na
  linha do aperto de mão.

### Fixed

- **Causa das noites perdidas da tier de contrato, medida: o Senado descarta
  pacotes de alguns IPs de origem.** 20 runners do GitHub dispararam no mesmo
  instante contra `201.54.48.132` (que atende `legis.senado.leg.br` E
  `adm.senado.gov.br`) e `201.54.48.99` (www12). Dezoito conectaram normal.
  Dois — `20.64.173.130` e `52.154.19.227` — não receberam **nenhuma resposta
  de TCP** em nenhum endereço do Senado, com o nosso User-Agent e com um
  `curl/8.5.0` genérico igualmente, enquanto buscavam um site de controle em
  menos de 60 ms. Vizinhos nas mesmas faixas da Azure passaram, então é lista
  por endereço, não faixa de nuvem recusada. É exatamente o que as noites
  ruins mostram por dentro: cerca de 264 requisições, 100% timeout, nenhum
  RST, nenhum erro de DNS, nenhum status HTTP, e a PRIMEIRA já morta — silêncio
  é assinatura de descarte em firewall; host derrubado responde com reset e
  host sobrecarregado responde com 5xx. Consequência prática: a espera de 10
  min do retry nasceu da hipótese de upstream sobrecarregado, que a medição
  derrubou, e caiu para 60 s. Esperar não desbloqueia endereço; só runner novo
  resolve. Com os 10% bloqueados medidos, três tentativas põem a chance de
  perder uma noite perto de uma em mil.

- **A tier noturna de contrato não acusa mais deriva quando o upstream está
  fora.** Nas noites de 02, 04, 08 e 11/09/2026 as 66 specs deram timeout
  contra os DOIS hosts do Senado — `0 ok` — e o job seguiu percorrendo o
  manifesto até o teto de 30 min cortá-lo. O painel do portfólio leu a
  conclusão e anunciou "a fonte mudou". Não tinha mudado: nenhuma asserção
  chegou a ser avaliada. Um detector de deriva que dá alarme falso em apagão
  é um detector que ninguém lê mais. As noites intercaladas fecharam verdes em
  86 a 116 s, e os mesmos endpoints respondem em menos de 1 s de uma conexão
  residencial, então o upstream está intermitentemente não atendendo o runner.
  Três mudanças: `UpstreamError` ganhou a bandeira `transport`, verdadeira só
  quando nenhuma resposta chegou (DNS, TCP, TLS, abort, orçamento) — o status
  sozinho não servia, porque 502 é usado tanto para Bad Gateway de verdade
  quanto para corpo que não parseia, que é justamente deriva; o refresher abre
  um disjuntor depois de 5 falhas de transporte seguidas sem nada capturado,
  saindo com código 3 em ~3 min e dizendo em letras claras que a deriva NÃO
  foi medida; e o workflow novo `Contract tests retry` re-roda só os jobs
  vermelhos num runner novo, até 3 tentativas. O IP de saída do runner passou
  a ser registrado, para a próxima noite ruim ser diagnosticável. Dependência
  faltando virou `MissingDependencyError`: não conta a favor nem contra o
  upstream, e deixou de ser repetida 3 vezes à toa.

- **As 67 tools `senado_*` recusam parâmetro que não existe.** Com o esquema
  aberto, o zod descartava a chave desconhecida em silêncio, o parâmetro que o
  chamador queria usar ficava com o default e a tool respondia OUTRA pergunta
  com cara de resposta. Medido no irmão `ibge-br-mcp` em 11/09/2026: `periodo`
  no singular, que o esquema não tem, devolveu a população de **2026** para uma
  pergunta sobre 2023, sem nenhum aviso — um agente reporta isso como o número
  de 2023. Resposta errada é pior que erro: erro o modelo corrige na chamada
  seguinte, resposta errada vira número em relatório. Aqui o campo minado é o
  maior do portfólio: 67 ferramentas, muitas com pares quase homônimos
  (`codigoSenador`/`codigoParlamentar`, `sigla`/`siglaComissao`).

  O conserto é de uma linha porque todas as tools passam por um funil só
  (`host.tool` em `src/server.ts`), que recebia a shape crua e a entregava ao
  SDK como objeto aberto. Agora ela vira `z.object(shape).strict()`, o que
  publica `additionalProperties: false` e faz o SDK responder
  `Unrecognized key: "<nome>"` — nomeando a chave, para o modelo se corrigir
  sozinho. **Mudança de superfície** nas 67.

  `search` e `fetch` continuam ABERTAS de propósito: entram pelo mesmo funil
  (`registerDeepResearchToolsSenado`), mas o contrato é da OpenAI e fechá-las
  seria mexer num contrato que não é nosso. Guarda em
  `tests/output-contract.test.ts`, nos dois sentidos.

  Preço consciente: erro de validação de esquema é respondido pelo SDK ANTES do
  callback, então não passa pela instrumentação e não aparece na telemetria.
  Troca-se visibilidade por prevenção.

## [3.7.0] - 2026-09-03

**`search` e `fetch` — o contrato Deep Research da OpenAI.** O deep research
do ChatGPT (e o company knowledge, e os workflows de pesquisa da API Responses)
só usa um servidor MCP que exponha EXATAMENTE essas duas tools; sem elas o
servidor era conector de chat e de diretório, mas não fonte de pesquisa. 67 →
**69 tools**. Nada muda nas 67 `senado_*`.

### Added

- **Grupo U — Deep Research (2 tools)**, `src/tools/deep-research.ts`, sobre
  `@sbissoli/mcp-search` 0.3.0 (dep nova). Acervo: senadores em exercício
  (`sen:<código>`, `/senador/lista/atual`) e colegiados ativos do Senado e do
  Congresso (`com:<código>`, `/comissao/lista/colegiados`) — as duas listas
  fechadas que a API publica inteiras; matérias ficam de fora (não há dump).
  Índice em memória construído no 1º uso (mesmas chaves de cache das
  `senado_listar_*`) e mantido por 24 h. `fetch` reusa as leituras reais de
  `senado_obter_senador` e `senado_obter_comissao` (extraídas em
  `fetchSenadorDetalhe`/`fetchComissaoColegiado`), com o mesmo cache e a mesma
  proveniência. `url` é sempre a página pública humana — perfil do senador em
  `www25.senado.leg.br` e a página da comissão em
  `legis.senado.leg.br/comissoes/comissao?codcol=<código>` (padrão verificado ao
  vivo: CAE, CCJ e CCAI respondem 200; código inexistente, 404).
- Desenho "coletor + shim": a fábrica do pacote é apontada para um coletor que
  só colhe `description` e `callback`; o registro passa pelo shim `host.tool`
  de `createServer` como o dos outros 20 grupos — filtro de perfil, título de
  `tool-titles.ts`, annotations, `outputSchema` permissivo ÚNICO (o gate de
  `output-contract` fica intacto) e `instrumentTool`. As duas ficam SÓ em
  `/mcp`; o perfil curado `/mcp/openai-app-v2` continua com 27.
- `provenanceExtras()` em `src/utils/provenance.ts`: os canais
  `structuredContent`/`_meta` do envelope sem o rodapé de texto — para tools
  cujo `content` é ditado por contrato externo.
- `npm run smoke:stdio` (o script existia sem entrada em `scripts`).
- Seção "ChatGPT (Deep Research)" nos dois READMEs; Grupo U no inventário.

### Changed

- Superfície: +2 tools (`search`, `fetch`); recurso `senado://catalogo` passa
  a listar o Grupo U e a dizer 69. Baselines `surface-*-3.6.0` → `3.7.0`.
- `parseComissaoItem` exportada de `comissoes.ts` (era mapeamento inline em
  `senado_listar_comissoes`).

### Fixed

- `scripts/smoke-stdio.mjs` pinava **66** tools — já estava errado (o servidor
  registrava 67) e ninguém viu porque nada o executava. Agora deriva a contagem do baseline
  `surface-stdio-<v>.json` mais recente e exercita `search` → `fetch` +
  id desconhecido ao vivo.
- README pt-BR dizia "25 ferramentas" no perfil curado do ChatGPT App
  (são 27; a frase quebrava linha e escapava do teste de contagem).

## [3.6.0] - 2026-08-30

Migra para o **MCP SDK v2** (`@modelcontextprotocol/server` 2.0.0) e fecha os
achados de conformidade. Produção de **114/122 (93,4%) para 173/173 = 100%**.

O NÚMERO ANTIGO MEDIA UM UNIVERSO MENOR, e é isso que a migração revelou: o
denominador foi de 122 para 173. Na v1 o ciclo 2026-07-28 não existe, então o
auditor pulava dezenas de regras — a nota de 93,4% escondia que o servidor não
falava a versão corrente.

Nada muda para quem usa: as mesmas 67 tools, os mesmos schemas, o mesmo
comportamento. O pacote é só binário (`npx senado-br-mcp`), sem API exportada.

### Changed

- **SDK v2.** O que tornou a migração contida foi o shim: os 20 módulos de grupo
  nunca chamaram o SDK direto, chamam `server.tool()` instalado por
  `createServer`. Trocar imports foi mecânico em 27 arquivos; o trabalho real foi
  declarar o tipo do que os módulos consomem (`src/tool-host.ts`) — até então
  diziam receber `McpServer` e chamavam um método que a v1 expunha e a v2 não.
  De quebra, o `params` de 65 callbacks deixou de ser `any` implícito.
- `createMcpHandler` passa a receber FÁBRICA e não instância (a v2 exige um
  `McpServer` novo por request).
- **O bundle do Worker caiu de 3794 para 1803 KiB** — o SDK v1 não é mais
  empacotado.
- TypeScript 7.0.2, `zod` 4.5.4, `agents` 0.5 -> 0.22, `wrangler` 4.127,
  `@cloudflare/workers-types` v5 e `@sbissoli/mcp-stats` 0.2.0.

### Added

- `title` no `serverInfo` do handshake, e `server/discover` anunciando todas as
  revisões atendidas.
- Cursor de paginação inválido recusado com JSON-RPC `-32602` nos quatro
  endpoints de lista, nas duas bordas por onde a mensagem entra.

### Fixed

- `cli.ts` conectava o transporte à mão (`server.connect`), o que atende só o
  ciclo legado. Com `serveStdio` o stdio foi de 127/144 para 146/148 — **sem uma
  falha de diferença nos dois casos**: eram 19 pontos de regras que sequer
  chegavam a ser avaliadas.
- O `websiteUrl` do handshake apontava para o repositório enquanto o manifesto
  apontava para o domínio próprio, que é quem serve o ícone.
- O stderr do wrangler em `d1.ts` e `d1-read.ts` usava `toString()`, que num
  `Uint8Array` devolveria "104,101,..." em vez do texto — mensagem de erro
  ilegível sem ninguém notar.

### CI

- Catraca do `mcpscore` em 98 (stdio) e 100 (produção).
- O `output-contract` deixou de pinar a string do dialeto de JSON Schema: a v2
  emite `2020-12` onde a v1 emitia `draft-07`, e o teste reprovava uma troca de
  biblioteca como se fosse regressão. Agora guarda a FORMA e exige só que o
  `$schema` exista.

## [3.5.1]

### Added
- **`icons` declared in `server.json`.** The server already served a 512×512 icon
  at `/icon.jpg` and already advertised it in the MCP handshake (`serverInfo.icons`,
  `src/server.ts`), but the registry manifest never declared it — and the registry
  is what directories snapshot. The mcpindex.ai Quality Score awards 5 completeness
  points for a declared icon, so the server sat at 95/100 while owning a perfectly
  good icon. Same URL as `serverInfo`, so the two cannot drift; hosted on the
  server's own domain, which is what the MCP schema recommends over a third-party
  host. A published version is immutable in the MCP Registry, so metadata only
  reaches it through a release.

## [3.5.0]

### Changed
- **Provenance envelope migrated to the portfolio-wide contract v1.0** ([`@sbissoli/mcp-provenance`](https://www.npmjs.com/package/@sbissoli/mcp-provenance)). The server now builds a validated canonical provenance model per response and emits its **`concise` projection**: a fixed 6-key block — `source`, `source_url`, `data_vintage`, `retrieved_at`, `citation`, `license` — with explicit `null` for unknown values, in `structuredContent.provenance` and mirrored under the same namespaced `_meta` keys. Visible changes for consumers: `reference_period` is renamed **`data_vintage`** (also inside the canonical `field_sources`); previously-omitted optional fields now appear as explicit `null`; `dataset_id`, `api_version` and `field_sources` left the emitted block (they live in the canonical model, are validated on every build, and keep informing the `attribution` URL list, which is unchanged); and the text footer follows the contract's fixed wording — source line ("Fonte: … · url · dados de … · extraído em …"), license line, and a closing reader notice that the full reference can be requested in the conversation. Timestamps remain Brasília time (-03:00), preserved through the cache. The ChatGPT-App widget now reads `data_vintage`.

## [3.4.4]

### Changed
- **Fase-1 adoption of the portfolio packages** (behavior-preserving): the statistics core of `src/utils/estatisticas.ts` now comes from [`@sbissoli/mcp-stats`](https://www.npmjs.com/package/@sbissoli/mcp-stats) (the module remains as a pt-BR adapter; responses are byte-identical) and the eval harness (`evals/`) now imports [`@sbissoli/mcp-evals`](https://www.npmjs.com/package/@sbissoli/mcp-evals) (`evals/catalog.ts` keeps only the server's GROUPS; `score.ts`/`retry.ts` were removed in favor of the package, which reproduces the gate messages byte-for-byte).
- **Purge internal vocabulary from statistics responses.** Live testing showed the model transcribing raw field names, parameter names, enum values and technical `aviso` messages into user-facing prose (`valorTotalTransacoes`, `regimeEspecial = true`, "caiu no default", `tipo=supridos`) — jargon meaningful only to someone who knows the MCP internals. Across all five statistics tools: (1) `aviso` messages rewritten in plain language, with no raw field/param names (e.g. "A medida solicitada não está disponível para esta relação; a estatística usa: total gasto no cartão."); (2) a human `campoAnalisado` label accompanies the raw `campo` (e.g. `valorTotalTransacoes` → "total gasto no cartão"); (3) `agrupadoPorRotulo` accompanies the raw `agrupadoPor`; (4) in `senado_suprimento_fundos`, the raw `regimeEspecial` flag (boolean/`S`/`N`) becomes plain text ("regime especial"/"regime comum") in both ranking entries and group keys; (5) a strong new server-instruction forbids transcribing any internal field/param/enum name or technical aviso, directing the model to the human labels. A follow-up round closed two further leak sources found in live testing: the raw `campo`/`agrupadoPor` echoes were removed from the statistics output entirely (only the human `campoAnalisado`/`agrupadoPorRotulo` remain — the fallback logic is still covered by tests via those labels), and the tool descriptions were cleaned of the "cai no default com aviso" mechanic and the field-name-heavy prose (the `z.enum` values the model needs to call the tool are kept). A second server-instruction now also forbids narrating the internal mechanism (which field/param was requested, defaults, avisos, endpoints) — the model should state only what the data is and is not, in plain terms. The previously-deferred gap is now closed: `atos-concessao` statistics join the supridos registry (`tipo=supridos`, ~1 MB, cached by year) so each ranking entry carries the beneficiary's `suprido` NAME — the response can now say "Francisco …" instead of "suprido 14568" — and a new `agruparPor='suprido'` ranks beneficiaries by name. The registry fetch degrades gracefully to name = null on failure.
- **Reader-facing verbalization of statistics.** The `estatisticas: true` envelope no longer surfaces builder shorthand to the user. `percentis` changed from a `{ p25…p99 }` object to a self-documenting list of `{ percentil, valor, rotulo }`, where `rotulo` reads in plain Portuguese (e.g. `"99% dos valores são iguais ou inferiores a R$ 90.026,29"`, median flagged as such) — so the model verbalizes the meaning instead of parroting "p99". In `senado_remuneracoes_servidores`, the internal payroll row id previously exposed as `sequencial` in ranking/extreme entries is now `idInternoFolha` and flagged (in the server instructions) as disambiguation-only, never to be cited as a public identifier. Likewise in `senado_suprimento_fundos` (tipo `atos-concessao`), the raw `codigo_suprido` is renamed `codigoInternoSuprido` and the citable `codigoAtoConcessao`/`data` are now carried so ranking entries have a public reference (the array-valued `elementoDespesa`, useless as an identifier, was dropped from those entries — the `agruparPor` path is unchanged). Two new server-instruction lines codify this for all clients. Affects the five `estatisticas` tools. Internally, the four byte-identical `arredondarEstatisticas`/`arredondarEntradas` copies were consolidated into shared helpers in `src/utils/estatisticas.ts` (`formatarBRL`, `rotularPercentis`, `arredondarEstatisticas`, `arredondarEntradas`).

## [3.4.0]

### Added
- **`estatisticas: true` mode** on five administrative tools (`senado_remuneracoes_servidores`, `senado_ceaps`, `senado_execucao_orcamentaria`, `senado_horas_extras`, `senado_suprimento_fundos`) — returns a quantitative envelope (min/max/mean/median/percentiles plus top/bottom ranking, with optional `campo`/`agruparPor`/`topN`) so max/min/median/ranking questions no longer require paginating the detail mode.

### Changed
- Enriched tool descriptions (Parameters/Behavior/Usage) on 12 tools: `senado_buscar_legislacao`, `senado_obter_legislacao`, `senado_discursos_senador`, `senado_discurso_texto`, `senado_notas_taquigraficas`, `senado_videos_taquigrafia`, `senado_distribuicao_materias`, `senado_resultado_veto`, `senado_tabelas_plenario`, `senado_tabelas_processo`, `senado_contratacao_detalhe`, `senado_ecidadania_obter_evento` — they now disclose pagination/empty/error behavior, parameter semantics (AND filters, internal id vs. law number, enum-by-value), and when-not-to-use guidance. Descriptions only; no logic change.
- Node 20 is now the project baseline (vitest 4 requires ≥20); CI runs a Node 20/22 test matrix on push/PR, with a typecheck+test workflow and README badge.
- Release versioning is now single-source: `package.json` is authoritative and `npm version <bump>` mirrors it into `server.json` and `src/version.ts` via a `version` lifecycle hook.

### Fixed
- Bug-sweep (38 fixes) across pt-BR money parsing, upstream root realignment for the migrated `/processo`/`/votacao` endpoints, senator/plenary/veto field mapping, e-Cidadania anti-injection wrapping and comment-source correction, and orçamento ofícios projection/pagination.

## [3.3.1]

### Changed
- `agents` moved from `dependencies` to `devDependencies` — it is only used by the Worker entrypoint (`src/index.ts`), which the npm/stdio build excludes, so `npx senado-br-mcp` no longer downloads it (~1.1 MB + transitive deps). The hosted Worker still bundles it at build time; no behavior change.

## [3.3.0]

### Added
- Error envelope is now richer and symmetric with successful results: every tool error carries an actionable `hint` (derived from `retryable`) alongside `error`/`retryable`, and the same payload is returned as `structuredContent` so clients can parse errors deterministically. Additive — existing `{ error, retryable }` consumers are unaffected.

### Fixed
- e-Cidadania (which uses its own fetch, not the shared upstream throttle) now marks transient failures (HTTP 5xx/429, timeouts, network errors) as `retryable: true`; only 4xx stay non-retryable.

## [3.2.0]

### Added
- **npm/stdio channel** — the same server now runs locally via `npx senado-br-mcp` (stdio transport), published to npm and advertised in the official MCP Registry alongside the hosted remote. Reaches the official government APIs directly.
- **Provenance** — the level-1 provenance envelope (source, source_url, dataset_id, reference_period, retrieved_at, attribution) now covers all tools, not just the initial pilot set.
- Public `GET /status` endpoint (version + last-deploy id/timestamp) and per-tool usage telemetry in Cloudflare Analytics Engine (PII-free).

## [3.1.0]

### Added
- **Prompts** capability — 4 reusable pt-BR workflow templates: CEAPS expenses, bill tracking, senator votes, and an e-Cidadania overview.
- **Resources** capability — 5 static context docs: usage guide, tool catalog, glossary, and the tipos-matéria / UFs reference tables.
- `LICENSE` file (MIT).

## [3.0.0]

### Changed (BREAKING)
- Consolidated 90 → 65 tools by merging near-duplicate tools into enum parameters (e.g. reference tables → `senado_tabelas_referencia`; per-process sub-resources → `senado_processo_detalhe`; `senado_mesa` with a `casa` param; `senado_search_votacoes` absorbing the recent-votes/list tools). Several tool names were removed or renamed.

## [2.3.0]

### Added
- Every tool now declares MCP annotations (`readOnlyHint`, `openWorldHint`) and a structured-output schema.

### Changed
- The original project moved its canonical endpoint to a custom domain and retained a fallback address.

## [2.2.0]

### Added
- Administrative domain (groups O, P, Q, R — 16 tools) consuming `adm.senado.gov.br`. Large datasets (CEAPS ≈ 10 MB/year, payroll ≈ 5.5 MB/month) are fetched once, cached, and filtered/aggregated inside the Worker — tools never return raw dumps.

## [2.1.0]

### Changed
- Migrated all tools that consumed upstream-deprecated endpoints (the legacy `/materia/*` family and `/senador/{codigo}/votacoes`) to the v3 `/processo` and `/votacao` APIs, keeping tool names and output keys stable.
