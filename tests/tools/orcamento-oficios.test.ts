import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const ferramenta = "orcamento_parlamentar";
const emenda = { ano: "2023", numero: "12", tipo: "RP" };
const oficio = { id: 37, nome: "Exemplo", emendas: [emenda] };
const erro = { mensagem: "indisponível" };
const envolver = (Oficio: unknown) => ({ OrcamentoOficios: { Oficios: { Oficio } } });

describe("ofícios do orçamento", () => {
  const { chamar, urls } = fonteLocal("full", true);
  const entrada = { tipo: "oficios", ano: 2023, limite: 1 };

  it.each([
    erro, [erro], [{ ...erro, id: 8 }], { lista: [oficio] }, { OrcamentoOficios: { Oficios: {} } },
    envolver(erro), [oficio, erro], [{ ...oficio, id: [37] }],
    [{ ...oficio, emendas: [{ ano: "2023", ...erro }] }],
    [{ ...oficio, emendas: [emenda, erro] }], [{ ...oficio, emendas: [null] }],
    [{ ...oficio, emendas: [{ ano: [2023] }] }], [{ ...oficio, emendas: [{ ano: "2023x" }] }],
  ].map(resposta => ({ resposta })))("rejeita a coleção inválida antes do filtro e do cache (%#)", async ({ resposta }) => {
    await expect(chamar(ferramenta, entrada, () => resposta)).rejects.toThrow(/fonte oficial/i);
    expect(urls).toEqual(["/orcamento/oficios.json"]);
    const ok = await chamar(ferramenta, { ...entrada, incluirEmendas: true }, () => [oficio]);
    expect(urls).toEqual(["/orcamento/oficios.json"]);
    expect(ok).toMatchObject({ total: 1, oficios: [{ id: 37, emendas: [emenda] }] });
  });

  it("sem ano, não inventa um ofício a partir de uma mensagem", async () => {
    await expect(chamar(ferramenta, { tipo: "oficios" }, () => [erro])).rejects.toThrow(/fonte oficial/i);
  });

  it.each([[], envolver([])].map(resposta => ({ resposta })))("preserva a lista vazia explícita (%#)", async ({ resposta }) => {
    const s = await chamar(ferramenta, entrada, () => resposta);
    expect(s).toMatchObject({ total: 0, count: 0, oficios: [], proximaPagina: null });
  });

  it("aceita um ofício no envelope e compartilha a fonte entre anos e projeções", async () => {
    const s = await chamar(ferramenta, entrada, () => envolver({
      ...oficio, emendas: [emenda, { ano: 2020, numero: "1" }],
    }));
    expect(s.oficios[0].quantidadeEmendas).toBe(1);
    expect(s.oficios[0]).not.toHaveProperty("emendas");
    const t = await chamar(ferramenta, { ...entrada, ano: 2020, incluirEmendas: true });
    expect(urls).toEqual([]);
    expect(t.oficios[0].emendas).toMatchObject([{ ano: 2020, numero: "1" }]);
  });

  it("conserva o ofício sem emendas na consulta sem filtro", async () => {
    const s = await chamar(ferramenta, { tipo: "oficios" }, () => [{ id: 2, nome: "Exemplo" }, oficio]);
    expect(s).toMatchObject({ total: 2, oficios: [{ id: 2, quantidadeEmendas: 0 }, { id: 37, quantidadeEmendas: 1 }] });
    const t = await chamar(ferramenta, entrada);
    expect(urls).toEqual([]);
    expect(t).toMatchObject({ total: 1, oficios: [{ id: 37 }] });
  });
});
