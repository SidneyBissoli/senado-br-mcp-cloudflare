/**
 * Per-tool-call instrumentation.
 *
 * Goal: measure *which tool the agent selected* and whether it succeeded, so the
 * later tool-consolidation decision (P1) rests on real usage instead of guesses.
 *
 * Two sinks:
 *  - In-memory per-tool tallies (metrics.ts) — a live smoke test at /metrics for
 *    the current isolate only.
 *  - Analytics Engine — durable, queryable via SQL; the decision-grade signal.
 *
 * Instrumentation is observability, never the critical path: a failure here must
 * not add latency nor alter a tool's response. `writeDataPoint` is synchronous and
 * fire-and-forget in the Workers runtime (returns void, flushed out of band), so
 * there is nothing to await and no need for ctx.waitUntil — a try/catch is the
 * correct and sufficient guard.
 *
 * Privacy: only the tool name, a coarse ok/error status, cache-outcome counts,
 * aggregable request context (country, AS organization, owner's self-use marker),
 * and — since 2026-09-10 — the SHAPE of the call: the NAMES of the parameters
 * supplied and a closed-vocabulary error class. No user query content, no
 * parameter VALUES, no IP and no PII ever reach Analytics Engine. The reasoning
 * for that line, and why the shape was worth adding, is in src/call-shape.ts.
 *
 * Request context (blobs 4–6): hosted AI-platform connectors egress from the
 * platform's own servers (e.g. Anthropic in the US), so country/AS is the only way
 * to tell that traffic apart in aggregate — and the owner's own use through such a
 * connector is only identifiable via the secret header his MCP clients send
 * (SELF_HEADER, value = the SELF_MARKER Wrangler secret).
 */

// Loosely typed to match the group modules' `server.tool(name, desc, shape, cb)`
// callback. The real signature comes from the MCP SDK; we only need to invoke it
// and inspect the `isError` flag on its result.
type ToolCallback = (...args: unknown[]) => Promise<unknown> | unknown;

import { resolveDesfecho, type Desfecho } from "./envelope.js";
import { classeAnexada, classifyError, classifyThrown, errorText, paramNames, type ErrorClass } from "./call-shape.js";
import { incr, incrTool } from "./metrics.js";
import { callCache, cacheClass, type CallCacheStats } from "./observability/call-context.js";
import { colunasDeObtencao, type ColunasDeObtencao } from "@sbissoli/mcp-telemetry";
import { transporteSenado } from "./throttle/transporte.js";
import { currentRetrieval, withUpstreamCall } from "./throttle/upstream.js";

/** Header the owner's MCP clients send (value = the SELF_MARKER secret). */
export const SELF_HEADER = "x-mcp-self";

/**
 * Rota privada do dono: mesma superficie, mesmo resultado, outro ENDERECO.
 *
 * O marcador por header so funciona em cliente que aceita header custom, e o
 * conector do claude.ai nao aceita — e e por ele que o dono mais usa os
 * proprios servidores. Medido em 28/08/2026: o header pegava UMA chamada por
 * produto por semana; todo o resto do uso proprio saia dos servidores da
 * Anthropic, indistinguivel de terceiro, inflando a adocao.
 *
 * O conector nao manda header, mas aponta para qualquer URL. Entao a
 * separacao vem da ROTA: chamada que chega aqui e uso proprio por construcao.
 *
 * O caminho e adivinhavel de proposito (o dono precisa cola-lo em varios
 * clientes). O risco e um varredor cair aqui e ser contado como dono: sujeira
 * no balde do uso proprio, nao vazamento — a rota serve o mesmo conteudo
 * publico. Detectavel olhando pais/AS das chamadas marcadas.
 */
export const SELF_ROUTE = "/mcp/uso-proprio";

/** Per-request context, computed once in the Worker's fetch handler. */
export interface RequestTag {
  self: boolean;
  country: string;
  asOrg: string;
  /** Id de sessão (blob9): emitido no initialize, lido do cabeçalho depois; "" sem sessão. */
  sessao: string;
}

/** Extracts country/AS from request.cf and matches the self-use secret header. */
export function tagRequest(request: Request, selfSecret?: string, sessao = ""): RequestTag {
  const cf = (request as { cf?: IncomingRequestCfProperties }).cf;
  return {
    self:
      (!!selfSecret && request.headers.get(SELF_HEADER) === selfSecret) ||
      new URL(request.url).pathname === SELF_ROUTE,
    country: typeof cf?.country === "string" ? cf.country : "",
    asOrg: typeof cf?.asOrganization === "string" ? cf.asOrganization : "",
    sessao,
  };
}

export function instrumentTool(
  name: string,
  cb: ToolCallback,
  analytics?: AnalyticsEngineDataset,
  tag?: RequestTag,
  gravados?: Map<string, number>,
): ToolCallback {
  return async (...args: unknown[]) => {
    incr("toolCalls");
    let isError = false;
    let classe: ErrorClass | "" = "";
    // Per-call store the cache layer increments per upstream fetch (see call-context.ts).
    const stats: CallCacheStats = { fetches: 0, hits: 0 };
    // Medição de obtenção desta chamada (idas, tentativas, anomalias) → blob11,
    // double4, double5. Lida DENTRO do escopo do coletor (o `finally` abaixo já
    // roda fora dele, onde `currentRetrieval()` devolve null); sem ida, "" e 0.
    let obtencao: ColunasDeObtencao = colunasDeObtencao(null);
    try {
      // Dois contextos por chamada, aninhados: o coletor de REDE do fetch comum
      // (idas, tentativas, anomalias → telemetria blob11/double4/double5; ver
      // src/throttle/upstream.ts) e o acumulador de CACHE (acertos → blob3).
      // Este é o único lugar em que uma chamada de tool começa — stdio e Worker
      // passam pelo mesmo funil (`host.tool` em src/server.ts).
      const result = await withUpstreamCall(async () => {
        try {
          return await callCache.run(stats, () => Promise.resolve(cb(...args)));
        } finally {
          obtencao = colunasDeObtencao(currentRetrieval());
        }
      });
      isError =
        typeof result === "object" && result !== null && (result as { isError?: unknown }).isError === true;
      // A classe que o handler anexou pelo TIPO do erro vence a frase; a frase
      // fica para o erro que nasceu sem tipo. Ver CLASSE_DO_ERRO.
      classe = classeAnexada(result) ?? (isError ? classifyError(errorText(result)) : "");
      return result;
    } catch (e) {
      // A thrown error is also a failed tool call — record it, then rethrow so the
      // SDK still produces the normal error response.
      isError = true;
      // `classifyThrown` e não `classifyError`: aqui o OBJETO do erro existe,
      // e o tipo dele separa bug nosso (`TypeError` & cia. -> `defeito`) de
      // condição da fonte. Pela mensagem, um `TypeError` caía em `outro`.
      classe = classifyThrown(e);
      throw e;
    } finally {
      // ATENÇÃO ao que NÃO chega aqui: erro de validação do esquema. O SDK o
      // responde ANTES do callback, então a chamada não é contada nem como
      // chamada nem como erro. Medido em 10/09/2026 pelo /metrics: três
      // chamadas com argumento de forma errada não moveram o contador.
      if (isError) {
        try { transporteSenado.getStore()?.erroFerramenta?.(); } catch { /* telemetria opcional */ }
      }
      try {
        transporteSenado.getStore()?.registrarResultado?.(isError ? classe || "outro" : "ok", stats.fetches, stats.hits);
      } catch { /* A falha do monitor não deve invalidar a resposta. */ }
      recordToolCall(name, isError, stats, analytics, tag, classe, paramNames(args), "", obtencao);
      // Recibo desta requisicao: e contra ele que recordProtocolMethods
      // reconcilia. Fica no `finally` junto da gravacao, para os dois nunca
      // discordarem. A recusa de esquema NAO passa por aqui -- e exatamente
      // por isso que ela nao deixa recibo, e a linha dela e escrita la.
      if (gravados) gravados.set(name, (gravados.get(name) ?? 0) + 1);
    }
  };
}

function recordToolCall(
  name: string,
  isError: boolean,
  stats: CallCacheStats,
  analytics?: AnalyticsEngineDataset,
  tag?: RequestTag,
  errorClass: ErrorClass | "" = "",
  params = "",
  cliente = "",
  obtencao: ColunasDeObtencao = colunasDeObtencao(null),
): void {
  incrTool(name, isError);
  if (!analytics) return;
  try {
    analytics.writeDataPoint({
      // Low-cardinality index → cheap GROUP BY in SQL. The tool name only.
      indexes: [name],
      // blob1 = tool name (for GROUP BY without relying on the index), blob2 = outcome,
      // blob3 = cache class of the call (cached | live | partial | none),
      // blob4 = "self" when the owner's secret header matched, blob5 = country,
      // blob6 = AS organization (request.cf) — same positions in every portfolio MCP.
      // blob7 = classe (inclusive nao_encontrado em ausências respondidas com sucesso),
      // blob8 = NAMES of the parameters supplied, comma-separated — never values.
      // blob9 = session id issued at initialize (random, echoed by the client),
      // blob10 = client software name from initialize (clientInfo.name, normalised;
      // only on the initialize line) — same positions in every portfolio MCP.
      // blob11 = retrieval anomalies overcome in the call ("http_5xx:2,timeout:1",
      // `colunasDeObtencao` of @sbissoli/mcp-telemetry; "" when none or no trip).
      blobs: [
        name,
        isError ? "error" : "ok",
        cacheClass(stats),
        tag?.self ? "self" : "",
        tag?.country ?? "",
        tag?.asOrg ?? "",
        errorClass,
        params,
        tag?.sessao ?? "",
        cliente,
        obtencao.anomalias,
      ],
      // double1 = error flag (error rate via avg); double2 = completed cache-through reads per consumer;
      // double3 = how many were cache hits (fetch-level cache-hit ratio via sum/sum);
      // double4 = logical trips, double5 = Worker attempts (internal queue retries excluded,
      // even when signalled) — the mcp-upstream count of THIS call, 0/0 without a trip. Same
      // positions in every portfolio MCP (contract 2.0: retrieval is telemetry).
      doubles: [isError ? 1 : 0, stats.fetches, stats.hits, obtencao.idas, obtencao.tentativas],
    });
  } catch {
    // Swallow: a telemetry failure must never break or slow a tool response.
  }
}

/**
 * Métodos de PROTOCOLO, gravados na camada HTTP.
 *
 * `instrumentTool` só vê `tools/call`: ela envolve o callback da tool.
 * `initialize`, `tools/list`, `notifications/*`, `ping` e o que mais o
 * cliente mande (`server/discover`, por exemplo) atravessam o transporte sem
 * tocar tool nenhuma — e são eles que contam o FUNIL DE SESSÃO: quantos
 * `initialize` viram chamada de ferramenta de verdade, que é o que separa
 * "acharam o servidor" de "usaram o servidor". Medido em 2026-09-10: só o
 * sih-br-mcp os gravava, porque lá o Worker é um proxy que lê o corpo
 * JSON-RPC antes de encaminhar. Aqui o servidor roda dentro do Worker, e o
 * corpo vem de uma CÓPIA tirada antes de o handler consumir o stream
 * (src/index.ts). Desde 2026-09-16 a frota inteira grava igual.
 *
 * Mesmo esquema de blobs, com o método no lugar do nome da tool — igual ao
 * sih. O painel separa os dois pelo nome (`metodo_de_protocolo`). Classe de
 * cache, classe de erro e parâmetros ficam vazios; fetches e hits, zero; e as
 * colunas de obtenção (blob11, double4, double5) saem "", 0, 0 — nenhuma ida.
 *
 * O que entra:
 *  - todo método que não é `tools/call` → uma linha;
 *  - `tools/call` que a `instrumentTool` NÃO gravou → uma linha, pelo nome da
 *    tool;
 *  - lote JSON-RPC (array) → uma linha por item; item sem `method` (resposta
 *    do cliente, corpo que não é JSON) → nada.
 *
 * A RECONCILIAÇÃO — o defeito que este arquivo carregava até 24/09/2026.
 *
 * Aqui estava `if (status < 400) continue; // instrumentTool já gravou esta`:
 * a reconciliação era por STATUS HTTP, e supunha que 200 implica linha gravada.
 * Só que a `instrumentTool` envolve o CALLBACK da tool, e a recusa de esquema é
 * respondida pelo SDK antes dele — o `finally` que grava nunca roda. É a mesma
 * ressalva que o comentário de `instrumentTool` já declarava desde 10/09/2026
 * ("a chamada não é contada nem como chamada nem como erro"); o que faltava era
 * notar que o `continue` daqui fechava a única outra porta. Medido na produção:
 * a recusa sai HTTP 200, e não gerava linha nenhuma.
 *
 * Agora a reconciliação é por NOME, contra o recibo que a própria
 * `instrumentTool` deixa (`gravados`). Cada `tools/call` do pedido consome uma
 * unidade do recibo daquele nome; sem recibo, a linha é escrita aqui. Nunca
 * conta duas vezes e nunca deixa de contar. O status HTTP sai da reconciliação
 * e fica só como critério de RESERVA do desfecho.
 *
 * O DESFECHO vem do ENVELOPE da resposta (src/envelope.ts), casado por `id`
 * JSON-RPC. Com isso cai junto a LIMITAÇÃO que este comentário declarava: erro
 * JSON-RPC dentro de um 200 saía como "ok".
 *
 * Só no Analytics Engine: os contadores do /metrics continuam contando tools.
 */

/** Uma mensagem do PEDIDO que vira linha: o nome gravado e o `id` da resposta. */
export interface MensagemDoPedido {
  /** O método, ou o nome da tool quando é `tools/call`. */
  nome: string;
  /** `id` JSON-RPC como texto; "" na notificação, que não tem resposta. */
  id: string;
}

/**
 * As mensagens do corpo que ainda precisam de linha, já descontado o recibo.
 *
 * `gravados` é CONSUMIDO (decrementado) durante a varredura. Chamar sem ele
 * significa "a instrumentTool não gravou nada".
 */
export function protocolMessagesFromBody(
  body: unknown,
  gravados?: Map<string, number>,
): MensagemDoPedido[] {
  const itens = Array.isArray(body) ? body : [body];
  const mensagens: MensagemDoPedido[] = [];
  for (const item of itens) {
    if (!item || typeof item !== "object") continue;
    const msg = item as { method?: unknown; params?: unknown; id?: unknown };
    if (typeof msg.method !== "string" || msg.method === "") continue;
    const id = typeof msg.id === "string" || typeof msg.id === "number" ? String(msg.id) : "";
    if (msg.method === "tools/call") {
      const params = msg.params as { name?: unknown } | undefined;
      const nome =
        typeof params?.name === "string" && params.name !== "" ? params.name : "tools/call";
      const recibo = gravados?.get(nome) ?? 0;
      if (recibo > 0) {
        gravados?.set(nome, recibo - 1); // a instrumentTool já gravou esta
        continue;
      }
      mensagens.push({ nome, id });
    } else {
      mensagens.push({ nome: msg.method, id });
    }
  }
  return mensagens;
}

/**
 * Grava no Analytics Engine os métodos de protocolo de um POST no endpoint
 * MCP (ver acima). Devolve os nomes gravados. Sem binding, não grava nada.
 *
 * `desfechos` é o que a leitura do envelope colheu por `id`; sem ele — corpo
 * não teado, stream cortado — vale o HTTP, que é o critério de reserva.
 */
export function recordProtocolMethods(
  analytics: AnalyticsEngineDataset | undefined,
  tag: RequestTag | undefined,
  body: unknown,
  status: number,
  desfechos: Map<string, Desfecho> = new Map(),
  gravados?: Map<string, number>,
): string[] {
  if (!analytics || body === undefined) return [];
  const cliente = clientNameFromBody(body);
  const mensagens = protocolMessagesFromBody(body, gravados);
  const falhouHttp = status >= 400;
  for (const { nome: name, id } of mensagens) {
    const { erro: isError, classe } = resolveDesfecho(id, desfechos, falhouHttp);
    try {
      analytics.writeDataPoint({
        indexes: [name],
        blobs: [
          name,
          isError ? "error" : "ok",
          "",
          tag?.self ? "self" : "",
          tag?.country ?? "",
          tag?.asOrg ?? "",
          classe,
          "",
          tag?.sessao ?? "",
          name === "initialize" ? cliente : "",
          "",
        ],
        doubles: [isError ? 1 : 0, 0, 0, 0, 0],
      });
    } catch {
      // Falha de telemetria nunca quebra nem atrasa a resposta.
    }
  }
  return mensagens.map((m) => m.nome);
}

/**
 * SESSÃO E CLIENTE (blobs 9 e 10, desde 2026-09-17).
 *
 * O que faltava para o funil de sessão do painel ser um funil de verdade: a
 * telemetria tinha `initialize` e `tools/call` como contagens soltas, sem
 * nada que ligasse duas linhas à mesma sessão — a razão "chamadas por
 * initialize" mistura quantas sessões usaram com quanto cada uma usou, e
 * 2,5 tanto pode ser todo mundo chamando 2 ou 3 vezes quanto 10% chamando 25.
 *
 * O elo é o do próprio protocolo: o servidor devolve `Mcp-Session-Id` na
 * resposta ao `initialize` e o cliente é obrigado a repeti-lo em toda
 * requisição seguinte. O handler continua STATELESS — o transporte do SDK v2
 * não emite id neste modo e, conferido em 16/09/2026 nos sete servidores e
 * no código (`validateSession` retorna sem checar quando não há gerador),
 * também não lê nem valida o que o cliente manda. Então o Worker sorteia o
 * id no `initialize`, devolve no cabeçalho e, nas demais requisições, só lê
 * o que o cliente devolveu e grava. Nada é armazenado; o id é aleatório
 * (UUID v4 do `crypto`) e não identifica pessoa, máquina nem rede — só liga
 * as linhas de um aperto de mão. Colisão de UUID v4 é da ordem de n²/2¹²⁹:
 * não é risco prático.
 *
 * O cliente é o software que se apresentou no `initialize`
 * (`params.clientInfo.name`): claude.ai, Claude Code, Inspector, um scanner
 * com nome próprio. É autodeclarado e descreve o programa, não a pessoa. Vai
 * normalizado (minúsculas, sem versão, vocabulário de caracteres fechado,
 * tamanho limitado) para não virar texto livre na telemetria, e SÓ na linha
 * do `initialize` — as chamadas seguintes chegam ao cliente pela sessão.
 *
 * Id que o cliente manda e não parece um id (fora do vocabulário, comprido
 * demais) é tratado como ausente: continua sem estado, e a telemetria não
 * carrega o que não sabe ler.
 */
export const SESSION_HEADER = "mcp-session-id";
const SESSION_ID_OK = /^[A-Za-z0-9._~-]{1,64}$/;

/** O corpo (mensagem ou lote JSON-RPC) contém um `initialize`? */
export function isInitialize(body: unknown): boolean {
  const itens = Array.isArray(body) ? body : [body];
  return itens.some(
    (m) => !!m && typeof m === "object" && (m as { method?: unknown }).method === "initialize",
  );
}

/**
 * A sessão desta requisição: sorteada no `initialize` (`nova`), lida do
 * cabeçalho nas demais; "" quando não há sessão legível.
 */
export function sessionFromRequest(request: Request, body: unknown): { id: string; nova: boolean } {
  if (isInitialize(body)) return { id: crypto.randomUUID(), nova: true };
  const enviada = request.headers.get(SESSION_HEADER) ?? "";
  return { id: SESSION_ID_OK.test(enviada) ? enviada : "", nova: false };
}

/** Devolve a resposta com o `Mcp-Session-Id` quando a sessão nasceu aqui. */
export function withSessionHeader(response: Response, sessao: { id: string; nova: boolean }): Response {
  if (!sessao.nova || !sessao.id) return response;
  const headers = new Headers(response.headers);
  headers.set(SESSION_HEADER, sessao.id);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Nome do cliente normalizado: minúsculas, caracteres fechados, até 40. */
export function normalizeClientName(x: unknown): string {
  if (typeof x !== "string") return "";
  return x
    .toLowerCase()
    .replace(/[^a-z0-9._+/ -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
}

/** `clientInfo.name` do `initialize` (o primeiro, num lote); "" fora dele. */
export function clientNameFromBody(body: unknown): string {
  const itens = Array.isArray(body) ? body : [body];
  for (const m of itens) {
    if (!m || typeof m !== "object") continue;
    const msg = m as { method?: unknown; params?: { clientInfo?: { name?: unknown } } };
    if (msg.method === "initialize") return normalizeClientName(msg.params?.clientInfo?.name);
  }
  return "";
}
