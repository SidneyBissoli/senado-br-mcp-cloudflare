import { describe, expect, it } from "vitest";
import { captura, corpo, fonteLocal } from "../support/fonte-local.js";
import { parseProcessoDetalhe as materia } from "../../src/tools/materias.js";
import { parseProcessoDetalhe as processo } from "../../src/tools/processos.js";

const pec = corpo("obter_processo-8503515");
const camara = { autor: "Câmara dos Deputados", siglaTipo: "CAMARA", idEnte: 2, ordem: 1 };
const iniciativa = { autor: "Baleia Rossi", codigoParlamentar: 5809, ordem: 1, siglaEnte: "CD" };
const gravacao = captura("obter_materia-158930").interacoes;
const fonte = (u: URL) => gravacao.find(r => new URL(r.url).pathname === u.pathname)!.json;

for (const [nome, ler] of [["matéria", materia], ["processo", processo]] as const) {
  describe(nome, () => {
    it("conserva as duas listas e os vínculos da PEC 45", () => {
      expect(ler(pec)).toMatchObject({
        autoriaIniciativa: [iniciativa], autoriaDocumento: [camara],
        idDocumento: pec.documento.id, idProcessoCasaInicial: pec.idProcessoCasaInicial,
        identificacaoProcessoInicial: pec.identificacaoProcessoInicial, siglaCasaIniciadora: pec.siglaCasaIniciadora,
      });
    });
    it("mantém papéis coincidentes e a ordem publicada sem deduplicar", () => {
      const outros = { autor: "Outro autor", ordem: 2, outrosAutoresNaoInformados: "Sim" };
      const p = { autoriaIniciativa: [iniciativa, outros], documento: { autoria: [iniciativa, camara] } };
      expect(ler(p)).toMatchObject({ autoriaIniciativa: [iniciativa, outros], autoriaDocumento: [iniciativa, camara] });
    });
    it("não deriva uma lista da outra nem do resumo", () => {
      expect(ler({ documento: { autoria: camara } })).toMatchObject({ autoriaIniciativa: null, autoriaDocumento: [camara] });
      expect(ler({ autoriaIniciativa: [iniciativa] })).toMatchObject({ autoriaIniciativa: [iniciativa], autoriaDocumento: null });
      expect(ler({ documento: { resumoAutoria: "Texto" } })).toMatchObject({ autoriaIniciativa: null, autoriaDocumento: null });
      expect(ler({})).toMatchObject({ autoriaIniciativa: null, autoriaDocumento: null, idDocumento: null });
    });
  });
}

it("explicita a origem de cada campo legado inclusive quando só há iniciativa", () => {
  expect(materia(pec)).toMatchObject({ autor: camara.autor, origemAutor: "documento.autoria" });
  expect(processo(pec)).toMatchObject({ autoria: camara.autor, origemAutoria: "documento.resumoAutoria" });
  const p = { autoriaIniciativa: [iniciativa], documento: { autoria: [] } };
  expect(materia(p)).toMatchObject({ autor: iniciativa.autor, origemAutor: "autoriaIniciativa" });
  expect(processo(p)).toMatchObject({ autoria: null, origemAutoria: null });
  expect(materia({})).toMatchObject({ autor: null, origemAutor: null });
});

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar } = fonteLocal(perfil);
  it("recusa vínculos divergentes ou ambíguos", async () => {
    for (const resumos of [[{ id: 2, codigoMateria: 3 }],
      [{ id: 2, codigoMateria: 158930 }, { id: 3, codigoMateria: 158930 }]]) {
      await expect(chamar("obter_materia", { codigoMateria: 158930 },
        u => u.pathname.endsWith("/processo.json") ? resumos : []))
        .rejects.toThrow(/processo único/);
    }
    await expect(chamar("obter_materia", { codigoMateria: 158930 },
      u => u.pathname.endsWith("/8503515.json") ? { ...pec, codigoMateria: 17 } : fonte(u)))
      .rejects.toThrow(/divergente/);
    if (perfil === "full") {
      await expect(chamar("obter_processo", { idProcesso: 1 }, () => pec)).rejects.toThrow(/divergente/);
    }
  });
  it("navega da reunião e da busca à matéria sem perder a ressalva", async () => {
    const r = await chamar("reuniao_comissao", { codigoReuniao: 12078, incluirTextoResultado: true },
      () => corpo("reuniao_comissao-12078"));
    const item = r.partes[0].itens[0];
    expect(item.textoResultado).toMatch(/substitutivo/i);
    const busca = await chamar("buscar_materias", { sigla: "PEC", numero: 45, ano: 2019 },
      () => corpo("buscar_materias-pec-45-2019"));
    expect(busca.materias[0]).toMatchObject({ codigo: item.codigoMateria, idProcesso: item.idProcesso });
    const m = await chamar("obter_materia", { codigoMateria: item.codigoMateria }, fonte);
    expect(m).toMatchObject({ codigo: 158930, idProcesso: 8503515, autor: camara.autor,
      origemAutor: "documento.autoria", autoriaIniciativa: [iniciativa], autoriaDocumento: [camara] });
    expect(m.provenance.field_sources.find((f: any) => f.source_url.endsWith("/processo/8503515")).fields)
      .toEqual(expect.arrayContaining(["autoriaIniciativa", "autoriaDocumento", "origemAutor"]));
  });
  if (perfil === "full") it("navega nas duas direções e conserva a origem do resumo", async () => {
    const p = await chamar("obter_processo", { idProcesso: 8503515 }, fonte);
    const m = await chamar("obter_materia", { codigoMateria: p.codigoMateria }, fonte);
    const volta = await chamar("obter_processo", { idProcesso: m.idProcesso }, fonte);
    for (const detalhe of [p, volta]) {
      expect(detalhe).toMatchObject({ id: m.idProcesso, codigoMateria: m.codigo, autoria: camara.autor,
        origemAutoria: "documento.resumoAutoria", autoriaIniciativa: [iniciativa], autoriaDocumento: [camara] });
    }
  });
});
