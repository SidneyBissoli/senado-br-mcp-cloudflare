import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const tool = "execucao_orcamentaria";
const despesa = {
  exercício_financeiro_lan_ef: 2023, grupo_despesa_nome: "Grupo",
  valor_dotacao_inicial: "0,00", valor_dotacao_atualizada: "3,00",
  valor_total_empenhado: "3,00", valor_liquidado: "2,50", valor_pago: "2,50",
};
const receita = { ano: "2023", mes: "01", origem_cod_desc: "A", receita_arrecadada: 10, receita_anual_prevista: 120 };
const erro = { mensagem: "indisponível" };

describe.each(["despesas", "receitas"] as const)("execução de %s", tipo => {
  const { chamar, urls } = fonteLocal("full", true);
  const entrada = { tipo, ano: 2023 };
  const linha = tipo === "despesas" ? despesa : receita;
  const valor = tipo === "despesas" ? "valor_pago" : "receita_arrecadada";
  const ano = tipo === "despesas" ? "exercício_financeiro_lan_ef" : "ano";
  const envolver = (conteudo: unknown) => ({ [tipo]: conteudo });
  const ok = () => envolver([linha]);

  it.each([
    erro, envolver(null), envolver(linha), envolver([erro]), envolver([linha, erro]),
    envolver([linha, null]), envolver([{ ...linha, [ano]: "2023x" }]),
    envolver([{ ...linha, [ano]: [2023] }]), envolver([{ ...linha, [valor]: "12.34" }]),
    envolver([{ ...linha, [valor]: undefined }]), envolver([{ ...linha, [valor]: "ilegível" }]),
    envolver([{ ...linha, [valor]: null }]), envolver([{ ...linha, [valor]: [0] }]),
    envolver([{ ...linha, [ano]: 2022, [valor]: false }, linha]),
  ].map(resposta => ({ resposta })))("recusa antes do filtro e do cache (%#)", async ({ resposta }) => {
    await expect(chamar(tool, entrada, () => resposta)).rejects.toThrow(/fonte oficial/i);
    expect(urls).toHaveLength(1);
    const s = await chamar(tool, { ...entrada, modo: "detalhe" }, ok);
    expect(urls).toHaveLength(1);
    expect(s.totalLinhas).toBe(1);
    expect(s[tipo]).toHaveLength(1);
    const outro = await chamar(tool, { ...entrada, ano: 2022 });
    expect(urls).toEqual([]);
    expect(outro.totalLinhas).toBe(0);
  });

  it.each([{ modo: "detalhe" }, { estatisticas: true }])("evita falso zero sem ano (%#)", async args => {
    await expect(chamar(tool, { tipo, ...args }, () => erro)).rejects.toThrow(/fonte oficial/i);
  });

  it("preserva a lista vazia explícita", async () => {
    const s = await chamar(tool, entrada, () => envolver([]));
    expect(s).toMatchObject({ totalLinhas: 0, agregado: [], total: 0, count: 0 });
  });
});

describe("campos financeiros", () => {
  const { chamar } = fonteLocal("full");
  it.each([0, 13, "1x", null])("recusa mês inválido (%#)", async mes => {
    await expect(chamar(tool, { tipo: "receitas" }, () => ({ receitas: [{ ...receita, mes }] }))).rejects.toThrow(/fonte oficial/i);
  });
  it("preserva centavos, sinal e data de posição ao trocar o dia em Brasília", async () => {
    const s = await chamar(tool, { tipo: "receitas", ano: 2023, modo: "por-origem" }, () =>
      Response.json({ receitas: [receita, { ...receita, mes: 2, receita_anual_prevista: 0, receita_arrecadada: "-1.234,56" }] },
        { headers: { "last-modified": "Tue, 01 Dec 2026 01:00:00 GMT" } }));
    expect(s.agregado).toEqual([{ chave: "A", prevista: 120, arrecadada: -1224.56, lancamentos: 2 }]);
    expect(s.provenance.data_vintage).toBe("2023 (posição de 2026-11-30)");
  });
  it("aceita a chave sem acento e preserva exercício numérico na saída", async () => {
    const { exercício_financeiro_lan_ef, ...campos } = despesa;
    const s = await chamar(tool, { ano: exercício_financeiro_lan_ef, modo: "detalhe" }, () =>
      ({ despesas: [{ ...campos, exercicio_financeiro_lan_ef: "2023", valor_pago: -0.01 }] }));
    expect(s.despesas).toMatchObject([{ exercicio: 2023, pago: -0.01 }]);
  });
});
