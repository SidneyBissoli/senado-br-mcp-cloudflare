/**
 * Portão de TAMANHO (padrão (b) da varredura de lacunas de 30/11/2026, ROADMAP): para cada tool, o pior caso
 * PLAUSÍVEL medido — um mês ou um ano inteiro, padrões sem filtro —, sempre com o `limite` padrão. A resposta
 * tem de caber no cliente: `LIMITE_RESPOSTA_CARACTERES` (o Claude Code corta MCP em ~25 mil tokens).
 *
 * Roda AO VIVO no cron semanal (`tests/live/tamanho.live.test.ts`), sem gravação: o tamanho é propriedade da
 * fonte, que cresce. O guarda de cobertura exige uma entrada por tool. `antes` = caracteres medidos em 30/11/2026,
 * antes da paginação (só nas medidas).
 */

export const LIMITE_RESPOSTA_CARACTERES = 80_000;

export interface CasoAmplo {
  tool: string;
  args: Record<string, unknown>;
  /** Caracteres da resposta medidos em 30/11/2026, antes da paginação. */
  antes?: number;
  /**
   * Args do portão de TETO quando o caso amplo não exercita o `limite` (ex.: um modo de estatísticas);
   * sem isto, o portão usa `args`. O portão acrescenta `limite` = o máximo que a tool anuncia.
   */
  teto?: Record<string, unknown>;
}

export const CASOS_AMPLOS: CasoAmplo[] = [
  { tool: "fetch", args: {"id":"sen:70"}, antes: 795 },
  { tool: "search", args: {"query":"senador"}, antes: 1356 },
  { tool: "senado_agenda_comissoes", args: {}, antes: 852 },
  { tool: "senado_agenda_plenario", args: {"data":"20231101","escopo":"mes"}, antes: 91470 },
  { tool: "senado_autores_atuais", args: {}, antes: 7783 },
  { tool: "senado_buscar_legislacao", args: {"tipo":"LEI","ano":2023}, antes: 137052 },
  { tool: "senado_buscar_materias", args: {"palavraChave":"saúde"}, antes: 74775 },
  { tool: "senado_ceaps", args: {"ano":2023,"estatisticas":true,"agruparPor":"senador"}, antes: 58675, teto: {"ano":2023,"modo":"detalhe"} },
  { tool: "senado_contratacao_detalhe", args: {"id":7900,"tipo":"contratos","secao":"itens"}, antes: 1882 },
  { tool: "senado_contratacoes_lista", args: {"tipo":"atas_registro_preco"}, antes: 28880 },
  { tool: "senado_contratos", args: {"objeto":"serviço"}, antes: 47732 },
  { tool: "senado_discurso_texto", args: {"codigoPronunciamento":501958}, antes: 1450 },
  { tool: "senado_discursos_senador", args: {"codigoSenador":70,"tipo":"apartes"}, antes: 79555 },
  { tool: "senado_distribuicao_materias", args: {"siglaComissao":"CCJ"}, antes: 10710 },
  { tool: "senado_ecidadania_listar_consultas", args: {"status":"todas"}, antes: 3889 },
  { tool: "senado_ecidadania_obter_consulta", args: {"id":176328}, antes: 1525 },
  { tool: "senado_ecidadania_obter_evento", args: {"id":29280}, antes: 1429 },
  { tool: "senado_ecidadania_obter_ideia", args: {"id":80429}, antes: 4520 },
  { tool: "senado_empresas_contratadas", args: {"nome":"ltda"}, antes: 4919 },
  { tool: "senado_encontro_plenario", args: {"codigo":368878,"secao":"resultado"}, antes: 721972 },
  { tool: "senado_estrutura_organizacional", args: {"unidade":"DGER"}, antes: 22732 },
  { tool: "senado_execucao_orcamentaria", args: {"tipo":"despesas","ano":2023,"modo":"detalhe"}, antes: 28365 },
  { tool: "senado_horas_extras", args: {"ano":2025,"mes":1}, antes: 287683 },
  // Modo anual (sem `mes`, 01/12/2026): o pior caso é o ranking do ano por servidor (50 grupos; 39,6 mil).
  { tool: "senado_horas_extras", args: {"ano":2025,"estatisticas":true,"agruparPor":"nome"} },
  { tool: "senado_licitacoes", args: {"objeto":"serviço"}, antes: 102747 },
  { tool: "senado_liderancas", args: {}, antes: 163293 },
  { tool: "senado_listar_blocos", args: {}, antes: 4406 },
  { tool: "senado_listar_comissoes", args: {}, antes: 43813 },
  { tool: "senado_listar_senadores", args: {"legislatura":56}, antes: 60341 },
  { tool: "senado_mesa", args: {"casa":"congresso"}, antes: 1401 },
  { tool: "senado_notas_taquigraficas", args: {"id":474111,"tipo":"sessao","modo":"texto"}, antes: 51981 },
  { tool: "senado_obter_comissao", args: {"sigla":"CCJ","secao":"membros"}, antes: 8375 },
  { tool: "senado_obter_legislacao", args: {"codigo":33382036}, antes: 1487 },
  { tool: "senado_obter_materia", args: {"codigoMateria":158930,"secao":"tramitacao"}, antes: 55323 },
  { tool: "senado_obter_processo", args: {"idProcesso":8503515}, antes: 3491 },
  { tool: "senado_obter_senador", args: {"codigoSenador":70}, antes: 1377 },
  { tool: "senado_obter_votacao", args: {"codigoVotacao":6773,"ano":2023}, antes: 12729 },
  { tool: "senado_orcamento_parlamentar", args: {"tipo":"oficios","ano":2023,"incluirEmendas":true}, antes: 182734 },
  { tool: "senado_orientacao_bancada", args: {"dataInicio":"20231101","dataFim":"20231130"}, antes: 18526 },
  { tool: "senado_pessoal_tabelas", args: {"tabela":"pensionistas"}, antes: 56890 },
  { tool: "senado_processo_detalhe", args: {"secao":"emendas","idProcesso":8503515}, antes: 66965 },
  { tool: "senado_remuneracoes_servidores", args: {"ano":2025,"mes":1,"modo":"detalhe"}, antes: 19055 },
  { tool: "senado_requerimentos_cpi", args: {"siglaCpi":"CPIVD"}, antes: 722 },
  { tool: "senado_resultado_plenario", args: {"data":"20231101","escopo":"mes"}, antes: 114171 },
  { tool: "senado_resultado_veto", args: {"codigo":16269}, antes: 13570 },
  { tool: "senado_reuniao_comissao", args: {"codigoReuniao":12078}, antes: 1629 },
  { tool: "senado_search_processos", args: {"ano":2023,"sigla":"PL"}, antes: 11944 },
  { tool: "senado_search_votacoes", args: {"dataInicio":"20230101","dataFim":"20231231"}, antes: 111399 },
  { tool: "senado_senador_historico", args: {"codigoSenador":70,"tipo":"comissoes"}, antes: 33176 },
  { tool: "senado_senadores_admin", args: {"tipo":"escritorios-apoio"}, antes: 23468 },
  { tool: "senado_senadores_afastados", args: {}, antes: 12520 },
  { tool: "senado_servidores", args: {}, antes: 34944 },
  { tool: "senado_suprimento_fundos", args: {"ano":2023,"tipo":"transacoes"}, antes: 84799 },
  { tool: "senado_tabelas_plenario", args: {"tabela":"legislaturas"}, antes: 74721 },
  { tool: "senado_tabelas_processo", args: {"tabela":"entes"}, antes: 56811 },
  { tool: "senado_tabelas_referencia", args: {"tabela":"tipos-norma"}, antes: 13120 },
  { tool: "senado_terceirizados", args: {}, antes: 16017 },
  { tool: "senado_vetos", args: {"ano":2023}, antes: 41263 },
  { tool: "senado_videos_taquigrafia", args: {"id":474111,"tipo":"sessao"}, antes: 9782 },
  { tool: "senado_votacao_comissao", args: {"por":"comissao","siglaComissao":"CCJ","dataInicio":"20230101","dataFim":"20231231"}, antes: 136334 },
  { tool: "senado_votacoes_senador", args: {"codigoSenador":70,"ano":2023}, antes: 42515 },
  { tool: "senado_votos_materia", args: {"codigoMateria":158930,"incluirVotos":true}, antes: 73442 },
  { tool: "senado_discursos_plenario", args: {"dataInicio":"20231101","dataFim":"20231130"} },
  { tool: "senado_ecidadania_consultas_analise", args: {"modo":"polarizada","status":"todas"} },
  { tool: "senado_ecidadania_consultas_votos", args: {} },
  { tool: "senado_ecidadania_listar_eventos", args: {"status":"todos"} },
  { tool: "senado_ecidadania_listar_ideias", args: {"status":"todas"} },
  { tool: "senado_ecidadania_sugerir_tema_enquete", args: {} },
  { tool: "senado_obter_bloco", args: {"codigo":346} },
  { tool: "senado_reunioes_comissao", args: {"sigla":"CCJ","dataInicio":"20231101","dataFim":"20231130"} },
];
