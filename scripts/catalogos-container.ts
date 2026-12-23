/** Captura a superfície real antes do empacotamento em Miniflare, sem usar serviços externos. */
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createHash } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { createServer } from "../src/server.js";
import { VERSION } from "../src/version.js";

await mkdir("build", { recursive: true });
const perfis = {};
for (const toolProfile of ["full", "openai-app"] as const) {
  const grupos: Record<string, string> = Object.create(null);
  const server = createServer({} as never, undefined, {
    toolProfile, registrarGrupo(nome, grupo) {
      assert(grupo && !grupos[nome], nome);
      grupos[nome] = grupo;
    },
  });
  const client = new Client({ name: "build", version: VERSION });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const { tools, nextCursor } = await client.listTools();
    assert.equal(nextCursor, undefined);
    assert.deepEqual(tools.map(t => t.name).sort(), Object.keys(grupos).sort());
    assert.equal(tools.length, toolProfile === "full" ? 69 : 27);
    Object.assign(perfis, { [toolProfile]: { tools, grupos } });
  } finally {
    await client.close();
    await server.close();
  }
}
const json = JSON.stringify({ versao: VERSION, perfis });
await writeFile("build/catalogos.json", json);
await writeFile("build/catalogos.sha256", createHash("sha256").update(json).digest("hex"));
