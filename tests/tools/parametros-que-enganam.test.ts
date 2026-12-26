/**
 * Varredura de lacunas de 30/11/2026, padrão (c): parâmetro que caía em silêncio (ou filtro que zerava
 * em silêncio) e fazia a resposta parecer certa.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "@modelcontextprotocol/client";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { filtroForaDaSecao } from "../../src/tools/processos.js";
import { avisoCargoSemResultado, cargoCasa } from "../../src/tools/servidores.js";

describe("filtroForaDaSecao (senado_processo_detalhe)", () => {
  it("relator em emendas: recusa e nomeia codigoParlamentarAutor", () => {
    const m = filtroForaDaSecao("emendas", { idProcesso: 1, codigoParlamentar: 5672 });
    expect(m).toContain("codigoParlamentarAutor");
    expect(m).toContain("RELATOR");
  });
  it("autor em relatorias: recusa e nomeia codigoParlamentar", () => {
    expect(filtroForaDaSecao("relatorias", { codigoParlamentarAutor: 5672 })).toContain("`codigoParlamentar` (o RELATOR)");
  });
  it("filtro de outra seção em prazos: recusa dizendo onde ele vale", () => {
    expect(filtroForaDaSecao("prazos", { codigoParlamentar: 34 })).toContain("`codigoParlamentar` (só em secao=relatorias)");
  });
  it("filtros da própria seção passam", () => {
    expect(filtroForaDaSecao("emendas", { idProcesso: 1, codigoParlamentarAutor: 5672, dataInicio: "20230101" })).toBeNull();
    expect(filtroForaDaSecao("relatorias", { codigoParlamentar: 1, codigoColegiado: 34, dataReferencia: "20230101" })).toBeNull();
    expect(filtroForaDaSecao("prazos", { dataReferencia: "20230101" })).toBeNull();
  });
});

describe("a recusa chega ao cliente antes de qualquer ida à fonte", () => {
  let client: Client;
  beforeAll(async () => {
    client = await conectarComoCliente(createServer({} as never));
    await client.listTools();
  });
  afterAll(async () => {
    await client.close();
  });
  it("secao=emendas com codigoParlamentar é isError com a correção", async () => {
    const r = await client.callTool({
      name: "senado_processo_detalhe",
      arguments: { secao: "emendas", idProcesso: 8503515, codigoParlamentar: 5672 },
    });
    expect(r.isError).toBe(true);
    const texto = (r.content as Array<{ text?: string }>).map((c) => c.text ?? "").join(" ");
    expect(texto).toContain("codigoParlamentarAutor");
  });
});

describe("cargoCasa / avisoCargoSemResultado (senado_servidores)", () => {
  const tl = { cargo: { nome: "ANALISTA DE PROCESSO LEGISLATIVO" }, categoria: { codigo: "TL", nome: "TECNICO LEGISLATIVO" }, especialidade: "ANALISTA DE PROCESSO LEGISLATIVO" };
  it("a carreira (categoria) casa, sem acento e sem caixa", () => {
    expect(cargoCasa(tl, "técnico legislativo")).toBe(true);
  });
  it("o cargo e a especialidade continuam casando", () => {
    expect(cargoCasa(tl, "processo legislativo")).toBe(true);
    expect(cargoCasa(tl, "policial")).toBe(false);
  });
  it("zero resultado diz que vazio não é ausência e lista as categorias", () => {
    const a = avisoCargoSemResultado("tecnico judiciario", [tl, tl, { categoria: { nome: "ANALISTA LEGISLATIVO" } }]);
    expect(a).toContain("NÃO significa");
    expect(a).toContain("TECNICO LEGISLATIVO (2)");
  });
});
