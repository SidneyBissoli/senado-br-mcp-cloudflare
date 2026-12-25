import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { lerGravacao } from "../support/gravacao.js";

const gravacao = lerGravacao("tests/fixtures/tools/ecidadania_sugerir_tema_enquete")!;
afterEach(() => vi.unstubAllGlobals());

async function chamar(db?: D1Database, todas = false, votos = false, vazio = false) {
  vi.stubGlobal("fetch", async (url: string) => {
    const r = gravacao.interacoes.find(i => i.url === String(url))!;
    return Response.json(vazio ? [] : r.json);
  });
  const c = await conectarComoCliente(createServer({ ECIDADANIA_DB: db } as never));
  try {
    await c.listTools();
    const r = await c.callTool(votos
      ? { name: "senado_ecidadania_consultas_votos", arguments: { uf: "SP" } }
      : { name: "senado_ecidadania_sugerir_tema_enquete", arguments: { criterios: { apenasEmTramitacao: !todas } } });
    expect(r.isError).not.toBe(true);
    const s = r.structuredContent as Record<string, any>;
    expect(JSON.parse((r.content as any)[0].text.split("\n\n")[0])).toMatchObject(votos ? { aviso: s.aviso } : { baseDosTotais: s.baseDosTotais });
    return s;
  } finally { await c.close(); }
}

it("dois conjuntos de destaques ficam delimitados antes das sugestões", async () => {
  const s = await chamar();
  expect(s.totalAnalisados).toBe(10);
  expect(s.aviso).toMatch(/amostra/i);
  expect(s.baseDosTotais).toMatchObject({ consultas: { analisados: 5, destaques: true }, ideias: { analisados: 5, destaques: true } });
  expect(s.baseDosTotais.consultas.qualificados + s.baseDosTotais.ideias.qualificados).toBe(s.totalQualificados);
});

it.each(["consultas", "ideias"])("só %s em destaque", async entidade => {
  const linhas = linhasDeExemplo();
  delete linhas[entidade + "/" + entidade];
  const s = await chamar(d1De(bancoC3(linhas)));
  expect(s.aviso).toContain(entidade);
  expect(s.baseDosTotais[entidade].destaques).toBe(true);
  expect(s.baseDosTotais[entidade === "ideias" ? "consultas" : "ideias"].destaques).toBe(false);
});

it("cópia recente delimita o acervo sem afirmar exaustividade", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-11-23") });
  try {
    const s = await chamar(d1De(bancoC3(linhasDeExemplo())));
    expect(s.baseDosTotais.consultas).toMatchObject({ fonte: "camada3", destaques: false, analisados: 1 });
    expect(s.aviso).toMatch(/acervo/);
    expect(s.aviso).not.toMatch(/desatualiz|amostra/);
  } finally { vi.useRealTimers(); }
});

it("distingue atraso e falha registrada no arquivo de encerradas", async () => {
  const db = bancoC3(linhasDeExemplo());
  db.exec("CREATE TABLE ecidadania_detalhe_cursor(entidade TEXT, last_entity_id INTEGER, full_passes INTEGER); INSERT INTO ecidadania_detalhe_cursor VALUES ('ideias-s7',966,1),('ideias-s7-falha',967,2)");
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-24") });
  try {
    const s = await chamar(d1De(db), true);
    expect(s.aviso).toMatch(/desatualiz/);
    expect(s.aviso).toContain("967");
    expect(s.baseDosTotais.ideias.paginaComFalha).toBe(967);
    expect((await chamar(d1De(db))).aviso).not.toContain("967");
  } finally { vi.useRealTimers(); }
});

it("destaques vazios não negam a existência de propostas", async () => {
  const s = await chamar(undefined, false, false, true);
  expect(s.totalAnalisados).toBe(0);
  expect(s.aviso).toMatch(/amostra/i);
});

it("UF com erro de banco conserva a causa da falha", async () => {
  const s = await chamar({ prepare: () => { throw Error("falha"); } } as never, false, true);
  expect(s.total).toBeNull();
  expect(s.aviso).toMatch(/falhou/);
  expect(s.aviso).not.toMatch(/primeira carga|filtro|destaque/i);
});

it("UF com banco vazio não promete uma carga nem atribui o vazio ao filtro", async () => {
  const db = bancoC3({});
  db.exec("CREATE TABLE ecidadania_scrape_runs(id INTEGER, entidade TEXT, run_at TEXT, status TEXT)");
  const s = await chamar(d1De(db), false, true);
  expect(s.aviso).toMatch(/vazio|sem registros/);
  expect(s.aviso).not.toMatch(/primeira carga|filtro/i);
});

it.each([[1, 970, 1], [2, 966, 1], [2, 967, 0], [3, 1, 0]])(
  "arquivo na volta %i, página %i, com %i pendências sem falha ativa", async (volta, pagina, esperado) => {
    const db = bancoC3(linhasDeExemplo());
    db.exec(`CREATE TABLE ecidadania_detalhe_cursor(entidade TEXT, last_entity_id INTEGER, full_passes INTEGER);
      INSERT INTO ecidadania_detalhe_cursor VALUES ('ideias-s7',${pagina},${volta}),
        ('ideias-s7-falha',0,0), ('ideias-s7-pulo-p967',967,1)`);
    const s = await chamar(d1De(db), true);
    expect(s.baseDosTotais.ideias).toMatchObject({ paginaComFalha: null, paginasARevisitar: esperado });
    expect(s.aviso.includes("revisitar")).toBe(esperado > 0);
    expect((await chamar(d1De(db))).aviso).not.toMatch(/revisitar|arquivo de ideias/);
  });

it("não confunde cursor indisponível com nenhuma página pendente", async () => {
  const s = await chamar(d1De(bancoC3(linhasDeExemplo())), true);
  expect(s.baseDosTotais.ideias.paginasARevisitar).toBeNull();
  expect(s.aviso).toMatch(/desconhecida/);
});
