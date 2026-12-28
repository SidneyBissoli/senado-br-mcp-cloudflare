import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

describe.each(["full", "openai-app"] as const)("Pauta e detalhes do encontro em %s", perfil => {
  const { chamar, urls } = fonteLocal(perfil, true);
  const item = { codigo: "8", codigoEncontroLegislativo: "10" };
  const pauta = (itemPauta: unknown) => ({ ServicoPlenario: { itensPauta: { itemPauta } } });
  const pedir = (resposta: unknown, secao = "pauta", pagina = 1) =>
    chamar("encontro_plenario", { codigo: 10, secao, ...(pagina === 1 ? {} : { pagina }) }, () => resposta);

  it.each([{ bruto: item }, { bruto: [item] }, { bruto: [] }])("lê a coleção própria da pauta", async ({ bruto }) => {
    const r = await pedir(pauta(bruto));
    expect(r.encontro.itensPauta.itemPauta).toEqual(Array.isArray(bruto) ? bruto : [bruto]);
    expect(r.total).toBe(1);
    expect(r.totalItensPauta).toBe(Array.isArray(bruto) ? bruto.length : 1);
    expect(r.proximaPagina).toBeNull();
    expect(urls).toEqual(["/plenario/encontro/10/pauta.json"]);
  });

  it("conta os itens da pauta inteira, inclusive se o envelope precisar de fragmentos", async () => {
    const origem = pauta([item, { ...item, codigo: "9", texto: "x".repeat(62000) }]);
    const r = await pedir(origem);
    expect(r).toMatchObject({ total: 1, totalItensPauta: 2, proximaPagina: 2 });
    expect(r.fragmento).toBeDefined();
    expect((await pedir(origem, "pauta", 2)).totalItensPauta).toBe(2);
  });

  it("não chama de vazia a pauta de um encontro sem coleção identificável", async () => {
    expect((await pedir({ encontro: { codigo: "10" } })).totalItensPauta).toBeNull();
  });

  it.each([null, "10x", "9"])("recusa uma sessão divergente e relê a pauta", async codigoEncontroLegislativo => {
    await expect(pedir(pauta([item, { ...item, codigoEncontroLegislativo }]))).rejects.toThrow(/fonte/i);
    expect((await pedir(pauta(item))).encontro.itensPauta.itemPauta).toEqual([item]);
    expect(urls).toHaveLength(1);
  });

  it("não toma a pauta pelo detalhe", async () => {
    await expect(pedir(pauta(item), "detalhes")).rejects.toThrow(/fonte/i);
  });

  it("reúne as inscrições uma vez por posição, com a indicação de falas omitidas", async () => {
    const orador = Array.from({ length: 43 }, (_, i) => ({ i, nome: "x".repeat(3000) }));
    const e = {
      codigo: "10",
      encontroRealizado: {
        numEncontro: "10",
        eventoInicio: { codigo: "901" },
        itensPauta: { repetido: "x".repeat(300000) },
        usosPalavra: { usoPalavra: [{ codigo: 3 }, { codigo: 4 }] },
      },
      oradores: { orador },
      usosPalavra: { usoPalavra: [{ codigo: 3 }] },
    };
    const obtidos = [];
    for (let p = 1; p <= 10; p++) {
      const r = await pedir({ encontro: e }, "detalhes", p);
      expect(urls).toHaveLength(p === 1 ? 1 : 0);
      expect(r.encontro.encontroRealizado).toEqual({ numEncontro: "10", eventoInicio: { codigo: "901" } });
      expect(r.trecho.inicio).toBe(obtidos.length + 1);
      expect(r.trecho.campo).toBe("oradores.orador");
      expect(r.usosDaPalavraOmitidos).toBe(2);
      expect(r.aviso).toContain("2 usos da palavra");
      expect(r.aviso).toMatch(/usos da palavra/);
      expect(r.aviso.includes("senado_discursos_plenario")).toBe(perfil === "full");
      obtidos.push(...r.encontro.oradores.orador);
      if (!r.temMais) break;
      expect(r.aviso).toContain("pagina=" + (p + 1));
    }
    expect(obtidos).toEqual(orador);
  });

  it("permite recuperar JSON excepcional sem esconder a continuação", async () => {
    const dados = { codigo: "10", texto: "á🌿".repeat(28000) };
    let texto = "";
    for (let p = 1; p <= 10; p++) {
      const r = await pedir({ encontro: dados }, "resumo", p);
      expect(r.encontro).toBeNull();
      texto += r.fragmento.texto;
      if (!r.temMais) break;
    }
    expect(JSON.parse(texto)).toEqual(dados);
  });
});
