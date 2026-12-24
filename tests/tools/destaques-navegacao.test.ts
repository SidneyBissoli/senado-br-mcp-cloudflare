import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";

for (const perfil of ["full", "openai-app"] as const) describe("Continuação de destaques em " + perfil, () => {
  const { chamar } = fonteLocal(perfil);
  const dados = [1, 2, 3].map(id => ({ id, votosFavor: "8", votosContra: "2", totalVotos: "10" }));
  for (const [nome, args] of [
    ["listar_ideias", {}], ["listar_consultas", {}], ["consultas_analise", { modo: "volume" }],
  ] as const) it(nome + " indica somente a próxima página disponível e mantém o total desconhecido", async () => {
    for (const pagina of [1, 2, 3]) {
      const s = await chamar("ecidadania_" + nome, { ...args, pagina, limite: 2 }, () => dados);
      expect(s.total).toBeNull();
      expect(s.count).toBe([2, 1, 0][pagina - 1]);
      expect(s.aviso).toMatch(/amostra/i);
      expect(s.aviso).not.toMatch(/Exibindo \d+ de/);
      expect(s.aviso.match(/pagina=\d+/g) ?? []).toEqual(pagina === 1 ? ["pagina=2"] : []);
    }
  });

  if (perfil === "full") {
    it("os cinco eventos gravados são alcançáveis em três páginas da amostra", async () => {
      const gravados = corpo("ecidadania_listar_eventos-destaques");
      const ids = [];
      for (const pagina of [1, 2, 3]) {
        const s = await chamar("ecidadania_listar_eventos", { pagina, limite: 2 }, () => gravados);
        expect(s.total).toBeNull();
        expect(s.aviso.match(/pagina=\d+/g) ?? []).toEqual(pagina < 3 ? ["pagina=" + (pagina + 1)] : []);
        ids.push(...s.eventos.map((e: { id: number }) => e.id));
      }
      expect(ids).toEqual(gravados.map((e: { id: number }) => e.id));
    });
    it("a quantidade antes do filtro não promete outra página nem exclui encerrados na própria resposta", async () => {
      const s = await chamar("ecidadania_listar_eventos", { comissao: "CCT", limite: 1 },
        () => [{ id: 2, sigla: "CE" }, { id: 3, sigla: "CCT", situacaoAudienciaId: 4 }]);
      expect(s.eventos[0].status).toBe("encerrado");
      expect(s.aviso).not.toMatch(/pagina=|não aparecem|conjunto completo é servido/i);
      expect(s.aviso).toContain("antes dos filtros");
      expect(s.meta.aviso).toBeDefined();
    });
  }
});
