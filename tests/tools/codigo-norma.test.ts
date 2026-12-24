import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const lei = { tipo: "LEI", numero: 14133, ano: 2021 };
const codigo = 33382036;
const url = "https://normas.leg.br/?urn=urn:lex:br:federal:lei:2021-04-01;14133";
const resposta = () => corpo("obter_legislacao-33382036");
const obter = "obter_legislacao";

describe("L10 — da busca ao texto da norma", () => {
  const { chamar, recusar, urls } = fonteLocal("full", true);

  it.each(["literal", "numérico"])("aceita primeiro o código %s e reutiliza o mesmo detalhe", async modo => {
    const { normas, provenance } = await chamar("buscar_legislacao", lei, () => corpo("buscar_legislacao-lei-14133-2021"));
    expect(normas[0].codigo).toBe("33382036");
    const ordem = [normas[0].codigo, codigo];
    if (modo === "numérico") ordem.reverse();
    const detalhe = await chamar(obter, { codigo: ordem[0] }, resposta);
    expect(detalhe).toMatchObject({ codigo: normas[0].codigo, numero: "14133", ano: "2021", url });
    expect(urls).toEqual(["/legislacao/33382036.json"]);
    expect(detalhe.provenance.source_url).toContain(urls[0]);
    expect(provenance.source_url).toContain("/legislacao/lista.json?ano=2021&numero=14133&tipo=LEI");
    expect((await chamar(obter, { codigo: ordem[1] }, resposta)).url).toBe(url);
    expect(urls).toEqual([]);
  });

  it.each([
    "", "0", "01", "+1", "-1", " 1", "1 ", "1\n", "1.0", "1e2", "0x11", "33382036x",
    "9007199254740992", "9007199254740993", "9".repeat(100), 9007199254740992, 0, -1, 1.5,
    true, false, null, {}, [123],
  ].map(valor => ({ valor })))("recusa $valor sem despacho", async ({ valor }) => {
    await recusar(obter, { codigo: valor }, /codigo|input|argument/i, resposta);
  });

  it.each([Number.MAX_SAFE_INTEGER, String(Number.MAX_SAFE_INTEGER)])("preserva o limite %j", async valor => {
    const dado = resposta();
    dado.DetalheDocumento.documentos.documento[0].id = String(valor);
    expect((await chamar(obter, { codigo: valor }, () => dado)).codigo).toBe(String(valor));
    expect(urls).toEqual(["/legislacao/9007199254740991.json"]);
  });

  it.each(["ausente", "diferente", "duplo", "contraditório"])("não guarda detalhe com código %s", async caso => {
    const dado = resposta();
    const docs = dado.DetalheDocumento.documentos.documento;
    if (caso === "ausente") delete docs[0].id;
    if (caso === "diferente") docs[0].id = "33382037";
    if (caso === "duplo") docs.push(docs[0]);
    if (caso === "contraditório") docs[0].identificacao.id = "33382037";
    await expect(chamar(obter, { codigo }, () => dado)).rejects.toThrow(/fonte|código/i);
    expect((await chamar(obter, { codigo }, resposta)).url).toBe(url);
    expect(urls).toHaveLength(1);
  });

  it("preserva a ausência explícita", async () => {
    await expect(chamar(obter, { codigo }, () => ({ DetalheDocumento: { documentos: { documento: [] } } })))
      .rejects.toThrow(/Norma não encontrada/);
  });
});
