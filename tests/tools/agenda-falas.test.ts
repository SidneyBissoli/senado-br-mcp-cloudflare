import { describe, expect, it } from "vitest";
import { captura, corpo, fonteLocal } from "../support/fonte-local.js";

function gravacao(id: string) {
  const rotas = new Map(captura(id).interacoes.map(i => [i.url, i.json]));
  return (url: URL) => {
    if (!rotas.has(url.href)) throw Error("Fora da gravação de " + id);
    return rotas.get(url.href);
  };
}

describe.each(["full", "openai-app"] as const)("Agenda de comissões em %s", perfil => {
  const { chamar, recusar, urls } = fonteLocal(perfil, true);
  const sigla = "CCJ";

  it("consulta as mesmas fatias e reaproveita o cache com as duas grafias", async () => {
    const fonte = gravacao("reunioes_comissao-ccj-2023-11");
    const periodo = { dataInicio: "20231101", dataFim: "20231110" };
    const r = await chamar("reunioes_comissao", { sigla, dataInicio: "2023-11-01", dataFim: "20231110" }, fonte);
    expect(r.periodo).toEqual(periodo);
    expect(urls).toHaveLength(2);
    expect(r.reunioes).toContainEqual(expect.objectContaining({ codigo: 12078, data: "2023-11-07" }));
    const outra = await chamar("reunioes_comissao", { sigla, ...periodo }, fonte);
    expect(outra.reunioes).toEqual(r.reunioes);
    expect(urls).toEqual([]);
  });

  it("distingue a data sem reunião da reunião anterior da CMA", async () => {
    const fonte = gravacao("reuniao_comissao-cma-20261221");
    const r = await chamar("reuniao_comissao", { sigla: "CMA", data: "2026-12-21" }, fonte);
    expect(r.encontrada).toBe(false);
    expect(r.ultimaReuniao).toMatchObject({ codigo: 15150, data: "2026-12-08" });
    expect(urls).toContain("/comissao/agenda/20261221.json");
  });

  it("valida calendário, sentido do intervalo e teto inclusivo antes da leitura", async () => {
    for (const data of ["2023-02-29", "20240231", "2024-02-31"]) {
      await recusar("reuniao_comissao", { sigla, data }, /inválida/i);
    }
    await recusar("reunioes_comissao", { sigla, dataInicio: "2024-02-01", dataFim: "20240303" }, /30 dias/);
    await recusar("reunioes_comissao", { sigla, dataInicio: "20240301", dataFim: "2024-02-29" }, /anterior/);
    await recusar("reunioes_comissao", { sigla, dataInicio: "2024-02-31" }, /inválida/i);
  });
});

describe("Datas e continuação de pronunciamentos", () => {
  const { chamar, recusar, urls } = fonteLocal("full", true);
  const pleno = "discursos_plenario", senador = "discursos_senador";
  const data = "2023-11-08", codigoSenador = 5672;

  it("agenda diária normalizada, com filtro e origem do dia solicitado", async () => {
    const r = await chamar("agenda_comissoes", { data, siglaComissao: "CAE" }, gravacao("agenda_comissoes-2023-11-08"));
    expect(urls).toEqual(["/comissao/agenda/20231108.json"]);
    expect(r.data).toBe("20231108");
    expect(r.reunioes.some((x: any) => x.codigo === 12096)).toBe(true);
    expect(r.reunioes.every((x: any) => x.data === data && x.comissao.sigla === "CAE")).toBe(true);
    await recusar("agenda_comissoes", { data: "2024-02-31" }, /inválida/i);
  });

  it.each(["2024-0229", "202402-29", "2024/02/29", "2024-2-29", "2024-02-29T00:00:00Z", 20240229, null])(
    "recusa grafia ou tipo fora do contrato (%j)", async valor => {
      await recusar("agenda_comissoes", { data: valor }, /data/i);
      await recusar(pleno, { dataInicio: valor, dataFim: "20240301" }, /dataInicio/);
    },
  );

  it.each([pleno, senador])("%s confere datas antes de fatiar", async nome => {
    const campos = nome === senador ? { codigoSenador } : {};
    for (const dataFim of ["20230229", "2023-02-29", "2024-02-31", "0000-01-01"]) {
      await recusar(nome, { ...campos, dataInicio: "20230101", dataFim }, /inválida/i);
    }
    await recusar(nome, { ...campos, dataInicio: "2024-03-01", dataFim: "20240229" }, /anterior/i);
  });

  it("preserva o dia bissexto e os limites de mês da fonte", async () => {
    const r = await chamar(pleno, { dataInicio: "2024-02-29", dataFim: "20240301" },
      () => ({ DiscursosSessao: { Sessoes: null } }));
    expect(urls.sort()).toEqual(["/plenario/lista/discursos/20240229/20240229.json",
      "/plenario/lista/discursos/20240301/20240301.json"]);
    expect(r).toMatchObject({ limite: 20, trecho: null, argumentosProximaPagina: null, total: 0 });
  });

  it("recusa limites excessivos na primeira página e nas seguintes", async () => {
    for (const limite of [80, 100]) for (const pagina of [1, 2]) {
      await recusar(pleno, { dataInicio: data, dataFim: data, limite, pagina }, /limite.*35/i);
    }
    await recusar(senador, { codigoSenador, limite: 61 }, /limite.*60/i);
  });

  it("copia as quatro páginas de 8 de novembro sem duplicar posições nem deduplicar textos", async () => {
    const id = "discursos_plenario-2023-11-08";
    const fonte = gravacao(id);
    const originais = corpo(id).DiscursosSessao.Sessoes.Sessao.flatMap((s: any) => s.Pronunciamentos.Pronunciamento);
    const registros = [];
    let args = { dataInicio: data, dataFim: data, limite: 35, pagina: 1 };
    for (const count of [35, 35, 35, 13]) {
      const r = await chamar(pleno, args, fonte);
      expect(r.total).toBe(118);
      expect(r.count).toBe(count);
      expect(r.limite).toBe(35);
      expect(r.trecho).toEqual({ inicio: registros.length + 1, fim: registros.length + count });
      expect(r.periodo).toEqual({ dataInicio: "20231108", dataFim: "20231108" });
      registros.push(...r.discursos);
      expect(r.argumentosProximaPagina).toEqual(registros.length < r.total
        ? { ...r.periodo, limite: 35, pagina: args.pagina + 1 } : null);
      if (args.pagina === 1) {
        // Uma redução ainda válida deslocaria a página para trás. A continuação
        // publicada conserva os filtros e o limite e começa exatamente em 36.
        const troca = await chamar(pleno, { ...r.argumentosProximaPagina, limite: 20 }, fonte);
        expect(troca.trecho.inicio).toBe(21);
        expect(troca.discursos[0].codigo).toBe(registros[20].codigo);
        expect(urls).toEqual([]);
      }
      args = r.argumentosProximaPagina;
    }
    expect(args).toBeNull();
    expect(registros.map(d => d.codigo)).toEqual(originais.map((p: any) => p.CodigoPronunciamento));
    expect(new Set(registros.map(d => d.codigoParlamentar).filter(Boolean)).size).toBe(47);
    expect(registros.filter(d => d.tipoUsoPalavra === "Discurso")).toHaveLength(10);
    expect(registros.filter(d => d.codigoParlamentar && d.resumo && d.indexacao).length).toBeGreaterThanOrEqual(2);
  });

  it("mantém tipo, casa, código e datas no histórico do senador", async () => {
    const filtros = { codigoSenador, tipo: "discursos", casa: "SF", dataInicio: "20231101", dataFim: "20231130", limite: 1 };
    const fonte = () => ({ Pronunciamentos: { Pronunciamento: [
      { CodigoPronunciamento: "1" }, { CodigoPronunciamento: "2" },
    ] } });
    const r = await chamar(senador, { ...filtros, dataInicio: "2023-11-01", dataFim: "2023-11-30" }, fonte);
    expect(r.argumentosProximaPagina).toEqual({ ...filtros, pagina: 2 });
    expect(urls[0]).toMatch(/dataFim=20231130.*dataInicio=20231101/);
    const s = await chamar(senador, r.argumentosProximaPagina, fonte);
    expect(urls).toEqual([]);
    expect(s).toMatchObject({ total: 2, trecho: { inicio: 2, fim: 2 }, argumentosProximaPagina: null });
    expect(s.discursos[0].codigo).toBe("2");
    await recusar(senador, { codigoSenador, dataInicio: data }, /dataFim/);
  });

  it("filtra apartes localmente, inclusive com só uma data, antes de contar e paginar", async () => {
    const args = { codigoSenador, tipo: "apartes", dataFim: data, limite: 1 };
    const r = await chamar(senador, args, () => ({ Apartes: { Aparte: [
      { DataPronunciamento: "2023-11-09" }, { DataPronunciamento: data }, { DataPronunciamento: "2023-11-07" },
    ] } }));
    expect(r.total).toBe(2);
    expect(r.argumentosProximaPagina).toEqual({ ...args, dataFim: "20231108", pagina: 2 });
    const ultima = await chamar(senador, r.argumentosProximaPagina);
    expect(ultima.discursos[0].data).toBe("2023-11-07");
    expect(ultima.argumentosProximaPagina).toBeNull();
  });
});
