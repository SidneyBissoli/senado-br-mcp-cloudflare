import { describe, expect, it } from "vitest";
import { ancestrais, construirIndice, resolverOrgao } from "../../src/estrutura/resolver.js";
import { indiceEstrutura } from "../../src/tools/estrutura.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const nome = "Serviço de Comunicação Integrada";
const variantes = [["SERCOINT", "ILB", 10596, 5], ["SECINT", "SECOM", 10664, 2]] as const;
const servidores = corpo("servidores-subordinadas-sgm");

for (const inversa of [false, true]) {
  const original = construirIndice();
  const indice = inversa ? construirIndice([...original.orgaos].reverse()) : original;
  it(`resolve só referências inequívocas (ordem invertida = ${inversa})`, () => {
    expect(resolverOrgao(indice, nome)).toBeNull();
    expect(resolverOrgao(indice, "servico comunicacao INTEGRADA")).toBeNull();
    expect(resolverOrgao(indice, "unidade inexistente")).toBeNull();
    expect(resolverOrgao(indice, "diretoria geral")).toBe(resolverOrgao(indice, "DGER"));
    expect(resolverOrgao(indice, "cotin")?.cod).toBe(9148);
    for (const [sigla, pai, cod] of variantes) {
      expect(resolverOrgao(indice, sigla.toLowerCase())?.cod).toBe(cod);
      expect(ancestrais(indice, cod).map(o => o.sigla)).toContain(pai);
    }
  });
}

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar, recusar, urls } = fonteLocal(perfil);
  for (const inversa of [false, true]) {
    it(`orienta a escolha antes de buscar pessoal (ordem invertida = ${inversa})`, async () => {
      const indice = indiceEstrutura();
      const salvo = { ...indice };
      try {
        if (inversa) Object.assign(indice, construirIndice([...indice.orgaos].reverse()));
        const dica = /ambígu.*SECINT.*SECOM.*SERCOINT.*ILB/i;
        await recusar("estrutura_organizacional", { unidade: nome }, dica);
        await recusar("servidores", { subordinadasA: "servico de comunicacao integrada" }, dica);
        await recusar("servidores", { subordinadasA: nome, situacao: "inativos" }, dica);
      } finally { Object.assign(indice, salvo); }
    });
  }
  it("não amplia a consulta quando a unidade é desconhecida ou vazia", async () => {
    for (const unidade of ["unidade inexistente", ""]) {
      await recusar("estrutura_organizacional", { unidade }, /não encontrada/);
      await recusar("servidores", { subordinadasA: unidade }, /não encontrada/);
    }
  });
  for (const [sigla, pai, , total] of variantes) {
    it(`preserva o caminho e a lotação de ${sigla}`, async () => {
      const s = await chamar("estrutura_organizacional", { unidade: sigla.toLowerCase() });
      expect(s.unidade).toEqual({ sigla, nome });
      expect(s.caminho.map((o: any) => o.sigla)).toContain(pai);
      const r = await chamar("servidores", { subordinadasA: sigla }, () => servidores);
      expect(r.subordinadasA).toEqual(s.unidade);
      expect(r.total).toBe(total);
      expect(r.servidores.map((p: any) => p.lotacao.sigla)).toEqual(Array(total).fill(sigla));
    });
  }
  it("mantém a consulta de inativos pela sigla inequívoca", async () => {
    const r = await chamar("servidores", { subordinadasA: "DGER", situacao: "inativos" });
    expect(urls[0]).toMatch(/servidores\/inativos$/);
    expect(r.total).toBe(0);
  });
});
