import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const lista = "contratacoes_lista";
const dados = [
  { id: 31, objeto: "Material para obra", data_assinatura: null },
  { id: 53, objeto: "Café", empresa: { nome: "Oficina" }, data_assinatura: "2026-02-12" },
  { id: 42, objeto: "Rede", empresa: { nome: "Obrás Ltda" }, data_assinatura: "2026-02-12" },
];

for (const tipo of ["atas_registro_preco", "notas_empenho"]) {
  describe("Filtro por valores de " + tipo, () => {
    const { chamar } = fonteLocal("full", true);

    it("ignora as chaves empresa e maoDeObra e aceita um nome dentro de empresa", async () => {
      const s = await chamar(lista, { tipo, filtro: "OBRA" }, () => dados);
      expect(s).toMatchObject({ total: 2, count: 2, registros: [{ id: 42 }, { id: 31 }] });
      const sem = await chamar(lista, { tipo, filtro: "empresa" });
      expect(sem).toMatchObject({ total: 0, count: 0, registros: [] });
    });

    it("filtra antes de contar datas ausentes, ordenar e paginar", async () => {
      const args = { tipo, filtro: "obra", ordenarPor: "assinatura", ordem: "asc", limite: 1 };
      const a = await chamar(lista, args, () => dados);
      expect(a).toMatchObject({ total: 2, semDataAssinaturaValida: 1, registros: [{ id: 42 }] });
      expect(a.aviso).toContain("offset=1");
      const b = await chamar(lista, { ...args, offset: 1 });
      expect(b).toMatchObject({ total: 2, registros: [{ id: 31 }] });
      expect(b.aviso).toBeUndefined();
    });

    it("preserva os números e os acentos e ignora o marcador null", async () => {
      const s = await chamar(lista, { tipo, filtro: "53" }, () => dados);
      expect(s.registros).toMatchObject([{ id: 53 }]);
      const acento = await chamar(lista, { tipo, filtro: "cafe" });
      expect(acento.registros).toMatchObject([{ objeto: "Café" }]);
      const ausente = await chamar(lista, { tipo, filtro: "null" });
      expect(ausente.total).toBe(0);
    });

    it("compara o texto literal antes de escapar aspas para JSON", async () => {
      const s = await chamar(lista, { tipo, filtro: 'setor "B"' }, () => [{ id: 35, objeto: 'Setor "B"' }]);
      expect(s.total).toBe(1);
    });
  });
}

describe("Filtro de registros brutos", () => {
  const { chamar } = fonteLocal("full", true);
  it("pesquisa os valores dentro de vetores sem confundir a chave com o conteúdo", async () => {
    const tipo = "menores_aprendizes";
    const s = await chamar(lista, { tipo, filtro: "fisica" }, () => [
      { grupo: [{ curso: "Física" }] }, { grupo: [{ curso: "Música" }] },
    ]);
    expect(s.total).toBe(1);
    const chave = await chamar(lista, { tipo, filtro: "curso" });
    expect(chave.total).toBe(0);
  });
});
