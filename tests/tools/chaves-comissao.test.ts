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

describe.each(["full", "openai-app"] as const)("C02 — vínculo da composição em %s", perfil => {
  const { chamar, urls } = fonteLocal(perfil, true);
  const args = { sigla: "PLEN", casa: "SF", secao: "membros" };
  const identificacao = { CodigoComissao: "1998", SiglaComissao: "PLEN", SiglaCasaComissao: "SF" };
  const ler = (identidade: unknown, raiz = "ComposicaoAtivaComissaoSf") => chamar("obter_comissao", args, u =>
    u.pathname.includes("/lista/") ? corpo("listar_comissoes-permanente") : {
      [raiz]: { ComposicaoComissao: { IdentificacaoComissao: identidade, Membros: { Membro: [] } } },
    });

  it.each([
    { CodigoComissao: "1999" }, { CodigoComissao: "1998x" }, { SiglaComissao: "CCJ" }, { SiglaCasaComissao: "CN" },
  ])("recusa composição divergente %j e permite reler", async conflito => {
    await expect(ler([{ ...identificacao, ...conflito }])).rejects.toThrow(/composição|comissão/i);
    expect((await ler([identificacao])).count).toBe(0);
    expect(urls).toEqual(["/composicao/comissao/1998.json?ativas=S"]);
    expect((await ler([])).count).toBe(0);
    expect(urls).toEqual([]);
  });

  it("mesmo sem filtro de Casa confere a composição com o cadastro e conserva os códigos válidos", async () => {
    const consultar = (casa?: string) => chamar("obter_comissao", { sigla, secao: "membros" }, u =>
      u.pathname.includes("/lista/") ? corpo("listar_comissoes-permanente") : {
        ComposicaoAtivaComissaoSf: { ComposicaoComissao: {
          IdentificacaoComissao: casa ? { SiglaCasaComissao: casa } : undefined,
          Membros: { Membro: [{ CodigoMembro: "221x" }, { CodigoParlamentar: "222" }] },
        } },
      });
    await expect(consultar("CN")).rejects.toThrow(/composição/i);
    expect((await consultar()).membros).toMatchObject([{ codigo: null }, { codigo: 222 }]);
    expect(urls).toEqual(["/composicao/comissao/34.json?ativas=S"]);
  });

  it.each(["ComposicaoAtivaComissaoSf", "UltimaComposicaoComissaoSf"])("mantém a forma singular em %s", async raiz => {
    expect((await ler(identificacao, raiz)).count).toBe(0);
  });
});
