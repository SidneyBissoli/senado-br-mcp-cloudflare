import { describe, it, expect } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const datas = { dataInicioDeliberacao: "20260101", dataFimDeliberacao: "20261221" };

describe.each(["full", "openai-app"] as const)("Deliberações em %s", perfil => {
  const { chamar } = fonteLocal(perfil);
  for (const nome of perfil === "full" ? ["buscar_materias", "search_processos"] : ["buscar_materias"]) {
    it(nome + " separa ano de numeração, apresentação e deliberação", async () => {
      const chave = { sigla: "PL", numero: 5809, ano: 2025 };
      const fonte = () => [{ ...chave, identificacao: "PL 5809/2025", codigoMateria: 171599,
        dataApresentacao: "2025-11-11", dataDeliberacao: "2026-11-24" }];
      const r = await chamar(nome, chave, fonte);
      expect(r.avisoDatas).toMatch(/numeração.*data_vintage.*dataApresentacao.*dataDeliberacao.*vigência/);
      expect(r.provenance.data_vintage).toBe("2025");
      expect((r.materias ?? r.processos)[0]).toMatchObject({
        dataApresentacao: "2025-11-11", dataDeliberacao: "2026-11-24",
      });
      const comJanela = await chamar(nome, { ...chave, ...datas }, fonte);
      expect(comJanela.avisoDatas).not.toContain("data_vintage");
      expect(comJanela.provenance.data_vintage).toContain("2026");
    });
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
