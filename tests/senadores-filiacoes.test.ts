/** Partido da época em `senado_listar_senadores`: regras, retrato embutido e gravador. */
import { describe, expect, it } from "vitest";
import { compactar, encolheu, escrever } from "../scripts/ingest-filiacoes/index.js";
import { FILIACOES_PARTIDARIAS } from "../src/data/filiacoes-partidarias.js";
import { casaPartido, partidosDaEpoca, siglaNaFonte, type FiliacoesSnapshot } from "../src/senadores/filiacoes.js";
import { comPartidosDaEpoca, filtrarPorPartido } from "../src/tools/senadores.js";

const HOJE = "2026-12-15";
const SNAP: FiliacoesSnapshot = {
  extraidoEm: "2026-12-15T00:00:00.000Z",
  pessoasLidas: 5,
  legislaturas: { "45": ["1975-02-01", "1979-01-31"], "56": ["2019-02-01", "2023-01-31"], "57": ["2023-02-01", "2027-01-31"] },
  pessoas: {
    "1": [["PSB", "2026-04-01", "2026-09-29"], ["PSD", "2021-10-27", "2026-03-31"], ["DEM", "2018-03-26", "2021-10-27"]],
    "2": [["ARENA", null, null], ["PDS", null, null]],
    "3": [["PL", "2026-10-04", null]],
    "4": [["PP", "2020-01-01", null]],
  },
};
const pessoa = (codigo: number, legislatura: number, partido: string | null = null) => ({
  codigo, partido, epoca: partidosDaEpoca(SNAP, codigo, legislatura, partido, HOJE),
});
const nomes = (fs: Array<{ partido: string }>) => fs.map((f) => f.partido);

describe("partidosDaEpoca", () => {
  it("fica com as filiações que cruzam o período, bordas incluídas", () => {
    expect(nomes(partidosDaEpoca(SNAP, 1, 57, null, HOJE).naLegislatura)).toEqual(["PSB", "PSD"]);
    expect(nomes(partidosDaEpoca(SNAP, 1, 56, null, HOJE).naLegislatura)).toEqual(["PSD", "DEM"]);
    expect(partidosDaEpoca(SNAP, 3, 56, null, HOJE).naLegislatura).toEqual([]);
  });

  it("separa a filiação sem data, que a fonte não situa no tempo", () => {
    const r = partidosDaEpoca(SNAP, 2, 45, null, HOJE);
    expect(r.naLegislatura).toEqual([]);
    expect(nomes(r.semData)).toEqual(["ARENA", "PDS"]);
  });

  it("o partido da lista ao vivo só completa a legislatura que não terminou", () => {
    expect(nomes(partidosDaEpoca(SNAP, 4, 57, "PSD", HOJE).naLegislatura)).toEqual(["PSD", "PP"]);
    expect(nomes(partidosDaEpoca(SNAP, 4, 57, "PP", HOJE).naLegislatura)).toEqual(["PP"]);
    expect(nomes(partidosDaEpoca(SNAP, 4, 56, "PSD", HOJE).naLegislatura)).toEqual(["PP"]);
    expect(nomes(partidosDaEpoca(SNAP, 99, 57, "PT", HOJE).naLegislatura)).toEqual(["PT"]);
  });
});

describe("filtrarPorPartido com legislatura", () => {
  it("acha quem mudou de partido, traz a filiação e conta quem não tem partido publicado", () => {
    const r = filtrarPorPartido([pessoa(1, 57), pessoa(4, 57, "PP"), pessoa(99, 57)], "PSD", 57);
    expect(r.pessoas.map((p) => p.codigo)).toEqual([1]);
    expect(r.pessoas[0].filiacoes).toEqual([{ partido: "PSD", dataFiliacao: "2021-10-27", dataDesfiliacao: "2026-03-31" }]);
    expect(r.semPartidoNaFonte).toBe(1);
    expect(r.aviso).toMatch(/^1 de 3 pessoas da lista não têm partido publicado/);
  });

  it("filiação sem data entra, e o aviso diz que a fonte não a situa", () => {
    const r = filtrarPorPartido([pessoa(2, 45)], "arena", 45);
    expect(r.pessoas).toHaveLength(1);
    expect(r.aviso).toMatch(/1 de 1 têm filiação publicada sem data/);
  });

  it("zero nunca sai mudo: lista os partidos que existem na seleção", () => {
    const r = filtrarPorPartido([pessoa(1, 57)], "ARENA", 57);
    expect(r.pessoas).toEqual([]);
    expect(r.aviso).toMatch(/Nenhuma filiação a "ARENA".*PSB, PSD\./);
  });

  it("sem legislatura, vale o partido da lista, e quem não tem é contado", () => {
    const r = filtrarPorPartido([{ partido: "PL" }, { partido: null }], "PL");
    expect(r).toMatchObject({ pessoas: [{ partido: "PL" }], semPartidoNaFonte: 1 });
    expect(filtrarPorPartido([{ partido: "PL" }], "PL").aviso).toBeNull();
  });

  it("a saída traz os nomes sem repetir, e `partidosSemData` só quando há", () => {
    expect(comPartidosDaEpoca(pessoa(1, 57))).toEqual({ codigo: 1, partido: null, partidosNaLegislatura: ["PSB", "PSD"] });
    expect(comPartidosDaEpoca(pessoa(2, 45))).toMatchObject({ partidosNaLegislatura: [], partidosSemData: ["ARENA", "PDS"] });
    expect(comPartidosDaEpoca({ codigo: 1 })).toEqual({ codigo: 1 });
  });
});

describe("siglas", () => {
  it("a antiga cede à que a fonte usa, só quando não existe na seleção", () => {
    expect(siglaNaFonte("PMDB", ["MDB", "PT"])).toBe("MDB");
    expect(siglaNaFonte("pr", ["PL"])).toBe("PL");
    expect(siglaNaFonte("PR", ["PR", "PL"])).toBe("PR");
    expect(siglaNaFonte("PFL", ["DEM"])).toBe("PFL");
  });

  it("ignora acento e não confunde siglas curtas", () => {
    expect(casaPartido("UNIÃO", "uniao")).toBe(true);
    expect(casaPartido("PRN", "PR")).toBe(false);
  });
});

describe("retrato embutido", () => {
  const todas = Object.values(FILIACOES_PARTIDARIAS.pessoas).flat();

  it("cobre as legislaturas e as pessoas medidas em 15/12/2026, com datas bem formadas", () => {
    expect(FILIACOES_PARTIDARIAS.pessoasLidas).toBeGreaterThanOrEqual(2_000);
    expect(Object.keys(FILIACOES_PARTIDARIAS.pessoas).length).toBeGreaterThanOrEqual(1_550);
    expect(FILIACOES_PARTIDARIAS.legislaturas["57"]).toEqual(["2023-02-01", "2027-01-31"]);
    for (const [partido, inicio, fim] of todas) {
      expect(partido).not.toBe("");
      for (const d of [inicio, fim]) if (d !== null) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("a fonte segue trocando a sigla antiga pela atual (premissa de SIGLA_NA_FONTE)", () => {
    const siglas = new Set(todas.map(([p]) => p));
    for (const s of ["PMDB", "PPS", "PRB", "PSDC", "SD"]) expect(siglas.has(s), s).toBe(false);
    for (const s of ["MDB", "CIDADANIA", "REPUBLICANOS"]) expect(siglas.has(s), s).toBe(true);
    expect(todas.filter(([p, inicio]) => p === "PR" && inicio !== null)).toEqual([]);
  });
});

describe("gravador do retrato", () => {
  it("usa o nome quando a fonte não dá sigla, e descarta o registro sem nenhum dos dois", () => {
    expect(compactar({ Partido: { NomePartido: "Partido Republicano da Paraíba" } })).toEqual(["Partido Republicano da Paraíba", null, null]);
    expect(compactar({ Partido: { SiglaPartido: "PSD" }, DataFiliacao: "2021-10-27" })).toEqual(["PSD", "2021-10-27", null]);
    expect(compactar({ Partido: {} })).toBeNull();
  });

  it("recusa um retrato que encolheu", () => {
    expect(encolheu(SNAP, null)).toBeNull();
    expect(encolheu(SNAP, SNAP)).toBeNull();
    expect(encolheu({ ...SNAP, pessoasLidas: 4 }, SNAP)).toMatch(/pessoas/);
    expect(encolheu({ ...SNAP, pessoas: {} }, SNAP)).toMatch(/filiações/);
  });

  it("escreve uma pessoa por linha", () => {
    expect(escrever(SNAP)).toContain('\n    "4": [["PP","2020-01-01",null]],\n');
  });
});
