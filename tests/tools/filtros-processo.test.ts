import { expect, it } from "vitest";
import amostra from "../contract/fixtures/v3/processo-emenda.json?raw";
import { fonteLocal } from "../support/fonte-local.js";

const { chamar, recusar, urls } = fonteLocal("full");
const idProcesso = 8386303, codigoColegiado = 34, idTipoPrazo = 2;
const nome = "processo_detalhe";
const [original] = JSON.parse(amostra);

it("conserva os identificadores da emenda mesmo sem filtro por colegiado", async () => {
  const s = await chamar(nome, { secao: "emendas", idProcesso }, () => [original]);
  expect(s.itens[0]).toMatchObject({ id: 9569276, idDocumentoEmenda: 9569274, idProcesso, codigoColegiado });
});

it.each(["emendas", "prazos"])("confere o recorte antes da paginação em %s", async secao => {
  const prazo = secao === "prazos";
  const filtro = { idProcesso, codigoColegiado, ...(prazo ? { idTipoPrazo } : {}) };
  const item = prazo ? { ...filtro, id: 9 } : original;
  const dados = [{ ...item, idProcesso: 8503515 }, { ...item, codigoColegiado: 35 },
    ...(prazo ? [{ ...item, idTipoPrazo: 3 }] : []), item, { ...item, id: 11 }];
  for (const pagina of [1, 2, 3]) {
    const args = { secao, ...filtro, limite: 1, pagina };
    const s = await chamar(nome, args, () => dados);
    const url = new URL(urls[0], "https://teste.invalid");
    for (const [k,v] of Object.entries(filtro)) expect(url.searchParams.get(k)).toBe(String(v));
    expect(s.provenance.source_url).toContain(url.pathname + url.search);
    expect(s.total).toBe(2);
    expect(s.itens.map((i: any) => i.id)).toEqual([item.id, 11].slice(pagina - 1, pagina));
    const remoto = await chamar(nome, args, () => dados.slice(-2));
    expect(remoto.itens).toEqual(s.itens);
  }
});

it("identifica o recorte vigente de prazos quando há apenas filtros de tipo e colegiado", async () => {
  const s = await chamar(nome, { secao: "prazos", idTipoPrazo, codigoColegiado }, () => []);
  expect(urls[0]).toContain("dataReferencia=");
  expect(s.aviso).toMatch(/prazos vigentes/);
});

it("evita um zero quando falta a chave necessária para conferir o recorte", async () => {
  await expect(chamar(nome, { secao: "emendas", idProcesso, codigoColegiado }, () => [{ idProcesso }]))
    .rejects.toThrow(/conferir.*codigoColegiado/);
});

it("recusa combinações de seções antes da saída", async () => {
  for (const secao of ["emendas", "relatorias"]) {
    await recusar(nome, { secao, idProcesso, idTipoPrazo }, /idTipoPrazo/);
  }
  await recusar(nome, { secao: "prazos", codigoParlamentarAutor: 1 }, /codigoParlamentarAutor/);
  await recusar(nome, { secao: "emendas", codigoParlamentar: 1 }, /codigoParlamentarAutor/);
});
