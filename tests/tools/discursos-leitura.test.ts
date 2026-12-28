import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const itens = (prefixo: string) => [1, 2].map(n => ({ CodigoPronunciamento: prefixo + n }));
const sessao = (Pronunciamento: unknown) => ({
  DiscursosSessao: { Sessoes: { Sessao: [{ Pronunciamentos: { Pronunciamento } }] } },
});
const pessoa = (CodigoParlamentar: unknown, Pronunciamento: unknown) => ({
  DiscursosParlamentar: { Parlamentar: {
    IdentificacaoParlamentar: { CodigoParlamentar }, Pronunciamentos: { Pronunciamento },
  } },
});

describe("P12 · validar cada período antes de guardá-lo", () => {
  const { chamar, urls } = fonteLocal("full", true);
  const meses = { dataInicio: "20231001", dataFim: "20231130", limite: 1 };
  const anos = { codigoSenador: 5672, dataInicio: "20220101", dataFim: "20231231", limite: 1 };

  it.each([
    ["raiz", { outra: [] }],
    ["sessões", { DiscursosSessao: { Sessoes: { Outra: [] } } }],
    ["pronunciamentos", { DiscursosSessao: { Sessoes: { Sessao: [{ Pronunciamentos: { Outra: [] } }] } } }],
    ["item nulo", sessao([null])],
  ] as const)("não atribui a outubro uma leitura inválida de %s", async (_, falha) => {
    const ler = (pagina: number, outubro: unknown) => chamar("discursos_plenario", { ...meses, pagina },
      u => u.pathname.includes("20231001") ? outubro : sessao(itens("nov")));
    for (const pagina of [1, 2]) {
      const r = await ler(pagina, falha);
      expect(r.periodosNaoLidos).toEqual(["2023-10-01/2023-10-31"]);
      expect(r.periodosLidos).toEqual(["2023-11-01/2023-11-30"]);
      expect(r.provenance.source_url).toContain("/20231101/20231130");
      expect(r.total).toBe(2);
      expect(r.discursos[0].codigo).toBe("nov" + pagina);
      expect(r.aviso).toMatch(/total parcial/i);
      expect(r.aviso).toMatch(/reinicie/i);
      expect(r.aviso.includes("pagina=2")).toBe(pagina === 1);
    }
    const completa = await ler(1, sessao(itens("out")));
    expect(urls).toEqual(["/plenario/lista/discursos/20231001/20231031.json"]);
    expect(completa.total).toBe(4);
    expect(completa.periodosNaoLidos).toBeUndefined();
    expect(completa.discursos[0].codigo).toBe("out1");
  });

  it.each([
    ["estrutura", { outra: [] }],
    ["pessoa", pessoa("5673", itens("alheio"))],
    ["sufixo", pessoa("5672x", itens("alheio"))],
  ] as const)("preserva o ano lido e tenta de novo após divergência de %s", async (_, falha) => {
    const ler = (anterior: unknown) => chamar("discursos_senador", anos, u =>
      u.searchParams.get("dataInicio") === "20220101" ? anterior : pessoa(5672, itens("atual")));
    const r = await ler(falha);
    expect(r.periodosNaoLidos).toEqual(["2022-01-01/2022-12-31"]);
    expect(r.periodosLidos).toEqual(["2023-01-01/2023-12-31"]);
    expect(r.discursos[0].codigo).toBe("atual1");
    expect(r.aviso).toContain("pagina=2");
    expect(r.aviso).toMatch(/total parcial/i);
    expect((await ler(pessoa("5672", itens("anterior")))).total).toBe(4);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("dataInicio=20220101");
  });

  it.each([sessao([]), { DiscursosSessao: { Sessoes: null } }, { DiscursosSessao: { Sessoes: { Sessao: [] } } }])(
    "conserva o mês sem registros", async vazio => {
      const r = await chamar("discursos_plenario", meses, () => vazio);
      expect(r.periodosLidos).toHaveLength(2);
      expect(r.periodosNaoLidos).toBeUndefined();
      expect(r.total).toBe(0);
    },
  );

  it("não guarda uma falha de todas as fatias", async () => {
    await expect(chamar("discursos_plenario", meses, () => ({ outra: [] }))).rejects.toThrow(/fonte/i);
    expect((await chamar("discursos_plenario", meses, () => sessao([]))).total).toBe(0);
    expect(urls).toHaveLength(2);
  });
});
