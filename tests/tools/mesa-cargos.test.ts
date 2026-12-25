import { describe, expect, it } from "vitest";
import { parseMembroMesa } from "../../src/tools/composicao.js";
import { fonteLocal } from "../support/fonte-local.js";
import cn from "../contract/fixtures/legado/mesa-cn.json?raw";
import sf from "../contract/fixtures/legado/mesa-sf.json?raw";

describe("Mesa por Casa", () => {
  const { chamar, urls } = fonteLocal("full");
  for (const [casa, chave, texto, rota] of [
    ["senado", "MesaSenado", sf, "/composicao/mesaSF.json"],
    ["congresso", "MesaCongresso", cn, "/composicao/mesaCN.json"],
  ] as const) {
    it(`associa o cargo ao parlamentar na Mesa do ${casa}`, async () => {
      const registro = JSON.parse(texto);
      const cargos = registro[chave].Colegiados.Colegiado.flatMap((c: any) => c.Cargos.Cargo);
      const r = await chamar("mesa", { casa }, () => registro);
      expect(urls).toEqual([rota]);
      expect(r.count).toBe(cargos.length);
      for (const c of cargos) {
        const [, partido, uf] = c.Bancada.match(/\((.+)-(\w{2})\)/);
        expect(r.membros).toContainEqual({
          cargo: casa === "congresso" ? c.TipoCargo : c.Cargo[0],
          codigo: c.Http ?? c.CodigoParlamentar,
          nome: c.NomeParlamentar.trim(), partido, uf,
        });
      }
    });
    it(`aceita lista vazia de ${casa}`, async () => {
      const r = await chamar("mesa", { casa }, () => ({ [chave]: { Colegiados: { Colegiado: [] } } }));
      expect(r).toMatchObject({ casa, count: 0, membros: [] });
    });
  }
  it("conserva a precedência dos formatos e não inventa o cargo", () => {
    expect(parseMembroMesa({ Cargo: ["A"], DescricaoCargo: "B", TipoCargo: "C" }).cargo).toBe("A");
    expect(parseMembroMesa({ DescricaoCargo: "B", TipoCargo: "C" }).cargo).toBe("B");
    expect(parseMembroMesa({ Cargo: [], TipoCargo: "C" }).cargo).toBe("C");
    expect(parseMembroMesa({ TipoCargo: "  " }).cargo).toBeNull();
    expect(parseMembroMesa({}).cargo).toBeNull();
  });
});
