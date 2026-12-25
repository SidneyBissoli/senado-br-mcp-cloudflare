import { describe, expect, it } from "vitest";
import { derivarEmExercicio, parseMandato } from "../../src/tools/senadores.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const lista = (u: URL) => corpo("listar_senadores-legislatura-57-pi", u.pathname.includes("atual") ? 1 : 0);
const ficha = (u: URL) => corpo("obter_senador-5900", u.pathname.includes("mandatos") ? 1 : 0);
const pi = { legislatura: 57, uf: "PI" };
const titular = { codigo: 739, participacao: "Titular", nome: "Ciro Nogueira" };
const primeira = { codigo: 5898, participacao: "1º Suplente", nome: "Eliane Nogueira" };
const segundo = { codigo: 5900, participacao: "2º Suplente", nome: "Gil Paraibano" };
const mandato = {
  codigoMandato: 524, uf: "PI", legislatura: 56, segundaLegislatura: 57,
  dataInicio: "2019-02-01", dataFim: "2027-01-31",
};

for (const perfil of ["full", "openai-app"] as const) describe("P14 " + perfil, () => {
  const { chamar, urls } = fonteLocal(perfil, true);

  it("preserva os três papéis e os exercícios de cada pessoa na lista por UF", async () => {
    const s = await chamar("listar_senadores", pi, lista);
    expect(urls).toHaveLength(2);
    const pessoa = (codigo: number) => s.senadores.find((p: any) => p.codigo === codigo);
    expect(pessoa(739)).toMatchObject({ emExercicio: false, mandatos: [{
      ...mandato, participacao: titular.participacao, titular: null, suplentes: [primeira, segundo],
      exercicios: [{ dataInicio: "2022-12-30", dataFim: "2026-12-10" }, { dataFim: "2021-07-27" }],
    }] });
    expect(pessoa(5898).mandatos).toMatchObject([{ ...mandato, participacao: primeira.participacao, titular,
      suplentes: [segundo], exercicios: [{ dataInicio: "2021-07-28", dataFim: "2022-12-29" }] }]);
    expect(pessoa(5900)).toMatchObject({ emExercicio: true, mandatos: [{
      ...mandato, participacao: segundo.participacao, titular, suplentes: [primeira],
      exercicios: [{ codigo: 3116, dataInicio: "2026-12-15", dataFim: null }],
    }] });
    expect(s.criterioMandatos).toMatch(/exercício/);
    const filtrado = await chamar("listar_senadores", { ...pi, uf: "pi", nome: "Gil Paraibano", limite: 1 }, lista);
    expect(filtrado.senadores).toEqual([pessoa(5900)]);
    expect(urls).toHaveLength(0);
  });

  it("a captura anterior do detalhe traz os vínculos, sem comprovar o exercício", async () => {
    const s = await chamar("obter_senador", { codigoSenador: 5900 }, ficha);
    expect(s).toMatchObject({ codigo: 5900, uf: "PI", emExercicio: null,
      mandatos: [{ ...mandato, participacao: segundo.participacao, titular, suplentes: [primeira], exercicios: null }] });
    expect(s.criterioMandatos).toMatch(/exercício/);
    expect(s.provenance.field_sources.find((f: any) => f.fields.includes("mandatos")).source_url).toMatch(/5900\/mandatos$/);
    expect(urls).toHaveLength(2);
    await chamar("obter_senador", { codigoSenador: 5900 }, ficha);
    expect(urls).toEqual([]);
  });

  it("preserva a lista resumida sem UF e os mandatos múltiplos no recorte", async () => {
    const origem = lista(new URL("https://local/57")).ListaParlamentarLegislatura.Parlamentares.Parlamentar;
    const duplo = origem.find((p: any) => p.Mandatos.Mandato.length === 2);
    const s = await chamar("listar_senadores", { legislatura: 57, limite: 100 }, lista);
    expect(s.count).toBe(100);
    expect(s.senadores.every((p: any) => !("mandatos" in p))).toBe(true);
    const r = await chamar("listar_senadores", { legislatura: 57, uf: duplo.Mandatos.Mandato[0].UfParlamentar }, lista);
    expect(r.senadores.find((p: any) => p.codigo === Number(duplo.IdentificacaoParlamentar.CodigoParlamentar)).mandatos)
      .toEqual(duplo.Mandatos.Mandato.map(parseMandato));
  });

  it("não afirma exercício pela suplência se a lista atual falhar", async () => {
    const s = await chamar("listar_senadores", pi, u => u.pathname.includes("atual") ? {} : lista(u));
    expect(s.aviso).toMatch(/desconhecida/);
    expect(s.senadores.find((p: any) => p.codigo === 5900)).toMatchObject({
      emExercicio: null, mandatos: [{ ...mandato, titular }],
    });
  });

  it("mandatos ilegíveis na lista conservam o parlamentar e a lacuna", async () => {
    const s = await chamar("listar_senadores", { ...pi, nome: "Gil Paraibano" }, u => {
      const r = lista(u);
      if (!u.pathname.includes("atual")) {
        const gil = r.ListaParlamentarLegislatura.Parlamentares.Parlamentar.find((p: any) => p.IdentificacaoParlamentar.CodigoParlamentar === "5900");
        gil.IdentificacaoParlamentar.UfParlamentar = "PI";
        gil.Mandatos = {};
      }
      return r;
    });
    expect(s.senadores[0]).toMatchObject({ codigo: 5900, mandatos: null, aviso: expect.stringMatching(/mandatos/i) });
  });

  if (perfil === "full") it("o documento cita o mesmo mandato sem atribuir posse", async () => {
    await chamar("obter_senador", { codigoSenador: 5900 }, ficha);
    const d = await chamar("fetch", { id: "sen:5900" }, ficha);
    expect(urls).toEqual([]);
    expect(d.metadata).toMatchObject({ codigo: 5900, mandatos: 1 });
    expect(d.url).toMatch(/perfil\/5900$/);
    for (const termo of ["524", "56ª", "57ª", "2º Suplente", "Titular", "739", "1º Suplente", "5898", "exercício"]) {
      expect(d.text).toContain(termo);
    }
  });
});

describe("P14 vínculos opcionais", () => {
  it.each(["739x", "0739", 0, -1, 1.5, "9007199254740993", null])("não encaminha o código inválido %j", codigo => {
    const p = { CodigoParlamentar: codigo, NomeParlamentar: "Pessoa" };
    expect(parseMandato({ CodigoMandato: codigo, Titular: p, Suplentes: { Suplente: p } }))
      .toMatchObject({ codigoMandato: null, titular: { codigo: null }, suplentes: [{ codigo: null }] });
  });
  it("separa coleção vazia de folha ausente", () => {
    expect(parseMandato({})).toMatchObject({ titular: null, suplentes: null, exercicios: null });
    expect(parseMandato({ Suplentes: { Suplente: [] }, Exercicios: { Exercicio: [] } }))
      .toMatchObject({ suplentes: [], exercicios: [] });
  });
  it("não usa o fim da primeira legislatura se falta o da segunda", () => {
    expect(parseMandato({ PrimeiraLegislaturaDoMandato: { DataFim: "2023-01-31" },
      SegundaLegislaturaDoMandato: { NumeroLegislatura: "57" } }).dataFim).toBeNull();
  });
  it("a data do mandato e um exercício sem início não permitem inferir exercício atual", () => {
    expect(derivarEmExercicio([{ DescricaoParticipacao: "Titular", Exercicios: { Exercicio: { DataFim: "2027-01-31" } } }], "2026-12-24")).toBeNull();
  });
});
