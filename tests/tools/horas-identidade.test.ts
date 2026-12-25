import { expect, it } from "vitest";
import { captura, corpo, fonteLocal } from "../support/fonte-local.js";
import { fundirLinhasRepartidas } from "../../src/tools/servidores.js";

const { chamar } = fonteLocal("full");
const mes = { ano: 2025, mes: 1, estatisticas: true, agruparPor: "nome" };
const linha = (sequencial: unknown, nome = "A", valorTotal = "0,10", prestacao = "12/2024") =>
  ({ sequencial, nome, valorTotal, mes_ano_prestacao: prestacao, mes_ano_pagamento: "01/2025" });
const consultar = (lista: unknown[], quer = {}) => chamar("horas_extras", { ...mes, ...quer }, () => lista);
const ranking = (s: any) => s.grupos.map((g: any) => [g.n, g.soma]);

it("recompõe janeiro antes de separar registros homônimos, sem divulgar a chave", async () => {
  const l = corpo("horas_extras-2025-01-estatisticas");
  const { linhas, fundidas } = fundirLinhasRepartidas(l);
  expect([l.length, fundidas, linhas.length, new Set(linhas.map(h => h.sequencial)).size,
    new Set(linhas.map(h => h.nome)).size]).toEqual([389, 7, 382, 369, 368]);
  const s = await consultar(l);
  expect([s.total, s.totalGrupos, s.valorTotal, s.linhasRepartidasFundidas]).toEqual([382, 369, 750900.85, 7]);
  expect(s.grupos.length).toBe(50);
  expect(s.aviso).toMatch(/50.*369/);
  expect(s.aviso).toMatch(/pessoas/);
  expect(JSON.stringify(s)).not.toMatch(/sequencial|chaveInterna/i);
  expect(ranking(await consultar([...l].reverse()))).toEqual(ranking(s));
});

it("reúne parcelas, soma competências na chave do mês e distingue nomes iguais", async () => {
  const l = [linha(101), linha(101), linha(101, "A", "0,20", "11/2024"), linha(102, "A", "0,40"), linha(103,"B","1,01")];
  const s = await consultar(l, { nome: "a" });
  expect(s.valorTotal).toBe(0.7);
  expect(ranking(s)).toEqual([[1, 0.4], [2, 0.3]]);
  expect(new Set(s.grupos.map((g: any) => g.grupo)).size).toBe(2);
  expect(s.grupos).toEqual((await consultar(l.reverse(), { nome: "a" })).grupos);
  expect(s.aviso).toMatch(/pagamento/i);
});

it("mantém o empate em centavos e desempata de forma reproduzível", async () => {
  const l = [linha(1,"B"), linha(1,"B","0,20"), linha(2,"A","0,30")];
  const s = await consultar(l);
  expect(s.grupos.map((g: any) => g.grupo)).toEqual(["A", "B"]);
  expect(s.grupos).toEqual((await consultar(l.reverse())).grupos);
  expect(s.aviso).toMatch(/empate/i);
});

it("grafias divergentes numa chave não escolhem uma pessoa pela posição da linha", async () => {
  const l = [linha(1,"A"), linha(1,"B","0,20")];
  const s = await consultar(l);
  expect(ranking(s)).toEqual([[2, 0.3]]);
  expect(s.grupos[0].grupo).toMatch(/divergent/i);
  expect(s.grupos).toEqual((await consultar(l.reverse())).grupos);
  expect(s.aviso).toMatch(/divergent/i);
});

it("a recomposição de parcelas com grafias divergentes independe da ordem", async () => {
  const l = [linha(1,"A"), linha(1,"B")];
  const s = await consultar(l);
  expect(ranking(s)).toEqual([[1, 0.1]]);
  expect(s.grupos).toEqual((await consultar(l.reverse())).grupos);
  expect(s.grupos[0].grupo).not.toMatch(/^[AB]$/);
});

it.each([null, "", 0, -1, "x", {}, 1.2])("não funde nem atribui pagamentos sem chave válida (%#)", async id => {
  const s = await consultar([linha(id), linha(id), linha(1)]);
  expect(s.totalGrupos).toBe(3);
  expect(s.pagamentosSemChave).toBe(2);
  expect(s.aviso).toMatch(/sem chave/i);
  expect(s.valorTotal).toBe(0.3);
});

it("não vaza chaves nas páginas, nos detalhes filtrados nem nos extremos", async () => {
  const l = [linha(123456789), linha(987654321, "A","2,04")];
  for (const pagina of [1, 2, 3]) {
    const s = await chamar("horas_extras", { ano: 2025, mes: 1, nome: "A", limite: 1, pagina }, () => l);
    expect([s.total,s.count,s.valorTotal]).toEqual([2,+(pagina < 3),2.14]);
    expect(JSON.stringify(s)).not.toMatch(/sequencial|chaveInterna|123456789|987654321/);
  }
  const s = await chamar("horas_extras", { ano: 2025, mes: 1, estatisticas: true }, () => l);
  expect(JSON.stringify(s)).not.toMatch(/sequencial|chaveInterna|123456789|987654321/);
});

it("preserva a unidade da série e explicita a agregação anual por grafia", async () => {
  const gravada = captura("horas_extras-2021-serie").interacoes;
  const rota = (u: URL) => gravada.find(r => r.url === u.href)!.json;
  const serie = await chamar("horas_extras", { ano: 2021 }, rota);
  expect([serie.servidores,serie.valorTotal]).toEqual([364,5701869.99]);
  expect(serie.unidadeServidores).toMatch(/nomes distintos/i);
  const s = await chamar("horas_extras", { ano: 2021, estatisticas: true, agruparPor: "nome" }, rota);
  expect([s.totalGrupos,s.valorTotal]).toEqual([364,5701869.99]);
  expect(s.agrupadoPorRotulo).toMatch(/nome/);
  expect(s.aviso).toMatch(/homônimos/);
  expect(s.aviso).toMatch(/50.*364/);
});

it("preserva a ressalva de cobertura junto ao aviso de homônimos no ano", async () => {
  const s = await chamar("horas_extras", { ano: 2021, estatisticas: true, agruparPor: "nome" },
    u => u.pathname.endsWith("/1") ? [linha(1),linha(2)] : new Response(null, {status: 404}));
  expect(s.totalGrupos).toBe(1);
  expect(s.aviso).toMatch(/cobertura.*homônimos/i);
});

it("ordena as competências pela soma em centavos, mesmo invertendo as linhas", async () => {
  const l = [linha(1), linha(2,"B","0,20"), linha(3,"C","0,30","10/2024")];
  const criterio = { agruparPor: "competencia" };
  const s = await consultar(l, criterio);
  expect(ranking(s)).toEqual([[1, 0.3], [2, 0.3]]);
  expect(s.grupos).toEqual((await consultar(l.reverse(), criterio)).grupos);
});
