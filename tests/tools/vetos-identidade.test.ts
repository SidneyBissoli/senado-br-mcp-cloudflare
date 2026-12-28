import { describe, expect, it, vi } from "vitest";
import { classeAnexada } from "../../src/call-shape.js";
import { registerPlenarioTools } from "../../src/tools/plenario.js";
import { captura, fonteLocal } from "../support/fonte-local.js";

const lista = (...codigos: string[]) => ({ Vetos: { Veto: codigos.map(Codigo => ({
  Codigo, Materia: { Sigla: "VET", Numero: Codigo, Ano: "2019" },
})) } });
const resultado = (Codigo: unknown, Situacao = "Mantido") => ({
  Veto: {
    Codigo, Materia: { Codigo: "32" }, MateriaVetada: { Codigo: "21" },
    Dispositivos: { Dispositivo: [{ Codigo: "45", Situacao }] },
  },
});
const outra = { outra: [] };
const ano = 2019;
const apurar = { ano, apuracao: true, limite: 1 };

describe("C05 · validação do veto antes de guardar o resultado", () => {
  const { chamar, urls } = fonteLocal("full", true);

  it.each([outra, lista("1x"), lista("1", "1")])("lista inválida não alimenta nem bloqueia a apuração", async ruim => {
    await expect(chamar("vetos", { ano }, () => ruim)).rejects.toThrow(/fonte/i);
    const r = await chamar("vetos", apurar, u => u.pathname.includes("materia") ? lista("1") : resultado("1"));
    expect(r.vetosApurados).toBe(1);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toBe("/materia/vetos/2019.json");
  });

  it.each([outra, resultado("2"), resultado("1x"), resultado(undefined)])(
    "recusa o detalhe ilegível ou sem identidade e relê a fonte", async ruim => {
      const ler = (x: unknown) => chamar("resultado_veto", { codigo: 1 }, () => x);
      await expect(ler(ruim)).rejects.toThrow(/fonte/i);
      expect((await ler(resultado("1"))).resultado.Codigo).toBe("1");
      expect(urls).toEqual(["/plenario/resultado/veto/1.json"]);
      await ler(outra);
      expect(urls).toHaveLength(0);
    },
  );

  it.each([outra, resultado("2"), resultado("1x"), resultado(undefined)])(
    "preserva os demais vetos, a continuação e a lacuna até a recuperação", async ruim => {
      const ler = (pagina: number, primeiro: unknown) => chamar("vetos", { ...apurar, pagina }, u => {
        if (u.pathname.includes("materia")) return lista("1", "2", "3");
        if (u.pathname.endsWith("/1.json")) return primeiro;
        return u.pathname.endsWith("/2.json") ? resultado("2") : resultado("3", "Nova");
      });
      for (const pagina of [1, 2]) {
        const r = await ler(pagina, ruim);
        expect(r).toMatchObject({ totalVetos: 3, vetosApurados: 2, totaisCompletos: false, naoLidos: ["VET 1/2019"] });
        expect(r.vetos[0].codigo).toBe(pagina + 1);
        expect(r.desfechos).toMatchObject({ naoApreciado: 0, mantido: 1, indeterminado: 1 });
        expect(r.aviso).toMatch(/incompletos/i);
        expect(r.aviso).toMatch(/reinicie/i);
        expect(r.aviso).toMatch(/indeterminado/i);
        expect(r.aviso.includes("pagina=2")).toBe(pagina === 1);
        if (pagina === 2) expect(urls).toEqual(["/plenario/resultado/veto/1.json"]);
      }
      const completa = await ler(1, resultado("1"));
      expect(completa).toMatchObject({ totaisCompletos: true, vetosApurados: 3 });
      expect(completa.desfechos.mantido).toBe(2);
      expect(urls).toEqual(["/plenario/resultado/veto/1.json"]);
    },
  );

  it("não classifica um valor desconhecido de Total como veto parcial", async () => {
    const r = await chamar("vetos", apurar, u => u.pathname.includes("materia")
      ? { Vetos: { Veto: [{ Codigo: "1", Total: "?" }] } } : resultado("1"));
    expect(r).toMatchObject({ vetosTotais: 0, vetosParciais: 0, dispositivosVetosParciais: 0, vetosSemTipo: 1,
      unidadesApuracao: null, dispositivos: { total: 1 } });
    expect(r.sinteseApuracao).toMatch(/1 sem tipo identificado.*indeterminada/);
    expect(r.aviso).toMatch(/sem tipo/);
  });

  it("um veto total vale uma unidade mesmo se não houver dispositivo cadastrado", async () => {
    const r = await chamar("vetos", apurar, u => u.pathname.includes("materia")
      ? { Vetos: { Veto: [{ Codigo: "1", Total: "Sim" }] } } : {});
    expect(r).toMatchObject({ vetosTotais: 1, vetosParciais: 0, dispositivosVetosParciais: 0,
      unidadesApuracao: 1, dispositivos: { total: 0 } });
  });

  it("preserva o objeto vazio conhecido e a lista vazia explícita", async () => {
    const r = await chamar("vetos", apurar, u => u.pathname.includes("materia") ? lista("1", "2")
      : u.pathname.endsWith("/1.json") ? {} : { Veto: { Codigo: "2", Dispositivos: { Dispositivo: [] } } });
    expect(r.totaisCompletos).toBe(true);
    expect(r.desfechos.naoApreciado).toBe(2);
  });

  it.each([["materia", 32], ["dispositivo", 45]] as const)(
    "a chave de %s é distinta do código de veto", async (tipo, codigo) => {
      const r = await chamar("resultado_veto", { tipo, codigo }, () => resultado("1"));
      expect(r.resultado.Codigo).toBe("1");
      expect(urls).toEqual(["/plenario/resultado/veto/" + tipo + "/" + codigo + ".json"]);
    },
  );
});

describe("Luna · número público e código interno do veto", () => {
  const { chamar, recusar, urls } = fonteLocal("full", true);
  const VET = { numero: 60, ano };
  const codigo = 12985;
  const captura2019 = new Map(captura("vetos-2019-apuracao").interacoes.map(i => [i.url, i.json]));
  const fonte = (u: URL) => captura2019.get(u.href);
  const item = (Ano: number, Codigo?: number) => ({ Codigo, Materia: { Sigla: "VET", Numero: "60", Ano } });
  const detalhe = (Ano: number, Codigo: number) => ({
    Veto: { ...resultado(Codigo).Veto, ...item(Ano, Codigo) },
  });

  it("resolve apenas o veto pedido, comprova as duas fontes e conserva a identidade na continuação", async () => {
    const a = await chamar("resultado_veto", { ...VET, limite: 4 }, fonte);
    expect(urls).toEqual(["/materia/vetos/2019.json", "/plenario/resultado/veto/12985.json"]);
    expect(a).toMatchObject({ codigo, tipo: "veto", identificacao: "VET 60/2019", limite: 4, count: 4,
      total: 7, unidade: "dispositivos", pagina: 1, proximaPagina: 2 });
    expect(a.provenance.source_url).toMatch(/resultado\/veto\/12985.json$/);
    expect(a.provenance.field_sources[0].source_url).toMatch(/materia\/vetos\/2019.json$/);
    expect(a.argumentosProximaPagina).toEqual({ ...VET, codigo, tipo: "veto", limite: 4, pagina: 2 });
    const b = await chamar("resultado_veto", a.argumentosProximaPagina, fonte);
    expect(urls).toEqual([]);
    expect(b).toMatchObject({ codigo, count: 3, limite: 4, total: 7, pagina: 2, argumentosProximaPagina: null });
    const itens = [a, b].flatMap(p => p.resultado.Veto.Dispositivos.Dispositivo);
    expect(itens.map(d => d.Situacao)).toEqual(Array(7).fill("Mantido"));
    const c = await chamar("resultado_veto", { codigo }, fonte);
    expect(urls).toEqual(["/plenario/resultado/veto/12985.json"]);
    expect(c.identificacao).toBe(a.identificacao);
    expect(itens).toEqual(c.resultado.Veto.Dispositivos.Dispositivo);
  });

  it("recusa identificação incompleta ou ambígua antes de ler o detalhe", async () => {
    await recusar("resultado_veto", {}, /codigo.*numero e ano/);
    for (const args of [{ numero: 60 }, { ano }, { tipo: "materia", codigo, ...VET }, { tipo: "dispositivo", ...VET }]) {
      await recusar("resultado_veto", args, /numero e ano/);
    }
    await expect(chamar("resultado_veto", { codigo: 60, ...VET }, fonte)).rejects.toThrow(/Conflito/);
    expect(urls).toEqual(["/materia/vetos/2019.json"]);
  });

  it("não reinterpreta codigo=60 como um número público", async () => {
    const r = await chamar("resultado_veto", { codigo: 60 }, () => detalhe(2020, 60));
    expect(urls).toEqual(["/plenario/resultado/veto/60.json"]);
    expect(r).toMatchObject({ codigo: 60, identificacao: "VET 60/2020" });
  });

  it("distingue números iguais de anos diferentes sem misturar os caches", async () => {
    for (const [ano, codigo] of [[2019, 12985], [2020, 99999]]) {
      const r = await chamar("resultado_veto", { numero: 60, ano }, u => u.pathname.includes("materia")
        ? { Vetos: { Veto: [item(ano, codigo)] } } : detalhe(ano, codigo));
      expect(urls).toEqual([`/materia/vetos/${ano}.json`, `/plenario/resultado/veto/${codigo}.json`]);
      expect(r).toMatchObject({ codigo, identificacao: `VET 60/${ano}` });
    }
  });

  it.each([
    { dados: [item(2020, codigo)], motivo: /não encontrada/ },
    { dados: [item(ano)], motivo: /inequívoco/ },
    { dados: [item(ano, codigo), item(ano, 12986)], motivo: /inequívoco/ },
  ])("não escolhe um resultado sem uma correspondência única na lista anual", async ({ dados, motivo }) => {
    await expect(chamar("resultado_veto", VET, () => ({ Vetos: { Veto: dados } }))).rejects.toThrow(motivo);
    expect(urls).toEqual(["/materia/vetos/2019.json"]);
  });

  it("recusa detalhe com mesmo código e ano divergente antes de guardá-lo", async () => {
    await expect(chamar("resultado_veto", VET, u => u.pathname.includes("materia")
      ? fonte(u) : detalhe(2020, codigo))).rejects.toThrow(/divergente/);
    const r = await chamar("resultado_veto", VET, fonte);
    expect(urls).toEqual(["/plenario/resultado/veto/12985.json"]);
    expect(r.total).toBe(7);
  });
});

describe("C05 · classe da falha na telemetria", () => {
  fonteLocal("full", true);
  it.each(["senado_resultado_veto", "senado_vetos"])("%s registra identidade divergente como falha da fonte", async nome => {
    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    registerPlenarioTools({
      tool: (n: string, _d: string, _s: unknown, cb: any) => handlers.set(n, cb),
    } as never, "https://legis.senado.leg.br/dadosabertos");
    vi.stubGlobal("fetch", async (url: string) =>
      Response.json(String(url).includes("materia") ? lista("1") : resultado("2")));
    const r = await handlers.get(nome)!(nome === "senado_vetos" ? apurar : { codigo: 1 });
    expect(r).toMatchObject({ isError: true });
    expect(classeAnexada(r)).toBe("fonte");
  });
});
