import { criarClienteDeTeste } from "@sbissoli/mcp-tool-tests/cliente";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captura, fonteLocal } from "../support/fonte-local.js";
import { parseInformesTramitacao, parseProcessoDetalhe as materia } from "../../src/tools/materias.js";
import { parseProcessoDetalhe as processo } from "../../src/tools/processos.js";
import { _resetStore, l0Set, MAX_L0_ENTRIES } from "../../src/cache/l0-memory.js";

const gravacao = captura("obter_materia-158930");
const pec: any = gravacao.interacoes[2].json;
const caminho = "/processo/8503515.json";
const historico = { codigoMateria: 158930, secao: "tramitacao", limite: 100 };
function fonte(url: URL) {
  const r = gravacao.interacoes.find(x => new URL(x.url).pathname === url.pathname);
  if (!r) throw Error("caminho inesperado");
  return r.json;
}
afterEach(() => vi.useRealTimers());

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar, urls } = fonteLocal(perfil, true);
  for (const inicio of ["detalhe", "tramitacao"]) it("preserva os 176 informes e as projeções desde " + inicio, async () => {
    const ler = (secao: string, pagina = 1) => chamar("obter_materia", { ...historico, secao, pagina }, fonte);
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = Date.now();
    const a = await ler(inicio);
    expect(urls.filter(u => u === caminho)).toHaveLength(1);
    vi.setSystemTime(t + 1500);
    const b = await ler(inicio === "detalhe" ? "tramitacao" : "detalhe");
    expect(urls).not.toContain(caminho);
    const [m, tr] = inicio === "detalhe" ? [a, b] : [b, a];
    const fonteDetalhe = m.provenance.field_sources.find((x: any) => x.source_url.endsWith("/processo/8503515"));
    expect(m).toMatchObject(JSON.parse(JSON.stringify(materia(pec))));
    expect(m.relator.nome).toBeTruthy();
    expect(m.ementa).toBeTruthy();
    expect(tr.provenance.source_url).toBe(fonteDetalhe.source_url);
    expect(tr.provenance.retrieved_at).toBe(fonteDetalhe.retrieved_at);
    const anteriores = await ler("tramitacao", 2);
    expect(urls).toEqual([]);
    expect(anteriores.total).toBe(176);
    expect([...anteriores.tramitacoes, ...tr.tramitacoes]).toEqual(parseInformesTramitacao(pec));
    if (perfil === "full") {
      const p = await chamar("obter_processo", { idProcesso: 8503515 }, fonte);
      expect(urls).toEqual([]);
      expect(p).toMatchObject(JSON.parse(JSON.stringify(processo(pec))));
      expect(p.provenance.retrieved_at).toBe(tr.provenance.retrieved_at);
    }
  });

  it("não associa à matéria informes de outro processo ou código", async () => {
    for (const troca of [{ id: 23 }, { codigoMateria: 17 }]) {
      _resetStore();
      await expect(chamar("obter_materia", historico, u => u.pathname.endsWith(caminho)
        ? { ...pec, ...troca } : fonte(u))).rejects.toThrow(/divergente/);
    }
  });

  it.each([false, true])("atribui os informes à base consultada, com L1 = %s", async l1 => {
    const cache = new Map<string, string>();
    if (l1) vi.stubGlobal("caches", { default: {
      put: async (k: Request, r: Response) => cache.set(k.url, await r.text()),
      match: async (k: Request) => cache.has(k.url) ? new Response(cache.get(k.url)) : undefined,
    } });
    const idas: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!url.pathname.endsWith(caminho)) return Response.json(fonte(url));
      idas.push(url.host);
      const informe = { data: "2026-01-01", descricao: url.host };
      return Response.json({ ...pec, autuacoes: [{ informesLegislativos: [informe] }] });
    });
    for (const host of ["a.invalid", "b.invalid", "a.invalid"]) {
      if (l1) _resetStore();
      const base = "https://" + host + "/dadosabertos";
      const cliente = criarClienteDeTeste({
        criarServidor: () => createServer({ SENADO_BASE_URL: base } as Env, undefined, { toolProfile: perfil }),
      });
      try {
        const { estruturado: s } = await cliente.chamarTool("senado_obter_materia", historico);
        expect(s.provenance.source_url).toBe(base + "/processo/8503515");
        expect(s.tramitacoes[0].descricao).toBe(host);
      } finally {
        await cliente.fechar();
      }
    }
    expect(idas).toEqual(["a.invalid", "b.invalid"]);
  });

  it("consulta novamente depois da expulsão do L0", async () => {
    await chamar("obter_materia", historico, fonte);
    for (let i = 0; i < MAX_L0_ENTRIES; i++) l0Set("outro" + i, i, 30);
    const r = await chamar("obter_materia", historico, fonte);
    expect(urls).toContain(caminho);
    expect(r.total).toBe(176);
  });
});

describe("validade entre seções", () => {
  const { chamar, urls } = fonteLocal("full", true);
  it.each([false, true])("expira a tramitação no limite, com L1 = %s", async l1 => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = Date.now();
    const cache = new Map<string, string>();
    if (l1) vi.stubGlobal("caches", { default: {
      put: async (k: Request, r: Response) => cache.set(k.url, await r.text()),
      match: async (k: Request) => cache.has(k.url) ? new Response(cache.get(k.url)) : undefined,
    } });
    const ler = () => chamar("obter_processo", { idProcesso: 8503515 }, fonte);
    const p = await ler();
    const prazo = l1 ? 60000 : 30000;
    vi.setSystemTime(t + prazo - 1);
    const tr = await chamar("obter_materia", historico, fonte);
    expect(tr.provenance.retrieved_at).toBe(p.provenance.retrieved_at);
    expect(urls).not.toContain(caminho);
    vi.setSystemTime(t + prazo);
    const b = await chamar("obter_materia", historico, fonte);
    expect(urls).toContain(caminho);
    expect(b.provenance.retrieved_at).not.toBe(p.provenance.retrieved_at);
    vi.setSystemTime(t + prazo + (l1 ? 120000 : 30000) - 1);
    expect((await ler()).provenance.retrieved_at).toBe(b.provenance.retrieved_at);
    vi.setSystemTime(Date.now() + 1);
    await ler();
    expect(urls).toEqual([caminho]);
  });
});
