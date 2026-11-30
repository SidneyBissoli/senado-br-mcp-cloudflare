/**
 * Grava, para cada caso de `tests/support/tool-cases.ts`, as respostas REAIS
 * das fontes àquela chamada em `tests/fixtures/tools/<id>.json` (ou `.json.gz`
 * acima de 512 KB) — a camada de reprodução (`tests/tools/tool-replay.test.ts`)
 * as serve de volta.
 *
 *   npm run fixtures:record                 # todos os casos
 *   npm run fixtures:record -- ceaps votos  # casos cujo id contém um dos trechos
 *
 * Um caso só é escrito quando o PRÓPRIO check passa na resposta ao vivo:
 * gravação que fixa uma resposta errada transformaria a reprodução em guarda
 * do defeito. Gravação nunca se escreve à mão — fixture escrita a partir das
 * suposições do parser confirma o parser.
 */

import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chamarTool, fecharCliente, pausaEntreCasos } from "../tests/support/chamar-tool.js";
import { escreverGravacao, gravarFetch } from "../tests/support/gravacao.js";
import { TOOL_CASES } from "../tests/support/tool-cases.js";

export const DIR_GRAVACOES = join(process.cwd(), "tests", "fixtures", "tools");

const filtros = process.argv.slice(2);
mkdirSync(DIR_GRAVACOES, { recursive: true });

let escritos = 0;
let falhos = 0;
for (const c of TOOL_CASES) {
  if (filtros.length > 0 && !filtros.some((f) => c.id.includes(f))) continue;
  await pausaEntreCasos();
  const gravadoEm = new Date().toISOString();
  const g = gravarFetch();
  let erro: string | undefined;
  try {
    const r = await chamarTool(c.tool, c.args);
    c.check(r.structured, r.texto);
  } catch (e) {
    erro = (e as Error).message;
  } finally {
    g.parar();
  }
  if (erro !== undefined) {
    falhos++;
    console.log(`FALHA ${c.id} — não gravado: ${erro.slice(0, 300)}`);
    continue;
  }
  const base = join(DIR_GRAVACOES, c.id);
  for (const ext of [".json", ".json.gz"]) if (existsSync(base + ext)) rmSync(base + ext);
  const arquivo = escreverGravacao(base, { caso: c.id, tool: c.tool, args: c.args, gravadoEm, interacoes: g.interacoes });
  escritos++;
  console.log(`ok    ${c.id} (${g.interacoes.length} ida(s) → ${arquivo.slice(DIR_GRAVACOES.length + 1)})`);
}
await fecharCliente();
console.log(`\n${escritos} gravado(s), ${falhos} falha(s)`);
process.exit(falhos > 0 ? 1 : 0);
