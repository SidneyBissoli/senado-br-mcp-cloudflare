import { afterEach, expect, it, vi } from "vitest";
import * as l0 from "../../src/cache/l0-memory.js";
import { AGENDA_RESUMO, cachedFetch } from "../../src/cache/manager.js";
import { transporteSenado } from "../../src/throttle/upstream.js";
import { registerComissoesTools } from "../../src/tools/comissoes.js";
import { CACHE_DYNAMIC, SENADO_BASE_URL_DEFAULT } from "../../src/types.js";

function barreira() {
  let liberar!: () => void;
  const espera = new Promise<void>(resolve => { liberar = resolve; });
  return { espera, liberar };
}

afterEach(() => {
  vi.restoreAllMocks();
  l0._resetStore();
});

type Resposta = {
  isError?: boolean;
  structuredContent: {
    count: number;
    reunioes: Array<{ codigo: number }>;
    diasNaoLidos?: string[];
    aviso?: string;
  };
};
type Consulta = (p: Record<string, string>) => Promise<Resposta>;
let consultar: Consulta;
registerComissoesTools({
  tool(nome: string, _d: string, _s: unknown, cb: Consulta) {
    if (nome === "senado_reunioes_comissao") consultar = cb;
  },
} as never, SENADO_BASE_URL_DEFAULT);

const oito = [1, 2, 3, 4, 5, 6, 7, 8];
const siglas = ["CCJ", "CAE"];
const codigo = (dia: number, sigla: string) => 202311001 + dia * 10 + siglas.indexOf(sigla);

function conferir(r: Resposta, sigla: string, dias: number[]) {
  expect(r.isError).toBeFalsy();
  const s = r.structuredContent;
  expect(s.reunioes.map(x => x.codigo)).toEqual(dias.map(d => codigo(d, sigla)));
  expect(s.count).toBe(dias.length);
  expect(s.diasNaoLidos).toBeUndefined();
  expect(s.aviso).toBeUndefined();
}

// B já passou pelo L0 da mesma chave enquanto a fonte de A ainda está retida.
// A outra fatia, se houver, precisa ter terminado antes do cancelamento.
it.each([
  [8, 9, 9, "A"], [1, 9, 9, "A"], [8, 8, 9, "A"], [8, 9, 9, "B"],
  [8, 8, 8, "A"], [8, 8, 8, "B"], [8, 9, 9, "nenhum"], [1, 9, 9, "400"],
] as const)("retém %i dias, A pede %i, B pede %i, cancela ou falha em %s", async (retida, fimA, fimB, caso) => {
  const trava = barreira();
  const lidas = vi.spyOn(l0, "l0Get");
  const gravadas = vi.spyOn(l0, "l0Set");
  const fetch = vi.fn(async ({ url, signal }: Request) => {
    const dias = url.endsWith("/20231109.json") ? [9] : oito;
    const reuniao = dias.flatMap(d => siglas.map(sigla => ({
      codigo: String(codigo(d, sigla)), colegiadoCriador: { sigla }, dataInicio: `2023-11-0${d}T10:30`,
    })));
    const dados = { AgendaReuniao: { reunioes: { reuniao } } };
    if (dias.length !== retida) return Response.json(dados);
    if (caso === "400") {
      await trava.espera;
      return new Response(null, { status: 400 });
    }
    const bytes = new TextEncoder().encode(JSON.stringify(dados));
    return new Response(new ReadableStream({
      start(c) {
        c.enqueue(bytes.slice(0, 11));
        signal.addEventListener("abort", () => c.error(signal.reason), { once: true });
        void trava.espera.then(() => {
          if (!signal.aborted) {
            c.enqueue(bytes.slice(11));
            c.close();
          }
        });
      },
    }), { headers: { "content-type": "application/json" } });
  });
  const a = new AbortController(), b = new AbortController();
  const pedir = (sigla: string, fim: number, { signal }: AbortController) =>
    transporteSenado.run({ fila: { fetch }, signal }, () =>
      consultar({ sigla, dataInicio: "20231101", dataFim: "2023110" + fim }));
  const fatias = (fim: number) => fim === 9 ? 2 : 1;
  const pa = pedir("CCJ", fimA, a);
  try {
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(fatias(fimA)), { interval: 1 });
    const pb = pedir("CAE", fimB, b);
    await vi.waitFor(() => {
      expect(lidas).toHaveBeenCalledTimes(fatias(fimA) + fatias(fimB));
      expect(gravadas).toHaveBeenCalledTimes(fatias(fimB) - 1);
    }, { interval: 1 });
    expect(fetch).toHaveBeenCalledTimes(fatias(fimB));
    if (caso === "A") a.abort();
    if (caso === "B") b.abort();
    trava.liberar();
    const [ra, rb] = await Promise.all([pa, pb]);
    expect(fetch).toHaveBeenCalledTimes(fatias(fimB));
    if (caso === "400") {
      for (const r of [ra, rb]) {
        expect(r.structuredContent.diasNaoLidos).toEqual(["2023-11-09"]);
        expect(r.structuredContent.aviso).toBeTruthy();
      }
    } else {
      if (!a.signal.aborted) conferir(ra, "CCJ", [...oito, 9].slice(0, fimA));
      if (!b.signal.aborted) conferir(rb, "CAE", [...oito, 9].slice(0, fimB));
    }
  } finally {
    trava.liberar();
  }
});

it("libera cada espera, cancela só ao sair o último e descarta uma resposta atrasada", async () => {
  const lidas = vi.spyOn(l0, "l0Get");
  const fonte = barreira();
  const a = new AbortController(), b = new AbortController();
  let comum!: AbortSignal;
  const ler = ({ signal }: AbortController) =>
    transporteSenado.run({ fila: { fetch: vi.fn() }, signal }, () =>
      cachedFetch(AGENDA_RESUMO, {}, CACHE_DYNAMIC, async () => {
        comum = transporteSenado.getStore()!.signal;
        await fonte.espera;
        return "antiga";
      }));
  const pa = ler(a);
  try {
    await vi.waitFor(() => expect(comum).toBeDefined(), { interval: 1 });
    const pb = ler(b);
    await vi.waitFor(() => expect(lidas).toHaveBeenCalledTimes(2), { interval: 1 });
    a.abort();
    expect(comum.aborted).toBe(false);
    await expect(pa).rejects.toBe(a.signal.reason);
    b.abort();
    await expect(pb).rejects.toBe(b.signal.reason);
    expect(comum.aborted).toBe(true);
    const repetir = () => cachedFetch(AGENDA_RESUMO, {}, CACHE_DYNAMIC, async () => "nova");
    expect(await repetir()).toBe("nova");
    fonte.liberar();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(await repetir()).toBe("nova");
  } finally {
    fonte.liberar();
  }
});
