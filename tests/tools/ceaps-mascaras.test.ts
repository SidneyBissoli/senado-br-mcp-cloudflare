import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";
import { fornecedoresCeaps } from "../../src/tools/senadores-admin.js";

const linha = (cpfCnpj: string | null, fornecedor: string | null, valorReembolsado: number) =>
  ({ cpfCnpj, fornecedor, valorReembolsado });
const mascara = "000.***.***-00";
const linhas = [
  linha(mascara, "Alfa", 60), linha("000******00", " ALFA ", -0.01),
  linha(mascara, "Beta", 50), linha("PJ", "Gama", 80), linha("PJ", "Gama SA", 20),
];

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar } = fonteLocal(perfil);
  for (const inversa of [false, true]) {
    it(`A02 — não atribui o total da máscara ao primeiro nome (inversa = ${inversa})`, async () => {
      const fonte = () => inversa ? [...linhas].reverse() : linhas;
      const ano = 2023;
      const a = await chamar("ceaps", { ano, modo: "por-fornecedor" }, fonte);
      const b = await chamar("ceaps", { ano, estatisticas: true, agruparPor: "fornecedor" }, fonte);
      expect([a.total, b.totalGrupos]).toEqual([3, 3]);
      expect(a.valorTotal).toBe(209.99);
      expect(b.valorTotal).toBe(a.valorTotal);
      expect(a.agregado.map((g: any) => [g.total, g.despesas])).toEqual([[100, 2], [59.99, 2], [50, 1]]);
      expect(b.grupos.map((g: any) => [g.soma, g.n])).toEqual([[100, 2], [59.99, 2], [50, 1]]);
      expect(b.grupos.map((g: any) => g.grupo)).toEqual(a.agregado.map((g: any) => g.fornecedor));
      expect(a.criterioFornecedor).toMatch(/mascarado.*grafia/i);
      expect(b.criterioFornecedor).toBe(a.criterioFornecedor);
      expect(JSON.stringify(b.grupos)).not.toContain("***");
    });
  }

  it("A02 — separa a máscara antes de selecionar os 50 maiores", async () => {
    const outros = Array.from({ length: 49 }, (_, i) => linha("PJ" + i, "Loja " + i, 70));
    const fonte = () => [...linhas, ...outros];
    const r = await chamar("ceaps", { ano: 2023, estatisticas: true, agruparPor: "fornecedor" }, fonte);
    expect(r.totalGrupos).toBe(52);
    expect(r.grupos).toHaveLength(50);
    expect(r.grupos[0].soma).toBe(100);
    expect(r.grupos[49].soma).toBe(70);
    expect(r.aviso).toBeTruthy();
  });

  it("A02 — distingue as chaves públicas antes de paginar sem repetir nomes na chave", async () => {
    const chaves = [];
    for (const pagina of [2, 3]) {
      const r = await chamar("ceaps", { ano: 2023, modo: "por-fornecedor", pagina, limite: 1 }, () => linhas);
      expect(r.total).toBe(3);
      chaves.push(r.agregado[0].chave);
    }
    expect(new Set(chaves).size).toBe(2);
    expect(chaves.join(" ")).not.toMatch(/Alfa|Beta/i);
    expect(fornecedoresCeaps([...linhas].reverse()).slice(1).map(g => g.chave)).toEqual(chaves);
  });
});

it("A02 — separa máscaras, grafias ausentes e documentos completos", () => {
  const g = fornecedoresCeaps([
    linha(mascara, "Alfa", 4), linha("999.***.***-99", "Alfa", 3),
    linha(mascara, null, 2), linha(null, "Alfa", 1), linha("PJ", "Alfa", 5),
  ]);
  expect(g.map(x => x.soma)).toEqual([500, 400, 300, 200, 100]);
  expect(new Set(g.map(x => x.chave)).size).toBe(5);
  expect(g[2].chave).toBe("999.***.***-99");
});
