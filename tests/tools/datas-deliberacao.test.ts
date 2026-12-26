import { describe, expect, it } from "vitest";
import { captura, fonteLocal } from "../support/fonte-local.js";

const filtro = {
  sigla: "RQS", dataInicioDeliberacao: "20230301", dataFimDeliberacao: "20230430",
  siglaTipoDeliberacao: "APROVADA_NO_PLENARIO", limite: 1,
};
const linhas = captura("buscar_materias-mar-abr-2023-por-mes").interacoes.flatMap(i => i.json as { id: number }[]);
const par = linhas.filter(x => x.id === 8373703 || x.id === 8377731);

describe.each(["full", "openai-app"] as const)("L06 no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);
  for (const nome of perfil === "full" ? ["buscar_materias", "search_processos"] : ["buscar_materias"]) {
    it(nome + " indica a data da decisão no aviso e preserva a ordem das páginas", async () => {
      const a = await chamar(nome, filtro, () => par);
      expect((a.materias ?? a.processos)[0].identificacao).toBe("RQS 276/2023");
      expect(a.aviso).toMatch(/data de deliberação.*11\/04\/2023.*pagina=2/);
      expect(a.aviso).not.toContain("01/03/2023");
      const b = await chamar(nome, { ...filtro, pagina: 2 }, () => par);
      expect((b.materias ?? b.processos)[0].identificacao).toBe("RQS 120/2023");
      expect(b.aviso).toBeUndefined();
    });
    it(nome + " desempata por ID e avisa quando o dia continua", async () => {
      const empate = linhas.filter(x => x.id === 8392757 || x.id === 8418368).sort((a, b) => b.id - a.id);
      const s = await chamar(nome, filtro, () => empate);
      expect((s.materias ?? s.processos)[0].identificacao).toBe("RQS 248/2023");
      expect(s.aviso).toMatch(/data de deliberação.*19\/04\/2023 só em parte.*pagina=2/);
    });
  }

  it("distingue ordenação por apresentação do período de deliberação", async () => {
    const s = await chamar("buscar_materias", { ...filtro, ordenarPor: "dataApresentacao" }, () => par);
    expect(s.materias[0].identificacao).toBe("RQS 120/2023");
    expect(s.aviso).toMatch(/data de apresentação.*06\/03\/2023.*pagina=2/);
    expect(s.provenance.data_vintage).toBe("2023-03-01/2023-04-30");
  });

  it("ordenação explícita por decisão sem filtro de decisão", async () => {
    const s = await chamar("buscar_materias", { sigla: "RQS", ano: 2023, ordenarPor: "dataDeliberacao", limite: 1 }, () => par);
    expect(s.aviso).toMatch(/data de deliberação.*11\/04\/2023/);
  });

  it("a ordem de relevância não afirma cobertura por data", async () => {
    const s = await chamar("buscar_materias", { ...filtro, ordenarPor: "relevancia" }, () => par);
    expect(s.aviso).not.toMatch(/mais recentes|mais antigos|por data de/);
    expect(s.aviso).toContain("pagina=2");
  });
});
