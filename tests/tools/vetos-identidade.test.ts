import { describe, expect, it, vi } from "vitest";
import { classeAnexada } from "../../src/call-shape.js";
import { registerPlenarioTools } from "../../src/tools/plenario.js";
import { fonteLocal } from "../support/fonte-local.js";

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
    expect(r).toMatchObject({ vetosTotais: 0, dispositivosVetosParciais: 0, vetosSemTipo: 1,
      unidadesApuracao: null, dispositivos: { total: 1 } });
    expect(r.aviso).toMatch(/sem tipo/);
  });

  it("um veto total vale uma unidade mesmo se não houver dispositivo cadastrado", async () => {
    const r = await chamar("vetos", apurar, u => u.pathname.includes("materia")
      ? { Vetos: { Veto: [{ Codigo: "1", Total: "Sim" }] } } : {});
    expect(r).toMatchObject({ vetosTotais: 1, dispositivosVetosParciais: 0,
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
