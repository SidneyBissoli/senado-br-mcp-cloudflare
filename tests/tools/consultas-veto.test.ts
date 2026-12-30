import { describe, expect, it } from "vitest";
import { cachedFetchWithMeta } from "../../src/cache/manager.js";
import { CACHE_ON_DEMAND } from "../../src/types.js";
import { fonteLocal } from "../support/fonte-local.js";

const itens = [{ Codigo: "45", Situacao: "Rejeitado" }, { Codigo: "46", Situacao: "Mantido" }];
const veto = { Codigo: "1", Materia: { Codigo: "32" }, MateriaVetada: { Codigo: "21" }, Dispositivos: { Dispositivo: itens } };
const porMateria = { ResultadoVetoMateriaCN: { Metadados: {}, Veto: veto } };
const voto = (i: number) => ({ NomeParlamentar: String(i), TipoVoto: i % 2 ? "Sim" : "Não" });
const painel = (Camara: unknown, Senado: unknown) => ({
  ResultadoVetoDispositivoCN: { Metadados: {}, Votacao: { Sessao: "1", ParteVetada: "art. 1", Camara, Senado } },
});

describe("C05 e C10 · chaves e coleções em resultado_veto", () => {
  const { chamar, urls } = fonteLocal("full", true);
  const ler = (tipo: string, codigo: number, bruto: unknown, pagina = 1, limite = 1) =>
    chamar("resultado_veto", { tipo, codigo, pagina, limite }, () => bruto);

  it("distingue na lista a matéria VET e o projeto vetado", async () => {
    const s = await chamar("vetos", { ano: 2019 }, () => ({ Vetos: { Veto: [{ ...veto, MateriaVetada: { Codigo: "21", Sigla: "PL" } }] } }));
    expect(s.vetos[0]).toMatchObject({ codigo: 1, codigoMateriaVeto: 32, materiaVetada: { codigo: 21 } });
  });

  it("ignora a lista e o resultado do formato anterior e reutiliza os novos", async () => {
    const baseUrl = "https://legis.senado.leg.br/dadosabertos";
    await cachedFetchWithMeta("senado_vetos", { baseUrl, path: "/materia/vetos/2019", formato: 3 },
      CACHE_ON_DEMAND, async () => [{ codigo: 1 }]);
    await cachedFetchWithMeta("senado_resultado_veto", {
      baseUrl, path: "/plenario/resultado/veto/materia/32", identificacao: null, formato: 3,
    }, CACHE_ON_DEMAND, async () => ({ bruto: {}, publicada: null }));
    for (const leituras of [1, 0]) {
      const lista = await chamar("vetos", { ano: 2019 }, () => ({ Vetos: { Veto: [veto] } }));
      expect(lista.vetos[0].codigoMateriaVeto).toBe(32);
      expect(urls).toHaveLength(leituras);
      const r = await ler("materia", 32, porMateria);
      expect(r.total).toBe(2);
      expect(urls).toHaveLength(leituras);
    }
  });

  it("pagina por matéria do veto, com uma leitura e fim vazio", async () => {
    for (const p of [1, 2, 3]) {
      const s = await ler("materia", 32, porMateria, p);
      expect(s.resultado.Veto.Dispositivos.Dispositivo).toEqual(itens.slice(p - 1, p));
      expect(s.proximaPagina).toBe(p === 1 ? 2 : null);
      expect(urls).toHaveLength(p === 1 ? 1 : 0);
    }
  });

  it.each(["21", "32x", null])("recusa código da matéria divergente ou inválido (%s) antes do cache", async Codigo => {
    await expect(ler("materia", 32, { Veto: { ...veto, Materia: { Codigo } } })).rejects.toThrow(/fonte/i);
    expect((await ler("materia", 32, porMateria)).total).toBe(2);
    expect(urls).toHaveLength(1);
  });

  it.each([null, { Voto: [voto(900), voto(901)] }])("conserva as Casas, os votos e o fim sem inventar presença", async Senado => {
    const Camara = { Voto: Array.from({ length: 442 }, (_, i) => voto(i)) };
    const bruto = painel(Camara, Senado);
    const c = [], s = [];
    let proxima = 1;
    for (let p = 1; p <= 10; p++) {
      const r = await ler("dispositivo", 45, bruto, p, 99);
      expect(r.unidade).toBe("resultados");
      expect(r.unidadeResultado).toBe("registros de votação");
      expect(r.argumentosProximaPagina).toEqual(r.temMais
        ? { tipo: "dispositivo", codigo: 45, pagina: p + 1, limite: 99 } : null);
      const v = r.resultado.Votacao;
      expect(v.ParteVetada).toBe("art. 1");
      expect(r.aviso).toMatch(/código/i);
      expect(r.aviso).toContain("total soma os registros");
      expect(r.total).toBe(442 + (Senado ? 2 : 0));
      if (!Senado) expect(v.Senado).toBeNull();
      expect(urls).toHaveLength(p === 1 ? 1 : 0);
      if (!proxima) { expect(r.count).toBe(0); break; }
      expect(r.primeiroRegistro).toBe(c.length + s.length + 1);
      c.push(...v.Camara.Voto);
      if (v.Senado) s.push(...v.Senado.Voto);
      proxima = r.proximaPagina;
    }
    expect(c).toEqual(Camara.Voto);
    expect(s).toEqual(Senado?.Voto ?? []);
  });

  it.each([painel(null, null), painel({ Voto: [voto(1)] }, { Outra: [] }), painel({ Voto: [null] }, null),
    { Veto: veto }, { ResultadoVetoDispositivoCN: { Metadados: {} } }])("recusa raiz, vínculo ou Casa inválida e recupera", async bruto => {
    await expect(ler("dispositivo", 99, bruto)).rejects.toThrow(/fonte/i);
    expect((await ler("dispositivo", 99, painel(null, { Voto: voto(1) }))).total).toBe(1);
    expect(urls).toHaveLength(1);
  });

  it("distingue a votação inteira quando o cabeçalho exige partes", async () => {
    const bruto = painel({ Voto: [voto(5)] }, null);
    const v = bruto.ResultadoVetoDispositivoCN.Votacao;
    v.ParteVetada = "x".repeat(30000);
    let texto = "";
    for (let p = 1; p <= 10; p++) {
      const r = await ler("dispositivo", 45, bruto, p);
      expect(r).toMatchObject({ total: 1, unidade: "resultados", unidadeResultado: "votação completa" });
      texto += r.fragmento.texto;
      if (!r.temMais) break;
    }
    expect(JSON.parse(texto)).toEqual({ Votacao: v });
  });

  it("remonta um voto excepcional sem repetir nem cortar o texto", async () => {
    const longo = { ...voto(3), texto: "🗳️".repeat(23000) };
    const bruto = painel({ Voto: [voto(1), longo] }, { Voto: [voto(2)] });
    let texto = "";
    const inicio = await ler("dispositivo", 45, bruto);
    expect(inicio.resultado.Votacao.Camara.Voto).toEqual([voto(1)]);
    let prox = inicio.argumentosProximaPagina;
    for (let p = 2; p < 20; p++) {
      expect(prox).toEqual({ codigo: 45, tipo: "dispositivo", limite: 1, pagina: p });
      const r = await chamar("resultado_veto", prox, () => bruto);
      prox = r.argumentosProximaPagina;
      if (!r.temMais) {
        expect(r).toMatchObject({ primeiroRegistro: 3, count: 1, argumentosProximaPagina: null });
        expect(r.resultado.Votacao.Senado.Voto).toEqual([voto(2)]);
        break;
      }
      expect(r).toMatchObject({ primeiroRegistro: 2, count: 0, total: 3 });
      expect(r.fragmento.inicio).toBe(texto.length + 1);
      texto += r.fragmento.texto;
      expect(r.fragmento.fim).toBe(texto.length);
    }
    expect(prox).toBeNull();
    expect(JSON.parse(texto)).toEqual({ casa: "Camara", voto: longo });
  });
});
