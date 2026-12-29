import { describe, it, expect } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const datas = { dataInicioDeliberacao: "20260101", dataFimDeliberacao: "20261221" };

describe.each(["full", "openai-app"] as const)("Deliberações em %s", perfil => {
  const { chamar } = fonteLocal(perfil);
  for (const nome of perfil === "full" ? ["buscar_materias", "search_processos"] : ["buscar_materias"]) {
    it(nome + " preserva o filtro de comissão e explica o risco de um zero", async () => {
      let leituras = 0;
      const r = await chamar(nome, { ...datas, siglaTipoDeliberacao: "aprovada_em_comissao" }, () => {
        leituras++;
        return [];
      });
      expect(leituras).toBe(1);
      expect(r.total).toBe(0);
      expect(r.aviso).toMatch(/vazio.*tipos-decisao.*APROVADA_EM_COMISSAO_TERMINATIVA/);
    });
    it(nome + " aceita novos tipos, sem confundir filtro desconhecido com período vazio", async () => {
      const novo = await chamar(nome, { ...datas, siglaTipoDeliberacao: "FUTURA" }, () => []);
      expect(novo.aviso).toContain("tipos-decisao");
      expect(novo.aviso).not.toContain("TERMINATIVA");
      const sem = await chamar(nome, datas, () => []);
      expect(sem.aviso ?? "").not.toContain("tipos-decisao");
    });
  }
});
