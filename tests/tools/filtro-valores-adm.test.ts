import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const ferramenta = "suprimento_fundos";
const atos = [
  { codigoAtoConcessao: "A", valorTotalTransacoes: 10, transacoes: [{ fornecedor: "Café" }] },
  { codigoAtoConcessao: "B", valorTotalTransacoes: 20, transacoes: [{ fornecedor: "Fornecedor local" }] },
  { codigoAtoConcessao: "C", valorTotalTransacoes: 40, transacoes: [{ fornecedor: null }] },
];

describe("Filtro de suprimentos por conteúdo", () => {
  const { chamar } = fonteLocal("full", true);
  const args = { ano: 2023, tipo: "atos-concessao", filtro: "fornecedor" };

  it("seleciona o ato inteiro pelo valor aninhado antes de paginar", async () => {
    const s = await chamar(ferramenta, { ...args, limite: 1 }, () => atos);
    expect(s).toMatchObject({ total: 1, count: 1, temMais: false, registros: [atos[1]] });
    const vazio = await chamar(ferramenta, { ...args, pagina: 2, limite: 1 });
    expect(vazio).toMatchObject({ total: 1, count: 0, registros: [] });
    expect((await chamar(ferramenta, { ...args, filtro: "CAFE" })).registros).toEqual([atos[0]]);
    expect((await chamar(ferramenta, { ano: 2023, tipo: args.tipo })).registros).toEqual(atos);
  });

  it("usa a mesma seleção nos extremos e nos grupos", async () => {
    const consulta = { ...args, estatisticas: true };
    const dados = await chamar(ferramenta, consulta, () => atos);
    expect(dados).toMatchObject({ total: 1, distribuicao: { n: 1, soma: 20 }, top: [{ codigoAtoConcessao: "B" }] });
    const grupos = await chamar(ferramenta, { ...consulta, agruparPor: "regimeEspecial" });
    expect(grupos).toMatchObject({ totalGrupos: 1, grupos: [{ n: 1, soma: 20 }] });
  });

  it.each(["supridos", "empenhos", "transacoes", "movimentacoes"])("ignora a chave de %s", async tipo => {
    const s = await chamar(ferramenta, { ano: 2023, tipo, filtro: "data" }, () => [{ data: "2023-01-01" }]);
    expect(s).toMatchObject({ total: 0, count: 0 });
  });
});

describe("Valores das tabelas de pessoal", () => {
  const { chamar } = fonteLocal("full", true);
  const linhas = [
    { setor: [{ nome: 'Seção "A"' }], codigo: 15, ativo: false, curso: null },
    { setor: [{ nome: "Setor B" }], codigo: 26, ativo: true, curso: "NULL" },
  ];
  const caso = (filtro: string) => chamar("pessoal_tabelas", { tabela: "lotacoes", filtro }, () => linhas);
  it.each([["Setor", 1], ["null", 1], ['secao "A"', 0], ["15", 0], ["false", 0]] as const)(
    "busca o valor literal %s", async (termo, posicao) => {
      expect((await caso(termo)).registros).toEqual([linhas[posicao]]);
    },
  );
  it("não monta um termo com a pontuação entre campos", async () => {
    expect((await caso('15,"ativo"')).total).toBe(0);
  });
});
