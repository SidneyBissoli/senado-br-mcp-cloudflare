/**
 * Exporta o banco D1 do e-Cidadania inteiro para a Strans (Secretaria de Transparência do Senado).
 *
 *   npm run exportar:ecidadania -- <pasta-de-saida> [--data AAAA-MM-DD]
 *   npm run exportar:ecidadania -- <pasta-de-saida> --tabela <nome>     # relê uma tabela que divergiu
 *
 * Gera na pasta: `ecidadania-d1.sqlite`, `LEIA-ME.md` (preenchido a partir de `LEIA-ME.modelo.md`),
 * `abrir-pagina.sh` e `exportacao.json` (contagens). Lê o D1 com o wrangler do repositório (mesma
 * autenticação dos jobs). Sem `wrangler d1 export`: ver `exportar.ts`.
 *
 * Depois, À MÃO e conferindo antes (o balde tem trava permanente: o que entra não sai nem muda):
 *   zstd -19 -T0 ecidadania-d1.sqlite -o ecidadania-d1.sqlite.zst
 *   sha256sum ecidadania-d1.sqlite.zst ecidadania-d1.sqlite LEIA-ME.md abrir-pagina.sh > SHA256SUMS
 *   npx wrangler r2 object put ecidadania-arquivos/exportacoes/<data>/<arquivo> --remote --file <arquivo>
 *   (e baixar de volta para conferir as somas)
 *
 * Primeira entrega: 08/12/2026, em `exportacoes/2026-12-08/`, lida com a chave R2 só de leitura que o
 * dono criou para a Strans.
 */

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { consultaPeloWrangler, exportar, preencherLeiaMe, registrarExportacao, type ContagemDaTabela } from "./exportar.js";

const AQUI = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(AQUI, "../..");
const CONTA = "5c499208eebced4e34bd98ffa204f2fb";

function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(nome);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const pasta = process.argv[2];
if (!pasta || pasta.startsWith("--")) {
  console.error("uso: exportar:ecidadania -- <pasta-de-saida> [--data AAAA-MM-DD] [--tabela <nome>]");
  process.exit(2);
}
const tabela = argumento("--tabela");
const data = argumento("--data") ?? new Date().toISOString().slice(0, 10);
mkdirSync(pasta, { recursive: true });
const banco = join(pasta, "ecidadania-d1.sqlite");
const jsonPath = join(pasta, "exportacao.json");

const q = consultaPeloWrangler(REPO);
const inicio = new Date().toISOString();
const resumo = exportar(q, banco, tabela);
const fim = new Date().toISOString();

// Com --tabela, junta a releitura ao resumo da exportação completa e marca a tabela como relida.
let contagens: ContagemDaTabela[] = resumo;
let relidas: string[] = [];
let inicioTotal = inicio;
if (tabela) {
  const anterior = JSON.parse(readFileSync(jsonPath, "utf8")) as { inicio: string; contagens: ContagemDaTabela[]; relidas?: string[] };
  contagens = anterior.contagens.map((c) => resumo.find((r) => r.tabela === c.tabela) ?? c);
  relidas = [...new Set([...(anterior.relidas ?? []), tabela])];
  inicioTotal = anterior.inicio;
}
writeFileSync(jsonPath, JSON.stringify({ inicio: inicioTotal, fim, contagens, relidas }, null, 1));

registrarExportacao(banco, {
  origem: "Cloudflare D1 senado-ecidadania (MCP senado-br-mcp-cloudflare)",
  leitura_inicio_utc: inicioTotal,
  leitura_fim_utc: fim,
  contagens: JSON.stringify(contagens),
  ...(relidas.length ? { relidas: relidas.join(",") } : {}),
});

const emUtc = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const modelo = readFileSync(join(AQUI, "LEIA-ME.modelo.md"), "utf8");
writeFileSync(join(pasta, "LEIA-ME.md"), preencherLeiaMe(modelo, { data, inicio: emUtc(inicioTotal), fim: emUtc(fim), conta: CONTA, contagens, relidas }));
copyFileSync(join(AQUI, "abrir-pagina.sh"), join(pasta, "abrir-pagina.sh"));

const divergentes = contagens.filter((c) => c.exportadas !== c.no_d1_ao_fim);
for (const d of divergentes) console.error(`DIVERGE ${d.tabela}: ${d.exportadas} exportadas, ${d.no_d1_ao_fim} no D1 → releia com --tabela ${d.tabela}`);
console.log(`${contagens.length} tabelas em ${banco}; ${divergentes.length} divergente(s).`);
process.exit(divergentes.length ? 1 : 0);
