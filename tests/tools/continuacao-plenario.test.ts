import { describe, expect, it } from "vitest";
import { fonteLocal, corpo } from "../support/fonte-local.js";

const cena = (textos: string[]) => ({ ResultadoPlenario: { Sessoes: { Sessao: [{
  codigoSessao: "99001", itens: textos.map((ementa, i) => ({ ementa, codigoMateria: i + 1 })),
}] } } });
const mes = { escopo: "mes", data: "20261201", limite: 15 };

describe.each(["full", "openai-app"] as const)("C08 no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("C08 mantém a continuação mesmo quando count=total e encerra com lista vazia", async () => {
    const textos = Array.from({ length: 12 }, (_, i) => "á".repeat(9000) + i);
    const lidos = [];
    for (let pagina = 1; pagina <= 4; pagina++) {
      const r = await chamar("resultado_plenario", { ...mes, pagina }, () => cena(textos));
      expect(r).toMatchObject({ total: 1, count: pagina === 4 ? 0 : 1, temMais: pagina < 3, proximaPagina: pagina < 3 ? pagina + 1 : null });
      if (pagina === 4) expect(r.sessoes).toEqual([]);
      else {
        expect(r.sessoes[0].primeiroItem).toBe(lidos.length + 1);
        lidos.push(...r.sessoes[0].itens.map((i: any) => i.ementa));
      }
    }
    expect(lidos).toEqual(textos);
  });

  it("C08 recupera o final do campo abreviado sem quebrar pares UTF-16", async () => {
    const original = "a".repeat(1499) + "😀".repeat(29000) + "FIM";
    const fonte = () => cena([original]);
    const s = await chamar("resultado_plenario", mes, fonte);
    expect(s.textoAbreviado).toBe(true);
    expect(s.aviso).toContain("íntegra");
    let lido = "";
    for (let pagina = 1; pagina <= 8; pagina++) {
      const p = await chamar("resultado_plenario", { ...mes, pagina, integra: s.abreviados[0] }, fonte);
      expect(p.argumentosProximaPagina).toEqual(p.temMais ? { ...mes, pagina: pagina + 1, integra: s.abreviados[0] } : null);
      expect(p.inicio).toBe(lido.length + 1);
      expect(p.texto.isWellFormed()).toBe(true);
      lido += p.texto;
      if (!p.temMais) break;
    }
    expect(lido === original).toBe(true);
  });

  it("C08 reúne os 183 itens de dezembro com o limite máximo", async () => {
    const dados = corpo("resultado_plenario-mes-20261201");
    const posicoes = [];
    for (let pagina = 1; pagina <= 5; pagina++) {
      const args = { ...mes, data: "20261228" };
      const p = await chamar("resultado_plenario", { ...args, pagina }, () => dados);
      expect(p.argumentosProximaPagina).toEqual(pagina < 4 ? { ...args, pagina: pagina + 1 } : null);
      expect(p.totalPaginas).toBe(4);
      expect(p).toMatchObject({ total: 10, sessoesSemItensOmitidas: 24, proximaPagina: pagina < 4 ? pagina + 1 : null });
      if (pagina === 5) expect(p.sessoes).toEqual([]);
      for (const s of p.sessoes) {
        for (let i = 0; i < s.itens.length; i++) posicoes.push([s.codigoSessao, (s.primeiroItem ?? 1) + i]);
      }
    }
    expect(posicoes).toHaveLength(183);
    expect(new Set(posicoes.map(p => p.join("/"))).size).toBe(183);
  });
});
