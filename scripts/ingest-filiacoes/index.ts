/**
 * Retrato das filiações partidárias de todas as pessoas das listas de legislatura do Senado
 * (off-Worker, Node via tsx): `npm run ingest:filiacoes` regrava `src/data/filiacoes-partidarias.ts`.
 *
 * A fonte só publica filiação por pessoa (`/senador/{codigo}/filiacoes`): são ~2.100 idas, ~4 min com
 * duas em paralelo. Usado por `src/senadores/filiacoes.ts`. Qualquer leitura que não volte aborta sem
 * gravar: filiação faltando viraria "não era do partido" na resposta. O arquivo é estável byte a byte
 * (o carimbo só muda quando o dado muda), para a rotina semanal não publicar à toa.
 */

import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { FiliacaoCompacta, FiliacoesSnapshot } from "../../src/senadores/filiacoes.js";
import { USER_AGENT } from "../../src/version.js";

const BASE = "https://legis.senado.leg.br/dadosabertos";
const SAIDA = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/data/filiacoes-partidarias.ts");
const PARALELO = 2;
const PAUSA_MS = 150;
const TENTATIVAS = 4;

const dorme = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const lista = (x: any): any[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

async function ler(path: string): Promise<any> {
  let erro: unknown;
  for (let i = 1; i <= TENTATIVAS; i++) {
    try {
      const r = await fetch(`${BASE}${path}.json`, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(60_000),
      });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      erro = e;
      await dorme(2_000 * i);
    }
  }
  throw new Error(`${path}: sem leitura depois de ${TENTATIVAS} tentativas (${String(erro)})`);
}

/** Uma filiação crua → forma compacta; null quando a fonte não diz nem sigla nem nome. */
export function compactar(f: any): FiliacaoCompacta | null {
  const partido = f?.Partido?.SiglaPartido || f?.Partido?.NomePartido;
  return partido ? [String(partido).trim(), f.DataFiliacao ?? null, f.DataDesfiliacao ?? null] : null;
}

/** Motivo para não gravar, ou null. Filiação não se apaga em massa: encolher é leitura ruim. */
export function encolheu(novo: FiliacoesSnapshot, anterior: FiliacoesSnapshot | null): string | null {
  if (!anterior) return null;
  const total = (s: FiliacoesSnapshot) => Object.values(s.pessoas).reduce((n, f) => n + f.length, 0);
  if (novo.pessoasLidas < anterior.pessoasLidas * 0.98) return `pessoas: ${anterior.pessoasLidas} → ${novo.pessoasLidas}`;
  if (total(novo) < total(anterior) * 0.98) return `filiações: ${total(anterior)} → ${total(novo)}`;
  return null;
}

/** O arquivo gerado: uma pessoa por linha, para o diff mostrar quem mudou. */
export function escrever(s: FiliacoesSnapshot): string {
  const linhas = (o: Readonly<Record<string, unknown>>) =>
    Object.entries(o).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n");
  return (
    "// GERADO por scripts/ingest-filiacoes/index.ts — NÃO edite à mão. Rode `npm run ingest:filiacoes`.\n" +
    "// Filiações partidárias publicadas pelo Senado (`/senador/{codigo}/filiacoes`): [partido, início, fim].\n" +
    'import type { FiliacoesSnapshot } from "../senadores/filiacoes.js";\n\n' +
    "export const FILIACOES_PARTIDARIAS: FiliacoesSnapshot = {\n" +
    `  extraidoEm: ${JSON.stringify(s.extraidoEm)},\n  pessoasLidas: ${s.pessoasLidas},\n` +
    `  legislaturas: {\n${linhas(s.legislaturas)}\n  },\n  pessoas: {\n${linhas(s.pessoas)}\n  },\n};\n`
  );
}

async function main() {
  const t0 = Date.now();
  const anterior: FiliacoesSnapshot | null = await import("../../src/data/filiacoes-partidarias.js")
    .then((m) => m.FILIACOES_PARTIDARIAS)
    .catch(() => null);

  const legislaturas: Record<string, [string, string]> = {};
  for (const l of lista((await ler("/plenario/lista/legislaturas"))?.ListaLegislatura?.Legislaturas?.Legislatura)) {
    if (l.NumeroLegislatura && l.DataInicio && l.DataFim) legislaturas[l.NumeroLegislatura] = [l.DataInicio, l.DataFim];
  }
  const codigos = new Set<number>();
  for (const n of Object.keys(legislaturas)) {
    const r = await ler(`/senador/lista/legislatura/${n}`);
    const pessoas = lista(r?.ListaParlamentarLegislatura?.Parlamentares?.Parlamentar);
    if (pessoas.length === 0) console.log(`legislatura ${n}: sem lista na fonte`);
    for (const p of pessoas) codigos.add(Number(p.IdentificacaoParlamentar.CodigoParlamentar));
    await dorme(PAUSA_MS);
  }

  const lidas = new Map<number, FiliacaoCompacta[]>();
  const fila = [...codigos];
  await Promise.all(Array.from({ length: PARALELO }, async () => {
    for (let codigo = fila.shift(); codigo !== undefined; codigo = fila.shift()) {
      const r = await ler(`/senador/${codigo}/filiacoes`);
      const crus = lista(r?.FiliacaoParlamentar?.Parlamentar?.Filiacoes?.Filiacao);
      lidas.set(codigo, crus.map(compactar).filter((f) => f !== null));
      await dorme(PAUSA_MS);
    }
  }));

  // Chaves numéricas: o JavaScript já as itera em ordem crescente, então a saída é estável.
  const novo: FiliacoesSnapshot = {
    extraidoEm: new Date().toISOString(),
    pessoasLidas: lidas.size,
    legislaturas,
    pessoas: Object.fromEntries([...lidas].filter(([, f]) => f.length > 0)),
  };
  const motivo = process.env.INGEST_FORCE === "1" ? null : encolheu(novo, anterior);
  if (motivo) {
    console.error(`ABORTADO: o retrato encolheu (${motivo}); nada gravado. INGEST_FORCE=1 grava assim mesmo.`);
    process.exit(1);
  }
  const igual = anterior !== null && escrever({ ...novo, extraidoEm: anterior.extraidoEm }) === escrever(anterior);
  await writeFile(SAIDA, escrever(igual ? anterior : novo), "utf8");
  console.log(
    `${lidas.size} pessoas, ${Object.keys(novo.pessoas).length} com filiação, ${Object.keys(legislaturas).length} legislaturas; ` +
      `${igual ? "sem mudança" : "retrato MUDOU"}; ${Math.round((Date.now() - t0) / 1000)} s`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
