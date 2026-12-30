import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";
import { parseSessaoResultado } from "../../src/tools/plenario.js";

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar, recusar, urls } = fonteLocal(perfil);
  it("reabre o texto original, incluindo os espaços finais que saem do resumo", async () => {
    const texto = "Á".repeat(10999) + "🌎" + "frase\r\n  ";
    const rota = () => ({ Sessao: [{ codigoSessao: 1, itens: [{ parecer: texto, identificacao: texto }] }] });
    for (const campo of ["parecer", "identificacao"]) {
      const r = await chamar("resultado_plenario", { data: "20261217", integra: { codigoSessao: 1, item: 1, campo } }, rota);
      const fim = await chamar("resultado_plenario", r.argumentosProximaPagina, rota);
      expect(r.texto + fim.texto).toBe(texto);
      expect(fim.argumentosProximaPagina).toBeNull();
    }
  });
  it("recusa combinações inválidas antes de consultar a origem", async () => {
    const base = { data: "20261201", panorama: true };
    await recusar("resultado_plenario", base, /Omita o campo integra/);
    await recusar("resultado_plenario", { ...base, escopo: "mes",
      integra: { codigoSessao: 609730, item: 1, campo: "resultado" } }, /Omita o campo integra/);
  });
  it("reúne o mês sem inventar cobertura e reduz leituras com cache frio", async () => {
    const bruto = corpo("resultado_plenario-mes-20261201");
    const conjuntos = [];
    for (const panorama of [false, true]) {
      let args: any = { data: "20261202", escopo: "mes", panorama, limite: 10 };
      const sessoes = [];
      let bytes = 0, leituras = 0;
      for (let pagina = 1; args; pagina++) {
        expect(pagina).toBeLessThan(10);
        const r = await chamar("resultado_plenario", args, () => bruto);
        expect(r).toMatchObject({ total: 10, sessoesSemItensOmitidas: 24, pagina,
          mesCivil: { inicio: "2026-12-01", fim: "2026-12-31", porCasa: { SF: 9, CN: 1 } } });
        bytes += new TextEncoder().encode(JSON.stringify(r)).length;
        leituras += urls.length;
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
      conjuntos.push({ bytes, leituras, textos: itens.map(i => [i.codigoMateria, i.resultado]) });
    }
    expect(conjuntos[1].textos).toEqual(conjuntos[0].textos);
    expect(conjuntos[1].bytes).toBeLessThan(conjuntos[0].bytes);
    expect(conjuntos.map(c => c.leituras)).toEqual([4, 2]);
  });
});

it("não infere Casas a partir da sigla, de uma menção ou de votação de requerimento", () => {
  for (const textoResultado of ["Encaminhe-se à Câmara dos Deputados e ao Senado Federal.",
    "Resultado da matéria: Aprovado o requerimento, na Câmara dos Deputados e no Senado Federal."]) {
    const item = parseSessaoResultado({ siglaCasa: "CN", itens: [{ identificacao: "PLN 1/2026", textoResultado }] }).itens[0];
    expect(item).not.toHaveProperty("casasDecisoras");
  }
});
