import { AsyncLocalStorage } from "node:async_hooks";
import type { Env } from "../types.js";

// A fila é a mesma. Fora do cache o sinal pertence ao pedido MCP.
// Durante uma leitura compartilhada ele pertence ao conjunto de consumidores.
export const transporteSenado = new AsyncLocalStorage<{
  fila: NonNullable<Env["FILA_SENADO"]>;
  signal: AbortSignal;
  registrarResultado?: (classe: string, consultas: number, acertos: number) => void;
  erroFerramenta?: () => void;
  waitUntil?: (p: Promise<void>) => void;
}>();
