import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fonteLocal } from "../support/fonte-local.js";

const args = { ano: 2023, tipo: "atos-concessao", estatisticas: true, agruparPor: "suprido" };
const ato = (codigo_suprido: unknown, valorTotalTransacoes: unknown, codigoAtoConcessao = "X") =>
  ({ codigo_suprido, valorTotalTransacoes, codigoAtoConcessao, regimeEspecial: "N" });
const atos = [ato("1", 0.1), ato(2, 0.3, "Y"), ato(1, 0.2, "Z")];
const nomes = [{ codigo: "1", nome: "A" }, { codigo: 2, nome: "B" }];
const rota = (cadastro: unknown, lista: unknown = atos) => (u: URL) =>
  u.pathname.includes("/atosConcessao/") ? lista : cadastro;
const grupos = (s: any) => s.grupos.map((g: any) => [g.n, g.soma]);

describe("atos e identificação", () => {
  const { chamar, urls } = fonteLocal("full");
  const consultar = (cadastro: unknown, lista: unknown = atos, extra = {}) =>
    chamar("suprimento_fundos", { ...args, ...extra }, rota(cadastro, lista));

  it("dois códigos continuam separados com 503 no cadastro", async () => {
    const s = await consultar(new Response(null, {status: 503}));
    expect([s.total, s.totalGrupos, s.atosSemNome, s.codigosSemNome]).toEqual([3, 2, 3, 2]);
    expect(s.aviso).toMatch(/cadastro.*indisponível/i);
    expect(s.aviso).toMatch(/3.*sem nome/i);
    expect(s.grupos.map((g: any) => g.soma)).toEqual([0.3, 0.3]);
    expect(urls.length).toBe(4);
  });

  it("distingue códigos homônimos e empates com ordem invertida", async () => {
    const homonimos = nomes.map(n => ({ ...n, nome: "A" }));
    const s = await consultar(homonimos);
    expect(s.totalGrupos).toBe(2);
    expect(s.grupos[0].grupo).not.toBe(s.grupos[1].grupo);
    expect(s.aviso).toMatch(/empate/);
    expect(s.grupos).toEqual((await consultar(homonimos.reverse(), [...atos].reverse())).grupos);
    expect(s.atosSemNome).toBe(0);
  });

  it("soma por código, cruza cadastro completo e limita a interpretação do ato", async () => {
    const s = await consultar(nomes);
    expect(grupos(s)).toEqual([[2,0.3],[1,0.3]]);
    expect(s.grupos.map((g: any) => g.grupo)).toEqual(["A","B"]);
    expect(s.aviso).toMatch(/concessão.*não comprova/i);
    expect(s.provenance.field_sources).toHaveLength(2);
  });

  it.each([
    { caso: "vazio", cadastro: [], faltam: 3 },
    { caso: "raiz inválida", cadastro: { erro: "formato" }, faltam: 3 },
    { caso: "parcial", cadastro: nomes.slice(0,1), faltam: 1 },
    { caso: "nome inválido", cadastro: [{ codigo: 2, nome: {} }, nomes[0]], faltam: 1 },
    { caso: "nome branco", cadastro: [{ codigo: 2, nome: " " }, nomes[0]], faltam: 1 },
    { caso: "duas grafias", cadastro: [...nomes,{codigo:2,nome:"C"},nomes[1]], faltam: 1 },
  ])("preserva a lacuna em cadastro $caso", async ({cadastro, faltam}) => {
    const s = await consultar(cadastro);
    expect(s.totalGrupos).toBe(2);
    expect(s.atosSemNome).toBe(faltam);
    expect(s.aviso).toMatch(/sem nome/i);
    expect(JSON.stringify(s.grupos)).not.toContain("[object Object]");
    expect(s.grupos.reduce((n: number,g: any) => n+g.n,0)).toBe(3);
    if (Array.isArray(cadastro)) expect(s.grupos).toEqual((await consultar([...cadastro].reverse())).grupos);
  });

  it("código ausente ou inválido mantém cada ato isolado e separa valor ausente de zero", async () => {
    const s = await consultar(nomes, [ato(null, 0), ato({}, 1), ato("", 2), ato(-1,3), ato("1x",4),
      ato("1",null), ato(1,[]), ato(1," "), ato("1",false), ato(1,5)]);
    expect([s.total, s.totalGrupos, s.atosSemCodigo, s.atosSemNome]).toEqual([10,6,5,5]);
    expect(s.grupos.map((g: any) => g.soma)).toEqual([5,4,3,2,1,0]);
    expect(s.aviso).toMatch(/4 de 10/);
    expect(s.aviso).toMatch(/sem código/i);
  });

  it("filtra antes de contar e usa o cadastro na distribuição", async () => {
    const s = await chamar("suprimento_fundos", { ano:2023,tipo:args.tipo,estatisticas:true,filtro:"Y" }, rota(nomes));
    expect([s.total,s.top[0].suprido,s.top[0].valor]).toEqual([1,"B",0.3]);
    expect(s.aviso).toMatch(/concessão/i);
  });

  it("não produz totais quando falha a leitura principal", async () => {
    await expect(consultar(nomes, new Response(null, {status: 503}))).rejects.toThrow();
    expect(urls.every(u => u.includes("atosConcessao"))).toBe(true);
  });

  it("recusa raiz inválida em vez de contar um ato artificial", async () => {
    await expect(consultar(nomes, { erro: "indisponível" })).rejects.toThrow();
    expect(urls).toHaveLength(1);
  });

  it("recusa envelope de erro dentro da lista principal", async () => {
    await expect(consultar(nomes,[{erro: "falhou"}])).rejects.toThrow();
    expect(urls).toHaveLength(1);
  });

  it("preserva a lista vazia sem buscar nomes", async () => {
    const s = await consultar(nomes,[]);
    expect([s.total,s.totalGrupos,s.grupos.length]).toEqual([0,0,0]);
    expect(urls).toHaveLength(1);
  });

  it("conta todos os grupos antes de cortar nos 50 maiores", async () => {
    const lista = Array.from({length:55},(_,i) => ato(i+1, i));
    const s = await consultar([],lista);
    expect([s.totalGrupos,s.grupos.length,s.grupos[0].soma,s.atosSemNome]).toEqual([55,50,54,55]);
    expect(s.aviso).toMatch(/50.*55/);
    expect(s.aviso).toMatch(/sem nome/);
  });

  it("não converte os elementos vazios dos três atos gravados em rótulo vazio", async () => {
    const l = JSON.parse(readFileSync("tests/contract/fixtures/adm/supridos-atos-concessao.json","utf8"));
    const s = await consultar([],l,{ano:2024,agruparPor:"elementoDespesa"});
    expect(s.grupos[0].n).toBe(3);
    expect(s.grupos[0].grupo).toMatch(/sem elemento/i);
    expect(s.aviso).toMatch(/elemento/i);
    expect(urls).toHaveLength(1);
  });

  it("não replica nem reparte o total de um ato com elementos compostos", async () => {
    const s = await consultar([],atos.map((a,i) => ({ ...a, elementoDespesa: [["E","F"],[{}],["E"]][i] })),{agruparPor:"elementoDespesa"});
    expect(s.grupos.reduce((n:number,g:any)=>n+Math.round(100*g.soma),0)).toBe(60);
    expect(s.grupos.reduce((n:number,g:any)=>n+g.n,0)).toBe(3);
    expect(s.aviso).toMatch(/rateio/i);
    expect(urls).toHaveLength(1);
  });

  it("não estima valores de movimentações", async () => {
    const s = await chamar("suprimento_fundos", { ano:2023,tipo:"movimentacoes",estatisticas:true }, () => [{data:"x"}]);
    expect(s.distribuicao).toBeUndefined();
    expect(s.aviso).toMatch(/estatísticas indisponíveis/i);
    expect(s.aviso).not.toMatch(/não possui valores/i);
  });
});

describe("cache de atos e cadastro", () => {
  const { chamar, urls } = fonteLocal("full",true);
  it("regime usa uma leitura fria e nenhuma quente", async () => {
    for (const n of [1,0]) {
      const s = await chamar("suprimento_fundos",{...args, agruparPor:"regimeEspecial"},rota(nomes));
      expect(s.grupos[0].soma).toBe(0.6);
      expect(urls).toHaveLength(n);
    }
  });
  it.each([true,false])("usa a mesma entrada da lista nas duas ordens (%s)", async primeiro => {
    const lista = { ano:2023, limite:1, pagina:2 };
    const r = rota(nomes);
    for (const arg of primeiro ? [lista,args] : [args,lista]) {
      const s = await chamar("suprimento_fundos",arg,r);
      if (arg===lista) expect([s.total,s.count,s.registros[0].nome]).toEqual([2,1,"B"]);
      expect(urls.filter(u=>!u.includes("atosConcessao")).length).toBe(arg===(primeiro?lista:args)?1:0);
    }
  });
  it("recupera cadastro após falha sem refazer a leitura dos atos", async () => {
    await chamar("suprimento_fundos",args,rota(new Response(null,{status:503})));
    const s = await chamar("suprimento_fundos",args,rota(nomes));
    expect(s.atosSemNome).toBe(0);
    expect(urls).toHaveLength(1);
    expect(urls[0]).not.toMatch(/atosConcessao/);
  });
});
