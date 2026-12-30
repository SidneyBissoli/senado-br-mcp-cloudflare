import { describe, expect, it } from "vitest";
import { cachedFetchWithMeta } from "../../src/cache/manager.js";
import { CACHE_DYNAMIC } from "../../src/types.js";
import { fonteLocal } from "../support/fonte-local.js";

describe("O aparteante e o orador do pronunciamento", () => {
  const { chamar, urls } = fonteLocal("full", true);
  const args = { tipo: "apartes", codigoSenador: 10, limite: 1 };
  const fonte = (Orador: unknown) => ({ ApartesParlamentar: { Parlamentar: {
    IdentificacaoParlamentar: { CodigoParlamentar: "10", NomeParlamentar: "Aparteante" },
    Apartes: { Aparte: ["31", "32"].map(CodigoPronunciamento => ({
      CodigoPronunciamento, DataPronunciamento: "2023-10-17", Orador,
      TipoUsoPalavra: { Descricao: "Discurso" }, SessaoPlenaria: { CodigoSessao: "41" },
      SiglaPartidoParlamentarNaData: "PL", UfParlamentarNaData: "SC",
    })) },
  } } });
  it("atribui resumo, sessão, partido e UF ao orador em ambas as páginas", async () => {
    for (const pagina of [1, 2]) {
      const s = await chamar("discursos_senador", { ...args, pagina }, () => fonte({
        CodigoParlamentar: "20", NomeParlamentar: "Orador", SiglaPartidoParlamentarNaData: "PL", UfParlamentarNaData: "SC",
      }));
      expect(s).toMatchObject({
        codigoSenador: 10, unidade: "apartes", total: 2, pagina, count: 1,
        porTipoUsoPalavra: [{ tipoUsoPalavra: "Discurso", total: 2 }],
        discursos: [{ codigo: String(30 + pagina), codigoSessao: 41, codigoParlamentar: 20,
          nomeParlamentar: "Orador", partido: "PL", uf: "SC", nomeAparteante: "Aparteante" }],
      });
      expect(s.criterioApartes).toMatch(/orador/);
      if (pagina === 1) expect(s.aviso).toContain("pagina=2");
    }
  });
  it("ignora um aparte guardado com a identidade antiga e reutiliza a projeção corrigida", async () => {
    await cachedFetchWithMeta("senado_discursos_senador", {
      baseUrl: "https://legis.senado.leg.br/dadosabertos", codigo: 10, tipo: "apartes", formato: 2,
    }, CACHE_DYNAMIC, async () => [{ codigo: "31", nomeParlamentar: "Aparteante" }]);
    const ler = () => chamar("discursos_senador", args, () => fonte({
      CodigoParlamentar: "20", NomeParlamentar: "Orador",
    }));
    for (const leituras of [1, 0]) {
      const s = await ler();
      expect(s.discursos[0]).toMatchObject({ nomeParlamentar: "Orador", nomeAparteante: "Aparteante" });
      expect(urls).toHaveLength(leituras);
    }
  });
  it.each([null, { CodigoParlamentar: "20x" }])("não substitui o orador ausente pelo autor do aparte", async orador => {
    const s = await chamar("discursos_senador", args, () => fonte(orador));
    expect(s.discursos[0]).toMatchObject({ codigoParlamentar: null, nomeParlamentar: null, nomeAparteante: "Aparteante" });
  });
});
