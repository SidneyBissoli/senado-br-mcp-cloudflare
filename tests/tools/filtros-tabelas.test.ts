import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

for (const [nome, tabela] of [
  ["tabelas_processo", "classes"],
  ["tabelas_plenario", "legislaturas"],
]) {
  describe("Filtro por conteúdo de " + tabela, () => {
    const { chamar } = fonteLocal("full", true);
    const linhas = [
      { codigo: 10, nome: null, filhos: [{ nome: 'Seção "A"' }] },
      { codigo: 11, nome: "Outro" },
      { codigo: 12, nome: "Código de Ética" },
    ];
    const buscar = (filtro: string, pagina = 1) =>
      chamar(nome, { tabela, filtro, limite: 1, pagina }, () => linhas);

    it("exclui nomes de campos, marcadores nulos e a sintaxe do JSON", async () => {
      for (const termo of ["nome", "null", '":', "codigo"]) {
        expect(await buscar(termo)).toMatchObject({ total: 0, count: 0, linhas: [] });
      }
    });

    it("preserva números, acentos e aspas nos valores aninhados", async () => {
      expect((await buscar('SEÇÃO "a"')).linhas).toEqual([linhas[0]]);
      expect((await buscar("11")).linhas).toEqual([linhas[1]]);
      expect((await buscar("código")).linhas).toEqual([linhas[2]]);
    });

    it("filtra antes de paginar, com apenas uma ocorrência por linha", async () => {
      const a = await buscar("o");
      expect(a).toMatchObject({ total: 3, count: 1, linhas: [linhas[0]] });
      expect(a.aviso).toContain("pagina=2");
      expect((await buscar("o", 2)).linhas).toEqual([linhas[1]]);
      expect((await buscar("o", 3)).aviso).toBeUndefined();
      expect((await buscar("o", 4)).linhas).toEqual([]);
    });
  });
}
