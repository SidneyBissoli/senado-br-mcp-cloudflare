/**
 * Liga o arquivo bruto (fase B) a um job de ingestão: monta o cliente R2 a partir do ambiente,
 * registra o observador de respostas em `http.ts` e devolve `fechar()`, que descarrega o índice
 * pendente e a última parte do manifesto. Todo caminho de saída do job chama `fechar()` antes de
 * `process.exit` — a linha do índice ainda não descarregada seria a única coisa a se perder.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Arquivo, autoprovaZstd, configDoAmbiente } from "./arquivo.js";
import { applyD1File } from "./d1.js";
import { observarRespostas } from "./http.js";
import { criarClienteR2 } from "./r2.js";

export interface ArquivoLigado {
  /** false = sem credenciais ou ECIDADANIA_ARQUIVO=desligado: nada é guardado. */
  readonly ligado?: boolean;
  fechar(): Promise<void>;
  /**
   * Descarrega já o índice pendente. Quem grava um estado que depende das leituras (a autoria das
   * matérias, E1.b) chama antes de gravá-lo: assim nunca há estado "feito" sem a linha no índice.
   */
  descarregar(): Promise<void>;
}

export function ligarArquivo(o: { job: string; entidade: string; outDir: string }): ArquivoLigado {
  const cfg = configDoAmbiente(process.env);
  if (!cfg) {
    console.log(`[${o.job}][arquivo-bruto] desligado (sem credenciais do R2 ou ECIDADANIA_ARQUIVO=desligado)`);
    return { ligado: false, fechar: async () => {}, descarregar: async () => {} };
  }
  // Sem zstd com dicionário (Node < 24.6) o job para aqui, antes de coletar — nunca cai calado no gzip.
  autoprovaZstd();
  const rodada = process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`
    : `local-${new Date().toISOString().replace(/[:.]/g, "")}`;
  const leitor = `${o.job}@${(process.env.GITHUB_SHA ?? "local").slice(0, 7)}`;
  const arquivo = new Arquivo({
    cliente: criarClienteR2({
      accountId: cfg.accountId,
      bucket: cfg.bucket,
      cred: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    }),
    entidade: o.entidade,
    job: o.job,
    rodada,
    leitor,
    aplicarSql: (sql, n) => {
      const path = join(o.outDir, `out-${o.job}-arquivo-${String(n).padStart(3, "0")}.sql`);
      writeFileSync(path, sql);
      applyD1File(path);
    },
  });
  observarRespostas((url, status, body) => arquivo.guardar(url, status, body));
  console.log(`[${o.job}][arquivo-bruto] ligado: balde ${cfg.bucket}, rodada ${rodada}, leitor ${leitor}`);

  let fechado = false;
  return {
    ligado: true,
    async descarregar() {
      if (!fechado) await arquivo.descarregar();
    },
    async fechar() {
      if (fechado) return;
      fechado = true;
      observarRespostas(null);
      try {
        await arquivo.descarregar();
      } catch (e) {
        console.error(`[${o.job}][arquivo-bruto] índice final não descarregado: ${e instanceof Error ? e.message : String(e)}`);
      }
      const r = arquivo.resumo();
      console.log(
        `[${o.job}][arquivo-bruto] ${r.leituras} leituras guardadas (${r.novas} páginas novas, ${r.repetidas} repetidas); ` +
          `${(r.bytesOriginais / 1048576).toFixed(1)} MB originais, ${(r.bytesGravados / 1048576).toFixed(2)} MB gravados ` +
          `(zstd com referência; ${r.referenciasNovas} referência(s) nova(s)); ` +
          `${r.formatosPelosBytes} página(s) já guardada(s) sem metadado legível, formato provado pelos bytes`,
      );
    },
  };
}
