import { describe, expect, it } from "vitest";
import { filtrarPorValores } from "../../src/utils/filtro-valores.js";
import { fonteLocal } from "../support/fonte-local.js";

// D4.2. A chave dos três registros satisfaria o filtro sobre JSON serializado.
function amostra(chave: string, termo: string) {
  return [
    { id: 1, [chave]: null },
    { id: 2, [chave]: "abc" },
    { id: 3, [chave]: "abc", nome: [{ texto: termo.toUpperCase() }] },
  ];
}

describe("D4.2 — a palavra só aparece nos valores do terceiro registro", () => {
  const { chamar } = fonteLocal("full", true);

  it.each([["maoDeObra", "obra"], ["dataProcessamento", "processamento"]])(
    "separa %s do conteúdo antes da projeção", (chave, termo) => {
      const linhas = amostra(chave, termo);
      expect(linhas.filter(r => JSON.stringify(r).toLowerCase().includes(termo))).toHaveLength(3);
      expect(filtrarPorValores(linhas, termo)).toEqual([linhas[2]]);
    },
  );

  it("atas e tabelas contam os valores expostos antes de paginar", async () => {
    const linhas = amostra("maoDeObra", "obra");
    const filtro = "obra";
    // A ata publicada tem maoDeObra booleano. O texto consultável vem da empresa.
    const atas = linhas.map(r => ({
      id: r.id, ind_mao_de_obra: r.maoDeObra, empresa: { nome: r.nome?.[0].texto },
    }));
    const args = { tipo: "atas_registro_preco", filtro, ordem: "asc", limite: 1 };
    const uma = await chamar("contratacoes_lista", args, () => atas);
    expect(uma).toMatchObject({ total: 1, count: 1, registros: [{ id: 3 }] });
    expect(uma.aviso).toBeUndefined();
    const fim = await chamar("contratacoes_lista", { ...args, offset: 1 });
    expect(fim).toMatchObject({ total: 1, count: 0, registros: [] });
    const tabela = await chamar("pessoal_tabelas", { tabela: "lotacoes", filtro, limite: 1 }, () => linhas);
    expect(tabela).toMatchObject({ total: 1, count: 1, registros: [{ id: 3 }] });
  });

  it("a mesma transação é a única linha, o único grupo e o único valor somado", async () => {
    const linhas = amostra("dataProcessamento", "processamento").map(r => ({
      ...r, tipo: "T" + r.id, valor: 10 * r.id,
    }));
    const args = { ano: 2023, tipo: "transacoes", filtro: "processamento", limite: 1 };
    const a = await chamar("suprimento_fundos", args, () => linhas);
    expect(a).toMatchObject({ total: 1, count: 1, temMais: false, registros: [{ id: 3 }] });
    const b = await chamar("suprimento_fundos", { ...args, pagina: 2 });
    expect(b).toMatchObject({ total: 1, count: 0, registros: [] });
    const g = await chamar("suprimento_fundos", { ...args, estatisticas: true, agruparPor: "tipo" });
    expect(g).toMatchObject({ total: 1, totalGrupos: 1, grupos: [{ grupo: "T3", n: 1, soma: 30 }] });
  });
});
