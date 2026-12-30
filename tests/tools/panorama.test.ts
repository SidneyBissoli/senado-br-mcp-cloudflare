import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";
import { parseSessaoResultado } from "../../src/tools/plenario.js";

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar, urls } = fonteLocal(perfil, true);
  it("reúne o mês sem inventar um fim de cobertura nem refazer a leitura da origem", async () => {
    const bruto = corpo("resultado_plenario-mes-20261201");
    const conjuntos = [];
    for (const panorama of [false, true]) {
      let args: any = { data: "20261202", escopo: "mes", panorama, limite: 4 };
      const sessoes = [];
      let bytes = 0;
      for (let pagina = 1; args; pagina++) {
        expect(pagina).toBeLessThan(10);
        const r = await chamar("resultado_plenario", args, () => bruto);
        expect(r).toMatchObject({ total: 10, sessoesSemItensOmitidas: 24, pagina,
          mesCivil: { inicio: "2026-12-01", fim: "2026-12-31", porCasa: { SF: 9, CN: 1 } } });
        bytes += JSON.stringify(r).length;
        sessoes.push(...r.sessoes);
        args = r.argumentosProximaPagina;
        if (args && panorama) expect(args.panorama).toBe(true);
      }
      expect(new Set(sessoes.map(s => s.codigoSessao)).size).toBe(10);
      const itens = sessoes.flatMap(s => s.itens);
      const pln = itens.find(i => i.codigoMateria === 175623);
      expect(pln).toMatchObject({ casasDecisoras: ["CD", "SF"], encaminhamento: "O PLN vai à sanção." });
      expect(pln.resultado).toContain("substitutivo da CMO com adendo");
      if (panorama) expect(pln.ementa).toBeUndefined();
      conjuntos.push({ bytes, textos: itens.map(i => [i.codigoMateria, i.resultado]) });
    }
    expect(conjuntos[1].textos).toEqual(conjuntos[0].textos);
    expect(conjuntos[1].bytes).toBeLessThan(conjuntos[0].bytes);
    expect(urls).toHaveLength(1);
  });
});

it("não infere Casas a partir da sigla, de uma menção ou de votação de requerimento", () => {
  for (const textoResultado of ["Encaminhe-se à Câmara dos Deputados e ao Senado Federal.",
    "Resultado da matéria: Aprovado o requerimento, na Câmara dos Deputados e no Senado Federal."]) {
    const item = parseSessaoResultado({ siglaCasa: "CN", itens: [{ identificacao: "PLN 1/2026", textoResultado }] }).itens[0];
    expect(item).not.toHaveProperty("casasDecisoras");
  }
});
