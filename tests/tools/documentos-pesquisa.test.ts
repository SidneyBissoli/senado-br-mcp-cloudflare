import { afterEach, describe, expect, it } from "vitest";
import { limparIndices, obterIndice } from "../../src/tools/deep-research.js";
import { fetchSenadorDetalhe } from "../../src/tools/senadores.js";
import { fetchComissaoColegiado } from "../../src/tools/comissoes.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const pesquisa = "search-constituicao-justica";
const lista = (u: URL) => corpo(pesquisa, u.pathname.includes("colegiados") ? 1 : 0);
const documento = (u: URL) => u.pathname.includes("/comissao/")
  ? corpo("fetch-com-34") : corpo("obter_senador-5672", u.pathname.includes("mandatos") ? 1 : 0);

describe("L08 — identidade dos documentos de pesquisa", () => {
  const { chamar, recusar, urls } = fonteLocal("full", true);
  afterEach(limparIndices);

  it.each([
    "com:34x", "sen:5322.1", "com:0", "sen:00", "sen:-1", "com:+34", "com:034", "sen: 1",
    "com:34 ", "com:34\n", "com:3e1", "sen:0x10", "sen:1:2", "sen:", "com:", "", "Com:34",
    "com:9007199254740992", "sen:9007199254740993", "sen:" + "1".repeat(400),
  ])("recusa %j antes de ler a fonte", async id => {
    await recusar("fetch", { id }, /Documento não encontrado/, documento);
  });

  it.each([["CCJ", "com:34", 34], ["Alan Rick", "sen:5672", 5672]] as const)(
    "repassa o id de %s com a mesma página pública", async (query, id, codigo) => {
      const { results } = await chamar("search", { query }, lista);
      const hit = results.find((r: any) => r.id === id);
      const doc = await chamar("fetch", { id: hit.id }, documento);
      expect(doc).toMatchObject({ id, url: hit.url, metadata: { codigo } });
      expect(doc.text).toContain(hit.url);
      expect(doc.provenance.source_url).toMatch(new RegExp("/" + codigo + "$"));
      await chamar("fetch", { id }, documento);
      expect(urls).toEqual([]);
    },
  );

  it("aceita até o maior inteiro seguro sem arredondar", async () => {
    const codigo = Number.MAX_SAFE_INTEGER;
    const dado = corpo("fetch-com-34");
    dado.ComissoesCongressoNacional.Colegiados.Colegiado[0].CodigoColegiado = String(codigo);
    const doc = await chamar("fetch", { id: "com:" + codigo }, () => dado);
    expect(doc.metadata.codigo).toBe(codigo);
    expect(doc.text).toContain("codcol=" + codigo);
  });

  it.each(["5673", "5672x", "5672.1", null])("não mistura biografia %j e mandatos de 5672", async codigo => {
    const dado = corpo("obter_senador-5672");
    dado.DetalheParlamentar.Parlamentar.IdentificacaoParlamentar.CodigoParlamentar = codigo;
    await expect(chamar("fetch", { id: "sen:5672" }, () => dado)).rejects.toThrow();
    expect(urls).toEqual(["/senador/5672.json"]);
    expect((await chamar("fetch", { id: "sen:5672" }, documento)).metadata.codigo).toBe(5672);
  });

  it("mandatos com código divergente deixam a biografia parcial, sem atribuir mandatos", async () => {
    const doc = await chamar("fetch", { id: "sen:5672" }, u => {
      const v = documento(u);
      if (u.pathname.includes("mandatos")) v.MandatoParlamentar.Parlamentar.Codigo = "5673";
      return v;
    });
    expect(doc.metadata.mandatos).toBeUndefined();
    expect(doc.text).toContain("Leitura parcial");
    expect((await chamar("fetch", { id: "sen:5672" }, documento)).metadata.mandatos).toBeGreaterThan(0);
    expect(urls).toEqual(["/senador/5672/mandatos.json"]);
  });

  it.each(["35", "3.4e1", "0x22", null])("recusa comissão %j e permite nova leitura", async codigo => {
    const dado = corpo("fetch-com-34");
    dado.ComissoesCongressoNacional.Colegiados.Colegiado[0].CodigoColegiado = codigo;
    await expect(chamar("fetch", { id: "com:34" }, () => dado)).rejects.toThrow();
    expect((await chamar("fetch", { id: "com:34" }, documento)).metadata.codigo).toBe(34);
  });

  it.each(["atual", "colegiados"])("L09 — não grava índice com código inválido em %s", async chave => {
    const args = { query: "CCJ" };
    await expect(chamar("search", args, u => {
      const v = lista(u);
      if (u.pathname.includes(chave)) {
        if (chave === "atual") v.ListaParlamentarEmExercicio.Parlamentares.Parlamentar[0].IdentificacaoParlamentar.CodigoParlamentar = "5672.5";
        else v.ListaColegiados.Colegiados.Colegiado[0].Codigo = "3.4e1";
      }
      return v;
    })).rejects.toThrow();
    expect((await chamar("search", args, lista)).results.some((x: any) => x.id === "com:34")).toBe(true);
    // A outra leitura paralela pode ainda estar em curso quando a primeira falha.
    expect(urls.filter(url => url.includes(chave))).toHaveLength(1);
    await chamar("search", args, lista);
    expect(urls).toEqual([]);
  });

  it("separa as leituras de cada base e compartilha uma única construção simultânea", async () => {
    await chamar("search", { query: "CCJ" }, lista);
    const base = "https://outra.invalid";
    const [a, b] = await Promise.all([obterIndice(base), obterIndice(base)]);
    expect(a).toBe(b);
    expect(urls).toHaveLength(4);
    await chamar("fetch", { id: "com:34" }, documento);
    await fetchComissaoColegiado(34, base);
    expect(urls).toHaveLength(2);
    await chamar("fetch", { id: "sen:5672" }, documento);
    await fetchSenadorDetalhe(5672, base);
    expect(urls).toHaveLength(4);
  });
});
