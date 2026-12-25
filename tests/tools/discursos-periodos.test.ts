import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerDiscursosTools } from "../../src/tools/discursos.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";
import { upstreamIo } from "../../src/throttle/upstream.js";

const callbacks = new Map<string, (p: Record<string, unknown>) => Promise<any>>();
registerDiscursosTools({ tool: (n: string, _d: string, _s: unknown, cb: any) => callbacks.set(n, cb) } as never,
  "https://legis.senado.leg.br/dadosabertos");

const lidas = new Set<string>();
let falha: RegExp;
let vazio: boolean;
beforeEach(() => {
  _resetStore();
  lidas.clear();
  falha = /20231001|20220101/;
  vazio = false;
  vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
  vi.spyOn(upstreamIo, "sleep").mockResolvedValue(undefined);
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    if (falha.test(url)) return new Response("", { status: 500 });
    lidas.add(url);
    const Pronunciamento = vazio ? [] : ["1", "2"].map(CodigoPronunciamento => ({ CodigoPronunciamento }));
    return Response.json(url.includes("/senador/")
      ? { DiscursosParlamentar: { Parlamentar: { Pronunciamentos: { Pronunciamento } } } }
      : { DiscursosSessao: { Sessoes: { Sessao: [{ Pronunciamentos: { Pronunciamento } }] } } });
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); _resetStore(); });

for (const nome of ["plenario", "senador"]) {
  const senador = nome === "senador";
  const chamar = (pagina: number, estender = false) => callbacks.get("senado_discursos_" + nome)!({
    ...(senador ? { codigoSenador: 5672, casa: "SF", dataInicio: "20220101", dataFim: estender ? "20241231" : "20231231" }
      : { dataInicio: "20231001", dataFim: estender ? "20231231" : "20231130" }), limite: 1, pagina,
  });
  const lacuna = senador ? "2022-01-01/2022-12-31" : "2023-10-01/2023-10-31";
  const lido = senador ? "2023-01-01/2023-12-31" : "2023-11-01/2023-11-30";

  it(nome + " conserva lacuna, total parcial, continuação e última página", async () => {
    const paginas = [];
    for (const numero of [1, 2, 3]) {
      const r = await chamar(numero);
      const s = r.structuredContent;
      expect(s.total).toBe(2);
      expect(s.periodosNaoLidos).toEqual([lacuna]);
      expect(s.aviso).toMatch(/FORA/);
      expect(s.aviso).toMatch(/total parcial/i);
      expect(s.aviso.includes("pagina=2")).toBe(numero === 1);
      expect(JSON.parse(r.content[0].text.split("\n\n")[0]).aviso).toBe(s.aviso);
      paginas.push(s.discursos.map((d: any) => d.codigo));
    }
    expect(paginas).toEqual([["1"], ["2"], []]);
  });

  it(nome + " cita a origem realmente lida com seus parâmetros", async () => {
    const s = (await chamar(1)).structuredContent;
    expect([...lidas]).toEqual([s.provenance.source_url]);
    expect(s.provenance.data_vintage).toBe(lido);
    expect(s.periodosLidos).toEqual([lido]);
  });

  it(nome + " cita também as demais fatias e exclui a falha intermediária", async () => {
    falha = /20231101|20230101/;
    const s = (await chamar(1, true)).structuredContent;
    const prov = s.provenance;
    expect(s.total).toBe(4);
    expect(lidas.size).toBe(2);
    expect(new Set([prov.source_url, ...prov.field_sources.map((f: any) => f.source_url)])).toEqual(lidas);
    expect(s.periodosLidos).toHaveLength(2);
  });

  it(nome + " zero em uma parte não nega resultados na outra", async () => {
    vazio = true;
    const s = (await chamar(1)).structuredContent;
    expect(s.total).toBe(0);
    expect(s.aviso).toMatch(/total parcial/i);
    expect(s.aviso).not.toContain("pagina=");
  });

  it(nome + " sem falha conserva paginação e identifica as duas leituras", async () => {
    falha = /nunca/;
    const s = (await chamar(1)).structuredContent;
    expect(s.total).toBe(4);
    expect(s.aviso).toContain("pagina=2");
    expect(s.periodosNaoLidos).toBeUndefined();
    expect(s.periodosLidos).toHaveLength(2);
  });

  it(nome + " a falha de todas as fatias é erro", async () => {
    falha = /./;
    expect((await chamar(1)).isError).toBe(true);
  });
}
