import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { lerGravacao } from "../support/gravacao.js";

const amostra = lerGravacao("tests/fixtures/tools/ecidadania_sugerir_tema_enquete")!;
afterEach(() => vi.unstubAllGlobals());
async function pedir(falha: string, copia?: string, vazio = false) {
  const l = linhasDeExemplo();
  if (copia === "ideias") delete l["consultas/consultas"];
  if (copia === "consultas") delete l["ideias/ideias"];
  const db = copia ? bancoC3(l) : null;
  vi.stubGlobal("fetch", async (url: string) => {
    const conjunto = String(url).endsWith("materia") ? "consultas" : "ideias";
    if (falha === conjunto || falha === "ambas") return new Response("origem recusada", { status: 403 });
    return Response.json(vazio ? [] : amostra.interacoes.find(i => i.url === String(url))!.json);
  });
  const c = await conectarComoCliente(createServer(db ? { ECIDADANIA_DB: d1De(db) } as never : {} as never));
  try {
    await c.listTools();
    const r = await c.callTool({ name: "senado_ecidadania_sugerir_tema_enquete", arguments: { criterios: { minimoParticipacao: 0 } } });
    if (falha === "ambas") {
      expect(r.isError).toBe(true);
      expect((r.content as any)[0].text).toContain("403");
      return;
    }
    expect(r.isError).not.toBe(true);
    const s = r.structuredContent as Record<string, any>;
    const { provenance, attribution, ...dados } = s;
    expect(JSON.parse((r.content as any)[0].text)).toEqual(dados);
    return s;
  } finally { await c.close(); db?.close(); }
}

for (const [falha, ok] of [["consultas", "ideias"], ["ideias", "consultas"]]) {
  for (const copia of [false, true]) {
    it("P07 conserva somente " + ok + " se falhar " + falha + ", cópia=" + copia, async () => {
      const s = (await pedir(falha, copia ? ok : undefined))!;
      expect(s.baseDosTotais[falha]).toMatchObject({ fonte: "indisponivel", analisados: null, qualificados: null, atualizadoEm: null, retryable: false });
      expect(s.meta[falha]).toBeNull();
      expect(s.aviso).toMatch(/parcial/i);
      expect(s.aviso).toContain(falha);
      expect(s.aviso).toContain("403");
      expect(s.totalAnalisados).toBe(copia ? 1 : 5);
      expect(s.totalQualificados).toBe(s.baseDosTotais[ok].qualificados);
      expect(s.count).toBeGreaterThan(0);
      expect(s.sugestoes.every((x: any) => x.tipo + "s" === ok)).toBe(true);
      expect(s.provenance.field_sources.map((x: any) => x.dataset_id)).toEqual([ok]);
      expect(s.provenance.source_url).toBe(s.provenance.field_sources[0].source_url);
      expect(Date.parse(s.provenance.retrieved_at)).toBe(Math.floor(Date.parse(s.baseDosTotais[ok].atualizadoEm) / 1000) * 1000);
    });
  }
}
it("P07 distingue fonte vazia de origem indisponível", async () => {
  const s = (await pedir("consultas", undefined, true))!;
  expect(s.totalAnalisados).toBe(0);
  expect(s.baseDosTotais.ideias.analisados).toBe(0);
  expect(s.baseDosTotais.consultas.analisados).toBeNull();
  expect(s.aviso).toMatch(/indispon/i);
});
it("P07 mantém o erro quando as duas fontes falham", async () => { await pedir("ambas"); });
it("P07 nomeia os dois endpoints dos destaques e as bases dos totais", async () => {
  const s = (await pedir(""))!;
  expect(s.totalQualificados).toBe(6);
  expect(s.provenance.field_sources.map((x: any) => x.source_url.split("/").at(-1))).toEqual(["restcolecaomaismateria", "restcolecaomaisideia"]);
  for (const f of s.provenance.field_sources) expect(f.fields).toContain("baseDosTotais");
});
