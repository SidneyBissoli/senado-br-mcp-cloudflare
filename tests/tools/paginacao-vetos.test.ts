import { describe, expect, it } from "vitest";
import { fonteLocal, captura } from "../support/fonte-local.js";

describe("C10 no perfil completo", () => {
  const { chamar } = fonteLocal("full");

  it.each([12365, 12746])("C10 dispositivos do veto %i e página depois do fim", async codigo => {
    const raw = captura("vetos-2019-apuracao").interacoes.find(i => i.url.endsWith("/" + codigo + ".json"))!.json as any;
    const dispositivos = [];
    let fim = false;
    for (let pagina = 1; pagina < 20; pagina++) {
      const p = await chamar("resultado_veto", { codigo, pagina }, () => raw);
      expect(p.provenance.source_url).toMatch(new RegExp(codigo + "[.]json$"));
      if (fim) { expect(p.count).toBe(0); break; }
      dispositivos.push(...p.resultado.Veto.Dispositivos.Dispositivo);
      fim = !p.temMais;
    }
    expect(fim).toBe(true);
    expect(dispositivos).toEqual(raw.ResultadoVetoItemCN.Veto.Dispositivos.Dispositivo);
  });

  it.each([true, false])("C10 atribui as fontes concretas mesmo com perda=%s", async perda => {
    const g = captura("vetos-2019-apuracao");
    const fontes = new Map(g.interacoes.map(r => [r.url, r.json]));
    const p = await chamar("vetos", { ano: 2019, apuracao: true, limite: 1 },
      u => perda && u.pathname.endsWith("/12365.json") ? { outra: [] } : fontes.get(u.href));
    expect(p.provenance.source_url).toBe(g.interacoes[0].url);
    expect(fontes.has(p.vetos[0].urlResultado)).toBe(true);
    expect(p).toMatchObject({ totalVetos: 62, vetosApurados: perda ? 61 : 62, totaisCompletos: !perda, count: 1, proximaPagina: 2 });
    expect(p.aviso).toContain("pagina=2");
    if (perda) expect(p.aviso).toMatch(/INCOMPLETOS/);
  });
});
