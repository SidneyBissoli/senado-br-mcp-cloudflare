/** Eventos em aberto relidos a cada coleta, e os que sumiram da listagem (15/12/2026). */
import { describe, expect, it, vi } from "vitest";
import { eventoSumido, lerEmAberto, selecionarEmAberto, TETO_EM_ABERTO } from "../../scripts/ingest-ecidadania/eventos-abertos.js";
import { HttpError } from "../../scripts/ingest-ecidadania/http.js";
import { buildEventoResumo, type EventoDetalhe } from "../../src/scraper/ecidadania.js";

const ev = (id: number, status: string) => ({ id, status });
const detalhe = (o: Partial<EventoDetalhe> = {}): EventoDetalhe => ({
  titulo: "T", descricao: null, data: "2026-12-16", hora: "14:00", comissao: "CCT", comissaoNomeCompleto: null, local: null,
  status: "agendado", pauta: [], convidados: [], videoUrl: null, ...o,
});
const io = (ler: (id: number) => Promise<EventoDetalhe>) => ({ ler, pausa: async () => {}, acerto: vi.fn(), falha: vi.fn() });

describe("selecionarEmAberto", () => {
  it("em aberto agora ou até ontem, fora da fatia; e os em aberto que a listagem não traz mais", () => {
    const alvo = selecionarEmAberto(
      [ev(1, "agendado"), ev(2, "encerrado"), ev(3, "encerrado"), ev(4, "agendado"), ev(5, "em andamento"), ev(6, "agendado")],
      [ev(1, "agendado"), ev(2, "encerrado"), ev(3, "agendado"), ev(4, "agendado"), ev(5, "agendado"), ev(7, "agendado"), ev(8, "encerrado"), ev(9, "removido")],
      new Set([4]),
    );
    // 3 acabou de encerrar; 6 é novo; 8 e 9 já não mudam.
    expect(alvo).toEqual({ listados: [1, 3, 5, 6], sumidos: [7] });
  });
});

describe("lerEmAberto", () => {
  it("404 só é remoção para quem sumiu da listagem; o resto é falha e vai ao disjuntor", async () => {
    const erro404 = new HttpError("HTTP 404", 404, false);
    const cano = io(async (id) => {
      if (id === 1 || id === 7) throw erro404;
      if (id === 8) throw new HttpError("HTTP 503", 503, true);
      return detalhe(id === 3 ? { titulo: "" } : {});
    });
    const r = await lerEmAberto({ listados: [1, 2, 3], sumidos: [7, 8] }, cano);
    expect([...r.removidos]).toEqual([7]);
    expect([...r.detalhes.keys()]).toEqual([2]);
    expect(r.falhas).toBe(3);
    expect(cano.falha.mock.calls.map(([, onde]) => onde)).toEqual(["em aberto id=8", "em aberto id=1"]);
  });

  it("para no teto, com os sumidos primeiro", async () => {
    const lidos: number[] = [];
    await lerEmAberto({ listados: Array.from({ length: TETO_EM_ABERTO + 50 }, (_, i) => i + 1), sumidos: [9999] }, io(async (id) => (lidos.push(id), detalhe())));
    expect(lidos).toHaveLength(TETO_EM_ABERTO);
    expect(lidos[0]).toBe(9999);
  });
});

describe("eventoSumido", () => {
  const guardado = buildEventoResumo({
    id: 7, titulo: "Audiência", data: "2026-12-08", hora: "13:00", comissao: "CDH", local: "Plenário 2", pauta: ["p"], convidados: ["c"], comentarios: 4, status: "agendado",
  });
  const json = JSON.stringify(guardado);
  it("removido: muda só a situação", () => {
    expect(eventoSumido(7, json, { detalhes: new Map(), removidos: new Set([7]) })).toEqual({ ...guardado, status: "removido" });
  });
  it("página aberta: vale a situação e a data dela", () => {
    const r = eventoSumido(7, json, { detalhes: new Map([[7, detalhe({ status: "cancelado" })]]), removidos: new Set() });
    expect(r).toMatchObject({ status: "cancelado", data: "2026-12-16", hora: "14:00", local: "Plenário 2", comentarios: 4 });
  });
  it("sem leitura: a linha guardada fica intacta", () => {
    expect(eventoSumido(7, json, { detalhes: new Map(), removidos: new Set() })).toBeNull();
  });
});
