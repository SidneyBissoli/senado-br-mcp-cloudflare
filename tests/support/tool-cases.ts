/**
 * UM caso com conteúdo conferido por tool — a tabela única por trás de três
 * das quatro camadas de teste (ordem do dono de 29/11/2026, aplicada primeiro
 * no medical-terminologies-mcp; aqui o smoke de deploy não chamava NENHUMA das
 * 69 tools):
 *
 *  - camada 1, guarda de cobertura (`tests/tool-coverage.test.ts`): toda tool
 *    anunciada em `tools/list` tem caso aqui, gravação e pergunta de eval;
 *  - camada 2, ao vivo (`tests/live/tools-live.live.test.ts`): cada caso roda
 *    contra as fontes reais no cron semanal (`contract-tests.yml`) — vermelho
 *    ali e verde na reprodução = a FONTE mudou;
 *  - camada 3, reprodução (`tests/tools/tool-replay.test.ts`): cada caso roda
 *    dentro do `npm test` contra a resposta GRAVADA da fonte
 *    (`tests/fixtures/tools/<id>.json[.gz]`, escrita por
 *    `scripts/record-tool-fixtures.ts`) — vermelho ali = NOSSO código.
 *
 * O `check` afirma CONTEÚDO em que um leitor confiaria (o código, o placar, o
 * nome, a ausência de resposta errada), nunca só "não deu isError". Os
 * argumentos são FIXOS e no passado sempre que a fonte permite (a votação da
 * PEC 45/2019 em 08/11/2023, a sessão especial de 03/11/2025): um caso que
 * pergunta "hoje" grava uma resposta que amanhã já é outra. Onde a fonte só
 * publica o presente (composição atual, e-Cidadania ao vivo), o check afirma
 * a FORMA do conteúdo (todos da UF pedida, status coerente com o filtro), não
 * um valor que muda.
 *
 * Canal exercitado: o `createServer` do stdio, sem bindings — então as tools
 * do e-Cidadania leem AO VIVO (sem o D1 da produção). O caminho do D1 é
 * coberto pelos testes de camada 3 (`tests/scraper/camada3.test.ts`) e pela
 * avaliação de respostas contra a produção (camada 4b).
 *
 * Os checks usam `node:assert/strict` (não o `expect` do vitest) para que o
 * gravador e a avaliação de respostas importem esta tabela fora do vitest.
 */

import { EVENTO_REMOVIDO, SITUACOES_DO_EVENTO } from "../../src/scraper/evento-situacao.js";
import assert from "node:assert/strict";
import { algum, contem, todos, type CasoDeTool, type Json } from "@sbissoli/mcp-tool-tests";

export type Fonte = "legis" | "adm" | "ecidadania" | "local";

/** O caso de cada tool — o tipo vem do `@sbissoli/mcp-tool-tests`, com as fontes deste servidor. */
export type ToolCase = CasoDeTool<Fonte>;

/**
 * No canal stdio (sem D1) a lista do e-Cidadania é só a amostra ao vivo do portal: tem de dizer
 * que é parcial (achado de 30/11/2026 — até a 3.28.0 vinha com cara de conjunto completo).
 */
const amostraParcialDeclarada = (meta: Json): void => {
  assert.equal(meta?.amostraParcial, true, "meta.amostraParcial ausente");
  contem(meta?.aviso, "Lista PARCIAL", "meta.aviso");
};

/**
 * A fonte lista quem está EM EXERCÍCIO, não as cadeiras: entre o afastamento do titular e a
 * posse do suplente a vaga não aparece (15/12/2026: 80 senadores e o PI com 2, titular afastado
 * em 10/12). O teto é constitucional (3 por UF, 81 no total); o piso é folga nossa, para que
 * uma lista truncada continue reprovando.
 */
const SENADORES_POR_UF = 3;
const CADEIRAS = 27 * SENADORES_POR_UF;
const PISO_EM_EXERCICIO = 75;

const bancadaPossivel = (n: unknown): boolean =>
  Number.isInteger(n) && (n as number) >= 1 && (n as number) <= SENADORES_POR_UF;

export const TOOL_CASES: ToolCase[] = [
  // ── Referência ───────────────────────────────────────────────────────────
  {
    id: "tabelas_referencia-ufs",
    tool: "senado_tabelas_referencia",
    args: { tabela: "ufs" },
    fontes: ["legis"],
    protege: "27 UFs, até 3 senadores em cada e até 81 no total",
    check: (s) => {
      assert.equal(s.count, 27);
      todos(s.ufs, (u: Json) => bancadaPossivel(u.senadores), "ufs");
      algum(s.ufs, (u: Json) => u.sigla === "AC" && u.nome === "Acre", "ufs");
      const soma = s.ufs.reduce((n: number, u: Json) => n + u.senadores, 0);
      assert.equal(s.totalSenadores, soma, "total difere da soma das UFs");
      assert.ok(soma >= PISO_EM_EXERCICIO && soma <= CADEIRAS, `total ${soma}`);
    },
  },

  // ── Senadores ────────────────────────────────────────────────────────────
  {
    id: "listar_senadores-ac-em-exercicio",
    tool: "senado_listar_senadores",
    args: { emExercicio: true, uf: "AC" },
    fontes: ["legis"],
    protege: "o filtro de UF devolve só os do AC (até 3), todos em exercício",
    check: (s) => {
      assert.ok(bancadaPossivel(s.count), `count ${s.count}`);
      todos(s.senadores, (x: Json) => x.uf === "AC" && x.emExercicio === true, "senadores");
    },
  },
  {
    id: "listar_senadores-legislatura-57-pi",
    tool: "senado_listar_senadores",
    args: { legislatura: 57, uf: "PI" },
    fontes: ["legis"],
    protege: "o filtro de UF na legislatura alcança também quem não está em exercício (suplentes do PI)",
    check: (s) => {
      todos(s.senadores, (x: Json) => x.uf === "PI", "senadores");
      for (const codigo of [739, 742, 5898, 5900]) algum(s.senadores, (x: Json) => x.codigo === codigo, `senadores (${codigo})`);
    },
  },
  {
    id: "listar_senadores-legislatura-57-psd",
    tool: "senado_listar_senadores",
    args: { legislatura: 57, partido: "PSD" },
    fontes: ["legis"],
    protege: "o filtro de partido na legislatura usa o partido da época: traz quem deixou o PSD durante ela",
    check: (s) => {
      assert.ok(s.count >= 25, `count ${s.count}`);
      todos(s.senadores, (x: Json) => x.partidosNaLegislatura.includes("PSD") && x.filiacoes.length > 0, "senadores");
      algum(s.senadores, (x: Json) => x.codigo === 5732 && x.filiacoes[0].dataDesfiliacao === "2026-03-31", "Rodrigo Pacheco");
      assert.ok(s.semPartidoNaFonte > 0 && s.aviso.includes("não têm partido publicado"));
    },
  },
  {
    id: "listar_senadores-legislatura-45-arena",
    tool: "senado_listar_senadores",
    args: { legislatura: 45, partido: "ARENA" },
    fontes: ["legis"],
    protege: "legislatura antiga: filiação sem data entra no filtro, com a ressalva (respondia 0)",
    check: (s) => {
      assert.ok(s.count >= 62, `count ${s.count}`);
      todos(s.senadores, (x: Json) => x.partidosSemData.includes("ARENA"), "senadores");
      assert.ok(s.aviso.includes("sem data"));
    },
  },
  {
    id: "obter_senador-5900",
    tool: "senado_obter_senador",
    args: { codigoSenador: 5900 },
    fontes: ["legis"],
    protege: "o segundo suplente do mandato 524 conserva a UF e o titular",
    check: (s) => {
      assert.equal(s.nome, "Gil Paraibano");
      algum(s.mandatos, (m: Json) => m.codigoMandato === 524 && m.titular?.codigo === 739, "mandatos");
      assert.equal(s.uf, "PI");
    },
  },
  {
    id: "obter_senador-5672",
    tool: "senado_obter_senador",
    args: { codigoSenador: 5672 },
    fontes: ["legis"],
    protege: "o código 5672 é Alan Rick, nascido em 23/10/1976",
    check: (s) => {
      assert.equal(s.codigo, 5672);
      assert.equal(s.nome, "Alan Rick");
      assert.equal(s.dataNascimento, "1976-10-23");
      algum(s.mandatos, (m: Json) => m.legislatura === 57 && m.uf === "AC", "mandatos");
    },
  },
  {
    id: "votacoes_senador-5672-2023",
    tool: "senado_votacoes_senador",
    args: { codigoSenador: 5672, ano: 2023 },
    fontes: ["legis"],
    protege: "o voto do senador na votação 6773 (PEC 45/2019, 1º turno) aparece no ano",
    check: (s) => {
      assert.equal(s.periodo.dataInicio, "2023-01-01");
      assert.ok(s.count > 100, `count ${s.count}`);
      algum(s.votos, (v: Json) => v.codigoVotacao === 6773 && v.materia === "PEC 45/2019" && typeof v.voto === "string", "votos");
    },
  },
  {
    id: "senador_historico-5672-filiacoes",
    tool: "senado_senador_historico",
    args: { codigoSenador: 5672, tipo: "filiacoes" },
    fontes: ["legis"],
    protege: "a filiação ao DEM em 01/08/2017 está no histórico",
    check: (s) => {
      assert.equal(s.tipo, "filiacoes");
      algum(s.itens, (f: Json) => f.partido === "DEM" && f.dataFiliacao === "2017-08-01", "itens");
    },
  },
  {
    id: "senadores_afastados",
    tool: "senado_senadores_afastados",
    args: {},
    fontes: ["legis"],
    protege: "a lista de afastados não traz ninguém em exercício",
    check: (s) => {
      assert.ok(s.count > 0);
      todos(s.senadores, (x: Json) => x.emExercicio === false, "senadores");
    },
  },

  // ── Matérias e processos ─────────────────────────────────────────────────
  {
    id: "buscar_materias-pec-45-2019",
    tool: "senado_buscar_materias",
    args: { sigla: "PEC", numero: 45, ano: 2019 },
    fontes: ["legis"],
    protege: "PEC 45/2019 resolve para a matéria 158930, transformada em norma",
    check: (s) => {
      assert.equal(s.count, 1);
      const m = s.materias[0];
      assert.equal(m.codigo, 158930);
      assert.equal(m.idProcesso, 8503515);
      assert.equal(m.dataDeliberacao, "2023-11-08");
      assert.equal(m.siglaTipoDeliberacao, "APROVADA_NO_PLENARIO");
      contem(m.situacao, "NORMA JURÍDICA", "situacao");
    },
  },
  {
    id: "buscar_materias-2025-pl-por-partido",
    tool: "senado_buscar_materias",
    args: { ano: 2025, sigla: "PL", agruparPor: "partido" },
    fontes: ["legis"],
    protege: "os PLs apresentados em 2025 contados por partido: 12 meses lidos, primeiro autor soma o total com partido",
    check: (s) => {
      assert.equal(s.modo, "porPartido");
      assert.equal(s.periodosNaoLidos, undefined);
      assert.equal(s.comAutorDePartido + s.semAutorDePartido, s.totalMaterias);
      const primeiro = s.partidos.reduce((a: number, p: Json) => a + p.comoPrimeiroAutor, 0);
      assert.equal(primeiro, s.comAutorDePartido);
      todos(s.partidos, (p: Json) => p.materias >= p.comoPrimeiroAutor && p.porSigla.PL === p.materias, "partidos");
      assert.equal(s.partidos.some((p: Json) => p.partido === "PODE"), false, "PODE junta-se a PODEMOS");
      // Lido em 01/12/2026 (ano encerrado): 1121 PLs; Câmara à frente dos outros autores.
      assert.equal(s.totalMaterias, 1121);
      assert.deepEqual(s.partidos[0], { partido: "PL", materias: 156, comoPrimeiroAutor: 135, porSigla: { PL: 156 } });
      assert.equal(s.outrosAutores[0].autor, "Câmara dos Deputados");
    },
  },
  {
    id: "buscar_materias-mar-abr-2023-por-mes",
    tool: "senado_buscar_materias",
    args: { dataInicioApresentacao: "2023-03-01", dataFimApresentacao: "2023-04-30", ordem: "asc", limite: 3 },
    fontes: ["legis"],
    protege: "janela de dois meses sem filtro é lida mês a mês e o total junta os dois",
    check: (s) => {
      assert.equal(s.total, 1155, "o mesmo total da ida única (conferido em 01/12/2026)");
      assert.doesNotMatch(String(s.aviso ?? ""), /INCOMPLETOS/);
      todos(s.materias, (m: Json) => String(m.dataApresentacao).startsWith("2023-03"), "materias");
    },
  },
  {
    id: "buscar_materias-obsolescencia-programada",
    tool: "senado_buscar_materias",
    args: { palavraChave: "obsolescência programada" },
    fontes: ["legis"],
    protege: "palavra-chave sozinha traz também as matérias encerradas no Senado (bug de 06/12/2026: dava zero; a fonte, sem parâmetro obrigatório, só olha as em tramitação)",
    check: (s) => {
      algum(s.materias, (m: Json) => m.codigo === 162652 && m.sigla === "PL" && m.numero === 805, "materias (PL 805/2024)");
      algum(s.materias, (m: Json) => m.codigo === 136731, "materias (PL 2833/2019)");
      contem(s.aviso, "encerradas", "aviso de cobertura");
      assert.equal(s.dica, undefined);
    },
  },
  {
    id: "buscar_materias-zika-vetos",
    tool: "senado_buscar_materias",
    args: { palavraChave: "zika" },
    fontes: ["legis"],
    protege: "palavra-chave sozinha traz também as encerradas de tipos que não são proposição — aqui o VET 25/2016 (pendência de 07/12/2026: só 10 tipos entravam)",
    check: (s) => {
      algum(s.materias, (m: Json) => m.codigo === 126263 && m.sigla === "VET", "materias (VET 25/2016)");
      contem(s.aviso, "sigla: \"requerimentos\"", "aviso de cobertura (requerimentos à parte)");
    },
  },
  {
    id: "buscar_materias-requerimentos-zika",
    tool: "senado_buscar_materias",
    args: { palavraChave: "zika", sigla: "requerimentos" },
    fontes: ["legis"],
    protege: "`sigla: requerimentos` traz TODOS os requerimentos — RQS, REQ e as siglas históricas de comissão (decisão do dono de 07/12/2026)",
    check: (s) => {
      algum(s.materias, (m: Json) => m.sigla === "RQS" && m.numero === 38 && m.ano === 2016, "materias (RQS 38/2016)");
      algum(s.materias, (m: Json) => m.sigla === "REQ" && m.ano === 2019, "materias (REQ de comissão, 2019)");
      algum(s.materias, (m: Json) => m.sigla === "RRE" && m.numero === 5 && m.ano === 2016, "materias (RRE 5/2016, histórica)");
      todos(s.materias, (m: Json) => /^R/.test(String(m.sigla)), "materias (só requerimentos)");
      contem(s.aviso, "31 siglas", "aviso de cobertura");
    },
  },
  {
    id: "obter_materia-158930",
    tool: "senado_obter_materia",
    args: { codigoMateria: 158930 },
    fontes: ["legis"],
    protege: "a matéria 158930 é a reforma tributária, autoria da Câmara",
    check: (s) => {
      assert.equal(s.identificacao, "PEC 45/2019");
      assert.equal(s.apelido, "Reforma tributária");
      assert.equal(s.autor, "Câmara dos Deputados");
    },
  },
  {
    id: "search_processos-pec-45-2019",
    tool: "senado_search_processos",
    args: { sigla: "PEC", numero: 45, ano: 2019 },
    fontes: ["legis"],
    protege: "o processo 8503515 gerou a EC 132",
    check: (s) => {
      algum(s.processos, (p: Json) => p.id === 8503515 && p.codigoMateria === 158930, "processos");
      assert.equal(s.processos[0].dataDeliberacao, "2023-11-08");
      assert.equal(s.processos[0].siglaTipoDeliberacao, "APROVADA_NO_PLENARIO");
      contem(s.processos[0].normaGerada, "Emenda Constitucional nº 132", "normaGerada");
    },
  },
  {
    id: "search_processos-1960-por-tramitacao",
    tool: "senado_search_processos",
    args: { ano: 1960, limite: 3 },
    fontes: ["legis"],
    protege: "`ano` sozinho é lido em duas idas (em tramitação e fora dela) e juntado na ordem da fonte",
    check: (s) => {
      assert.equal(typeof s.total, "number");
      assert.equal(s.total, 333, "o mesmo total da ida única (conferido em 01/12/2026)");
      assert.equal(s.count, 3);
      assert.doesNotMatch(String(s.aviso ?? ""), /INCOMPLETOS/);
      const datas = s.processos.map((p: Json) => String(p.dataApresentacao));
      assert.deepEqual(datas, [...datas].sort(), "ordem crescente de apresentação");
    },
  },
  {
    id: "search_processos-autor-encerrados",
    tool: "senado_search_processos",
    args: { autor: "Jean-Paul Prates", tramitando: "N", limite: 100 },
    fontes: ["legis"],
    protege: "autor com `tramitando: N` lista os encerrados (a fonte recusa com 400 numa ida só) — entre eles o PL 2833/2019",
    check: (s) => {
      assert.ok(s.total > 0);
      todos(s.processos, (p: Json) => p.tramitando === false, "processos");
      algum(s.processos, (p: Json) => p.id === 7751888, "processos (PL 2833/2019)");
    },
  },
  {
    id: "obter_processo-8503515",
    tool: "senado_obter_processo",
    args: { idProcesso: 8503515 },
    fontes: ["legis"],
    protege: "o processo 8503515 aponta a matéria 158930 (PEC 45/2019)",
    check: (s) => {
      assert.equal(s.id, 8503515);
      assert.equal(s.codigoMateria, 158930);
      assert.equal(s.identificacao, "PEC 45/2019");
    },
  },
  {
    id: "processo_detalhe-8503515-relatorias",
    tool: "senado_processo_detalhe",
    args: { secao: "relatorias", idProcesso: 8503515 },
    fontes: ["legis"],
    protege: "Eduardo Braga relatou a PEC 45/2019 na CCJ",
    check: (s) => {
      assert.equal(s.secao, "relatorias");
      algum(s.itens, (r: Json) => r.relator === "Eduardo Braga" && r.comissao === "CCJ", "itens");
    },
  },
  {
    id: "autores_atuais-ac",
    tool: "senado_autores_atuais",
    args: { uf: "AC" },
    fontes: ["legis"],
    protege: "o filtro de UF traz só autores do AC, Alan Rick entre eles",
    check: (s) => {
      todos(s.autores, (a: Json) => a.uf === "AC", "autores");
      algum(s.autores, (a: Json) => a.codigo === 5672 && a.quantidadeMaterias > 0, "autores");
    },
  },
  {
    id: "tabelas_processo-siglas-pec",
    tool: "senado_tabelas_processo",
    args: { tabela: "siglas", filtro: "PEC" },
    fontes: ["legis"],
    protege: "a sigla PEC é Proposta de Emenda à Constituição",
    check: (s) => {
      algum(s.linhas, (l: Json) => l.sigla === "PEC" && l.descricao === "Proposta de Emenda à Constituição", "linhas");
    },
  },

  // ── Votações ─────────────────────────────────────────────────────────────
  {
    id: "search_votacoes-2023-11-08",
    tool: "senado_search_votacoes",
    args: { dataInicio: "20231108", dataFim: "20231108" },
    fontes: ["legis"],
    protege: "o 1º turno da PEC 45/2019 foi aprovado por 53 a 24",
    check: (s) => {
      algum(
        s.votacoes,
        (v: Json) => v.codigoVotacao === 6773 && v.resultado === "Aprovada" && v.totalSim === 53 && v.totalNao === 24,
        "votacoes",
      );
    },
  },
  {
    id: "obter_votacao-6773",
    tool: "senado_obter_votacao",
    args: { codigoVotacao: 6773, ano: 2023 },
    fontes: ["legis"],
    protege: "a votação 6773 traz o placar 53 x 24 e os votos nominais",
    check: (s) => {
      assert.equal(s.codigoVotacao, 6773);
      assert.equal(s.totalSim, 53);
      assert.equal(s.totalNao, 24);
      algum(s.votos, (v: Json) => v.codigoSenador === 5672, "votos");
    },
  },
  {
    id: "votos_materia-158930",
    tool: "senado_votos_materia",
    args: { codigoMateria: 158930 },
    fontes: ["legis"],
    protege: "as votações da PEC 45/2019 incluem a 6773 (53 x 24)",
    check: (s) => {
      assert.equal(s.codigoMateria, 158930);
      algum(s.votacoes, (v: Json) => v.codigoVotacao === 6773 && v.totalSim === 53, "votacoes");
    },
  },
  {
    id: "votacao_comissao-ccj-2023-11",
    tool: "senado_votacao_comissao",
    args: { por: "comissao", siglaComissao: "CCJ", dataInicio: "20231101", dataFim: "20231110" },
    fontes: ["legis"],
    protege: "a Emenda 702 à PEC 45/2019 caiu na CCJ por 10 a 16",
    check: (s) => {
      algum(
        s.votacoes,
        (v: Json) => v.reuniao === "12078" && v.codigoReuniao === 12078 && v.codigo === "35443" && v.descricao === "Emenda nº 702 à PEC 45/2019" && v.totalSim === 10 && v.totalNao === 16,
        "votacoes",
      );
    },
  },

  // ── Comissões ────────────────────────────────────────────────────────────
  {
    id: "listar_comissoes-permanente",
    tool: "senado_listar_comissoes",
    args: { tipo: "permanente" },
    fontes: ["legis"],
    protege: "a CCJ (código 34) está entre as permanentes",
    check: (s) => {
      algum(s.comissoes, (c: Json) => c.sigla === "CCJ" && c.codigo === 34, "comissoes");
    },
  },
  {
    id: "obter_comissao-ccj",
    tool: "senado_obter_comissao",
    args: { sigla: "CCJ" },
    fontes: ["legis"],
    protege: "CCJ é a Comissão de Constituição, Justiça e Cidadania, com membros",
    check: (s) => {
      assert.equal(s.codigo, 34);
      assert.equal(s.nome, "Comissão de Constituição, Justiça e Cidadania");
      assert.ok(s.totalMembros > 0);
    },
  },
  {
    id: "reunioes_comissao-ccj-2023-11",
    tool: "senado_reunioes_comissao",
    args: { sigla: "CCJ", dataInicio: "20231101", dataFim: "20231110" },
    fontes: ["legis"],
    protege: "a 46ª extraordinária da CCJ (12078) foi em 07/11/2023",
    check: (s) => {
      assert.equal(s.diasNaoLidos, undefined);
      algum(s.reunioes, (r: Json) => r.codigo === 12078 && r.data === "2023-11-07", "reunioes");
    },
  },
  {
    id: "agenda_comissoes-2023-11-08",
    tool: "senado_agenda_comissoes",
    args: { data: "20231108" },
    fontes: ["legis"],
    protege: "a agenda do dia traz a 51ª extraordinária da CAE",
    check: (s) => {
      algum(s.reunioes, (r: Json) => r.codigo === 12096 && r.comissao?.sigla === "CAE", "reunioes");
      todos(s.reunioes, (r: Json) => r.data === "2023-11-08", "reunioes");
    },
  },
  {
    id: "reuniao_comissao-cma-20261221",
    tool: "senado_reuniao_comissao",
    args: { sigla: "CMA", data: "20261221" },
    fontes: ["legis"],
    protege: "a ausência na CMA é sucesso e indica a reunião de 08/12",
    check: s => {
      assert.equal(s.encontrada, false);
      assert.equal(s.ultimaReuniao.codigo, 15150);
      assert.equal(s.ultimaReuniao.data, "2026-12-08");
      assert.equal(s.partes, undefined);
    },
  },
  {
    id: "reunioes_comissao-cmo-20251209",
    tool: "senado_reunioes_comissao",
    args: { sigla: "CMO", dataInicio: "20251209", dataFim: "20251209" },
    fontes: ["legis"],
    protege: "a agenda não cobre a reunião da CMO de 09/12/2025",
    check: s => {
      assert.equal(s.count, 0);
      contem(s.aviso, "não cobre", "aviso");
    },
  },
  {
    id: "reuniao_comissao-12078",
    tool: "senado_reuniao_comissao",
    args: { codigoReuniao: 12078 },
    fontes: ["legis"],
    protege: "a reunião 12078 é da CCJ, realizada em 07/11/2023",
    check: (s) => {
      assert.equal(s.comissao.sigla, "CCJ");
      assert.equal(s.data, "2023-11-07");
      assert.equal(s.realizada, true);
    },
  },
  {
    id: "requerimentos_cpi-cpivd",
    tool: "senado_requerimentos_cpi",
    args: { siglaCpi: "CPIVD" },
    fontes: ["legis"],
    protege: "lista vazia vem com o aviso de que a fonte costuma responder vazio",
    check: (s) => {
      assert.ok(Array.isArray(s.requerimentos));
      if (s.requerimentos.length === 0) contem(s.aviso, "não significa", "aviso");
    },
  },
  {
    id: "distribuicao_materias-ccj-relatoria",
    tool: "senado_distribuicao_materias",
    args: { siglaComissao: "CCJ", tipo: "relatoria" },
    fontes: ["legis"],
    protege: "o ranking de relatorias vem ordenado por quantidade, decrescente",
    check: (s) => {
      todos(s.parlamentares, (p: Json) => p.quantidade > 0, "parlamentares");
      const q = s.parlamentares.map((p: Json) => p.quantidade);
      assert.deepEqual(q, [...q].sort((a: number, b: number) => b - a), "ordem decrescente");
    },
  },
  {
    id: "distribuicao_materias-ccj-relatoria-com-parlamentar",
    tool: "senado_distribuicao_materias",
    args: { siglaComissao: "CCJ", tipo: "relatoria", codigoParlamentar: 4994 },
    fontes: ["legis"],
    protege: "parâmetro de modo: `codigoParlamentar` em relatoria não filtra, e a resposta diz isso (varredura (c))",
    check: (s) => {
      assert.ok(s.parlamentares.length > 1, "o ranking é o da comissão inteira, não de um parlamentar");
      assert.deepEqual(s.parametrosSemEfeito, [{ parametro: "codigoParlamentar", valeEm: "tipo=autoria" }]);
      assert.match(s.avisoParametros, /NÃO teve efeito/);
    },
  },

  // ── Plenário ─────────────────────────────────────────────────────────────
  {
    id: "agenda_plenario-2023-11-08",
    tool: "senado_agenda_plenario",
    args: { data: "20231108" },
    fontes: ["legis"],
    protege: "a sessão 368878 de 08/11/2023 pautou a PEC 45/2019",
    check: (s) => {
      const sessao = s.sessoes.find((x: Json) => x.codigo === 368878);
      assert.ok(sessao, "sessão 368878 ausente");
      algum(sessao.pauta, (p: Json) => p.materia === "PEC 45/2019", "pauta");
    },
  },
  {
    id: "resultado_plenario-mes-20261201",
    tool: "senado_resultado_plenario",
    args: { data: "20261201", escopo: "mes", limite: 15 },
    fontes: ["legis"],
    protege: "em dezembro de 2026 há sessão com itens e sessões sem itens omitidas",
    check: s => {
      algum(s.sessoes, (x: Json) => x.codigoSessao === 594186, "sessoes");
      todos(s.sessoes, (x: Json) => x.itens.length > 0, "sessoes");
      assert.equal(s.count, s.sessoes.length);
      assert.ok(s.sessoesSemItensOmitidas > 0);
      contem(s.aviso, "pagina=2", "aviso");
    },
  },
  {
    id: "resultado_plenario-2023-11-08",
    tool: "senado_resultado_plenario",
    args: { data: "20231108" },
    fontes: ["legis"],
    protege: "o resultado da sessão 368878 traz a matéria 158930",
    check: (s) => {
      const sessao = s.sessoes.find((x: Json) => x.codigoSessao === 368878);
      assert.ok(sessao, "sessão 368878 ausente");
      algum(sessao.itens, (i: Json) => i.codigoMateria === 158930, "itens");
    },
  },
  {
    id: "orientacao_bancada-2023-11-08",
    tool: "senado_orientacao_bancada",
    args: { data: "20231108" },
    fontes: ["legis"],
    protege: "o 1º turno da reforma (53 x 24) vem com orientações de bancada",
    check: (s) => {
      algum(
        s.votacoes,
        (v: Json) => v.totalSim === 53 && v.totalNao === 24 && Array.isArray(v.orientacoes) && v.orientacoes.length > 0,
        "votacoes",
      );
    },
  },
  {
    id: "vetos-2023",
    tool: "senado_vetos",
    args: { ano: 2023, limite: 3 },
    fontes: ["legis"],
    protege: "2023 teve 49 vetos e o limite corta em 3 com aviso",
    check: (s) => {
      assert.equal(s.total, 49);
      assert.equal(s.count, 3);
      contem(s.aviso, "3 de 49", "aviso");
      todos(s.vetos, (v: Json) => /^VET \d+\/2023$/.test(v.identificacao), "vetos");
    },
  },
  {
    id: "vetos-2019-apuracao",
    tool: "senado_vetos",
    args: { ano: 2019, apuracao: true, limite: 80 },
    fontes: ["legis"],
    protege: "a apuração de 2019 lê os 62 vetos e os totais por desfecho somam o ano",
    check: (s) => {
      assert.equal(s.modo, "apuracao");
      assert.equal(s.totalVetos, 62);
      assert.equal(s.vetosApurados, 62);
      assert.equal(s.naoLidos, undefined);
      assert.equal(s.aviso, undefined);
      assert.equal(s.vetos.length, 62);
      const soma = Object.values(s.desfechos as Record<string, number>).reduce((a, b) => a + b, 0);
      assert.equal(soma, 62);
      for (const d of ["derrubado", "derrubadoEmParte", "mantido"] as const) {
        assert.equal(s.vetos.filter((v: Json) => v.desfecho === d).length, s.desfechos[d], d);
      }
      const disp = s.dispositivos;
      assert.equal(disp.total, disp.rejeitados + disp.mantidos + disp.prejudicados + disp.naoApreciados);
      // Lido em 01/12/2026; ano encerrado, nenhum dispositivo pendente.
      assert.deepEqual(s.desfechos, { derrubado: 13, derrubadoEmParte: 8, mantido: 41, prejudicado: 0, naoApreciado: 0, indeterminado: 0 });
      assert.equal(disp.total, 640);
      assert.equal(disp.rejeitados, 81);
      const recine = s.vetos.find((v: Json) => v.identificacao === "VET 62/2019");
      assert.equal(recine?.desfecho, "derrubado");
    },
  },
  {
    id: "resultado_veto-16269",
    tool: "senado_resultado_veto",
    args: { codigo: 16269 },
    fontes: ["legis"],
    protege: "o veto 16269 é o VET 49/2023",
    check: (s) => {
      assert.equal(s.resultado.Veto.Codigo, "16269");
      assert.equal(s.resultado.Veto.Materia.Numero, "49");
      assert.equal(s.resultado.Veto.Materia.Ano, "2023");
    },
  },
  {
    id: "encontro_plenario-368878-resumo",
    tool: "senado_encontro_plenario",
    args: { codigo: 368878, secao: "resumo" },
    fontes: ["legis"],
    protege: "o encontro 368878 é de 08/11/2023, 57ª legislatura",
    check: (s) => {
      assert.equal(s.encontro.codigo, "368878");
      contem(s.encontro.dataPrevista, "08/11/2023", "dataPrevista");
      assert.equal(s.encontro.sessaoLegislativa.numeroLegislatura, "57");
    },
  },
  {
    id: "tabelas_plenario-legislaturas-57",
    tool: "senado_tabelas_plenario",
    args: { tabela: "legislaturas", filtro: "57" },
    fontes: ["legis"],
    protege: "a 57ª legislatura vai de 01/02/2023 a 31/01/2027",
    check: (s) => {
      algum(s.linhas, (l: Json) => l.NumeroLegislatura === "57" && l.DataInicio === "2023-02-01" && l.DataFim === "2027-01-31", "linhas");
    },
  },

  // ── Discursos e taquigrafia ──────────────────────────────────────────────
  {
    id: "discursos_senador-5672-2023-11",
    tool: "senado_discursos_senador",
    args: { codigoSenador: 5672, dataInicio: "20231101", dataFim: "20231130" },
    fontes: ["legis"],
    protege: "o pronunciamento 501958 de 07/11/2023 aparece no período",
    check: (s) => {
      algum(s.discursos, (d: Json) => d.codigo === "501958" && d.data === "2023-11-07", "discursos");
    },
  },
  {
    id: "discursos_plenario-2023-11-08",
    tool: "senado_discursos_plenario",
    args: { dataInicio: "20231108", dataFim: "20231108" },
    fontes: ["legis"],
    protege: "o dia da votação teve 118 pronunciamentos; a página corta em 20 com aviso e cita a PEC 45",
    check: (s) => {
      assert.equal(s.total, 118);
      assert.equal(s.count, 20);
      contem(s.aviso, "pagina=2", "aviso");
      todos(s.discursos, (d: Json) => d.data === "2023-11-08", "discursos");
      algum(s.discursos, (d: Json) => typeof d.resumo === "string" && d.resumo.includes("45, de 2019"), "discursos");
    },
  },
  {
    id: "discurso_texto-501958",
    tool: "senado_discurso_texto",
    args: { codigoPronunciamento: 501958 },
    fontes: ["legis"],
    protege: "o texto do pronunciamento 501958 é a fala de Alan Rick",
    check: (s) => {
      contem(s.texto, "O SR. ALAN RICK", "texto");
    },
  },
  {
    id: "notas_taquigraficas-474111",
    tool: "senado_notas_taquigraficas",
    args: { id: 474111, tipo: "sessao" },
    fontes: ["legis"],
    protege: "a sessão especial de 03/11/2025 tem 23 blocos de notas",
    check: (s) => {
      assert.equal(s.sessao.descricao, "Sessão Especial");
      assert.equal(s.totalBlocos, 23);
    },
  },
  {
    id: "videos_taquigrafia-474111",
    tool: "senado_videos_taquigrafia",
    args: { id: 474111, tipo: "sessao", limite: 2 },
    fontes: ["legis"],
    protege: "a sessão 474111 tem 17 vídeos e o primeiro é a abertura",
    check: (s) => {
      assert.equal(s.total, 17);
      assert.equal(s.count, 2);
      assert.equal(s.videos[0].descricao, "Abertura");
      contem(s.videos[0].urlVideo, "https://www12.senado.leg.br/", "urlVideo");
    },
  },

  // ── Composição ───────────────────────────────────────────────────────────
  {
    id: "listar_blocos",
    tool: "senado_listar_blocos",
    args: {},
    fontes: ["legis"],
    protege: "os blocos vigentes trazem os partidos que os compõem (a Minoria não tem partido)",
    check: (s) => {
      todos(s.blocos, (b: Json) => typeof b.nome === "string" && Array.isArray(b.partidos), "blocos");
      algum(s.blocos, (b: Json) => b.codigo === "346" && b.partidos.some((p: Json) => p.sigla === "PP"), "blocos");
    },
  },
  {
    id: "obter_bloco-346",
    tool: "senado_obter_bloco",
    args: { codigo: 346 },
    fontes: ["legis"],
    protege: "o bloco 346 é o Aliança, criado em 20/03/2023 com o PP",
    check: (s) => {
      assert.equal(s.nome, "Bloco Parlamentar Aliança");
      assert.equal(s.dataCriacao, "2023-03-20");
      algum(s.partidos, (p: Json) => p.sigla === "PP", "partidos");
    },
  },
  {
    id: "liderancas-sf",
    tool: "senado_liderancas",
    args: { casa: "SF" },
    fontes: ["legis"],
    protege: "as lideranças do Senado trazem o parlamentar de cada uma",
    check: (s) => {
      todos(s.liderancas, (l: Json) => l.casa === "SF", "liderancas");
      algum(s.liderancas, (l: Json) => typeof l.parlamentar?.nome === "string", "liderancas");
    },
  },
  {
    id: "mesa-senado",
    tool: "senado_mesa",
    args: { casa: "senado" },
    fontes: ["legis"],
    protege: "a Mesa do Senado tem presidente",
    check: (s) => {
      algum(s.membros, (m: Json) => m.cargo === "PRESIDENTE" && typeof m.nome === "string", "membros");
    },
  },

  // ── Orçamento e legislação ───────────────────────────────────────────────
  {
    id: "orcamento_parlamentar-oficios-2023",
    tool: "senado_orcamento_parlamentar",
    args: { tipo: "oficios", ano: 2023, limite: 2 },
    fontes: ["legis"],
    protege: "ofícios filtrados pelo orçamento de 2023, paginados com aviso",
    check: (s) => {
      assert.equal(s.ano, 2023);
      assert.equal(s.count, 2);
      assert.ok(s.total > 2);
      contem(s.aviso, "orçamento de 2023", "aviso");
    },
  },
  {
    id: "orcamento_parlamentar-emendas-2024",
    tool: "senado_orcamento_parlamentar",
    args: { tipo: "emendas", ano: 2024, limite: 3 },
    fontes: ["legis"],
    protege: "lotes de emendas filtrados pelo orçamento de 2024 e paginados (antes vinham os 7.513 de todos os anos)",
    check: (s) => {
      assert.equal(s.ano, 2024);
      assert.equal(s.count, 3);
      assert.ok(s.total > 3 && s.total < 7_000, `total ${s.total}`);
      todos(s.emendas, (e: Json) => e.anoExecucao === "2024", "emendas");
      contem(s.aviso, "orçamento de 2024", "aviso");
    },
  },
  {
    id: "orcamento_parlamentar-ranking-autores-2024",
    tool: "senado_orcamento_parlamentar",
    args: { tipo: "emendas", ano: 2024, agruparPor: "autor", topN: 5 },
    fontes: ["legis"],
    protege: "o ranking de autores de 2024 é a soma do servidor: Dr. Victor Linhalis lidera com 60 emendas",
    check: (s) => {
      assert.equal(s.agrupadoPor, "autor");
      assert.equal(s.count, 5);
      assert.deepEqual(
        s.ranking.slice(0, 2).map((g: Json) => [g.autor, g.quantidadeEmendas]),
        [["Dr. Victor Linhalis", 60], ["Chico Alencar", 59]],
      );
      const q = s.ranking.map((g: Json) => g.quantidadeEmendas);
      assert.deepEqual(q, [...q].sort((a: number, b: number) => b - a), "ordem decrescente");
      assert.equal(s.provenance.derived, true, "a soma é do servidor: proveniência derivada");
    },
  },
  {
    id: "buscar_legislacao-lei-14133-2021",
    tool: "senado_buscar_legislacao",
    args: { tipo: "LEI", numero: 14133, ano: 2021 },
    fontes: ["legis"],
    protege: "a Lei 14.133/2021 resolve para o código 33382036",
    check: (s) => {
      algum(s.normas, (n: Json) => n.codigo === "33382036" && n.data === "2021-04-01", "normas");
    },
  },
  {
    id: "obter_legislacao-33382036",
    tool: "senado_obter_legislacao",
    args: { codigo: 33382036 },
    fontes: ["legis"],
    protege: "a norma 33382036 é a Lei de Licitações e Contratos",
    check: (s) => {
      assert.equal(s.numero, "14133");
      contem(s.ementa, "Licitações e Contratos", "ementa");
    },
  },

  // ── Administrativo: senadores ────────────────────────────────────────────
  {
    id: "ceaps-2023-por-tipo",
    tool: "senado_ceaps",
    args: { ano: 2023, modo: "por-tipo" },
    fontes: ["adm"],
    protege: "a CEAPS de 2023 soma ~R$ 29 mi, com passagens aéreas entre os tipos",
    check: (s) => {
      assert.ok(s.totalDespesas > 18_000, `totalDespesas ${s.totalDespesas}`);
      assert.ok(s.valorTotal > 28_000_000 && s.valorTotal < 30_000_000, `valorTotal ${s.valorTotal}`);
      algum(s.agregado, (a: Json) => String(a.chave).startsWith("Passagens aéreas") && a.total > 0, "agregado");
      const soma = s.agregado.reduce((t: number, a: Json) => t + a.total, 0);
      assert.ok(Math.abs(soma - s.valorTotal) < 1, `agregado soma ${soma}, valorTotal ${s.valorTotal}`);
    },
  },
  {
    id: "senadores_admin-escritorios-ac",
    tool: "senado_senadores_admin",
    args: { tipo: "escritorios-apoio", uf: "AC" },
    fontes: ["adm"],
    protege: "o filtro de UF traz só escritórios do AC",
    check: (s) => {
      todos(s.escritorios, (e: Json) => e.uf === "AC", "escritorios");
    },
  },

  // ── Administrativo: pessoal ──────────────────────────────────────────────
  {
    id: "servidores-subordinadas-sgm",
    tool: "senado_servidores",
    args: { subordinadasA: "SGM", cargo: "tecnico legislativo", limite: 2 },
    fontes: ["adm", "local"],
    protege: "a SGM resolve no organograma, e o filtro cargo acha a CARREIRA técnico legislativo (dava 0)",
    check: (s) => {
      assert.equal(s.subordinadasA.sigla, "SGM");
      assert.ok(s.total > 20, `total ${s.total}`);
      assert.equal(s.count, 2);
      todos(s.servidores, (x: Json) => x.categoria?.nome === "TECNICO LEGISLATIVO", "servidores");
    },
  },
  {
    id: "remuneracoes_servidores-2025-01-resumo",
    tool: "senado_remuneracoes_servidores",
    args: { ano: 2025, mes: 1, modo: "resumo" },
    fontes: ["adm"],
    protege: "a folha de jan/2025 tem as folhas Normal e Suplementar e os registros fecham",
    check: (s) => {
      algum(s.resumo, (r: Json) => r.tipoFolha === "Normal" && r.totalBruto > 0, "resumo");
      const soma = s.resumo.reduce((t: number, r: Json) => t + r.registros, 0);
      assert.equal(soma, s.totalRegistros);
    },
  },
  {
    id: "horas_extras-2025-01-estatisticas",
    tool: "senado_horas_extras",
    args: { ano: 2025, mes: 1, estatisticas: true },
    fontes: ["adm"],
    protege: "a distribuição das horas extras de jan/2025 é coerente (soma, mediana) e as linhas que a fonte reparte são fundidas (o total não muda com o número de cópias: 755.299,57 em 30/11 e 764.580,48 em 01/12 sem fundir)",
    check: (s) => {
      assert.equal(s.modo, "estatisticas");
      assert.equal(s.distribuicao.n, s.total);
      assert.ok(Math.abs(s.distribuicao.soma - s.valorTotal) < 0.01);
      assert.ok(Math.abs(s.valorTotal - 750900.85) < 0.01, `valorTotal ${s.valorTotal}`);
      algum(s.distribuicao.percentis, (p: Json) => p.percentil === 50 && p.valor === s.distribuicao.mediana, "percentis");
    },
  },
  {
    id: "horas_extras-2021-serie",
    tool: "senado_horas_extras",
    args: { ano: 2021 },
    fontes: ["adm"],
    protege: "sem `mes`, o ano inteiro numa chamada: 12 meses que somam o total do ano (B03 da varredura)",
    check: (s) => {
      assert.equal(s.modo, "serie");
      assert.deepEqual(s.serie.map((m: Json) => m.mes), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      const soma = s.serie.reduce((t: number, m: Json) => t + m.valorTotal, 0);
      assert.ok(Math.abs(soma - s.valorTotal) < 0.05, `série ${soma} × ano ${s.valorTotal}`);
      assert.ok(Math.abs(s.valorTotal - 5701869.99) < 0.01, `valorTotal ${s.valorTotal}`);
      assert.equal(s.servidores, 364);
      assert.equal(s.aviso, undefined);
    },
  },
  {
    id: "pessoal_tabelas-cargos-funcoes",
    tool: "senado_pessoal_tabelas",
    args: { tabela: "cargos-funcoes", limite: 3 },
    fontes: ["adm"],
    protege: "o quadro de cargos e funções corta no limite com aviso",
    check: (s) => {
      assert.equal(s.count, 3);
      assert.ok(s.total > 3);
      contem(s.aviso, "3 de", "aviso");
      todos(s.registros, (r: Json) => typeof r.nivel === "string" && typeof r.total === "number", "registros");
    },
  },

  // ── Administrativo: contratações ─────────────────────────────────────────
  {
    id: "contratos-cnpj-vincora",
    tool: "senado_contratos",
    args: { cnpj: "61.993.160/0001-73" },
    fontes: ["adm"],
    protege: "o CNPJ da Vincora traz o contrato de limpeza CT-CT/20240160",
    check: (s) => {
      algum(s.contratos, (c: Json) => c.id === 7900 && c.numero === "CT-CT/20240160", "contratos");
    },
  },
  {
    id: "contratacao_detalhe-7900-aditivos",
    tool: "senado_contratacao_detalhe",
    args: { id: 7900, tipo: "contratos", secao: "aditivos", limite: 2 },
    fontes: ["adm"],
    protege: "o 1º aditivo do contrato 7900 vale R$ 34.170.283,58",
    check: (s) => {
      algum(s.itens, (i: Json) => i.numero === 1 && i.valor === "34.170.283,58", "itens");
    },
  },
  {
    id: "licitacoes-limpeza",
    tool: "senado_licitacoes",
    args: { objeto: "limpeza", limite: 2 },
    fontes: ["adm"],
    protege: "a busca por objeto traz licitações de limpeza",
    check: (s) => {
      assert.ok(s.total >= s.count && s.count > 0);
      todos(s.licitacoes, (l: Json) => /limpeza/i.test(l.objeto), "licitacoes");
    },
  },
  {
    id: "terceirizados",
    tool: "senado_terceirizados",
    args: { limite: 2 },
    fontes: ["adm"],
    protege: "terceirizados saem com o CPF mascarado",
    check: (s) => {
      assert.ok(s.total > 1000, `total ${s.total}`);
      todos(s.terceirizados, (t: Json) => /^\d{3}\.\*\*\*\.\*\*\*-\d{2}$/.test(t.cpf), "terceirizados");
    },
  },
  {
    id: "empresas_contratadas-cnpj-vincora",
    tool: "senado_empresas_contratadas",
    args: { cnpj: "61.993.160/0001-73" },
    fontes: ["adm"],
    protege: "a Vincora aparece com o contrato CT-CT/20240160",
    check: (s) => {
      algum(s.empresas, (e: Json) => e.nome === "VINCORA SERVIÇOS LTDA" && e.contratos.includes("CT-CT/20240160"), "empresas");
    },
  },
  {
    id: "contratacoes_lista-notas-empenho-asc",
    tool: "senado_contratacoes_lista",
    args: { tipo: "notas_empenho", ordem: "asc", limite: 2 },
    fontes: ["adm"],
    protege: "o primeiro registro da sequência da fonte tem id 1 (2016)",
    check: (s) => {
      assert.equal(s.registros[0].id, 1);
      assert.equal(s.registros[0].numero, "020001000012016NE800428");
    },
  },
  {
    id: "suprimento_fundos-2023-supridos",
    tool: "senado_suprimento_fundos",
    args: { ano: 2023, tipo: "supridos", limite: 2 },
    fontes: ["adm"],
    protege: "os supridos de 2023 vêm com atos de concessão do ano",
    check: (s) => {
      assert.equal(s.ano, 2023);
      assert.ok(s.total > 100, `total ${s.total}`);
      todos(s.registros, (r: Json) => Array.isArray(r.atosConcessao) && r.atosConcessao.every((a: Json) => a.ano === 2023), "registros");
    },
  },
  {
    id: "execucao_orcamentaria-despesas-2023-por-grupo",
    tool: "senado_execucao_orcamentaria",
    args: { tipo: "despesas", ano: 2023, modo: "por-grupo" },
    fontes: ["adm"],
    protege: "pessoal e encargos pagos em 2023 somam ~R$ 3,8 bi",
    check: (s) => {
      algum(
        s.agregado,
        (a: Json) => a.chave === "PESSOAL E ENCARGOS SOCIAIS" && a.pago > 3_700_000_000 && a.pago < 3_900_000_000,
        "agregado",
      );
    },
  },

  // ── Estrutura (snapshot embutido) ────────────────────────────────────────
  {
    id: "estrutura_organizacional-dger",
    tool: "senado_estrutura_organizacional",
    args: { unidade: "DGER", limite: 5 },
    fontes: ["local"],
    protege: "DGER é a Diretoria-Geral, com centenas de unidades abaixo",
    check: (s) => {
      assert.equal(s.unidade.nome, "Diretoria-Geral");
      assert.ok(s.totalSubordinadas > 200);
      assert.equal(s.subordinadas.length, 5);
    },
  },

  // ── e-Cidadania (canal stdio: ao vivo, sem D1) ───────────────────────────
  {
    id: "ecidadania_listar_consultas-aberta",
    tool: "senado_ecidadania_listar_consultas",
    args: { status: "aberta", limite: 2 },
    fontes: ["ecidadania"],
    protege: "consultas abertas trazem votos coerentes (sim + não = total)",
    check: (s) => {
      todos(s.consultas, (c: Json) => (s.meta?.amostraParcial ? c.status === null && /não confirma a situação/.test(s.aviso) : c.status === "aberta")
        && Number.isInteger(c.votosSim) && Number.isInteger(c.votosNao) && c.votosSim + c.votosNao === c.totalVotos, "consultas");
      amostraParcialDeclarada(s.meta);
    },
  },
  {
    id: "ecidadania_obter_consulta-176328",
    tool: "senado_ecidadania_obter_consulta",
    args: { id: 176328 },
    fontes: ["ecidadania"],
    protege: "a consulta 176328 é o PLP 299/2026, encerrada, rejeitada pela maioria",
    check: (s) => {
      assert.equal(s.materia, "PLP 299/2026");
      assert.equal(s.status, "encerrada");
      assert.ok(s.votosNao > s.votosSim);
    },
  },
  {
    id: "ecidadania_consultas_analise-consenso-aberta",
    tool: "senado_ecidadania_consultas_analise",
    args: { modo: "consenso", status: "aberta", limite: 2 },
    fontes: ["ecidadania"],
    protege: "toda consulta classificada como consenso cumpre ≥ 85% e ≥ 1000 votos",
    check: (s) => {
      for (const c of s.consultas) {
        assert.ok(c.totalVotos >= 1000, `${c.id}: ${c.totalVotos} votos`);
        assert.ok(Math.max(c.percentualSim, c.percentualNao) >= 85, `${c.id}: ${c.percentualSim}/${c.percentualNao}`);
      }
      amostraParcialDeclarada(s.meta);
    },
  },
  {
    id: "ecidadania_listar_ideias-aberta",
    tool: "senado_ecidadania_listar_ideias",
    args: { status: "aberta", limite: 2 },
    fontes: ["ecidadania"],
    protege: "ideias abertas vêm com apoios e o aviso das datas",
    check: (s) => {
      todos(s.ideias, (i: Json) => i.status === "aberta" && typeof i.apoios === "number", "ideias");
      contem(s.avisoDatas, "estimativa", "avisoDatas");
      amostraParcialDeclarada(s.meta);
    },
  },
  {
    id: "ecidadania_obter_ideia-80429",
    tool: "senado_ecidadania_obter_ideia",
    args: { id: 80429 },
    fontes: ["ecidadania"],
    protege: "a ideia 80429 (fim do auxílio-moradia) foi convertida, com 253.804 apoios",
    check: (s) => {
      assert.equal(s.status, "convertida");
      assert.equal(s.apoios, 253804);
      contem(s.titulo, "auxílio moradia", "titulo");
    },
  },
  {
    // Sem filtro de status: o destaque do portal tem 5 vagas e, na hora das audiências, as 5 são
    // de eventos em andamento (15/12/2026, 12h: nenhum agendado; minutos depois, só agendados).
    // O filtro é provado sem rede, em `tests/scraper/camada3.test.ts`.
    id: "ecidadania_listar_eventos-destaques",
    tool: "senado_ecidadania_listar_eventos",
    args: { status: "todos", limite: 5 },
    fontes: ["ecidadania"],
    protege: "os eventos em destaque trazem título, situação conhecida e o link do portal",
    check: (s) => {
      todos(s.eventos, (e: Json) => e.titulo.length > 0 && [...SITUACOES_DO_EVENTO, EVENTO_REMOVIDO].includes(e.status) && e.url === `https://www12.senado.leg.br/ecidadania/visualizacaoaudiencia?id=${e.id}`, "eventos");
      amostraParcialDeclarada(s.meta);
    },
  },
  {
    id: "ecidadania_obter_evento-29280",
    tool: "senado_ecidadania_obter_evento",
    args: { id: 29280 },
    fontes: ["ecidadania"],
    protege: "o evento 29280 é a audiência da CCJ sobre terrenos de marinha (27/05/2024)",
    check: (s) => {
      assert.equal(s.comissao, "CCJ");
      assert.equal(s.data, "2024-05-27");
      contem(s.titulo, "Terrenos de Marinha", "titulo");
    },
  },
  {
    id: "ecidadania_sugerir_tema_enquete",
    tool: "senado_ecidadania_sugerir_tema_enquete",
    args: {},
    fontes: ["ecidadania"],
    protege: "as sugestões respeitam o mínimo de participação aplicado",
    check: (s) => {
      const min = s.criteriosAplicados.minimoParticipacao;
      todos(s.sugestoes, (x: Json) => x.metricas.participacao >= min && String(x.url).startsWith("https://www12.senado.leg.br/"), "sugestoes");
      amostraParcialDeclarada(s.meta.consultas);
    },
  },
  {
    id: "ecidadania_consultas_votos-sem-d1",
    tool: "senado_ecidadania_consultas_votos",
    args: { ordenarPor: "total", ordem: "desc", limite: 2 },
    fontes: [],
    protege: "sem D1 (canal stdio) a lista vazia diz que o vazio não é ausência de votos",
    check: (s) => {
      assert.equal(s.count, 0);
      assert.equal(s.meta.motivo, "d1-indisponivel");
      contem(s.aviso, "NÃO significa que não houve votos", "aviso");
      amostraParcialDeclarada(s.meta);
    },
  },

  // ── Deep Research (contrato da OpenAI) ───────────────────────────────────
  {
    id: "search-constituicao-justica",
    tool: "search",
    args: { query: "Constituição Justiça" },
    fontes: ["legis"],
    protege: "a busca acha a CCJ (com:34) com a página pública",
    check: (s) => {
      algum(s.results, (r: Json) => r.id === "com:34" && r.url === "https://legis.senado.leg.br/comissoes/comissao?codcol=34", "results");
    },
  },
  {
    id: "fetch-com-34",
    tool: "fetch",
    args: { id: "com:34" },
    fontes: ["legis"],
    protege: "fetch de com:34 devolve o documento da CCJ",
    check: (s) => {
      assert.equal(s.id, "com:34");
      contem(s.text, "Comissão de Constituição, Justiça e Cidadania", "text");
    },
  },
];
