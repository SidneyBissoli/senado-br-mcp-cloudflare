/**
 * Chama UMA tool como um cliente MCP de verdade chamaria — `createServer` do
 * canal stdio (sem bindings da Cloudflare: e-Cidadania lê ao vivo, sem D1),
 * `tools/list` antes de `tools/call`, JSON no fio — e devolve o resultado com o
 * texto já juntado. Comum às camadas 2 (ao vivo), 3 (reprodução) e ao gravador
 * (`scripts/record-tool-fixtures.ts`), para que as três exercitem o MESMO
 * caminho; por isso usa `node:` e o pacote do portfólio, nunca o `expect` do
 * vitest.
 *
 * Antes de cada chamada o cache L0 (memória do isolate) é zerado: sem isso, o
 * segundo caso que pede a mesma URL é servido da memória, a gravação dele sai
 * vazia e a reprodução passa sem ter ido à "fonte".
 */

import type { Client } from "@modelcontextprotocol/client";
import { chamarComoCliente, conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { UpstreamError, type UpstreamErrorKind } from "@sbissoli/mcp-upstream";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";

/** O env do canal stdio (`src/cli.ts`): só as URLs-base, que o servidor completa com o padrão. */
const ENV = {} as unknown as Env;

let cliente: Client | undefined;

async function conectar(): Promise<Client> {
  if (!cliente) {
    cliente = await conectarComoCliente(createServer(ENV));
    // O validador do Client só confere `tools/call` contra o schema que guardou do `tools/list`.
    await cliente.listTools();
  }
  return cliente;
}

export interface ResultadoDaTool {
  isError: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  structured: any;
  texto: string;
}

/**
 * A tool que falha responde `isError` pelo protocolo, e do lado do cliente chega um `Error` comum: a
 * cadeia `cause` com o `UpstreamError` da origem ficou no servidor. Sem ela, o `aoVivo` de
 * `@sbissoli/mcp-live-source` lê queda da FONTE (tempo-limite do Senado, 5xx, 429) como falha nossa e
 * o cron semanal fica vermelho por um soluço do Senado (visto em 30/11/2026: duas tools no tempo-limite
 * de 10 s no portão de tamanho). O envelope de erro das tools (`{ error, retryable, hint }`) diz se a
 * falha é transitória; quando é, o erro é relançado com um `UpstreamError` reconstruído na causa — e o
 * pacote o classifica como "fonte indisponível" (aviso). Erro não transitório (defeito, 4xx) segue como
 * está: vermelho.
 */
export function erroDaTool(err: unknown): unknown {
  const texto = err instanceof Error ? err.message : String(err);
  const m = /respondeu isError: (\{[\s\S]*\})\s*$/.exec(texto);
  if (!m) return err;
  let env: { error?: string; retryable?: boolean };
  try {
    env = JSON.parse(m[1]!);
  } catch {
    return err;
  }
  if (env.retryable !== true) return err;
  const msg = env.error ?? texto;
  const kind: UpstreamErrorKind = /tempo|timeout|timed out/i.test(msg)
    ? "timeout"
    : /taxa de requisi|429|rate/i.test(msg)
      ? "rate_limited"
      : /HTTP 5\d\d|5\d\d/.test(msg)
        ? "http_5xx"
        : "network";
  const status = kind === "http_5xx" ? Number(/5\d\d/.exec(msg)?.[0]) : kind === "rate_limited" ? 429 : undefined;
  const causa = new UpstreamError({
    url: `tool:${msg.match(/\[([^\]]+)\]/)?.[1] ?? "?"}`,
    kind,
    status,
    retryable: true,
    transport: kind === "timeout" || kind === "network",
    attempts: 1,
    message: msg,
  });
  return new Error(texto, { cause: causa });
}

export async function chamarTool(nome: string, args: Record<string, unknown>): Promise<ResultadoDaTool> {
  _resetStore();
  const c = await conectar();
  let r: Awaited<ReturnType<typeof chamarComoCliente>>;
  try {
    r = await chamarComoCliente(c, nome, args);
  } catch (e) {
    throw erroDaTool(e);
  }
  const conteudo = Array.isArray(r.content) ? r.content : [];
  const texto = conteudo
    .map((x: { type?: string; text?: string }) => (x.type === "text" ? (x.text ?? "") : ""))
    .join("\n");
  return { isError: r.isError === true, structured: r.structuredContent, texto };
}

/** Os nomes que o servidor anuncia em `tools/list` (perfil `full`) — base do guarda de cobertura. */
export async function nomesDasTools(): Promise<string[]> {
  const c = await conectar();
  const { tools } = await c.listTools();
  return tools.map((t) => t.name).sort();
}

/** Parâmetros que levam ao resto de uma lista cortada por `limite`. */
export const PAGINADORES = ["pagina", "offset", "sequenciaInicio"] as const;

export interface LimiteDaTool {
  maximo: number;
  padrao?: number;
  /** O parâmetro que alcança os itens além do `limite`, se a tool tiver um. */
  paginador?: (typeof PAGINADORES)[number];
}

/**
 * O `limite` que cada tool anuncia em `tools/list` (máximo e padrão do JSON Schema) e o parâmetro de
 * página, se houver — base do portão de TETO: o pior caso amplo pedido com o `limite` máximo também
 * tem de caber no cliente, e o que o teto corta tem de ser alcançável.
 */
export async function limitesDasTools(): Promise<Map<string, LimiteDaTool>> {
  const c = await conectar();
  const { tools } = await c.listTools();
  const out = new Map<string, LimiteDaTool>();
  for (const t of tools) {
    const props = (t.inputSchema?.properties ?? {}) as Record<string, { maximum?: number; default?: number }>;
    const lim = props.limite;
    if (typeof lim?.maximum !== "number") continue;
    const paginador = PAGINADORES.find((p) => p in props);
    out.set(t.name, { maximo: lim.maximum, padrao: lim.default, ...(paginador ? { paginador } : {}) });
  }
  return out;
}

export interface PropriedadeAnunciada {
  description?: string;
  default?: unknown;
}

/** As propriedades do `inputSchema` de cada tool, como `tools/list` as anuncia. */
export async function esquemasDasTools(): Promise<Map<string, Record<string, PropriedadeAnunciada>>> {
  const c = await conectar();
  const { tools } = await c.listTools();
  return new Map(tools.map((t) => [t.name, (t.inputSchema?.properties ?? {}) as Record<string, PropriedadeAnunciada>]));
}

export async function fecharCliente(): Promise<void> {
  await cliente?.close();
  cliente = undefined;
}

/**
 * Pausa entre casos que vão à fonte de verdade (camada ao vivo e gravador).
 * O balde global do servidor (`src/throttle/token-bucket.ts`: 12 de rajada,
 * 8/s) é por isolate e foi pensado para UMA chamada de usuário; 69 casos em
 * sequência — alguns com 10 idas — o esvaziam, e a tool recusa por "taxa
 * excedida" sem ter ido à fonte. 1,5 s reenche a rajada inteira. Soltar o
 * balde (como a reprodução faz) aqui não: o Senado bloqueia endereço que
 * dispara demais.
 */
export const PAUSA_ENTRE_CASOS_MS = 1_500;

export const pausaEntreCasos = (): Promise<void> => new Promise((r) => setTimeout(r, PAUSA_ENTRE_CASOS_MS));
