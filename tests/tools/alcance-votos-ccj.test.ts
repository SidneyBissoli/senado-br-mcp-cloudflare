import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const janela = { dataInicio: "20231101", dataFim: "20231110" };
const materia = { por: "materia", sigla: "PEC", numero: 45, ano: 2019, comissao: "CCJ", ...janela };
const ferramenta = "votacao_comissao";
function ccj() {
  return corpo("votacao_comissao-ccj-2023-11").VotacoesComissao.Votacoes.Votacao as Record<string, unknown>[];
}
const lista = (itens: unknown[]) => ({ VotacoesComissao: { Votacoes: { Votacao: itens } } });

describe("Alcance do total de votações em comissão", () => {
  const { chamar, urls } = fonteLocal("full", true);

  it("delimita o total por matéria nas duas páginas e preserva a continuação", async () => {
    // Simular o recorte por matéria com os vínculos explícitos da gravação da CCJ.
    const itens = ccj().filter(v => v.IdentificacaoMateria === "PEC 45/2019");
    expect(itens).toHaveLength(5);
    const rota = () => lista(itens);
    for (const pagina of [1, 2]) {
      const r = await chamar(ferramenta, { ...materia, limite: 3, pagina }, rota);
      expect(r).toMatchObject({ total: 5, count: pagina === 1 ? 3 : 2, proximaPagina: pagina === 1 ? 2 : null });
      expect(r.argumentosProximaPagina).toEqual(pagina === 1 ? { ...materia, limite: 3, pagina: 2 } : null);
      expect(r.avisoCobertura).toMatch(/matéria.*emendas.*por=comissao/i);
      expect(urls).toHaveLength(pagina === 1 ? 1 : 0);
    }
  });

  it("delimita também um resultado vazio", async () => {
    const r = await chamar(ferramenta, materia, () => lista([]));
    expect(r.total).toBe(0);
    expect(r.avisoCobertura).toMatch(/por=comissao/);
  });

  it("distingue o total de decisões do voto individual", async () => {
    const itens = ccj().filter(v => ["35443", "35436"].includes(String(v.CodigoVotacao)));
    const r = await chamar(ferramenta, { ...janela, por: "senador", codigoSenador: 5672 }, () => lista(itens));
    expect(r.total).toBe(2);
    expect(r.votacoes.map((v: { votoSenador: string | null }) => v.votoSenador)).toEqual([null, "S"]);
    expect(r.avisoVoto).toBeTruthy();
    expect(r.avisoCobertura).toMatch(/total.*votações.*votoSenador/);
  });

  it("preserva a votação sem vínculo na comissão sem inferir o código da matéria", async () => {
    const r = await chamar(ferramenta, { ...janela, por: "comissao", siglaComissao: "CCJ" }, () => lista(ccj()));
    expect(r.votacoes).toContainEqual(expect.objectContaining({ codigo: "35446", materia: null, totalSim: 7, totalNao: 19 }));
    expect(r.avisoCobertura).toBeUndefined();
  });
});
