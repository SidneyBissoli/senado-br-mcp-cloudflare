import { describe, expect, it } from "vitest";
import { captura, fonteLocal } from "../support/fonte-local.js";
import { agregarPorPartido, enxugarParaPartidos, parseProcessoResumo, partidosDaAutoria } from "../../src/tools/materias.js";
import { compactAutoria } from "../../src/tools/processos.js";

const amostra = captura("buscar_materias-mar-abr-2023-por-mes").interacoes.flatMap(i => i.json as any[]);
const ids = [8382601, 8416730, 8418276];
const parciais = amostra.filter(p => /e outros/i.test(p.autoria));

it("reconcilia os partidos dos dois meses sem completar a UF", () => {
  expect(amostra).toHaveLength(1155);
  for (const id of ids) {
    const p = amostra.find(p => p.id === id);
    expect(p.autoria).toContain("(PL/)");
    expect(partidosDaAutoria(p.autoria)).toEqual({ partidos: ["PL"], incompleta: false });
  }
  const r = agregarPorPartido(amostra.map(parseProcessoResumo).map(enxugarParaPartidos));
  expect(r.partidos.find(p => p.partido === "PL")?.materias).toBe(230);
  expect(r.autoriaIncompleta).toBe(8);
});

it("não infere sigla do cargo, do nome da instituição nem de parênteses sem partido", () => {
  for (const a of ["Líder do PL X", "Comissão do PL", "X (/RJ)", "X ( / )", "X (PL)", "X (PL/X)"]) {
    expect(partidosDaAutoria(a).partidos).toEqual([]);
  }
  expect(partidosDaAutoria("Senadora X (UNIÃO/), Senador Y (PODE/), Z (PODEMOS/SP)").partidos)
    .toEqual(["UNIÃO", "PODEMOS"]);
});

it("não credita o primeiro lugar ao partido de outro autor", () => {
  const itens = ["Comissão de Constituição, Justiça e Cidadania, Senador Y (PL/)",
    "Senadora X (/BA), Senador Y (PL/)"].map(autoria => enxugarParaPartidos(parseProcessoResumo({ autoria })));
  expect(agregarPorPartido(itens).partidos).toMatchObject([{ partido: "PL", materias: 2, comoPrimeiroAutor: 0 }]);
});

it("distingue autores explícitos, lista parcial e ausência", () => {
  expect(parciais).toHaveLength(8);
  for (const p of parciais) {
    expect(compactAutoria(p.autoria)).toMatchObject({ totalAutores: null, autoresIdentificados: 1, situacaoAutoria: "parcial" });
  }
  for (const v of [" ", undefined, null, {}, "e outros."]) {
    expect(compactAutoria(v)).toMatchObject({ totalAutores: null, autoresIdentificados: null, situacaoAutoria: "indisponivel" });
  }
  expect(compactAutoria("Comissão de Constituição, Justiça e Cidadania").totalAutores).toBe(1);
  expect(compactAutoria("Cidadão A, Cidadão B, Cidadão C").totalAutores).toBe(3);
  expect(compactAutoria("Senador A (PL/), Comissão de Constituição, Justiça e Cidadania").totalAutores).toBe(2);
});

it("distingue o corte local do corte da fonte", () => {
  const lista = "Senadora A (PL/), Senador B (PT/SP), Senador C (MDB/DF), Senador D (PSD/RJ)";
  expect(compactAutoria(lista)).toMatchObject({ totalAutores: 4, situacaoAutoria: "completa" });
  const parcial = compactAutoria(lista + " e outros.");
  expect(parcial).toMatchObject({ totalAutores: null, autoresIdentificados: 4, situacaoAutoria: "parcial" });
  expect(parcial.autoria).toMatch(/e outros/i);
  expect(parcial.autoria).not.toMatch(/no total/i);
});

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar, urls } = fonteLocal(perfil);
  it("mantém filtros em todos os meses e ignora linhas da outra janela", async () => {
    const r = await chamar("buscar_materias", { ano: 2023, agruparPor: "partido", autorNome: "Portinho", tramitando: false },
      () => amostra.filter(p => ids.includes(p.id)));
    expect(urls).toHaveLength(12);
    expect(urls.every(u => u.includes("autor=Portinho") && u.includes("tramitando=N"))).toBe(true);
    expect(r.totalMaterias).toBe(3);
    expect(r.partidos).toEqual([{ partido: "PL", materias: 3, comoPrimeiroAutor: 3, porSigla: { REQ: 1, RQS: 2 } }]);
  });
  it("marca a falta de autoria e a lista cortada na contagem", async () => {
    const r = await chamar("buscar_materias", { ano: 2023, agruparPor: "partido" },
      () => [parciais[0], { id: 19, dataApresentacao: "2023-04-01" }]);
    expect(r).toMatchObject({ totalMaterias: 2, autoriaIncompleta: 1, autoriaIndisponivel: 1 });
    expect(r.aviso).toMatch(/e outros/);
    expect(r.aviso).toMatch(/indisponível/);
  });
  it("preserva a autoria publicada no recorte da matéria", async () => {
    const p = amostra.find(p => p.id === 8385226);
    const r = await chamar("buscar_materias", { sigla: "REQ", numero: 9, ano: 2023, autorNome: "Gabrilli" }, () => [p]);
    expect(urls[0]).toContain("autor=Gabrilli");
    expect(r.materias[0]).toMatchObject({ idProcesso: p.id, autor: p.autoria, situacaoAutoria: "parcial" });
  });
  if (perfil === "full") it("REQ 9 da CDH tem um autor identificado e total desconhecido", async () => {
    const r = await chamar("search_processos", { sigla: "REQ", numero: 9, ano: 2023, autor: "Gabrilli" },
      () => parciais.filter(p => p.id === 8385226));
    expect(urls[0]).toContain("autor=Gabrilli");
    expect(r.processos[0]).toMatchObject({ id: 8385226, autoresIdentificados: 1, totalAutores: null, situacaoAutoria: "parcial" });
    expect(r.aviso).toMatch(/parcial/i);
  });
});
