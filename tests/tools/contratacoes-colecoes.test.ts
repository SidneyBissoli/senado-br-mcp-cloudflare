import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";
import { contemId } from "../../src/tools/contratacoes.js";

const detalhe = "contratacao_detalhe";
const args = { id: 7989, secao: "itens" };
const indisponivel = { mensagem: "indisponível" };

for (const perfil of ["full", "openai-app"] as const) {
  describe("coleções de contratações em " + perfil, () => {
    const { chamar, urls } = fonteLocal(perfil, true);

    it.each([null, indisponivel, [null], [{}], [[{ id: 1 }]], [{ id: 1 }, indisponivel]].map(invalida => ({ invalida })))(
      "não confirma a contratação por uma seção inválida (%#) e permite reler", async ({ invalida }) => {
        await expect(chamar(detalhe, args, () => invalida)).rejects.toThrow(/fonte oficial/i);
        expect(urls).toHaveLength(1);
        const s = await chamar(detalhe, args, () => [{ id: 2 }]);
        expect(s).toMatchObject({ existencia: "confirmada", total: 1, itens: [{ id: 2 }] });
        expect(urls).toHaveLength(1);
      },
    );

    it("não guarda uma raiz inválida da busca como resultado negativo", async () => {
      const filtro = { numero: "CT-CT/20240202" };
      await expect(chamar("contratos", filtro, () => indisponivel)).rejects.toThrow(/fonte oficial/i);
      const s = await chamar("contratos", filtro, () => [{ id: 7989, numero_formatado: filtro.numero }]);
      expect(s.total).toBe(1);
      expect(urls).toHaveLength(1);
    });

    it.each(["contratos", "atas_registro_preco", "notas_empenho"])(
      "repete só a conferência inválida em %s após um 404 da seção", async tipo => {
        const entrada = { ...args, tipo };
        const s = await chamar(detalhe, entrada, u =>
          u.pathname.endsWith("/itens") ? new Response("", { status: 404 }) : indisponivel);
        expect(s).toMatchObject({ existencia: "indeterminada", motivo: "falha", total: null, count: null });
        expect(urls).toHaveLength(2);
        const ok = await chamar(detalhe, entrada, () => [{ id: "7989" }]);
        expect(ok).toMatchObject({ existencia: "confirmada", total: 0, count: 0 });
        expect(urls).toEqual(["/adm-dadosabertos/api/v1/contratacoes/" + tipo]);
        await chamar(detalhe, entrada);
        expect(urls).toEqual([]);
      },
    );

    it("uma chave composta não comprova a existência do pai", async () => {
      const s = await chamar(detalhe, args, u => u.pathname.endsWith("/itens") ? [] : [{ id: [7989] }]);
      expect(s).toMatchObject({ existencia: "indeterminada", motivo: "falha", total: null });
    });

    it("preserva a seção válida mesmo com campos monetários ausentes ou nulos", async () => {
      const itens = [{ id: 1 }, { valor_cobrado: null }, { valor_cobrado: "0,00" }];
      const s = await chamar(detalhe, { ...args, secao: "pagamentos" }, () => itens);
      expect(s.itens).toEqual(itens);
      expect(urls).toHaveLength(1);
    });
  });
}

describe("listas que também confirmam o pai", () => {
  const { chamar, urls } = fonteLocal("full", true);
  it.each(["atas_registro_preco", "notas_empenho"])("rejeita coleção inválida em %s antes do cache", async tipo => {
    await expect(chamar("contratacoes_lista", { tipo }, () => [indisponivel])).rejects.toThrow(/fonte oficial/i);
    const s = await chamar(detalhe, { ...args, tipo }, u => u.pathname.endsWith("/itens") ? [] : [{ id: 7989 }]);
    expect(s.existencia).toBe("confirmada");
    expect(urls).toHaveLength(2);
    const lista = await chamar("contratacoes_lista", { tipo });
    expect(lista.registros[0].id).toBe(7989);
    expect(urls).toEqual([]);
  });
});

it("compara só IDs decimais positivos e seguros", () => {
  for (const id of [true, [1], "1e0", "0x1", 1.1]) expect(contemId([{ id }], 1)).toBe(false);
  expect(contemId([{ id: "1" }], 1)).toBe(true);
});
