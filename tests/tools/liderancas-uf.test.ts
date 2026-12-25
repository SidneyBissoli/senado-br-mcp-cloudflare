import { describe, expect, it } from "vitest";
import { parseLideranca } from "../../src/tools/composicao.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

describe("P05 UF da pessoa que exerce a liderança", () => {
  const { chamar, urls } = fonteLocal("full", true);
  it("preserva as 36 UFs publicadas em SF com uma única consulta", async () => {
    const sf = corpo("liderancas-sf");
    const s = await chamar("liderancas", { casa: "SF" }, () => sf);
    expect(s.count).toBe(36);
    expect(new Set(s.liderancas.map((l: any) => l.parlamentar.codigo)).size).toBe(32);
    expect(s.liderancas.map((l: any) => l.parlamentar.uf)).toEqual(sf.map((l: any) => l.uf));
    expect(s.liderancas.find((l: any) => l.parlamentar.codigo === 5736)).toMatchObject({
      casa: "SF", tipo: "L", parlamentar: { uf: "MS", codigo: 5736 },
    });
    expect(urls).toEqual(["/composicao/lideranca.json?casa=SF"]);
    expect(s.provenance.source_url).toMatch(/lideranca.json\?casa=SF$/);
    const r = await chamar("liderancas", { casa: "SF", pagina: 2, limite: 18 });
    expect(r.liderancas).toEqual(s.liderancas.slice(18));
    expect(urls).toHaveLength(0);
  });

  it.each([
    [{ uf: " ms " }, "MS"], [{ uf: "DF", UfParlamentar: "SP" }, "DF"],
    [{ UfParlamentar: "PI" }, "PI"], [{ ufParlamentar: "MG" }, "MG"],
    [{ Lider: { SiglaUf: "RJ" } }, "RJ"], [{ Lider: { UfParlamentar: "BA" } }, "BA"],
    [{ uf: null }, null], [{ uf: "  " }, null], [{ uf: 42 }, null], [{ uf: "MSX" }, null],
    [{}, null],
  ] as const)("normaliza %j", (campos, uf) => {
    expect(parseLideranca({ codigoParlamentar: 1, ...campos }).parlamentar?.uf).toBe(uf);
  });

  it.each(["CN", "CD"])("preserva o código da Câmara separadamente em %s", async casa => {
    const s = await chamar("liderancas", { casa, siglaTipoLideranca: "V" }, () => [
      { casa, codigoDeputado: 77, nomeParlamentar: "Exemplo", uf: "PE", siglaTipoLideranca: "V" },
      { casa, codigoParlamentar: 42, codigoDeputado: 11, uf: null },
    ]);
    expect(s.liderancas).toMatchObject([
      { casa, tipo: "V", parlamentar: { codigo: null, codigoDeputado: 77, uf: "PE" } },
      { casa, parlamentar: { codigo: 42, codigoDeputado: 11, uf: null } },
    ]);
    expect(urls).toEqual(["/composicao/lideranca.json?casa=" + casa + "&siglaTipoLideranca=V"]);
  });

  it("repassa vigente=N sozinho e limita o total ao retorno da fonte", async () => {
    const s = await chamar("liderancas", { vigente: "N" }, () => []);
    expect(urls).toEqual(["/composicao/lideranca.json?vigente=N"]);
    expect(s).toMatchObject({ total: 0, count: 0, liderancas: [] });
    expect(s.criterio).toMatch(/históric/);
    expect(s.provenance.source_url).toMatch(/lideranca.json\?vigente=N$/);
  });

  it("não cria parlamentar a partir de uma UF isolada", () => {
    expect(parseLideranca({ casa: "CD", uf: "MG" }).parlamentar).toBeNull();
  });
});

describe("P05 integridade da lista", () => {
  const { chamar, urls } = fonteLocal("full", true);
  it.each([{}, { items: [] }, [null], [{ campoNovo: "MS" }]])("não grava raiz ou item ilegível %j", async invalido => {
    await expect(chamar("liderancas", { casa: "SF" }, () => invalido)).rejects.toThrow(/estrutura inesperada/i);
    expect((await chamar("liderancas", { casa: "SF" }, () => corpo("liderancas-sf"))).total).toBe(36);
    expect(urls).toHaveLength(1);
  });
  it("a maior linha gravada repetida até o teto cabe e a última página conserva a UF", async () => {
    const maior = corpo("liderancas-sf").sort((a: any, b: any) =>
      JSON.stringify(parseLideranca(b)).length - JSON.stringify(parseLideranca(a)).length)[0];
    const s = await chamar("liderancas", { limite: 120 }, () => Array(121).fill(maior));
    expect(s).toMatchObject({ total: 121, count: 120, aviso: expect.stringContaining("pagina=2") });
    const fim = await chamar("liderancas", { limite: 120, pagina: 2 });
    expect(fim).toMatchObject({ count: 1, liderancas: [{ parlamentar: { uf: maior.uf } }] });
    expect(urls).toEqual([]);
  });
});
