import { it, expect } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const { chamar, urls } = fonteLocal("full", true);

it.each(["emendas", "prazos"])("relê %s após campo ausente, coleção inválida e código inseguro", async secao => {
  const filtros = { idProcesso: 8386303, codigoColegiado: 34, ...(secao === "prazos" ? { idTipoPrazo: 2 } : {}) };
  const args = { secao, ...filtros };
  for (const invalido of [[{ idProcesso: filtros.idProcesso }], null, [{ ...filtros, codigoColegiado: "9007199254740993" }]]) {
    await expect(chamar("processo_detalhe", args, () => invalido)).rejects.toThrow(/fonte/);
    expect(urls).toHaveLength(1);
  }
  const s = await chamar("processo_detalhe", args, () => [{ ...filtros, id: 11 }]);
  expect(urls).toHaveLength(1);
  expect(s.total).toBe(1);
  const deNovo = await chamar("processo_detalhe", args);
  expect(urls).toHaveLength(0);
  expect(deNovo.itens).toEqual(s.itens);
});
