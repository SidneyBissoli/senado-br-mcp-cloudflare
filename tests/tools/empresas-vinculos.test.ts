import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const ferramenta = "empresas_contratadas";
const nome = "Teste";
const vinculo = (id: unknown, sigla = "CT") => ({ id, sub_especie: { sigla }, numero_formatado: "N-" + id });
const empresa = (contratos: unknown, id = 12) => ({ nome, id, contratos });
const gravacao = () => corpo("empresas_contratadas-cnpj-vincora");

describe("empresa e vínculos", () => {
  const { chamar, urls } = fonteLocal("full");
  const buscar = async (lista: unknown[]) => (await chamar(ferramenta, { nome }, () => lista)).empresas[0];

  it("da Vincora aos seis aditivos usando o ID do contrato", async () => {
    const s = await chamar(ferramenta, { nome: "Vincora" }, gravacao);
    const e = s.empresas[0];
    expect(e).toMatchObject({ idEmpresa: 2705, totalVinculos: 1, totalContratos: 1, contratos: ["CT-CT/20240160"] });
    expect(s.provenance.derived).toBe(true);
    expect(s.cobertura).toMatch(/não comprova/i);
    const v = e.vinculos[0];
    expect(v).toMatchObject({ idContratacao: 7900, subEspecie: "CT", numero: "CT-CT/20240160", tipo: "contratos" });
    const a = await chamar("contratacao_detalhe", { tipo: v.tipo, id: v.idContratacao, secao: "aditivos" },
      () => corpo("contratacao_detalhe-7900-aditivos"));
    expect(urls).toEqual(["/adm-dadosabertos/api/v1/contratacoes/contratos/7900/aditivos"]);
    expect(a).toMatchObject({ total: 6, existencia: "confirmada" });
  });

  it("uma ata não é um contrato", async () => {
    const e = await buscar([empresa([vinculo(1, "RP")])]);
    expect(e).toMatchObject({ totalVinculos: 1, totalContratos: 0, contratos: [], porSubEspecie: { RP: 1 } });
    expect(e.vinculos[0]).toMatchObject({ tipo: "atas_registro_preco", idVinculo: 1, idContratacao: null });
  });

  it.each([["RP", 2624, "RP-RP/20120096"], ["NE", 1044, "NE-NE/20082832"]] as const)(
    "não encaminha o ID de %s para o detalhe de outro documento", async (sigla, id, numero) => {
      const e = await buscar([empresa([{ ...vinculo(id, sigla), numero_formatado: numero }])]);
      expect(e.vinculos[0]).toMatchObject({ subEspecie: sigla, idVinculo: id, numero, idContratacao: null });
      expect(urls).toHaveLength(1);
    });

  it("conta ocorrências de uma coleção, com as demais subespécies separadas", async () => {
    const itens = [vinculo(2), vinculo(4, "CC"), vinculo(7, "NE"), vinculo(8, "AC"), { id: 9 }];
    const e = await buscar([{ ...empresa(itens), atas_registro_preco: itens, notas_empenho: itens }]);
    expect(e.porSubEspecie).toEqual({ CT: 1, CC: 1, NE: 1, AC: 1, semSigla: 1 });
    expect(e.totalVinculos).toBe(5);
    expect(e.vinculos.map((v: any) => v.tipo)).toEqual(["contratos", null, "notas_empenho", null, null]);
    expect(e.vinculos[4].numero).toBeNull();
  });

  it.each([0, null, "2x", " ", 1.2])("não oferece um ID inválido %j como chave de detalhe", async id => {
    const e = await buscar([empresa([vinculo(id), vinculo("7900")])]);
    expect(e.vinculos.map((v: any) => v.idContratacao)).toEqual([null, 7900]);
  });

  it("ausência da coleção difere de vetor vazio", async () => {
    const a = await buscar([empresa(null)]);
    expect(a.totalVinculos).toBeNull();
    expect(a.totalContratos).toBeNull();
    expect((await buscar([empresa([])])).totalVinculos).toBe(0);
  });

  it("preserva mais de 30 vínculos sem duplicar o cadastro", async () => {
    const itens = Array.from({ length: 54 }, (_, i) => vinculo(i + 1));
    const e = await buscar([empresa(itens)]);
    expect(e.totalContratos).toBe(54);
    expect(e.vinculos.map((v: any) => v.idContratacao)).toEqual(itens.map(v => v.id));
  });

  it("reúne partes e empresas sem salto e encerra sem aviso falso", async () => {
    const itens = Array.from({ length: 701 }, (_, i) => vinculo(i + 1));
    const dados = [empresa(itens), empresa([vinculo(702, "RP")], 13)];
    const ids = [];
    let pagina = 1;
    for (; pagina < 20; pagina++) {
      const s = await chamar(ferramenta, { nome, pagina, limite: 100 }, () => dados);
      expect(s.total).toBe(2);
      expect(s.empresas).toHaveLength(1);
      const e = s.empresas[0];
      if (e.idEmpresa === 12) {
        expect(s.trecho).toMatchObject({ campo: "vinculos", inicio: ids.length + 1, total: 701 });
        expect(e.totalVinculos).toBe(701);
      }
      ids.push(...e.vinculos.map((v: any) => v.idVinculo));
      if (!s.temMais) { expect(s.aviso).toBeUndefined(); break; }
      expect(s.proximaPagina).toBe(pagina + 1);
      expect(s.aviso).toContain("pagina=" + (pagina + 1));
    }
    expect(ids).toEqual(Array.from({ length: 702 }, (_, i) => i + 1));
    expect(await chamar(ferramenta, { nome, pagina: pagina + 1, limite: 100 }, () => dados))
      .toMatchObject({ count: 0, total: 2, temMais: false });
  });
});
