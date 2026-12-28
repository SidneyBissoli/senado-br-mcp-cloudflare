import { describe, expect, it } from "vitest";
import { fonteLocal, captura } from "../support/fonte-local.js";

import { apurarVetos, conferirTotaisVetos } from "../../src/tools/plenario.js";

it("não publica unidades nem desfechos incompatíveis com as parcelas", () => {
  const t = { ...apurarVetos([]), vetosTotais: 21, dispositivosVetosParciais: 619, unidadesApuracao: 640 };
  t.desfechos.mantido = 62;
  expect(() => conferirTotaisVetos(t, 62)).not.toThrow();
  expect(() => conferirTotaisVetos({ ...t, unidadesApuracao: 666 }, 62)).toThrow(/incompatíveis/);
  expect(() => conferirTotaisVetos(t, 61)).toThrow(/incompatíveis/);
});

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
    // O resultado deliberadamente omitido (12365) é parcial, com 125 dispositivos.
    expect(p).toMatchObject({ vetosTotais: 21, vetosSemTipo: 0,
      dispositivosVetosParciais: perda ? 494 : 619, unidadesApuracao: perda ? 515 : 640 });
    expect(p.dispositivos.total).toBe(p.unidadesApuracao);
    expect(p.aviso).toContain("pagina=2");
    if (perda) expect(p.aviso).toMatch(/INCOMPLETOS/);
  });

  it("mantém a mesma composição nas duas páginas da apuração de 2019 e separa o modo de listagem", async () => {
    const fontes = new Map(captura("vetos-2019-apuracao").interacoes.map(i => [i.url, i.json]));
    const fonte = (u: URL) => fontes.get(u.href);
    const lista = await chamar("vetos", { ano: 2019 }, fonte);
    expect(lista.unidadesApuracao).toBeUndefined();
    expect(lista.argumentosProximaPagina).toMatchObject({ ano: 2019, limite: 50, pagina: 2 });
    const ids = new Set();
    for (const pagina of [1, 2]) {
      const r = await chamar("vetos", { ano: 2019, apuracao: true, pagina }, fonte);
      expect(r).toMatchObject({ pagina, count: pagina === 1 ? 50 : 12, totalVetos: 62, vetosTotais: 21,
        dispositivosVetosParciais: 619, unidadesApuracao: 640, vetosSemTipo: 0, totaisCompletos: true });
      expect(r.argumentosProximaPagina).toEqual(pagina === 1 ? { ano: 2019, apuracao: true, limite: 50, pagina: 2 } : null);
      expect(r.dispositivos).toMatchObject({ total: 640, mantidos: 559, rejeitados: 81 });
      for (const v of r.vetos) ids.add(v.codigo);
    }
    expect(ids.size).toBe(62);
  });
});
