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

  it("conta por código, sem deduzir o orador por nome ou aproveitar parte de um código inválido", async () => {
    const codigos = [12, "12", "13", undefined, null, "", 0, -1, 2.5, "14x", "9007199254740992"];
    const registros = codigos.map((CodigoParlamentar, i) => ({
      CodigoParlamentar, CodigoPronunciamento: String(i + 1), NomeAutor: i === 1 ? "Outro nome" : "Mesmo nome",
    }));
    const r = await chamar("discursos_plenario", { dataInicio: "20231108", dataFim: "20231108" }, () => sessao(registros));
    expect(urls).toEqual(["/plenario/lista/discursos/20231108/20231108.json"]);
    expect(r).toMatchObject({ total: 11, count: 11, oradoresDistintos: 2, pronunciamentosComCodigoParlamentar: 3,
      pronunciamentosSemCodigoParlamentar: 8, contagemOradoresCompleta: false });
    expect(r.discursos.map((d: any) => d.codigoParlamentar)).toEqual([12, 12, 13, ...Array(8).fill(null)]);
    expect(r.aviso).toMatch(/sem código parlamentar válido.*mínima/);
    expect(r.periodosNaoLidos).toBeUndefined();
  });

  it("omite só a indexação da página pedida e preserva a leitura original em cache", async () => {
    const pedido = { dataInicio: "20231108", dataFim: "20231108", limite: 1 };
    const fonte = () => sessao([1, 2].map(n => ({
      CodigoPronunciamento: String(n), CodigoParlamentar: n, Indexacao: "tema " + n,
    })));
    const curta = await chamar("discursos_plenario", { ...pedido, incluirIndexacao: false }, fonte);
    expect(curta).toMatchObject({ indexacaoIncluida: false, total: 2, oradoresDistintos: 2,
      argumentosProximaPagina: { ...pedido, incluirIndexacao: false, pagina: 2 } });
    const ultima = await chamar("discursos_plenario", curta.argumentosProximaPagina, fonte);
    expect(ultima.argumentosProximaPagina).toBeNull();
    expect(ultima.discursos[0]).not.toHaveProperty("indexacao");
    for (const filtros of [pedido, { ...pedido, incluirIndexacao: true }]) {
      const completa = await chamar("discursos_plenario", filtros, fonte);
      expect(urls).toHaveLength(0);
      const { indexacao, ...resto } = completa.discursos[0];
      expect(indexacao).toBe("tema 1");
      expect(curta.discursos).toEqual([resto]);
    }
  });

  it("consolida os meses antes da paginação e marca leitura parcial mesmo quando todos os códigos são válidos", async () => {
    const outubro = sessao([{ CodigoPronunciamento: "1", CodigoParlamentar: "12" }]);
    const novembro = sessao([{ CodigoPronunciamento: "2", CodigoParlamentar: 12 },
      { CodigoPronunciamento: "3", CodigoParlamentar: 13 }]);
    const ler = (pagina: number, out: unknown) => chamar("discursos_plenario", { ...meses, pagina },
      u => u.pathname.includes("20231001") ? out : novembro);
    const parcial = await ler(1, { outra: [] });
    expect(urls).toHaveLength(2);
    expect(parcial).toMatchObject({ total: 2, count: 1, oradoresDistintos: 2, pronunciamentosComCodigoParlamentar: 2,
      pronunciamentosSemCodigoParlamentar: 0, contagemOradoresCompleta: false,
      periodosNaoLidos: ["2023-10-01/2023-10-31"] });
    expect(parcial.aviso).toMatch(/parcial.*reinicie/i);
    for (const pagina of [1, 2, 3]) {
      const r = await ler(pagina, outubro);
      expect(urls).toHaveLength(pagina === 1 ? 1 : 0);
      expect(r).toMatchObject({ total: 3, count: 1, oradoresDistintos: 2, pronunciamentosComCodigoParlamentar: 3,
        pronunciamentosSemCodigoParlamentar: 0, contagemOradoresCompleta: true });
      expect(r.periodosNaoLidos).toBeUndefined();
    }
  });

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
      expect(r).toMatchObject({ oradoresDistintos: 0, pronunciamentosComCodigoParlamentar: 0,
        pronunciamentosSemCodigoParlamentar: 2, contagemOradoresCompleta: false });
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
      expect(r).toMatchObject({ oradoresDistintos: 0, pronunciamentosComCodigoParlamentar: 0,
        pronunciamentosSemCodigoParlamentar: 0, contagemOradoresCompleta: true });
    },
  );

  it("aceita Pronunciamentos nulo só para o parlamentar confirmado pela fonte", async () => {
    const dia = { codigoSenador: 5672, dataInicio: "20231108", dataFim: "20231108" };
    const resposta = (codigo: unknown, colecao: unknown) => ({
      DiscursosParlamentar: { Parlamentar: {
        IdentificacaoParlamentar: { CodigoParlamentar: codigo }, Pronunciamentos: colecao,
      } },
    });
    for (const falha of [resposta(undefined, null), resposta(1, null), resposta(5672, undefined),
      resposta(5672, {}), resposta(5672, { Pronunciamento: null })]) {
      await expect(chamar("discursos_senador", dia, () => falha)).rejects.toThrow(/fonte/i);
    }
    const r = await chamar("discursos_senador", dia, () => resposta("5672", null));
    expect(r).toMatchObject({ codigoSenador: 5672, total: 0, count: 0, discursos: [],
      argumentosProximaPagina: null });
    expect(r.periodosNaoLidos).toBeUndefined();
    expect(r.provenance.source_url).toContain("/senador/5672/discursos");
  });

  it("preserva o período vazio confirmado entre anos com e sem pronunciamentos", async () => {
    const r = await chamar("discursos_senador", anos, u => u.searchParams.get("dataInicio") === "20220101"
      ? { DiscursosParlamentar: { Parlamentar: { IdentificacaoParlamentar: { CodigoParlamentar: 5672 },
        Pronunciamentos: null } } } : pessoa(5672, itens("nov")));
    expect(r.total).toBe(2);
    expect(r.periodosLidos).toEqual(["2022-01-01/2022-12-31", "2023-01-01/2023-12-31"]);
    expect(r.periodosNaoLidos).toBeUndefined();
  });

  it("não guarda uma falha de todas as fatias", async () => {
    await expect(chamar("discursos_plenario", meses, () => ({ outra: [] }))).rejects.toThrow(/fonte/i);
    expect((await chamar("discursos_plenario", meses, () => sessao([]))).total).toBe(0);
    expect(urls).toHaveLength(2);
  });
});
