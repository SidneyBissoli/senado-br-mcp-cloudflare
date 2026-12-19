// Na raiz, execute node --import tsx scripts/contract/retrato-openapi.ts [diretório com adm.json e legis.json].
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { USER_AGENT } from "../../src/version.js";

const fontes = {
  adm: "https://adm.senado.gov.br/adm-dadosabertos/v3/api-docs",
  legis: "https://legis.senado.leg.br/dadosabertos/v3/api-docs",
};

async function baixar(url: string) {
  const resposta = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30000) });
  if (!resposta.ok) throw new Error(`${url}: HTTP ${resposta.status}`);
  return resposta.text();
}

type Rota = { get?: { deprecated?: boolean } };
const diretorio = process.argv[2];
const retrato: Record<string, { ativas: string[]; descontinuadas: string[] }> = {};
for (const [api, url] of Object.entries(fontes)) {
  const texto = diretorio ? await readFile(join(diretorio, api + ".json"), "utf8") : await baixar(url);
  const spec: { openapi: string; paths: Record<string, Rota> } = JSON.parse(texto);
  if (!spec.openapi?.startsWith("3.") || !Object.values(spec.paths).some(r => r.get)) {
    throw new Error(`OpenAPI inválida ou sem GET em ${api}`);
  }
  const ativas: string[] = [];
  const descontinuadas: string[] = [];
  for (const caminho of Object.keys(spec.paths).sort()) {
    const { get } = spec.paths[caminho];
    if (get) (get.deprecated ? descontinuadas : ativas).push(caminho);
  }
  retrato[api] = { ativas, descontinuadas };
}
await writeFile("tests/fixtures/operacoes-openapi.json", JSON.stringify(retrato, null, 2) + "\n");
