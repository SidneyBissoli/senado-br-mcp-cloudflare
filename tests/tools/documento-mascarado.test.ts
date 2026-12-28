import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const documentos = ["123.***.***-45", "12.345", "12A345", null];
const contratos = () => documentos.map((cpf_cnpj, id) => ({ id: id + 1, empresa: { cpf_cnpj } }));
const empresas = () => documentos.map((cpf_cnpj, id) => ({ id, nome: "Exemplo", cpf_cnpj, contratos: [] }));

for (const perfil of ["full", "openai-app"] as const) {
  describe("Documento do contrato em " + perfil, () => {
    const { chamar } = fonteLocal(perfil);
    it("só considera exato o documento inteiro, sem juntar trechos separados", async () => {
      const s = await chamar("contratos", { cnpj: "12.345" }, contratos);
      expect(s.contratos.map((c: { id: number }) => c.id)).toEqual([2]);
    });
    it("mantém registros com máscara na consulta sem esse filtro", async () => {
      expect((await chamar("contratos", {}, contratos)).total).toBe(4);
    });
  });
}

describe("Documento parcial de empresas", () => {
  const { chamar } = fonteLocal("full");
  it.each([
    ["12345", [1]], ["12", [0, 1, 2]], ["45", [0, 1, 2]], ["23.4", [1]],
  ] as const)("procura %s em dígitos contíguos, preservando prefixo e sufixo", async (cnpj, ids) => {
    const s = await chamar("empresas_contratadas", { cnpj }, empresas);
    expect(s.empresas.map((e: { idEmpresa: number }) => e.idEmpresa)).toEqual(ids);
  });
});
