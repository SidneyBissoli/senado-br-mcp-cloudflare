import { describe, it, expect } from "vitest";
import {
  avisoDeCobertura,
  avisoDeProcessosNaoLidos,
  fatiasDoPlano,
  juntarFatias,
  planoDeLeitura,
  MAX_MESES_SEM_FILTRO,
  SIGLAS_DAS_ENCERRADAS,
  SIGLAS_POR_IDA,
  SIGLAS_DOS_REQUERIMENTOS,
  ehFamiliaRequerimentos,
} from "../../src/utils/processo-fatiado.js";

const HOJE = "2026-12-01";

describe("planoDeLeitura (busca do /processo)", () => {
  it("filtro que destrava a fonte: uma ida, mesmo com janela longa", () => {
    for (const k of ["sigla", "numero", "codigoParlamentarAutor"]) {
      expect(planoDeLeitura({ [k]: "x", dataInicioApresentacao: "2019-01-01", dataFimApresentacao: "2025-12-31" }, HOJE).tipo).toBe("unica");
    }
  });

  // Bug de 06/12/2026: `termo` sozinho só via o que tramita hoje (o PL 805/2024 sumia).
  it("`termo`/`autor` sozinhos: leitura por tipo, que traz as encerradas", () => {
    for (const k of ["termo", "autor"]) {
      const p = planoDeLeitura({ [k]: "obsolescência" }, HOJE);
      expect(p.tipo).toBe("porTipo");
      if (p.tipo !== "porTipo") return;
      expect(p.soEncerradas).toBe(false);
      expect(p.grupos.flat()).toEqual([...SIGLAS_DAS_ENCERRADAS]);
      expect(p.grupos.every((g) => g.length >= 1 && g.length <= SIGLAS_POR_IDA)).toBe(true);
    }
  });

  // Pendência de 07/12/2026: as encerradas de tipos médios (mensagens, PLN, avisos, vetos…) faltavam.
  it("leitura por tipo: proposições e tipos médios, sem repetir sigla e sem os requerimentos", () => {
    const siglas = SIGLAS_DAS_ENCERRADAS;
    expect(new Set(siglas).size).toBe(siglas.length);
    for (const s of ["PL", "PEC", "MPV", "PLN", "MSG", "MSF", "VET", "AVS", "OFS", "SUG"]) expect(siglas).toContain(s);
    for (const s of SIGLAS_DOS_REQUERIMENTOS) expect(siglas).not.toContain(s);
  });

  // Decisão do dono de 07/12/2026: quem pede "requerimentos" recebe todos, atuais e históricos.
  it("`sigla: requerimentos`: as 31 siglas, RQS e REQ sozinhas, sem repetir, até 5 por ida", () => {
    for (const v of ["requerimentos", "Requerimento", " REQUERIMENTOS "]) expect(ehFamiliaRequerimentos(v)).toBe(true);
    for (const v of ["RQS", "REQ", "requerimentos de informação", undefined]) expect(ehFamiliaRequerimentos(v)).toBe(false);
    expect(SIGLAS_DOS_REQUERIMENTOS).toHaveLength(31);
    expect(new Set(SIGLAS_DOS_REQUERIMENTOS).size).toBe(31);
    const p = planoDeLeitura({ sigla: "REQUERIMENTOS", termo: "zika" }, HOJE);
    expect(p.tipo).toBe("requerimentos");
    if (p.tipo !== "requerimentos") return;
    expect(p.grupos.slice(0, 2)).toEqual([["RQS"], ["REQ"]]);
    expect(p.grupos.every((g) => g.length <= SIGLAS_POR_IDA)).toBe(true);
  });

  it("`sigla: requerimentos`: cada ida leva os demais filtros como vieram (com sigla a fonte aceita período longo e `tramitando=N`)", () => {
    const qp = { sigla: "requerimentos", termo: "zika", tramitando: "N", dataInicioApresentacao: "2010-01-01", dataFimApresentacao: "2020-12-31" };
    const f = fatiasDoPlano(qp, planoDeLeitura(qp, HOJE));
    expect(f).toHaveLength(8);
    expect(f.map((x) => x.q.sigla.split(",")).flat().sort()).toEqual([...SIGLAS_DOS_REQUERIMENTOS].sort());
    for (const x of f) expect(x.q).toMatchObject({ termo: "zika", tramitando: "N", dataInicioApresentacao: "2010-01-01", dataFimApresentacao: "2020-12-31" });
    expect(avisoDeCobertura(planoDeLeitura(qp, HOJE))).toMatch(/todas as 31 siglas/);
  });

  it("`termo` com parâmetro que destrava: uma ida", () => {
    expect(planoDeLeitura({ termo: "x", ano: "2024" }, HOJE).tipo).toBe("unica");
    expect(planoDeLeitura({ termo: "x", sigla: "PL" }, HOJE).tipo).toBe("unica");
    expect(planoDeLeitura({ termo: "x", tramitando: "S" }, HOJE).tipo).toBe("unica");
  });

  it("`termo` com janela: até um ano destrava; mais de um ano, ou só o fim, lê por tipo e filtra aqui", () => {
    expect(planoDeLeitura({ termo: "x", dataInicioApresentacao: "2024-01-01", dataFimApresentacao: "2025-01-01" }, HOJE).tipo).toBe("unica");
    expect(planoDeLeitura({ termo: "x", dataInicioApresentacao: "2026-03-01" }, HOJE).tipo).toBe("unica");
    const longa = planoDeLeitura({ termo: "x", dataInicioApresentacao: "2024-01-01", dataFimApresentacao: "2025-01-02" }, HOJE);
    expect(longa).toMatchObject({ tipo: "porTipo", inicio: "2024-01-01", fim: "2025-01-02" });
    expect(planoDeLeitura({ termo: "x", dataFimApresentacao: "2020-12-31" }, HOJE)).toMatchObject({ tipo: "porTipo", fim: "2020-12-31" });
  });

  it("`termo` com `tramitando=N`: só as encerradas, por tipo (a fonte dá 400 numa ida)", () => {
    expect(planoDeLeitura({ termo: "x", tramitando: "N" }, HOJE)).toMatchObject({ tipo: "porTipo", soEncerradas: true });
  });

  it("`tramitando=N` sem outro filtro: recusa (a fonte exige um)", () => {
    expect(planoDeLeitura({ tramitando: "N" }, HOJE).tipo).toBe("recusa");
    expect(planoDeLeitura({ tramitando: "N", ano: "2020" }, HOJE).tipo).not.toBe("recusa");
  });

  it("janela de até um mês: uma ida", () => {
    expect(planoDeLeitura({ dataInicioApresentacao: "2023-03-01", dataFimApresentacao: "2023-03-31" }, HOJE).tipo).toBe("unica");
  });

  it("janela de um ano sem filtro: doze meses do calendário", () => {
    const p = planoDeLeitura({ dataInicioApresentacao: "2023-01-01", dataFimApresentacao: "2023-12-31" }, HOJE);
    expect(p.tipo).toBe("meses");
    if (p.tipo !== "meses") return;
    expect(p.fatias).toHaveLength(12);
    expect(p.fatias[0]).toEqual({ inicio: "2023-01-01", fim: "2023-01-31" });
    expect(p.fatias[11]).toEqual({ inicio: "2023-12-01", fim: "2023-12-31" });
  });

  it("início sem fim: a janela vai até hoje", () => {
    const p = planoDeLeitura({ dataInicioApresentacao: "2026-06-15" }, HOJE);
    expect(p.tipo === "meses" && p.fatias.at(-1)).toEqual({ inicio: "2026-12-01", fim: HOJE });
  });

  it("mais de 24 meses sem filtro: recusa pedindo filtro", () => {
    const p = planoDeLeitura({ dataInicioApresentacao: "2019-01-01", dataFimApresentacao: "2025-12-31" }, HOJE);
    expect(p.tipo).toBe("recusa");
    expect(p.tipo === "recusa" && p.mensagem).toMatch(new RegExp(`${MAX_MESES_SEM_FILTRO} meses`));
  });

  it("`ano` sozinho: duas idas, por tramitação; com `tramitando`, uma", () => {
    expect(planoDeLeitura({ ano: "2025" }, HOJE).tipo).toBe("tramitacao");
    expect(planoDeLeitura({ ano: "2025", tramitando: "S" }, HOJE).tipo).toBe("unica");
  });

  it("`ano` com janela larga: fatia a janela por mês e mantém o ano", () => {
    expect(planoDeLeitura({ ano: "2025", dataInicioApresentacao: "2025-01-01", dataFimApresentacao: "2025-06-30" }, HOJE).tipo).toBe("meses");
  });
});

describe("fatiasDoPlano (por tipo)", () => {
  it("ida em tramitação + uma ida por grupo de siglas, sem a janela longa", () => {
    const qp = { termo: "obsolescência", dataInicioApresentacao: "2010-01-01", dataFimApresentacao: "2026-12-01" };
    const f = fatiasDoPlano(qp, planoDeLeitura(qp, HOJE));
    expect(f[0]).toEqual({ rotulo: "em tramitação", q: { termo: "obsolescência", tramitando: "S" } });
    const porSigla = f.slice(1);
    expect(porSigla.map((x) => x.q.sigla.split(",")).flat()).toEqual([...SIGLAS_DAS_ENCERRADAS]);
    for (const x of porSigla) {
      expect(x.q).not.toHaveProperty("dataInicioApresentacao");
      expect(x.q).not.toHaveProperty("tramitando");
      expect(x.q.sigla.split(",").length).toBeLessThanOrEqual(SIGLAS_POR_IDA);
    }
  });

  it("só encerradas: sem a ida em tramitação, e `tramitando=N` em cada grupo", () => {
    const qp = { autor: "Fulano", tramitando: "N" };
    const f = fatiasDoPlano(qp, planoDeLeitura(qp, HOJE));
    expect(f.every((x) => x.q.tramitando === "N" && x.q.sigla)).toBe(true);
  });

  it("avisoDeCobertura nomeia os tipos; nada fora do plano por tipo", () => {
    const aviso = avisoDeCobertura(planoDeLeitura({ termo: "x" }, HOJE));
    expect(aviso).toMatch(/encerradas dos tipos PL, .*PLN, MSG/);
    expect(aviso).toMatch(/NÃO entram os requerimentos .*sigla: "requerimentos"/);
    expect(avisoDeCobertura(planoDeLeitura({ termo: "x", tramitando: "N" }, HOJE))).toMatch(/NÃO entram os requerimentos .*sigla: "requerimentos"/);
    expect(avisoDeCobertura({ tipo: "unica" })).toBeUndefined();
  });
});

describe("juntarFatias", () => {
  it("junta na ordem da fonte (apresentação crescente, empate pelo id) sem repetir id", () => {
    const r = juntarFatias([
      [{ id: 3, dataApresentacao: "2025-02-01" }, { id: 1, dataApresentacao: "2025-01-05" }],
      [{ id: 2, dataApresentacao: "2025-01-05" }, { id: 3, dataApresentacao: "2025-02-01" }],
    ]);
    expect(r.map((p) => p.id)).toEqual([1, 2, 3]);
  });
});

describe("avisoDeProcessosNaoLidos", () => {
  it("nomeia os meses ou a parte que faltou; nada quando tudo veio", () => {
    expect(avisoDeProcessosNaoLidos([], { tipo: "tramitacao" })).toBeUndefined();
    expect(avisoDeProcessosNaoLidos(["2023-03"], { tipo: "meses", fatias: [] })).toMatch(/os meses 2023-03.*INCOMPLETOS/);
    expect(avisoDeProcessosNaoLidos(["em tramitação"], { tipo: "tramitacao" })).toMatch(/a parte em tramitação/);
  });
});

describe("deliberações", () => {
  it("uma janela destrava a busca por termo, sem termo e com tramitando=N", () => {
    const filtros: Record<string, string>[] = [{ termo: "animais" }, {}, { tramitando: "N" }];
    for (const q of filtros) {
      expect(planoDeLeitura({ ...q, dataInicioDeliberacao: "2026-01-01", dataFimDeliberacao: "2026-12-21" }).tipo).toBe("unica");
    }
  });
  it("mantém as 31 siglas dos requerimentos e repassa os filtros", () => {
    const q = { sigla: "requerimentos", dataFimDeliberacao: "2026-12-21", siglaTipoDeliberacao: "PREJUDICADO" };
    const plano = planoDeLeitura(q);
    expect(plano.tipo).toBe("requerimentos");
    for (const fatia of fatiasDoPlano(q, plano)) expect(fatia.q).toMatchObject({
      dataFimDeliberacao: "2026-12-21", siglaTipoDeliberacao: "PREJUDICADO",
    });
  });
  it("evita o padrão silencioso de só tramitação quando há apenas o tipo", () => {
    expect(planoDeLeitura({ siglaTipoDeliberacao: "PREJUDICADO" }).tipo).toBe("recusa");
  });
});
