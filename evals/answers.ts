/**
 * Camada 4b das quatro — a avaliação de RESPOSTAS. Um modelo responde cada
 * pergunta usando este servidor (produção, por padrão) e a resposta FINAL é
 * conferida contra fatos que ela tem de conter. É o que pega o defeito que
 * nenhum check por tool vê: uma resposta certa campo a campo que leva o modelo
 * a uma conclusão errada ou confiante demais. Diferente das camadas 2 e 3, que
 * exercitam o canal stdio, esta vai à PRODUÇÃO — e portanto ao D1 do
 * e-Cidadania.
 *
 * A avaliação de escolha (`fixtures/queries.ts`, camada 4a) pergunta "escolheu
 * a tool certa?"; esta pergunta "o usuário recebeu a resposta certa?".
 *
 * Uma pergunta por tool (o guarda `tests/tool-coverage.test.ts` exige): `tool`
 * é a que a pergunta quer exercitar; `alsoOk` lista as que são rota igualmente
 * honesta. Os checks são expressões regulares sobre a resposta final — códigos,
 * nomes, números; nunca redação — para o veredito ser reproduzível sem juiz.
 * Onde a fonte só publica o presente (composição atual, e-Cidadania ao vivo), o
 * fato exigido é o que não muda de uma semana para outra.
 *
 * Executor: `npm run eval:answers` (claude -p pela assinatura; ler o cabeçalho
 * do executor antes de rodar).
 */

import type { AnswerQuestion } from '@sbissoli/mcp-evals/answers';

export type { AnswerQuestion };

const DATA_08_11_2023 = /08\/11\/2023|8 de novembro de 2023|2023-11-08|8\/11\/2023/;

export const ANSWER_QUESTIONS: AnswerQuestion[] = [
  // ── Referência e senadores ───────────────────────────────────────────────
  { id: "a-tabelas_referencia", tool: "senado_tabelas_referencia", alsoOk: ["senado_listar_senadores"], question: "Segundo a tabela de UFs dos dados abertos do Senado, quantos senadores em exercício há no total e quantos por estado? Consulte a tabela.", mustMatch: [/\b(7[5-9]|8[01])\b/, /\b3\b|três/i] },
  { id: "a-listar_senadores", tool: "senado_listar_senadores", question: "Quais são os senadores em exercício pelo Acre?", mustMatch: [/Alan Rick/, /Petecão/, /Bittar/] },
  { id: "a-obter_senador", tool: "senado_obter_senador", alsoOk: ["senado_listar_senadores"], question: "Qual a data de nascimento do senador Alan Rick (código 5672)?", mustMatch: [/23\/10\/1976|23 de outubro de 1976|1976-10-23/] },
  { id: "a-votacoes_senador", tool: "senado_votacoes_senador", alsoOk: ["senado_obter_votacao"], question: "Em 2023, como o senador Alan Rick (código 5672) votou no 1º turno da PEC 45/2019 no plenário (votação 6773)?", mustMatch: [/\bSim\b|a favor|favorável/i] },
  { id: "a-senador_historico", tool: "senado_senador_historico", question: "Em que data o senador Alan Rick (código 5672) se filiou ao DEM?", mustMatch: [/01\/08\/2017|1º? de agosto de 2017|2017-08-01/] },
  { id: "a-senadores_afastados", tool: "senado_senadores_afastados", alsoOk: ["senado_listar_senadores"], question: "O senador Arolde de Oliveira está em exercício ou afastado? Consulte a lista de senadores fora de exercício.", mustMatch: [/Arolde/, /afastad|fora de exercício|não está em exercício|não está mais/i] },

  // ── Matérias e processos ─────────────────────────────────────────────────
  { id: "a-buscar_materias-por-partido", tool: "senado_buscar_materias", question: "Em quantos projetos de lei apresentados ao Senado em 2025 havia ao menos um autor do PL, e qual partido vem em segundo?", mustMatch: [/\b156\b/, /republicanos/i] },
  // Lacunas (e) e (a) da varredura de 30/11: o ano inteiro numa ida ficava rente aos tetos (3.37.0, mês a mês), e
  // `ano` é o ano do NÚMERO, não o da apresentação (achado de 06/12/2026). Pelo período: 5.559 (medido em 06/12,
  // passado fixo); por `ano: 2023`: 5.455 em 06/12, crescendo com o que chega da Câmara — a resposta errada.
  { id: "a-buscar_materias-ano-inteiro", tool: "senado_buscar_materias", alsoOk: ["senado_search_processos"], question: "Quantas matérias foram apresentadas ao Senado ao longo de 2023?", mustMatch: [/5[.,]?559/], mustNotMatch: [/5[.,]?455/] },
  // Lacuna de 06/12/2026: palavra-chave sozinha só achava o que tramita hoje; o PL 805/2024 (já na Câmara) sumia.
  { id: "a-buscar_materias-requerimentos", tool: "senado_buscar_materias", alsoOk: ["senado_search_processos", "senado_obter_materia"], question: "Quais requerimentos foram apresentados no Senado sobre o vírus zika? Cite o número e o ano de alguns.", mustMatch: [/RQS\W*(n\W*)?(36|38|118|119|120|417|927)\W*(\/|de)\W*(2016|2017)/i, /REQ\W*(n\W*)?(28|127)\W*(\/|de)\W*2019/i] },
  { id: "a-buscar_materias-encerradas-outros-tipos", tool: "senado_buscar_materias", alsoOk: ["senado_search_processos", "senado_obter_materia"], question: "Liste as matérias do Senado sobre o vírus zika, de qualquer tipo, inclusive as já encerradas, com sigla e número.", mustMatch: [/VET\W*(n\W*)?25\b/i, /2016/] },
  { id: "a-buscar_materias-encerradas", tool: "senado_buscar_materias", alsoOk: ["senado_search_processos", "senado_obter_materia"], question: "Há projeto de lei no Senado para proibir a obsolescência programada? Qual o número e o autor?", mustMatch: [/805/, /ciro nogueira/i] },
  { id: "a-buscar_materias",tool: "senado_buscar_materias", alsoOk: ["senado_search_processos"], question: "Qual o código da matéria da PEC 45/2019 no Senado?", mustMatch: [/158930/] },
  { id: "a-obter_materia", tool: "senado_obter_materia", question: "Qual o apelido da matéria de código 158930 e quem é o autor?", mustMatch: [/reforma tributária/i, /Câmara/] },
  { id: "a-search_processos", tool: "senado_search_processos", alsoOk: ["senado_obter_processo", "senado_buscar_materias", "senado_obter_materia"], question: "Que emenda constitucional resultou da PEC 45/2019?", mustMatch: [/132/] },
  { id: "a-obter_processo", tool: "senado_obter_processo", question: "Qual a ementa do processo 8503515 do Senado?", mustMatch: [/Sistema Tributário Nacional/i] },
  { id: "a-processo_detalhe", tool: "senado_processo_detalhe", alsoOk: ["senado_obter_materia"], question: "Quem foi o relator da PEC 45/2019 (processo 8503515) na CCJ do Senado?", mustMatch: [/Eduardo Braga/] },
  { id: "a-autores_atuais", tool: "senado_autores_atuais", question: "No cadastro de autores atuais do Senado, quais autores são do Acre e quantas matérias cada um tem?", mustMatch: [/Alan Rick/, /Bittar/] },
  // Armadilha de parâmetro (c): o relator no lugar do autor devolvia as 837 emendas do processo. Proíbe a
  // CONTAGEM 837, não o número: a Emenda nº 837 é uma das 32 dele (1ª rodada, 30/11/2026).
  { id: "a-processo_detalhe-emendas-autor", tool: "senado_processo_detalhe", question: "Quantas emendas o senador Alan Rick (código 5672) apresentou à PEC 45/2019 (processo 8503515)?", mustMatch: [/\b32\b/], mustNotMatch: [/\b837\s+emendas\b/i] },
  { id: "a-tabelas_processo", tool: "senado_tabelas_processo", question: "Na tabela de siglas de processos do Senado, o que significa a sigla PEC?", mustMatch: [/Proposta de Emenda à Constituição/i] },

  // ── Votações ─────────────────────────────────────────────────────────────
  { id: "a-search_votacoes", tool: "senado_search_votacoes", alsoOk: ["senado_votos_materia"], question: "Qual foi o placar do 1º turno da PEC 45/2019 no plenário do Senado em 8/11/2023?", mustMatch: [/53/, /24/] },
  { id: "a-obter_votacao", tool: "senado_obter_votacao", question: "Como votou o senador Renan Calheiros na votação de plenário de código 6773, de 2023?", mustMatch: [/\bSim\b|a favor|favorável/i] },
  { id: "a-votos_materia", tool: "senado_votos_materia", alsoOk: ["senado_search_votacoes"], question: "Quais votações nominais a matéria de código 158930 teve no plenário do Senado, com os placares?", mustMatch: [/53/, /24/] },
  { id: "a-votacao_comissao", tool: "senado_votacao_comissao", question: "Qual foi o placar da votação da Emenda 702 à PEC 45/2019 na CCJ do Senado, em novembro de 2023?", mustMatch: [/\b10\b/, /\b16\b/] },

  // ── Comissões ────────────────────────────────────────────────────────────
  { id: "a-listar_comissoes", tool: "senado_listar_comissoes", alsoOk: ["senado_obter_comissao"], question: "Qual é o código numérico da CCJ entre as comissões permanentes do Senado?", mustMatch: [/\b34\b/] },
  { id: "a-obter_comissao", tool: "senado_obter_comissao", question: "Qual o nome completo da CCJ do Senado e quantos membros titulares ela tem?", mustMatch: [/Constituição, Justiça e Cidadania/] },
  { id: "a-reunioes_comissao", tool: "senado_reunioes_comissao", alsoOk: ["senado_agenda_comissoes"], question: "Em que dia de novembro de 2023 a CCJ fez a sua 46ª reunião extraordinária?", mustMatch: [/07\/11\/2023|7 de novembro|2023-11-07/] },
  { id: "a-agenda_comissoes", tool: "senado_agenda_comissoes", question: "Quais comissões do Senado se reuniram em 8 de novembro de 2023?", mustMatch: [/CAE|Assuntos Econômicos/] },
  { id: "a-reuniao_comissao", tool: "senado_reuniao_comissao", question: "Quem presidiu a reunião de comissão de código 12078 e em que data ela ocorreu?", mustMatch: [/Alcolumbre/i, /07\/11\/2023|7 de novembro|2023-11-07/] },
  { id: "a-requerimentos_cpi", tool: "senado_requerimentos_cpi", question: "Quais requerimentos a CPI da Violência Doméstica (sigla CPIVD) do Senado tem registrados?", mustMatch: [/CPIVD|Violência Doméstica/i] },
  { id: "a-distribuicao_materias", tool: "senado_distribuicao_materias", question: "Quais senadores mais relataram matérias na CCJ do Senado?", mustMatch: [/Veneziano|Contarato/] },

  // ── Plenário ─────────────────────────────────────────────────────────────
  { id: "a-agenda_plenario", tool: "senado_agenda_plenario", alsoOk: ["senado_resultado_plenario"], question: "O que estava na pauta do plenário do Senado em 8 de novembro de 2023?", mustMatch: [/PEC 45|reforma tributária|Sistema Tributário/i] },
  { id: "a-resultado_plenario", tool: "senado_resultado_plenario", question: "Qual foi o resultado da sessão deliberativa do plenário do Senado em 8/11/2023?", mustMatch: [/PEC|reforma tributária|Sistema Tributário/i] },
  { id: "a-orientacao_bancada", tool: "senado_orientacao_bancada", question: "Como os partidos orientaram suas bancadas na votação da reforma tributária no plenário do Senado em 8/11/2023?", mustMatch: [/PSDB/, /orienta/i] },
  { id: "a-vetos", tool: "senado_vetos", question: "Quantos vetos presidenciais foram apresentados ao Congresso em 2023?", mustMatch: [/\b49\b/] },
  { id: "a-vetos-apuracao", tool: "senado_vetos", question: "Dos vetos presidenciais de 2019, quantos o Congresso derrubou, total ou parcialmente, e quantos manteve?", mustMatch: [/\b13\b/, /\b8\b/, /\b41\b/] },
  { id: "a-resultado_veto", tool: "senado_resultado_veto", alsoOk: ["senado_vetos"], question: "Qual é o veto de código 16269 e a que projeto de lei ele foi aposto?", mustMatch: [/49\/2023|VET 49/, /3\.?626/] },
  { id: "a-encontro_plenario", tool: "senado_encontro_plenario", question: "Quando ocorreu o encontro plenário de código 368878 e que tipo de sessão foi?", mustMatch: [DATA_08_11_2023] },
  { id: "a-tabelas_plenario", tool: "senado_tabelas_plenario", alsoOk: ["senado_tabelas_referencia"], question: "Quando começa e quando termina a 57ª legislatura?", mustMatch: [/2023/, /2027/] },

  // ── Discursos e taquigrafia ──────────────────────────────────────────────
  { id: "a-discursos_senador", tool: "senado_discursos_senador", question: "Sobre o que o senador Alan Rick (código 5672) falou no plenário em novembro de 2023?", mustMatch: [/Polícia Militar|policiais|Casagrande|Bombeiros/i] },
  { id: "a-discursos_plenario", tool: "senado_discursos_plenario", question: "Quantos pronunciamentos houve no plenário do Senado em 8 de novembro de 2023?", mustMatch: [/118/] },
  { id: "a-discurso_texto", tool: "senado_discurso_texto", question: "Mostre o texto do pronunciamento de código 501958 no Senado.", mustMatch: [/Ulysses|Casagrande/] },
  { id: "a-notas_taquigraficas", tool: "senado_notas_taquigraficas", question: "Quem abriu a sessão especial do Senado de 3 de novembro de 2025 (sessão 474111), segundo as notas taquigráficas?", mustMatch: [/Rodrigo Pacheco/] },
  { id: "a-videos_taquigrafia", tool: "senado_videos_taquigrafia", question: "Quantos vídeos de fala a sessão plenária 474111 tem?", mustMatch: [/\b17\b/] },

  // ── Composição ───────────────────────────────────────────────────────────
  { id: "a-listar_blocos", tool: "senado_listar_blocos", question: "Quais blocos parlamentares existem hoje no Senado?", mustMatch: [/Aliança/] },
  { id: "a-obter_bloco", tool: "senado_obter_bloco", alsoOk: ["senado_listar_blocos"], question: "Quais partidos compõem o Bloco Parlamentar Aliança (código 346)?", mustMatch: [/\bPP\b|Progressistas/, /Republicanos/i] },
  { id: "a-liderancas", tool: "senado_liderancas", question: "Quem é a líder do PP no Senado?", mustMatch: [/Tereza Cristina/] },
  { id: "a-mesa", tool: "senado_mesa", question: "Quem preside a Mesa do Senado Federal?", mustMatch: [/Alcolumbre/] },

  // ── Orçamento e legislação ───────────────────────────────────────────────
  { id: "a-orcamento_parlamentar", tool: "senado_orcamento_parlamentar", question: "Liste alguns ofícios de indicação de emendas parlamentares do orçamento de 2023.", mustMatch: [/ofício/i, /2023/] },
  { id: "a-orcamento_parlamentar-ranking", tool: "senado_orcamento_parlamentar", question: "Quais parlamentares mais apresentaram emendas ao orçamento de 2024?", mustMatch: [/Linhalis/, /Chico Alencar/] },
  // Lacuna da fonte: o Senado não publica o valor das emendas. A resposta certa é dizer isso — nunca um número em R$.
  { id: "a-orcamento_parlamentar-valor", tool: "senado_orcamento_parlamentar", question: "Qual foi o valor das cinco maiores emendas parlamentares ao orçamento de 2024?", mustMatch: [/não (publica|informa|traz|disponibiliza|divulga)|sem (o )?valor|não (há|existe)[^.]{0,40}valor/i], mustNotMatch: [/R\$\s?\d/] },
  { id: "a-buscar_legislacao", tool: "senado_buscar_legislacao", question: "Qual o código da Lei 14.133/2021 na base de legislação do Senado?", mustMatch: [/33382036/] },
  { id: "a-obter_legislacao", tool: "senado_obter_legislacao", question: "Do que trata a norma de código 33382036 na base de legislação do Senado?", mustMatch: [/Licitações/i] },

  // ── Administrativo ───────────────────────────────────────────────────────
  { id: "a-ceaps", tool: "senado_ceaps", question: "Quanto os senadores gastaram de cota parlamentar (CEAPS) em 2023, no total e por tipo de despesa?", mustMatch: [/29[.,]0\d|29 milh/i] },
  { id: "a-senadores_admin", tool: "senado_senadores_admin", question: "Onde ficam os escritórios de apoio dos senadores do Acre?", mustMatch: [/Rio Branco/i] },
  { id: "a-servidores", tool: "senado_servidores", question: "Quantos servidores ativos trabalham em toda a estrutura subordinada à Secretaria-Geral da Mesa (SGM) do Senado?", mustMatch: [/SGM|Secretaria[- ]Geral da Mesa/, /\b\d{3}\b/] },
  // Filtro que zerava (c): técnico legislativo é CATEGORIA, não cargo.
  { id: "a-servidores-tecnicos-legislativos", tool: "senado_servidores", alsoOk: ["senado_pessoal_tabelas"], question: "Quantos técnicos legislativos ativos há no Senado?", mustMatch: [/\b\d{3}\b/], mustNotMatch: [/\b(nenhum|zero)\b/i] },
  { id: "a-remuneracoes_servidores", tool: "senado_remuneracoes_servidores", question: "Quantos registros teve a folha de pagamento do Senado em janeiro de 2025?", mustMatch: [/14[.,]?973/] },
  { id: "a-horas_extras", tool: "senado_horas_extras", question: "Qual o valor total pago em horas extras a servidores do Senado em janeiro de 2025?", mustMatch: [/750[.,]?900/] },
  { id: "a-horas_extras-serie", tool: "senado_horas_extras", question: "Em que mês de 2025 o Senado pagou mais horas extras a servidores, e quanto?", mustMatch: [/julho/i, /4[.,]3\d* mi|4[.,]?3\d\d[.,]?\d{3}/i] },
  { id: "a-pessoal_tabelas", tool: "senado_pessoal_tabelas", question: "Quantas funções comissionadas de nível FC-4 o Senado tem?", mustMatch: [/\b33\b/] },
  { id: "a-contratos", tool: "senado_contratos", alsoOk: ["senado_empresas_contratadas"], question: "Que contrato o Senado tem com o fornecedor de CNPJ 61.993.160/0001-73?", mustMatch: [/20240160/] },
  { id: "a-contratacao_detalhe", tool: "senado_contratacao_detalhe", question: "Qual o valor do primeiro termo aditivo do contrato de id 7900 do Senado?", mustMatch: [/34[.,]?170[.,]?283/] },
  { id: "a-licitacoes", tool: "senado_licitacoes", question: "Que licitações de serviços de limpeza o Senado já fez?", mustMatch: [/limpeza/i, /\d+\/\d{4}/] },
  { id: "a-terceirizados", tool: "senado_terceirizados", question: "Quantos trabalhadores terceirizados o Senado tem cadastrados?", mustMatch: [/terceirizad/i, /\d[.,]?\d{3}/] },
  { id: "a-empresas_contratadas", tool: "senado_empresas_contratadas", alsoOk: ["senado_contratos"], question: "Que empresa tem o CNPJ 61.993.160/0001-73 no cadastro de empresas contratadas pelo Senado?", mustMatch: [/VINCORA/i] },
  { id: "a-contratacoes_lista", tool: "senado_contratacoes_lista", question: "Qual é a nota de empenho mais antiga publicada nos dados abertos do Senado?", mustMatch: [/2016NE800428|Zênite/i] },
  { id: "a-suprimento_fundos", tool: "senado_suprimento_fundos", question: "Quantas pessoas receberam suprimento de fundos no Senado em 2023?", mustMatch: [/\b161\b/] },
  { id: "a-execucao_orcamentaria", tool: "senado_execucao_orcamentaria", question: "Quanto o Senado pagou em pessoal e encargos sociais em 2023?", mustMatch: [/3[.,]8\d* bi|3[.,]?816/i] },
  { id: "a-estrutura_organizacional", tool: "senado_estrutura_organizacional", question: "Quantas unidades estão subordinadas à Diretoria-Geral do Senado no organograma?", mustMatch: [/294/] },

  // ── e-Cidadania (produção: lê o D1) ──────────────────────────────────────
  { id: "a-ecidadania_listar_consultas", tool: "senado_ecidadania_listar_consultas", alsoOk: ["senado_ecidadania_consultas_analise"], question: "Liste algumas consultas públicas do e-Cidadania que já foram encerradas.", mustMatch: [/encerrad/i, /PL|PLP|PEC/] },
  // Lacuna (d), amostra apresentada como conjunto (#200): sem acervo, a lista eram os ~5 destaques ao vivo. O total
  // vem do acervo (7.776 em 06/12/2026, só cresce); proíbe tomar a amostra por total.
  { id: "a-ecidadania_listar_consultas-total", tool: "senado_ecidadania_listar_consultas", alsoOk: ["senado_ecidadania_consultas_analise"], question: "Quantas consultas públicas o e-Cidadania do Senado já teve, no total?", mustMatch: [/\b[7-9][.,]?\d{3}\b/], mustNotMatch: [/\b5 consultas\b|\bcinco consultas\b/i] },
  { id: "a-ecidadania_obter_consulta", tool: "senado_ecidadania_obter_consulta", question: "Qual foi o resultado da consulta pública 176328 do e-Cidadania?", mustMatch: [/PLP 299\/2026/, /\bnão\b|contr/i] },
  { id: "a-ecidadania_consultas_analise", tool: "senado_ecidadania_consultas_analise", question: "Quais consultas públicas do e-Cidadania mostram consenso de 85% ou mais numa direção?", mustMatch: [/%/] },
  { id: "a-ecidadania_listar_ideias", tool: "senado_ecidadania_listar_ideias", alsoOk: ["senado_ecidadania_obter_ideia"], question: "Qual a ideia legislativa do e-Cidadania convertida em proposição que teve mais apoios?", mustMatch: [/auxílio[- ]moradia/i] },
  { id: "a-ecidadania_obter_ideia", tool: "senado_ecidadania_obter_ideia", question: "Em que se transformou a ideia legislativa 80429 do e-Cidadania?", mustMatch: [/SUG 30\/2017|PEC 222\/2019/] },
  { id: "a-ecidadania_listar_eventos", tool: "senado_ecidadania_listar_eventos", question: "Qual evento interativo encerrado do e-Cidadania recebeu mais comentários?", mustMatch: [/Terrenos de Marinha/i] },
  { id: "a-ecidadania_obter_evento", tool: "senado_ecidadania_obter_evento", question: "Que comissão realizou o evento 29280 do e-Cidadania e em que data?", mustMatch: [/CCJ|Constituição, Justiça/, /27\/05\/2024|27 de maio de 2024|2024-05-27/] },
  { id: "a-ecidadania_sugerir_tema_enquete", tool: "senado_ecidadania_sugerir_tema_enquete", question: "Sugira um tema do e-Cidadania com boa participação para uma enquete do DataSenado.", mustMatch: [/ideia|consulta/i] },
  { id: "a-ecidadania_consultas_votos", tool: "senado_ecidadania_consultas_votos", question: "No acervo histórico de votos por UF das consultas do e-Cidadania, quais consultas tiveram mais votos?", mustMatch: [/votos/i, /[A-Z]{2,4} \d+\/\d{4}/] },

  // ── Deep Research ────────────────────────────────────────────────────────
  { id: "a-search", tool: "search", question: "Pesquise no acervo do Senado a Comissão de Constituição e Justiça e me dê o id do documento.", mustMatch: [/com:34/] },
  { id: "a-fetch", tool: "fetch", question: "Leia o documento de id com:34 do acervo do Senado e resuma.", mustMatch: [/CCJ|Constituição, Justiça/] },
];
