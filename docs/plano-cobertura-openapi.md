# Plano de ampliação da cobertura das APIs do Senado

**Status em 19/12/2026 — implementação adiada até a validação pública de produção.** A primeira entrega proposta amplia as consultas de transparência administrativa e financeira. As prioridades refletem o interesse público estimado. O levantamento não mediu demanda por ferramenta.

## Quando retomar

Antes de iniciar, registrar a data e o resultado das verificações abaixo.

- [ ] Confirmar que os domínios institucionais resolvem pelo DNS público e que o HTTPS funciona de uma rede externa, sem alterar o arquivo de hosts nem forçar a resolução de nomes.
- [ ] Em [mcp.senado.leg.br/transparencia](https://mcp.senado.leg.br/transparencia) e [mcp.senado.gov.br/transparencia](https://mcp.senado.gov.br/transparencia), verificar a página, a saúde do serviço e uma sessão MCP com `initialize`, `tools/list` e uma consulta real.
- [ ] Conferir no monitor privado se as cargas periódicas, a atualização do acervo e o consumo de recursos estão estáveis. Registrar apenas resultados agregados na documentação pública.
- [ ] Atualizar o [inventário de rotas](../tests/fixtures/operacoes-openapi.json) com `node --import tsx scripts/contract/retrato-openapi.ts` e executar `npm test -- tests/cobertura-openapi.test.ts`. Comparar os resultados com as ferramentas atuais antes de confirmar cada lacuna.

## Primeira entrega proposta

Priorizar novos parâmetros nas ferramentas existentes. Preservar as chamadas atuais e seus formatos de resposta.

1. **Recursos utilizados por senador e ano** em `senado_senadores_admin`. A [amostra de 2025](https://adm.senado.gov.br/adm-dadosabertos/api/v1/senadores/4994/recursos-utilizados?ano=2025) retornou cotas, gastos não inclusos, benefícios e pessoal. Preservar as categorias da fonte, testar anos sem dados e evitar somar componentes sobrepostos.
2. **Contratações diretas** em `senado_contratacoes_lista`. Incluir filtros por ano e vigência e distinguir as modalidades de dispensa e inexigibilidade quando identificadas pela fonte. A [consulta por 2025](https://adm.senado.gov.br/adm-dadosabertos/api/v1/contratacoes/contratacoes-diretas?ano=2025) retornou 141 registros. Validar vigência, filtros e paginação. Distinguir o valor registrado do valor efetivamente pago. Revisar os campos de identificação pessoal antes de gravar exemplos de teste.
3. **Empenhos vinculados a pagamentos** em `senado_contratacao_detalhe`. Aceitar a identificação da contratação e do pagamento. Conferir a relação com os empenhos e testar pagamentos sem vínculo ou com vários empenhos. Distinguir os valores empenhados dos efetivamente pagos.
4. **Detalhamentos de licitações** em `senado_licitacoes`. Permitir a consulta por ID de licitação e, opcionalmente, por ID do detalhamento. Comparar os dados com os já retornados pela busca por objeto e testar IDs inexistentes ou de outra licitação.

## Critérios de aceite

- Utilizar consultas sob demanda, cache e paginação quando aplicável. A proposta dispensa novas cargas periódicas e novos objetos no MinIO.
- Informar a fonte, o período de referência e os critérios de cálculo. Revisar a exposição de dados pessoais nas respostas e nos exemplos de teste.
- Cobrir resultados válidos, vazios e erros da API com testes reproduzíveis. Adicionar gravações de contrato e atualizar os modos manuais conforme a cobertura evoluir.
- Executar a verificação de tipos, a suíte de testes e os [testes de contrato](contract-tests.pt-BR.md). Conferir a compatibilidade com o container e validar as consultas em homologação antes da promoção. Avaliar separadamente a seleção de ferramentas da integração OpenAI.

## Etapas seguintes

Quadro de cargos efetivos em `senado_pessoal_tabelas`. A [consulta agrupada](https://adm.senado.gov.br/adm-dadosabertos/api/v1/gestao/quadro-cargos-efetivos/agrupado) retornou seis categorias e o total geral. Conferir totais de ocupados e vagos sem contabilizar subtotais em duplicidade.

Também avaliar diretores e coordenadores por unidade e a composição histórica de comissões mistas. Deixar tabelas auxiliares legislativas e formatos de exportação para uma etapa posterior. Tratar os 39 formatos pendentes separadamente para evitar contar uma exportação como nova consulta.

## Como interpretar o levantamento

O [PR #3 de Sidney Bissoli](https://github.com/DataSenado/senado-br-mcp/pull/3), incorporado em [bc780bc](https://github.com/DataSenado/senado-br-mcp/commit/bc780bc05dd79e022d9f54c592a77d10bc95ba43), valida as rotas usadas pelo MCP. A classificação abaixo recupera a matriz da primeira proposta (`7cdeaa2`), retirada da revisão final. A manutenção dessa classificação é manual.

| Situação | Administrativa | Legislativa | Total |
|---|---:|---:|---:|
| Sem consulta equivalente | 17 | 11 | 28 |
| Cobertura parcial | 9 | 11 | 20 |
| Comparação pendente | 3 | 1 | 4 |
| **Total** | **29** | **23** | **52** |

As 52 rotas constavam como ativas nas especificações [administrativa](https://adm.senado.gov.br/adm-dadosabertos/v3/api-docs) e [legislativa](https://legis.senado.leg.br/dadosabertos/v3/api-docs) consultadas no levantamento. As justificativas originais a seguir ainda exigem verificação individual. Uma ferramenta pode atender a várias rotas.

## Sem consulta equivalente (28)

- `adm /api/v1/contratacoes/contratacoes-diretas` — As listas de contratos, atas e notas de empenho não identificam o conjunto de contratações diretas por ano e vigência.
- `adm /api/v1/contratacoes/{tipoContratacao}/{id}/pagamentos/{id_pagamento}/empenhos` — PagamentoDto não relaciona empenhos. Notas de empenho e empenhos de suprimento de fundos não resolvem o vínculo com o ID do pagamento.
- `adm /api/v1/licitacoes/convocacoes` — A busca de licitações por número ou objeto não oferece a relação de convocações públicas (listarConvocacoesPublicas).
- `adm /api/v1/licitacoes/credenciamentos` — Falta a lista de credenciamentos. A OpenAPI repete o resumo de convocações, mas identifica outra operação, listarCredenciamentos.
- `adm /api/v1/gestao/diretores-e-coordenadores` — O organograma descreve unidades. Faltam os pares titular e substituto por setor de DiretoresECoordenadoresDto.
- `adm /api/v1/gestao/diretores-e-coordenadores/agrupado` — Falta a relação de dirigentes agrupada por setor. Depende dos mesmos titulares e substitutos da lista simples.
- `adm /api/v1/gestao/quadro-cargos-efetivos` — A lista de cargos traz nomes. Faltam ocupação, vagas anteriores e atuais e variações por categoria, nível e especialidade.
- `adm /api/v1/gestao/quadro-cargos-efetivos/agrupado` — Faltam os grupos por categoria e o total geral do quadro efetivo de ResumoQuadroCargoEfetivoDto.
- `adm /api/v1/senadores/pensionistas-ipc` — Pensionistas de ex-senadores do IPC constituem uma relação própria. As listas de aposentados e de pensionistas de servidores não identificam esse conjunto.
- `adm /api/v1/senadores/{codigoParlamentar}/recursos-utilizados` — CEAPS, moradia e escritórios são consultas separadas. Falta o demonstrativo de recursos utilizados por código e ano, cujo conteúdo integral não está descrito em ResponseWrapper.
- `adm /api/v1/servidores/aposentados-comissionados/{matricula}` — Não há busca por matrícula de comissionado aposentado. A busca por nome entre inativos não identifica univocamente o registro de AposentadoDto.
- `adm /api/v1/servidores/aposentados-efetivos/{matricula}` — Falta a busca de efetivo aposentado por matrícula e o detalhe de AposentadoDto. A previsão de aposentadoria trata de outro universo.
- `adm /api/v1/servidores/cedidos/infraero-para-senado` — A gravação de ativos contém cessões para o Senado com órgão de origem nulo. Não há recorte Infraero e filtrar a origem não garante o conjunto completo.
- `adm /api/v1/servidores/exercicio-provisorio` — EXERCICIO_PROVISORIO existe no filtro da API geral. A ferramenta não oferece esse vínculo e a gravação de ativos não comprova a lista.
- `adm /api/v1/servidores/exonerados` — Falta a série de exonerações. A descrição de inativos enumera grupos de aposentados e não cobre esse histórico.
- `adm /api/v1/servidores/pensionistas/remuneracoes/{ano}/{mes}` — A relação de pensionistas não fornece a folha mensal. A ferramenta de remuneração consulta a folha de servidores.
- `adm /api/v1/servidores/quadro-servidores-estaveis-e-nao-estaveis` — Falta o quadro por estabilidade. Vínculo efetivo e situação funcional não permitem deduzir estabilidade.
- `legis /dadosabertos/comissao/lista/tiposColegiado` — A lista de colegiados ativos só expõe a descrição dos tipos observados. Falta o catálogo oficial de tipos de colegiado.
- `legis /dadosabertos/composicao/comissao/resumida/mista/{codigo}/{dataInicio}/{dataFim}` — A consulta de membros é atual. Históricos individuais de senadores não recompõem a comissão mista inteira no intervalo solicitado.
- `legis /dadosabertos/composicao/lideranca/tipos` — parseLideranca devolve a sigla e a descrição de cada liderança observada. Falta a tabela completa de tipos de liderança.
- `legis /dadosabertos/composicao/lideranca/tipos-unidade` — A lista de lideranças traz a descrição da unidade, sem o catálogo de códigos e tipos de unidade.
- `legis /dadosabertos/composicao/lista/cn/{tipo}` — Falta a composição do Congresso por tipo, como CPMI, veto e MPV. Identificar colegiados mistos pelo nome não fornece as respectivas bancadas.
- `legis /dadosabertos/composicao/lista/tiposCargo` — A presidência e a vice-presidência de uma comissão e os cargos de um senador não fornecem a tabela de tipos de cargo das duas casas.
- `legis /dadosabertos/legislacao/termos` — Falta a pesquisa do catálogo por tipo e termo. A indexação de uma norma individual não consulta o vocabulário.
- `legis /dadosabertos/legislacao/tiposPublicacao` — A tabela tipos-norma classifica normas. Falta o domínio dos tipos de publicação.
- `legis /dadosabertos/legislacao/tiposVide` — Falta a tabela de tipos de declaração (listaTiposVide), distinta dos tipos de norma.
- `legis /dadosabertos/legislacao/tiposdeclaracao/detalhe` — Falta o catálogo de detalhes de declaração, separado dos tipos gerais na OpenAPI.
- `legis /dadosabertos/legislacao/urn` — A busca aceita tipo, número, ano ou data e o detalhe exige código interno. Nenhum desses parâmetros resolve diretamente uma URN.

## Cobertura parcial (20)

- `adm /api/v1/contratacoes/contratos/terceirizados/{id}` — A lista geral mostra numeroContrato e situação. parseTerceirizado descarta codContrato e faltam a consulta por ID e o filtro ATIVO, SUBSTITUTO ou TODOS.
- `adm /api/v1/contratacoes/licitacoes/{id}/detalhamentos` — O caso licitacoes-limpeza traz detalhamentos com ID, tipo, criação, descrição e link. A busca exige número ou objeto da licitação, sem acesso direto pelo ID.
- `adm /api/v1/contratacoes/licitacoes/{id}/detalhamentos/{id_detalhamento}` — podarLicitacao preserva o ID de cada detalhe e remove a cópia da licitação. É preciso localizar a licitação e percorrer os detalhes para selecionar um ID.
- `adm /api/v1/senadores` — A lista legislativa identifica os senadores em exercício. Na amostra administrativa há também chefeGabinete, endereco e telefones, ausentes em parseSenadorResumo.
- `adm /api/v1/servidores/aposentados-comissionados` — A descrição de inativos inclui aposentados com vínculo COMISSIONADO. parseServidor não expõe matrícula, data nem tipo da aposentadoria do cadastro específico.
- `adm /api/v1/servidores/aposentados-efetivos` — A descrição de inativos inclui aposentados com vínculo EFETIVO. parseServidor não expõe matrícula, data nem tipo da aposentadoria do cadastro específico.
- `adm /api/v1/servidores/cedidos/para-senado` — A gravação de ativos contém cedido.tipo_cessao igual a para SF, às vezes sem orgao_origem. Falta consulta pela direção da cessão e conferência da abrangência.
- `adm /api/v1/servidores/cedidos/pelo-senado` — A gravação de ativos contém cedido.tipo_cessao igual a pelo SF e orgao_destino. Falta consulta pela direção da cessão e conferência da abrangência.
- `adm /api/v1/servidores/servidores` — Há quatro listas e busca parcial por lotação e cargo. Faltam combinações de igualdade por vínculo e situação, inclusive DESLIGADO.
- `legis /dadosabertos/comissao/lista/mistas` — O filtro procura a palavra mista no nome dos colegiados ativos. É uma aproximação da lista oficial e não verifica a natureza de cada colegiado.
- `legis /dadosabertos/comissao/lista/{tipo}` — Os filtros textuais incluem CPI, permanente e temporária. Falta orgaos e o filtro não restringe a casa ao Senado. A gravação de colegiados inclui também o Congresso.
- `legis /dadosabertos/comissao/reuniao/{sigla}/documento/{tipoDocumento}` — Há urlResultado e urlPauta para uma reunião resolvida. O código prioriza a pauta cheia. Falta escolher pauta simples, cheia ou resultado da última reunião por sigla.
- `legis /dadosabertos/composicao/comissao/atual/mista/{codigo}` — Os 12 nomes da CCAI coincidiram com a composição oficial de 09/12/2026, inclusive seis deputados. A consulta exige sigla e não identifica a casa de cada membro. Uma comissão não comprova todas as mistas.
- `legis /dadosabertos/composicao/lista/partidos` — A tabela deriva as bancadas dos senadores em exercício. Não inclui o catálogo de partidos extintos ou sem representação atual no Senado.
- `legis /dadosabertos/composicao/lista/{tipo}` — É possível consultar os membros ativos por sigla após listar comissões. Faltam a composição por tipo em uma consulta e os recortes orgaos e cpmi.
- `legis /dadosabertos/senador/partidos` — A tabela cobre as bancadas presentes. Filiações individuais não substituem o catálogo de partidos ativos e extintos. Comparar com composicao/lista/partidos antes de implementar ambos.
- `legis /dadosabertos/senador/lista/legislatura/{legislaturaInicio}/{legislaturaFim}` — É possível percorrer legislaturas isoladas. A união não aplica os limites de mandato, participação e exercício histórico da rota. emExercicio reflete a situação de hoje.
- `legis /dadosabertos/legislacao/{tipo}/{numdata}/{anoseq}` — Os casos da Lei 14.133/2021 ligam a busca por tipo, número e ano ao detalhe 33382036. Falta a combinação data e sequencial. A busca por ano começa em 1900.
- `legis /dadosabertos/materia/lista/tramitacao` — A busca informa total para os filtros aceitos, como sigla e ano. Falta o quadro agregado por tipo ou colegiado onde o processo tramita, com filtro por comissão.
- `legis /dadosabertos/orcamento/oficios/{numeroSedol}` — parseOficio devolve ID, protocolo e emendas quando solicitadas. Faltam busca por SEDOL ou ID e campos das emendas, como o código da unidade orçamentária.

## Comparação pendente (4)

- `adm /api/v1/contratacoes/{tipoContratacao}/{id}/pagamentos/{id_pagamento}/documentos_fiscais` — PagamentoDto prevê documentos_fiscais e a ferramenta repassa os itens. Comparar o conteúdo aninhado e a rota específica para o mesmo pagamento. A gravação de aditivos não prova esse campo.
- `adm /api/v1/gestao/quadro-funcoes-comissionadas` — A gravação de quantitativos traz nível, vagas e totais. A rota de gestão declara só ResponseWrapper. Conferir se o quadro tem as mesmas linhas, colunas e referência temporal.
- `adm /api/v1/senadores/{codigoParlamentar}` — Há biografia e mandatos pelo código na API legislativa. O detalhe administrativo declara apenas object. Comparar os campos de gabinete e contato para o mesmo parlamentar.
- `legis /dadosabertos/legislacao/classes` — A hierarquia de processos tem escopo declarado diferente da classificação de normas, projetos e pronunciamentos. Comparar códigos e hierarquia antes de reutilizá-la.
