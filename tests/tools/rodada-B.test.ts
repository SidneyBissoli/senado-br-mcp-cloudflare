import { describe, expect, it } from "vitest";
import { limparIndices } from "../../src/tools/deep-research.js";
import { captura, corpo, fonteLocal } from "../support/fonte-local.js";

const codigoSenador = 5672;
const codigoReuniao = 12078;
const ficha = "obter_senador-5672";
const detalhe = "reuniao_comissao-12078";
const lista = "listar_senadores-legislatura-57-pi";
const outra = { Metadados: {}, outra: [{ codigo: 3 }] };
const origem = /estrutura inesperada|formato|fonte|resposta|upstream/i;

function pacote(caminho: string, itens: unknown) {
  return caminho.split(".").reduceRight<any>((filho, pai) => ({ [pai]: filho }), itens);
}
const atuais = (itens: any[]) => pacote("ListaParlamentarEmExercicio.Parlamentares.Parlamentar", itens);
const agenda = (itens: any[]) => pacote("AgendaReuniao.reunioes.reuniao", itens);
const sigla = "CCJ";
const data = "20231107";
type Caso = [string, Record<string, unknown>, string, Record<string, unknown>];
const compart: Caso[] = [
  ["agenda_plenario", { data }, "AgendaPlenario.Sessoes.Sessao", { CodigoSessao: "1" }],
  ["resultado_plenario", { data }, "ResultadoPlenario.Sessoes.Sessao", { codigoSessao: "1" }],
  ["encontro_plenario", { codigo: 368878 }, "ServicoPlenario.encontros.encontro", { codigo: 368878 }],
  ["listar_comissoes", {}, "ListaColegiados.Colegiados.Colegiado", { Codigo: 34, Sigla: sigla }],
];
const completo: Caso[] = [
  ["agenda_comissoes", { data }, "AgendaReuniao.reunioes.reuniao", { codigo: 1, colegiadoCriador: { sigla } }],
  ["distribuicao_materias", { tipo: "relatoria", siglaComissao: sigla }, "DistribuicaodeRelatoria.Totais.Parlamentares", { CodigoParlamentar: "1", Quantidade: "2" }],
  ["orientacao_bancada", { data }, "votacoes", { codigoVotacaoSve: 34 }],
  ["tabelas_plenario", { tabela: "legislaturas" }, "ListaLegislatura.Legislaturas.Legislatura", { NumeroLegislatura: 57 }],
  ["vetos", { ano: 2023 }, "ListaVetosAnoCN.Vetos.Veto", { Codigo: 1 }],
  ["senadores_afastados", {}, "AfastamentoAtual.Parlamentares.Parlamentar", { IdentificacaoParlamentar: { CodigoParlamentar: "1" } }],
  ["discursos_senador", { codigoSenador }, "DiscursosParlamentar.Parlamentar.Pronunciamentos.Pronunciamento", { CodigoPronunciamento: 1 }],
  ["discursos_senador", { codigoSenador, tipo: "apartes" }, "ApartesParlamentar.Parlamentar.Apartes.Aparte", { DataPronunciamento: "2023-11-07" }],
  ["tabelas_referencia", { tabela: "tipos-uso-palavra" }, "ListaTiposUsoPalavra.TiposUsoPalavra.TipoUsoPalavra", { Codigo: 1 }],
];
for (const [tipo, caminho, campo] of [
  ["licencas", "LicencaParlamentar.Parlamentar.Licencas.Licenca", "Codigo"],
  ["cargos", "CargoParlamentar.Parlamentar.Cargos.Cargo", "Codigo"],
  ["comissoes", "MembroComissaoParlamentar.Parlamentar.MembroComissoes.Comissao", "SiglaComissao"],
  ["filiacoes", "FiliacaoParlamentar.Parlamentar.Filiacoes.Filiacao", "Partido"],
  ["profissoes", "HistoricoAcademicoParlamentar.Parlamentar.Profissoes.Profissao", "NomeProfissao"],
  ["historico-academico", "HistoricoAcademicoParlamentar.Parlamentar.Cursos.Curso", "NomeCurso"],
]) completo.push(["senador_historico", { tipo, codigoSenador }, caminho, { [campo]: "1" }]);

describe.each(["full", "openai-app"] as const)("Leitura %s", perfil => {
  const { chamar, urls } = fonteLocal(perfil);
  for (const nome of perfil === "full" ? ["obter_senador", "fetch"] : ["obter_senador"]) {
    it.each(["ok", "vazio", "503", "raiz", "folha"])("P02 " + nome + " %s", async modo => {
      const args = nome === "fetch" ? { id: "sen:5672" } : { codigoSenador };
      const s = await chamar(nome, args, u => {
        if (!u.pathname.includes("mandatos")) return corpo(ficha);
        if (modo === "503") return new Response("", { status: 503 });
        if (modo === "raiz") return outra;
        if (modo === "ok") return corpo(ficha, 1);
        return pacote("MandatoParlamentar.Parlamentar.Mandatos", modo === "vazio" ? { Mandato: [] } : outra);
      });
      expect(urls.length).toBe(modo === "503" ? 4 : 2);
      const n = modo === "ok" ? 1 : modo === "vazio" ? 0 : null;
      if (nome === "fetch") {
        expect(s.metadata.codigo).toBe(codigoSenador);
        if (n === null) {
          expect(s.metadata.mandatos).toBeUndefined();
          expect(s.text).toMatch(/parcial/i);
        } else expect(s.metadata.mandatos).toBe(n);
      } else {
        expect(s.codigo).toBe(codigoSenador);
        if (n === null) {
          expect(s.aviso).toMatch(/parcial/i);
          expect(s.mandatos).toBeNull();
          expect(s.emExercicio).toBeNull();
        } else expect(s.mandatos).toHaveLength(n);
      }
    });
  }

  it.each(["HTML", "metadados", "divergente", "vazio", "válida"])("C04 detalhe %s", async modo => {
    const resposta = chamar("reuniao_comissao", { codigoReuniao }, () => {
      if (modo === "HTML") return new Response("<html>aguarde</html>");
      if (modo === "vazio") return new Response("");
      if (modo === "metadados") return { DetalheReuniao: { Metadados: {} } };
      const r = corpo(detalhe);
      if (modo === "divergente") r.DetalheReuniao.reuniao.codigo = 123;
      delete r.DetalheReuniao.reuniao.local;
      return r;
    });
    if (modo === "válida") expect((await resposta).codigo).toBe(12078);
    else await expect(resposta).rejects.toThrow(modo === "vazio" ? /Não existe reunião com o código 12078/ : /JSON|estrutura inesperada|divergente/i);
  });
  it("C04 sigla conserva o código resolvido", async () => {
    await expect(chamar("reuniao_comissao", { sigla, data }, u => u.pathname.includes("agenda")
      ? agenda([corpo(detalhe).DetalheReuniao.reuniao]) : new Response("")))
      .rejects.toThrow(/Não existe reunião com o código 12078/);
  });

  for (const [nome, args, caminho, item] of [...compart, ...perfil === "full" ? completo : []]) {
    const ficha = /senador|referencia/.test(nome) ? "P15" : "C05";
    it.each(["válida", "vazia", "chave", "vetor"])(
      ficha + " " + nome + " " + caminho + " %s", async modo => {
        const n = modo === "vazia" ? 0 : 1;
        const r = chamar(nome, args, () => modo === "vetor" ? outra : {
          estranho: [{ aleatorio: 1 }, { aleatorio: 2 }],
          ...pacote(modo === "chave" ? caminho + "Nova" : caminho, n ? [item] : []),
        });
        if (modo === "chave" || modo === "vetor") {
          await expect(r).rejects.toThrow(origem);
          return;
        }
        const s = await r;
        if (nome === "encontro_plenario") expect(n ? s.encontro.codigo : s.encontro.length).toBe(n ? 368878 : 0);
        else expect(s.count).toBe(n);
      });
  }
  it("C05 cadastro inválido não é comissão inexistente", async () => {
    await expect(chamar("obter_comissao", { sigla }, () => outra)).rejects.toThrow(/estrutura inesperada/i);
  });
  it("C05 uma agenda ilegível precisa identificar a lacuna", async () => {
    await expect(chamar("reunioes_comissao", { sigla, dataInicio: data, dataFim: data },
      () => ({ AgendaReuniao: { reunioes: outra } }))).rejects.toThrow(origem);
  });
  it.each(["inválida", "vazia", "válida"])("P15 legislatura 57 e lista atual %s", async modo => {
    const rota = (u: URL) => !u.pathname.includes("atual") ? corpo(lista)
      : modo === "inválida" ? outra : modo === "vazia" ? atuais([]) : corpo(lista, 1);
    const args = { legislatura: 57, uf: "PI" };
    const s = await chamar("listar_senadores", args, rota);
    expect(s.count).toBeGreaterThan(0);
    if (modo === "inválida") {
      expect(s.aviso).toMatch(/exercício/);
      expect(s.senadores.every((p: any) => p.emExercicio === null)).toBe(true);
      await expect(chamar("listar_senadores", { ...args, emExercicio: false }, rota)).rejects.toThrow(origem);
    } else expect(s.senadores.some((p: any) => p.emExercicio)).toBe(modo === "válida");
  });
});

describe("Leituras adicionais do perfil completo", () => {
  const { chamar, urls } = fonteLocal("full");
  it.each(["ok", "chave", "nova", "vazia", "sem situação"])("C05 apuração 2019 %s", async modo => {
    const g = captura("vetos-2019-apuracao");
    const mapa = new Map(g.interacoes.map(i => [i.url, i.json as any]));
    const veto = (g.interacoes[1].json as any).ResultadoVetoItemCN.Veto;
    const dispositivos = veto.Dispositivos.Dispositivo;
    if (modo === "chave") veto.Dispositivos = { estranho: dispositivos };
    if (modo === "vazia") veto.Dispositivos.Dispositivo = [];
    if (modo === "nova") veto.Dispositivos.Dispositivo = [{ Situacao: "Retirado" }];
    if (modo === "sem situação") veto.Dispositivos.Dispositivo = [{ Codigo: 1 }];
    const s = await chamar("vetos", { ano: 2019, apuracao: true, limite: 1 }, u => mapa.get(u.href));
    expect(urls).toHaveLength(63);
    expect(s.totalVetos).toBe(62);
    expect(s.aviso).toContain("pagina=2");
    if (modo === "ok") expect(s.dispositivos.total).toBe(640);
    else if (modo === "chave") {
      expect(s.naoLidos).toHaveLength(1);
      expect(s.vetosApurados).toBe(61);
      expect(s.aviso).toMatch(/incompletos/i);
    } else if (modo === "vazia") expect(s.desfechos.naoApreciado).toBeGreaterThan(0);
    else {
      expect(s.desfechos.indeterminado).toBe(1);
      expect(s.aviso).toMatch(/indeterminado/i);
    }
  });
  it("P15 bancadas sem fonte não são 27 zeros", async () => {
    await expect(chamar("tabelas_referencia", { tabela: "ufs" }, () => outra)).rejects.toThrow(origem);
    const v = await chamar("tabelas_referencia", { tabela: "ufs" }, () => atuais([]));
    expect(v.totalSenadores).toBe(0);
    const s = await chamar("tabelas_referencia", { tabela: "ufs" }, () => corpo(lista, 1));
    expect(s.ufs.reduce((n: number, u: any) => n + u.senadores, 0)).toBe(81);
  });
  it.each(["atual", "colegiados"])("P15 índice incompleto em %s pode ser reconstruído", async chave => {
    limparIndices();
    const rota = (u: URL) => u.pathname.includes("atual") ? corpo(lista, 1) : corpo("listar_comissoes-permanente");
    await expect(chamar("search", { query: "CCJ" }, u => u.pathname.includes(chave) ? outra : rota(u))).rejects.toThrow();
    const s = await chamar("search", { query: "CCJ" }, rota);
    expect(s.results.some((r: any) => r.id === "com:34")).toBe(true);
    expect(urls).toHaveLength(2);
    limparIndices();
  });
});

describe("Histórico oficial sem coleção", () => {
  const { chamar } = fonteLocal("full");
  const fichaMinima = { Codigo: String(codigoSenador), Nome: "Exemplo" };
  const meta = { Versao: "23/12/2026", VersaoServico: "1", DescricaoDataSet: "Histórico" };
  it.each([
    ["profissoes", "HistoricoAcademicoParlamentar"], ["historico-academico", "HistoricoAcademicoParlamentar"],
    ["licencas", "LicencaParlamentar"], ["comissoes", "MembroComissaoParlamentar"],
    ["cargos", "CargoParlamentar"], ["filiacoes", "FiliacaoParlamentar"],
  ])("%s aceita a ficha mínima da fonte", async (tipo, raiz) => {
    const r = await chamar("senador_historico", { codigoSenador, tipo }, () => ({
      [raiz]: { noNamespaceSchemaLocation: "schema", Metadados: meta, Parlamentar: fichaMinima },
    }));
    expect(r).toMatchObject({ codigoSenador, tipo, count: 0, itens: [] });
  });
  it.each([
    { Parlamentar: { ...fichaMinima, Codigo: "999" } },
    { Parlamentar: { ...fichaMinima, ProfissoesNovas: [] } },
    { Parlamentar: { ...fichaMinima, Profissoes: {} } },
    { Parlamentar: { ...fichaMinima, Nome: " " } },
    { Metadados: {} }, { Erro: "indisponível" },
  ])("preserva o erro se a ficha não for reconhecida (%#)", async alteracao => {
    await expect(chamar("senador_historico", { codigoSenador, tipo: "profissoes" }, () => ({
      HistoricoAcademicoParlamentar: { Metadados: meta, Parlamentar: fichaMinima, ...alteracao },
    }))).rejects.toThrow(origem);
  });
});
