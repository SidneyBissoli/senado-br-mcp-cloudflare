import { describe, expect, it } from "vitest";
import { parseItemPauta } from "../../src/tools/comissoes.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const codigoReuniao = 12078;
const sigla = "CCJ";
const reuniao = (codigo: unknown) => ({ codigo, descricao: "Reunião", colegiadoCriador: { sigla } });
const detalhe = () => ({ reuniao: reuniao(codigoReuniao) });

describe("C01 — chaves independentes da pauta", () => {
  it.each(["158930x", "-1", "8.5", "1e3", "9007199254740993", 1.2, ["7"], null, undefined].map(valor => ({ valor })))(
    "não inventa uma ligação a partir de $valor", ({ valor }) => {
      expect(parseItemPauta({ doma: { codigoMateria: valor, idProcesso: "8503515" } }))
        .toMatchObject({ codigoMateria: null, idProcesso: 8503515 });
      expect(parseItemPauta({ doma: { codigoMateria: 158930, idProcesso: valor } }))
        .toMatchObject({ codigoMateria: 158930, idProcesso: null });
    },
  );
});

describe.each(["full", "openai-app"] as const)("C01 e C04 — reunião em %s", perfil => {
  const { chamar, urls } = fonteLocal(perfil, true);
  const ler = (resposta: unknown) => chamar("reuniao_comissao", { codigoReuniao }, () => resposta);

  it.each(["12078.5", "1e3", "0x10", 1.2, ["12078"]].map(codigo => ({ codigo })))("recusa a chave de agenda $codigo antes do detalhe", async ({ codigo }) => {
    await expect(chamar("reuniao_comissao", { sigla, data: "20231107" }, u => u.pathname.includes("agenda")
      ? { AgendaReuniao: { reunioes: { reuniao: [reuniao(codigo)] } } } : detalhe())).rejects.toThrow(/estrutura/i);
    expect(urls).toEqual(["/comissao/agenda/20231107.json"]);
  });

  it.each([{}, { reuniao: { codigo: codigoReuniao } }, { reuniao: reuniao(12079) }, { reuniao: reuniao(["12078"]) }])(
    "permite reler após detalhe inválido %j", async resposta => {
      await expect(ler(resposta)).rejects.toThrow(/estrutura/i);
      expect((await ler(detalhe())).codigo).toBe(codigoReuniao);
      expect(urls).toEqual(["/comissao/reuniao/12078.json"]);
      expect((await ler({})).codigo).toBe(codigoReuniao);
      expect(urls).toEqual([]);
    },
  );

  it("a ausência de uma chave não apaga a outra nem o resultado integral", async () => {
    const r = corpo("reuniao_comissao-12078");
    delete r.DetalheReuniao.reuniao.partes.itens.doma.codigoMateria;
    const s = await chamar("reuniao_comissao", { codigoReuniao, incluirTextoResultado: true }, () => r);
    expect(s.partes[0].itens[0]).toMatchObject({
      codigoMateria: null, idProcesso: 8503515, textoResultado: expect.stringMatching(/substitutivo/i),
    });
  });
});
