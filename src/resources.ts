/**
 * MCP Resources — static contextual data a user/agent can attach: an overview guide,
 * the tool catalog, a glossary of Senate acronyms, and the fixed reference tables.
 *
 * All resources are static (no upstream calls) so they are always available — which
 * keeps them reliable for marketplace validation. Registered per-request in server.ts
 * via registerResources(server). Content builders are exported for tests.
 */

import { OPENAI_APP_TOOL_ALLOWLIST, type SenadoToolProfile } from "./app-surface.js";
import type { McpServer } from "@modelcontextprotocol/server";
import { TIPOS_MATERIA, UFS } from "./tools/referencia.js";

/** Os exemplos deste guia são executados sobre as gravações em tests/guia.test.ts. */
export function buildGuia(perfil: SenadoToolProfile = "full"): string {
  const completo = perfil === "full";
  return [
    completo ? "# Senado BR MCP — guia do perfil completo" : "# Guia do perfil reduzido",
    "## Cobertura por intenção",
    "Veja as ferramentas deste perfil em senado://catalogo e os argumentos em `tools/list`. " +
    "As datas abaixo são exemplos. Informe as datas reais da pergunta em horário de Brasília. " +
    "Confira a fonte e o período em `provenance` e leia os avisos da resposta. Este guia descreve capacidades. " +
    "Se uma fonte falhar ou a leitura for parcial, informe o que ficou sem verificação. " +
    "Mantenha filtros e limite entre páginas. Não some totais repetidos.",
    "### O que aconteceu no Senado no último mês?",
    'Nos dados legislativos, consulte `senado_resultado_plenario` `{"escopo":"mes","data":"20261201"}` ' +
    "para cada mês civil atingido. Siga `argumentosProximaPagina` até null e selecione as datas pedidas. " +
    "Separe Senado (SF) e Congresso (CN) pela Casa. Conte cada sessão uma vez, mesmo quando dividida entre páginas. " +
    "O resumo mensal omite sessões sem itens. Confira o resultado de cada item, o último turno e o destino. " +
    "Para um panorama mais amplo, consulte também as comissões. Atualizações de processos, sozinhas, não resumem o mês.",
    "### O que aconteceu ontem na comissão de meio ambiente?",
    'Confirme a sigla CMA em `senado_listar_comissoes` `{"casa":"SF"}`. Na agenda legislativa, repita a data nos dois campos de ' +
    '`senado_reunioes_comissao` `{"sigla":"CMA","dataInicio":"20261221","dataFim":"20261221"}`. ' +
    "A lista cobre até 31 dias inclusivos, sem paginação. Para cada reunião, passe `codigo` como `codigoReuniao` a `senado_reuniao_comissao`. " +
    "Distinga reunião realizada, cancelada, previsão e dia sem registro. Confira `diasNaoLidos`. Agenda ainda não publicada não prova ausência. " +
    "Se buscar por sigla e data, `ultimaReuniao` pode pertencer a outro dia.",
    "### Quem propôs a PEC?",
    'Na base legislativa, use `senado_buscar_materias` `{"sigla":"PEC","numero":45,"ano":2019}`. ' +
    "O ano identifica a numeração. Se necessário, continue com `argumentosProximaPagina`. " +
    "Para a matéria escolhida, copie `argumentosDetalhe` quando disponível ou passe `codigo` como `codigoMateria` " +
    'a `senado_obter_materia` `{"codigoMateria":158930}`. `idProcesso` é outra chave. ' +
    "Leia `autoriaIniciativa` para identificar os proponentes e `autoriaDocumento` para os autores do texto. " +
    "Se uma lista faltar, não a deduza da outra.",
    "### Como pesquisar decisões sobre um tema?",
    "Em `senado_buscar_materias`, combine `palavraChave` com `dataInicioDeliberacao` e `dataFimDeliberacao` em intervalos de até um ano. " +
    (completo
      ? "Confira as siglas em `senado_tabelas_processo` com `tabela=tipos-decisao`. "
      : "Sem equivalente neste perfil para consultar a tabela de tipos de decisão. ") +
    "Em `siglaTipoDeliberacao`, distinga `APROVADA_NO_PLENARIO` e `APROVADA_EM_COMISSAO_TERMINATIVA`. " +
    "Verifique data, órgão e efeito de cada decisão. " +
    "Teste termos alternativos e conte uma vez cada código de matéria. Recusa do termo, sigla desconhecida ou `partesNaoLidas` não comprovam ausência.",
    "### Qual foi o placar da comissão?",
    completo
      ? 'Nos dados legislativos, use `senado_votacao_comissao` `{"por":"comissao","siglaComissao":"CCJ","dataInicio":"20231101","dataFim":"20231110"}`. ' +
        "As datas são da reunião. Siga `argumentosProximaPagina`. Confira o objeto, `codigoReuniao` e o código da votação, próprio da comissão. " +
        "Conte cada votação uma vez e use `totalSim`, `totalNao` e `totalAbstencao` publicados. A lista nominal pode ser parcial ou repetida. " +
        "Para votações do Plenário use `senado_search_votacoes` e `senado_obter_votacao`."
      : "Sem equivalente neste perfil para a consulta de votações em comissão. O resultado da reunião pode informar a decisão. " +
        "Os códigos de `senado_obter_votacao` são do Plenário. Nunca use o placar de uma consulta pública como voto parlamentar.",
    "### Qual é a lei promulgada?",
    completo
      ? 'Busque a norma na legislação federal com `senado_buscar_legislacao` `{"tipo":"LEI","numero":14133,"ano":2021}`. ' +
        "Se houver mais normas, avance `pagina` conforme o aviso, com os mesmos filtros e limite. Use `argumentosDetalhe` ou o código da norma em " +
        '`senado_obter_legislacao` `{"codigo":33382036}`. Confira espécie, número, ano, código e data no detalhe. ' +
        "A Lei 14.133/2021 pode vir como `LEI-n`. Uma emenda constitucional é outra espécie de norma."
      : "Sem equivalente neste perfil para buscar e abrir a norma promulgada. A aprovação de uma matéria não comprova vigência.",
    "### Quem mais recebeu pela CEAPS?",
    'Na base administrativa anual use `senado_ceaps` `{"ano":2023,"mes":1,"estatisticas":true,"agruparPor":"fornecedor","limiteGrupos":3}`. ' +
    "Omita `mes` para o exercício inteiro. Confira `periodoReferencia`, `filtrosAplicados` e `criterioFornecedor`. " +
    "A ferramenta filtra antes de agrupar por fornecedor. Use `limiteGrupos` (1 a 50) para os maiores valores somados, sem paginação. " +
    "`totalDespesas` e `valorTotal` abrangem todo o recorte. Para os extremos individuais, use `estatisticas=true` e `topN` sem `agruparPor`.",
    "### Como votaram os cidadãos?",
    'No e-Cidadania use `senado_ecidadania_listar_consultas` `{"status":"todas"}`. ' +
    "Siga o aviso de próxima página com os mesmos filtros e limite. Passe o `id` da consulta a `senado_ecidadania_obter_consulta`. " +
    "São votos de participantes no corte informado, distintos dos votos parlamentares. Uma amostra de destaques não cobre o universo. " +
    (completo
      ? "Para o histórico por UF, use `senado_ecidadania_consultas_votos` com `materia` e `uf`. Uma UF ausente não comprova zero votos."
      : "Sem equivalente neste perfil para o histórico por UF."),
    "## Outros caminhos",
    "- Localize parlamentares em `senado_listar_senadores` e consulte seus votos em `senado_votacoes_senador`.\n" +
    "- Para contratos e lotações, comece em `senado_contratos` e `senado_servidores`, respectivamente.\n" +
    "- Para ideias e apoios, comece em `senado_ecidadania_listar_ideias`.\n" +
    "- Para falas, consulte `senado_notas_taquigraficas` quando houver notas da sessão ou reunião. " +
    (completo
      ? "Para contar pronunciamentos no período use `senado_discursos_plenario`.\n" +
        "- Consulte siglas e tipos em `senado_tabelas_referencia` e processos em `senado_obter_processo` com `idProcesso`."
      : "Sem equivalente neste perfil para contar os pronunciamentos do Plenário por período."),
  ].join("\n\n");
}

/** Compact grouped catalog of all 69 tools. */
export function buildCatalogo(perfil: SenadoToolProfile = "full"): string {
  if (perfil === "openai-app") return [
    `# Catálogo do perfil reduzido (${OPENAI_APP_TOOL_ALLOWLIST.size} ferramentas)`,
    ...Array.from(OPENAI_APP_TOOL_ALLOWLIST, nome => "- " + nome),
  ].join("\n");
  return `# Catálogo de ferramentas (69)

A — Senadores (5): senado_listar_senadores, senado_obter_senador, senado_votacoes_senador, senado_senador_historico, senado_senadores_afastados
B — Matérias (2): senado_buscar_materias, senado_obter_materia
C — Processos (5): senado_search_processos, senado_obter_processo, senado_processo_detalhe, senado_autores_atuais, senado_tabelas_processo
D — Votações (3): senado_search_votacoes, senado_obter_votacao, senado_votos_materia
E — Comissões (7): senado_listar_comissoes, senado_obter_comissao, senado_reunioes_comissao, senado_agenda_comissoes, senado_reuniao_comissao, senado_requerimentos_cpi, senado_distribuicao_materias
F — Plenário (7): senado_agenda_plenario, senado_resultado_plenario, senado_orientacao_bancada, senado_vetos, senado_resultado_veto, senado_encontro_plenario, senado_tabelas_plenario
G — e-Cidadania (9): senado_ecidadania_listar_consultas, senado_ecidadania_obter_consulta, senado_ecidadania_consultas_analise, senado_ecidadania_listar_ideias, senado_ecidadania_obter_ideia, senado_ecidadania_listar_eventos, senado_ecidadania_obter_evento, senado_ecidadania_sugerir_tema_enquete, senado_ecidadania_consultas_votos
H — Referência (1): senado_tabelas_referencia
I — Discursos (3): senado_discursos_senador, senado_discursos_plenario, senado_discurso_texto
J — Composição (4): senado_listar_blocos, senado_obter_bloco, senado_liderancas, senado_mesa
K — Orçamento (1): senado_orcamento_parlamentar
L — Legislação (2): senado_buscar_legislacao, senado_obter_legislacao
M — Votação em comissão (1): senado_votacao_comissao
N — Taquigrafia (2): senado_notas_taquigraficas, senado_videos_taquigrafia
O — Senadores/Admin (2): senado_ceaps, senado_senadores_admin
P — Servidores (4): senado_servidores, senado_remuneracoes_servidores, senado_horas_extras, senado_pessoal_tabelas
Q — Contratações (6): senado_contratos, senado_contratacao_detalhe, senado_licitacoes, senado_terceirizados, senado_empresas_contratadas, senado_contratacoes_lista
R — Suprimento de fundos (1): senado_suprimento_fundos
S — Orçamento do Senado (1): senado_execucao_orcamentaria
T — Estrutura organizacional (1): senado_estrutura_organizacional
U — Deep Research (2, contrato OpenAI, sem prefixo): search, fetch`;
}

/** Glossary of common Senate acronyms and terms. */
export function buildGlossario(): string {
  return `# Glossário — siglas e termos do Senado

## Tipos de proposição
- PEC — Proposta de Emenda à Constituição
- PL — Projeto de Lei (ordinária)
- PLP — Projeto de Lei Complementar
- MPV — Medida Provisória
- PDL — Projeto de Decreto Legislativo
- PRS — Projeto de Resolução do Senado
- PLC/PLS — Projeto de Lei da Câmara / do Senado (nomenclatura antiga)
- REQ/RQS — Requerimento (do Senado)
- SUG — Sugestão Legislativa (sociedade civil, via e-Cidadania)

## Comissões e plenário
- CCJ — Comissão de Constituição, Justiça e Cidadania
- CAE — Comissão de Assuntos Econômicos
- CPI — Comissão Parlamentar de Inquérito
- Mesa Diretora — órgão de direção (presidente, vices, secretários); SF = Senado, CN = Congresso
- RCN — Resolução do Congresso Nacional (a RCN 1/2013 mudou o rito de apreciação de vetos)
- Veto — rejeição (total/parcial) de projeto pelo Executivo, apreciada pelo Congresso

## Administrativo / transparência
- CEAPS — Cota para o Exercício da Atividade Parlamentar dos Senadores (cota de gastos)
- IPC / PSSC — planos de previdência do Congresso (aposentadoria de ex-parlamentares)
- Ata de registro de preço — compromisso de preços para compras futuras
- Nota de empenho — reserva orçamentária de um gasto

## Participação
- e-Cidadania — portal de participação: consultas públicas (voto sim/não), ideias legislativas e eventos interativos
- Legislatura — período de 4 anos; a 57ª vai de 2023 a 2027`;
}

export function registerResources(server: McpServer, perfil: SenadoToolProfile = "full") {
  server.registerResource(
    "guia",
    "senado://guia",
    {
      title: "Guia de uso do Senado BR MCP",
      description: "Visão geral do servidor e qual ferramenta usar para cada objetivo.",
      mimeType: "text/markdown",
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: buildGuia(perfil) }] }),
  );

  server.registerResource(
    "catalogo",
    "senado://catalogo",
    {
      title: "Catálogo de ferramentas",
      description: perfil === "openai-app" ? "Ferramentas disponíveis no perfil reduzido." : "Lista das 69 ferramentas agrupadas por domínio.",
      mimeType: "text/markdown",
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: buildCatalogo(perfil) }] }),
  );

  server.registerResource(
    "glossario",
    "senado://glossario",
    {
      title: "Glossário do Senado",
      description: "Siglas e termos do processo legislativo e da administração do Senado.",
      mimeType: "text/markdown",
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: buildGlossario() }] }),
  );

  server.registerResource(
    "tipos-materia",
    "senado://tabelas/tipos-materia",
    {
      title: "Tabela: tipos de matéria",
      description: "Siglas, nomes e descrições dos tipos de proposição legislativa.",
      mimeType: "application/json",
    },
    (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(TIPOS_MATERIA, null, 2) }],
    }),
  );

  server.registerResource(
    "ufs",
    "senado://tabelas/ufs",
    {
      title: "Tabela: unidades federativas",
      description: "As 27 UFs do Brasil (sigla e nome).",
      mimeType: "application/json",
    },
    (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(UFS, null, 2) }],
    }),
  );
}
