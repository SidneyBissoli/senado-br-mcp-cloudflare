import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { expect, it } from "vitest";
import { createServer } from "../src/server.js";
import type { CreateServerOptions } from "../src/app-surface.js";
import { consultasDaC3 } from "../src/scraper/camada3.js";
import { bancoC3, d1De, linhasDeExemplo } from "./scraper/camada3-fixture.js";

async function superficie(options: CreateServerOptions) {
  const server = createServer({} as never, undefined, options);
  const client = new Client({ name: "catalogo", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const { tools } = await client.listTools();
    return { tools, caps: client.getServerCapabilities(), info: client.getServerVersion(), instructions: client.getInstructions() };
  } finally {
    await client.close();
    await server.close();
  }
}

for (const toolProfile of ["full", "openai-app"] as const) {
  it("preserva a descoberta e todos os grupos de " + toolProfile, async () => {
    const grupos: Record<string, string> = {};
    const normal = await superficie({ toolProfile, registrarGrupo: (nome, g) => { grupos[nome] = g; } });
    const descoberta = JSON.parse(JSON.stringify({ tools: normal.tools, grupos }));
    expect(await superficie({ toolProfile, descoberta })).toEqual(JSON.parse(JSON.stringify(normal)));
    for (const grupo of new Set(Object.values(grupos))) {
      const parcial = await superficie({ toolProfile, grupo });
      expect(parcial.tools).toEqual(normal.tools.filter(t => grupos[t.name] === grupo));
    }
  });
}

it("pagina no D1 sem perder ordem, totais nem itens anteriores à projeção", async () => {
  const sqlite = bancoC3(linhasDeExemplo(), [90001,90002,90003].map((id,i) => ({
    entidade: "consultas", id, scrapedAt: "2026-11-22T11:00:00.000Z",
    payload: { id, status: i === 1 ? "encerrada" : "aberta" },
  })));
  const db = d1De(sqlite);
  try {
    const lista = await consultasDaC3(db, 14400);
    expect(lista!.items.length).toBeGreaterThan(3);
    for (const status of ["aberta", "encerrada", "todas"]) {
      const items = lista!.items.filter(i => status === "todas" || i.status === status);
      for (const offset of [0,1,2,3,4,10000]) {
        const r = await consultasDaC3(db,14400,{status, limite:2, offset});
        expect(r).toEqual({items:items.slice(offset,offset+2), total:items.length, meta:lista!.meta});
      }
    }
  } finally { sqlite.close(); }
});

it("aceita paginação nos dois perfis e recusa valores fora dos limites", async () => {
  for (const toolProfile of ["full", "openai-app"] as const) {
    const server = createServer({} as never, undefined, { toolProfile });
    const client = new Client({ name: "pagina", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const { tools } = await client.listTools();
      const name = "senado_listar_senadores";
      const schema = tools.find(t => t.name === name)!.inputSchema;
      expect(schema.properties).toHaveProperty("limite");
      expect(schema.properties).toHaveProperty("pagina");
      for (const args of [{ limite: 0 }, { limite: 101 }, { pagina: 0 }, { pagina: 1.5 }]) {
        const result = await client.callTool({ name, arguments: args });
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toBeUndefined();
      }
    } finally { await client.close(); await server.close(); }
  }
});
