import { criarClienteDeTeste } from "@sbissoli/mcp-tool-tests/cliente";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { createServer } from "../../src/server.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";
import type { Env } from "../../src/types.js";
import { corpo } from "../support/fonte-local.js";

for (const perfil of ["full", "openai-app"] as const) {
  describe(`Identidade da fonte em ${perfil}`, () => {
    const classes: string[] = [];
    const env = { SENADO_ANALYTICS: { writeDataPoint: (p: { blobs: string[] }) => classes.push(p.blobs[6]) } };
    const cliente = criarClienteDeTeste({
      criarServidor: () => createServer(env as unknown as Env, undefined, { toolProfile: perfil }),
      antesDeCadaChamada: () => {},
    });
    beforeEach(() => {
      _resetStore();
      classes.length = 0;
      vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
    afterAll(() => cliente.fechar());

    for (const nome of perfil === "full" ? ["senado_obter_senador", "fetch"] : ["senado_obter_senador"]) {
      const chamar = () => cliente.chamarTool(nome, nome === "fetch" ? { id: "sen:5672" } : { codigoSenador: 5672 });
      const envelope = corpo("obter_senador-5672").DetalheParlamentar;
      delete envelope.Parlamentar;
      it.each([
        ["raiz trocada", { Inesperado: {} }],
        ["nó nulo", { DetalheParlamentar: { ...envelope, Parlamentar: null } }],
        ["nó renomeado", { DetalheParlamentar: { ...envelope, Ficha: {} } }],
        ["versão desconhecida", { DetalheParlamentar: { ...envelope, Metadados: { VersaoServico: "7" } } }],
        ["código divergente", { Parlamentar: { IdentificacaoParlamentar: { CodigoParlamentar: "5900" } } }],
        ["código ausente", { Parlamentar: {} }],
      ] as const)(nome + " recusa %s sem negar a existência, pedir mandatos ou reter a falha", async (_, dado) => {
        const ler = vi.fn()
          .mockResolvedValueOnce(Response.json(dado))
          .mockResolvedValueOnce(Response.json(corpo("obter_senador-5672")))
          .mockResolvedValueOnce(Response.json(corpo("obter_senador-5672", 1)));
        vi.stubGlobal("fetch", ler);
        await expect(chamar()).rejects.toThrow(
          /Estrutura inesperada da fonte|Código divergente ou ausente na ficha da fonte/,
        );
        expect(ler).toHaveBeenCalledTimes(1);
        expect(classes).toEqual(["fonte"]);
        await expect(chamar()).resolves.toMatchObject({ isError: false });
        expect(classes).toEqual(["fonte", ""]);
        expect(ler).toHaveBeenCalledTimes(3);
      });

      it(nome + " preserva o envelope de ausência da versão 6", async () => {
        vi.stubGlobal("fetch", async () => Response.json({ DetalheParlamentar: envelope }));
        await expect(chamar()).rejects.toThrow(/não encontrado/);
        expect(classes).toEqual(["nao_encontrado"]);
      });
    }

    it("não atribui uma reunião com outro código à consulta", async () => {
      vi.stubGlobal("fetch", async () => Response.json({ reuniao: { codigo: "12079", descricao: "Outra" } }));
      await expect(cliente.chamarTool("senado_reuniao_comissao", { codigoReuniao: 12078 }))
        .rejects.toThrow(/divergente/);
      expect(classes).toEqual(["fonte"]);
    });
  });
}
