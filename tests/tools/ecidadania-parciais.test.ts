import { it, expect, vi, afterEach } from "vitest";
import { registroConsultaListada } from "../../scripts/ingest-ecidadania/consultas-registro.js";
import { obterEventoInternal, listarConsultasInternal } from "../../src/scraper/ecidadania.js";
const parcial = { codigoMateria: 27, identificacao: "PL 1/2026", ementa: "", votosSim: 0, votosNao: null };
afterEach(() => vi.unstubAllGlobals());

it("carga diária conserva a apuração completa até ler os dois lados", () => {
  const anterior = registroConsultaListada({ ...parcial, votosSim: 20, votosNao: 3 }, "aberta", undefined);
  const registro = registroConsultaListada(parcial, "encerrada", JSON.stringify(anterior));
  expect(registro).toMatchObject({ votosSim: 20, votosNao: 3, totalVotos: 23, status: "encerrada" });
});
it("sem anterior, guarda só o que veio", () => {
  expect(registroConsultaListada(parcial, "aberta", undefined)).toMatchObject({ votosSim: 0, votosNao: null, totalVotos: null });
});
it("sem votos confirmados não há percentuais", () => {
  expect(registroConsultaListada({ ...parcial, votosNao: 0 }, "aberta", undefined)).toMatchObject({ totalVotos: 0, percentualSim: null });
});
it("rejeita destaque sem ID positivo", async () => {
  vi.stubGlobal("fetch", async () => Response.json([{ id: 0 }]));
  await expect(listarConsultasInternal({})).rejects.toThrow(/identificador/);
});
it.each(["<html></html>", '<input id="audienciaId" value="22"><div class="audiencia-titulo">T</div>'])("evento sem título ou divergente", async html => {
  vi.stubGlobal("fetch", async () => new Response(html));
  await expect(obterEventoInternal(27)).rejects.toThrow();
});
