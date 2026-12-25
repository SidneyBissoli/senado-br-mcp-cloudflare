import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const ferramenta = "contratacoes_lista";
const tipo = "notas_empenho";
const assinatura = { tipo, ordenarPor: "assinatura" };
const nota = (id: number, data_assinatura: unknown, objeto = "teste") => ({ id, data_assinatura, objeto });
const lista = [
  nota(8, null), nota(6, "2020-01-03"), nota(5, "2020-01-01", "outro"),
  nota(3, "2020-01-03"), nota(2, "2020-02-31"), nota(1, "2020-01-04"),
];

describe("registro e assinatura", () => {
  const { chamar, recusar } = fonteLocal("full");
  const notas = () => corpo("contratacoes_lista-notas-empenho-asc");

  it("mantém registro por padrão e permite escolher a assinatura mais antiga", async () => {
    const consulta = { tipo, ordem: "asc", limite: 1 };
    const a = await chamar(ferramenta, consulta, notas);
    expect(a.registros[0].id).toBe(1);
    const b = await chamar(ferramenta, { ...consulta, ...assinatura }, notas);
    expect(b.registros[0]).toMatchObject({ id: 302, dataAssinatura: "2015-10-08" });
    expect(a.ordenarPor).toBe("registro");
    expect(b.semDataAssinaturaValida).toBe(15);
    expect(b.aviso).toContain("offset=1");
  });

  it.each([4100, 4107, 5000])("não promete outra página no offset %i", async offset => {
    const s = await chamar(ferramenta, { ...assinatura, ordem: "asc", offset }, notas);
    expect(s).toMatchObject({ total: 4107, count: offset === 4100 ? 7 : 0 });
    expect(s.aviso).toBeUndefined();
    expect(s.registros.every((n: any) => n.dataAssinatura === null)).toBe(true);
  });

  it.each([
    ["asc", [5, 3, 6, 1, 2, 8]], ["desc", [1, 3, 6, 5, 2, 8]],
  ] as const)("datas válidas antes de nulos e inválidos, desempate por ID em %s", async (ordem, ids) => {
    const s = await chamar(ferramenta, { ...assinatura, ordem }, () => lista);
    expect(s.registros.map((n: any) => n.id)).toEqual(ids);
    expect(s.semDataAssinaturaValida).toBe(2);
  });

  it("filtra antes de ordenar e corta após desempatar", async () => {
    const s = await chamar(ferramenta, { ...assinatura, ordem: "asc", filtro: "teste", offset: 1, limite: 1 }, () => lista);
    expect(s.total).toBe(5);
    expect(s.registros[0].id).toBe(6);
    expect(s.aviso).toContain("offset=2");
  });

  it("expõe a falta de datas sem inventar cronologia", async () => {
    const s = await chamar(ferramenta, assinatura, () => [nota(3, null), nota(1, "ontem")]);
    expect(s.semDataAssinaturaValida).toBe(2);
    expect(s.registros.map((n: any) => n.id)).toEqual([1, 3]);
    expect(s.criterio).toMatch(/sem data/i);
  });

  it("ordena as assinaturas da captura de atas e encerra a última página", async () => {
    const atas = JSON.parse(readFileSync("tests/contract/fixtures/adm/atas-registro-preco.json", "utf8"));
    const args = { ...assinatura, tipo: "atas_registro_preco", ordem: "asc", offset: atas.length - 1 };
    const s = await chamar(ferramenta, args, () => [...atas].reverse());
    expect(s.registros[0].dataAssinatura).toBe(atas.map((a: any) => a.data_assinatura).sort().at(-1));
    expect(s.aviso).toBeUndefined();
  });

  it("mantém a sequência original de aprendizes e recusa assinatura nesse tipo", async () => {
    const args = { tipo: "menores_aprendizes", ordem: "asc", offset: 1 };
    await recusar(ferramenta, { ...args, ordenarPor: "assinatura" }, /assinatura/i);
    const s = await chamar(ferramenta, args, () => [{ n: 2 }, { n: 1 }]);
    expect(s.registros).toEqual([{ n: 1 }]);
    expect(s.aviso).toBeUndefined();
  });
});

describe("a projeção não altera a lista guardada", () => {
  const { chamar, urls } = fonteLocal("full", true);
  it("alterna registro e assinatura sem outra leitura", async () => {
    for (const [ordenarPor, ordem, id] of [
      ["registro", "asc", 8], ["assinatura", "asc", 5], ["registro", "desc", 1], ["registro", "asc", 8],
    ] as const) {
      const s = await chamar(ferramenta, { tipo, ordenarPor, ordem, limite: 1 }, () => lista);
      expect(s.registros[0].id).toBe(id);
      if (ordenarPor === "assinatura") expect(urls).toEqual([]);
    }
  });
});
