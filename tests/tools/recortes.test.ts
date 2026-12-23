// Cruzamentos de gravações via MCP. Sem alteração nas fixtures e sem acesso à rede.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { criarClienteDeTeste } from "@sbissoli/mcp-tool-tests/cliente";
import { bancoC3, d1De } from "../scraper/camada3-fixture.js";
import { fornecedoresCeaps } from "../../src/tools/senadores-admin.js";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";
import { lerGravacao, reproduzirFetch } from "../support/gravacao.js";
import { LIMITE_RESPOSTA_CARACTERES } from "../support/casos-amplos.js";

const captura = (id: string) => lerGravacao("tests/fixtures/tools/" + id)!;
const anual = "votacoes_senador-5672-2023";
const dia = "search_votacoes-2023-11-08";
const filtro = { codigoParlamentar: 5672, dataInicio: "20230101", dataFim: "20231231", limite: 100, pagina: 1 };
const porCodigo = (lista: any[], codigo: number) => lista.find(v => v.codigoVotacao === codigo);

describe.each(["full", "openai-app"] as const)("Recortes no perfil %s", toolProfile => {
  const cliente = criarClienteDeTeste({
    criarServidor: () => createServer({} as Env, undefined, { toolProfile }),
    antesDeCadaChamada: _resetStore,
  });
  beforeAll(() => { vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true); });
  afterAll(async () => { vi.restoreAllMocks(); await cliente.fechar(); });

  async function ler(id: string, args?: Record<string, unknown>, nome?: string) {
    const g = captura(id);
    const replay = reproduzirFetch(g.interacoes);
    try {
      const { estruturado: s, texto } = await cliente.chamarTool(nome ?? g.tool, args ?? g.args);
      expect(replay.naoGravados).toEqual([]);
      expect(replay.pendentes()).toEqual([]);
      expect(texto.length).toBeLessThan(LIMITE_RESPOSTA_CARACTERES);
      const { provenance, attribution, ...dados } = s;
      expect(provenance).toBeTruthy();
      expect(attribution).toBeTruthy();
      const corpo = JSON.parse(texto.slice(0, texto.lastIndexOf("}") + 1));
      // O app omite meta do conteúdo estruturado. Os dados e avisos têm de chegar nos dois canais.
      if (toolProfile === "openai-app") delete corpo.meta;
      expect(corpo).toEqual(dados);
      return s;
    } finally { replay.parar(); }
  }

  it("L01 — a mesma votação com um registro e com os 81 do plenário", async () => {
    for (const [id, n] of [[anual, 1], [dia, 81]] as const) {
      const linhas = captura(id).interacoes[0].json as any[];
      expect(linhas.find(v => v.codigoSessaoVotacao === 6773).votos).toHaveLength(n);
    }
    const parcial = await ler(anual, filtro, "senado_search_votacoes");
    const completa = await ler(dia);
    expect(porCodigo(completa.votacoes, 6773)).toMatchObject({ totalSim: 53, totalNao: 24, placarComputado: true });
    const item = porCodigo(parcial.votacoes, 6773);
    expect(item).toMatchObject({ totalSim: null, totalNao: null, totalAbstencao: null });
    expect(item.placarComputado).toBeUndefined();
    expect(parcial.provenance.derived).not.toBe(true);
    expect(parcial.avisoPlacar).toMatch(/indisponível.*sem.*codigoParlamentar.*siglaVotoParlamentar/i);
    expect(parcial.aviso).toContain("2");
  });

  it.each([{ siglaVotoParlamentar: "Sim" }, { siglaVotoParlamentar: "Sim", codigoParlamentar: 5672 }])(
    "L01 — filtro %j mantém só os totais publicados", async args => {
      const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json([
        { votos: [{ siglaVotoParlamentar: "Sim" }] },
        { totalVotosSim: 0, totalVotosNao: 7, totalVotosAbstencao: 0 },
      ]));
      try {
        const { estruturado: s } = await cliente.chamarTool("senado_search_votacoes", args);
        expect(s.votacoes[0].totalSim).toBeNull();
        expect(s.votacoes[1]).toMatchObject({ totalSim: 0, totalNao: 7, totalAbstencao: 0 });
        expect(s.avisoPlacar).toContain("indisponível");
        expect(mock).toHaveBeenCalledTimes(1);
      } finally { mock.mockRestore(); }
    },
  );

  it("C01 — a reunião fornece chaves distintas para continuar a consulta", async () => {
    const id = "reuniao_comissao-12078";
    const busca = await ler("buscar_materias-pec-45-2019");
    const item = (await ler(id)).partes[0].itens[0];
    expect(item.codigoMateria).toBe(busca.materias[0].codigo);
    expect(item.idProcesso).toBe(busca.materias[0].idProcesso);
    expect(item).toMatchObject({ codigoMateria: 158930, idProcesso: 8503515, resultado: "Aprovado o relatório", resultadoResumido: true });
    const completa = await ler(id, { codigoReuniao: 12078, incluirTextoResultado: true });
    const deliberacao = completa.partes[0].itens[0];
    expect(completa.avisoResultado).toMatch(/proposta.*comissão.*promulgação/i);
    expect(deliberacao.textoResultado).toHaveLength(1658);
    expect(deliberacao.textoResultado).toMatch(/substitutivo/i);
    expect(deliberacao.textoResultado).toMatch(/prejudicad/i);
    expect(deliberacao.resultadoResumido).toBeUndefined();
    const { codigoMateria, idProcesso } = item;
    expect((await ler("obter_materia-158930", { codigoMateria })).identificacao).toBe("PEC 45/2019");
    expect((await ler("votos_materia-158930", { codigoMateria })).codigoMateria).toBe(158930);
    if (toolProfile === "full") expect((await ler("obter_processo-8503515", { idProcesso })).codigoMateria).toBe(158930);
    else expect(await cliente.nomesDasTools()).not.toContain("senado_obter_processo");
  });

  it("A02 — o ranking e o agregado de fornecedores conciliam em centavos", async () => {
    const id = "ceaps-2023-por-tipo";
    const a = await ler(id, { ano: 2023, modo: "por-fornecedor", limite: 150 });
    const b = await ler(id, { ano: 2023, estatisticas: true, agruparPor: "fornecedor" });
    const linhas = captura(id).interacoes[0].json as any[];
    const referencia = new Map<string, number>();
    for (const d of linhas) referencia.set(d.cpfCnpj, (referencia.get(d.cpfCnpj) ?? 0) + Math.round(d.valorReembolsado * 100));
    const todos = fornecedoresCeaps(linhas);
    expect(todos.length).toBe(referencia.size);
    expect(todos.every(g => referencia.get(g.chave) === g.soma)).toBe(true);
    expect(todos.reduce((s, g) => s + g.soma, 0)).toBe(2902440029);
    expect(new Set(linhas.filter(d => d.cpfCnpj === todos[0].chave).map(d => d.fornecedor)).size).toBe(4);
    expect(a.total).toBe(3276);
    expect(b.totalGrupos).toBe(a.total);
    for (const s of [a, b]) {
      expect(s.totalDespesas).toBe(18822);
      expect(s.valorTotal).toBe(29024400.29);
      expect(s.criterioFornecedor).toMatch(/sem documento/i);
    }
    expect(a.agregado[0].total).toBe(2470697.84);
    expect(b.grupos).toHaveLength(50);
    expect(b.aviso).toBeTruthy();
    for (const [i, g] of b.grupos.entries()) {
      expect(g.soma).toBe(a.agregado[i].total);
      expect(g.n).toBe(a.agregado[i].despesas);
      expect(g.grupo === a.agregado[i].fornecedor).toBe(true);
    }
  });

  it("P01 — participação, sentido e sigilo são dimensões distintas", async () => {
    const s = await ler(anual);
    expect(s.count).toBe(141);
    expect(s.resumo).toMatchObject({ divulgados: 41, participacoesSemSentido: 51, outros: 49, secretas: 91 });
    const porSigla = new Map<string, number>();
    for (const v of s.votos) porSigla.set(v.siglaVotoParlamentar, (porSigla.get(v.siglaVotoParlamentar) ?? 0) + 1);
    expect(Object.fromEntries(porSigla)).toEqual({ Sim: 35, "Não": 6, Votou: 51, MIS: 22, AP: 10, "P-NRV": 17 });
    expect(porCodigo(s.votos, 6674)).toMatchObject({ voto: "Votou", secreta: true, classe: "participação" });
    expect(porCodigo(s.votos, 6773)).toMatchObject({ voto: "Sim", secreta: false, classe: "divulgado" });
    expect(s.provenance.derived).toBe(true);
    const busca = await ler(anual, filtro, "senado_search_votacoes");
    for (const v of busca.votacoes) expect(v.secreta).toBe(porCodigo(s.votos, v.codigoVotacao).secreta);
  });

  it("P01 — a lacuna anual acompanha as contagens parciais e o aviso de placar", async () => {
    const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async url =>
      String(url).includes("dataInicio=2024") ? new Response("", { status: 400 })
        : Response.json(captura(anual).interacoes[0].json));
    try {
      const periodo = { dataInicio: filtro.dataInicio, dataFim: "20241231" };
      for (const [tool, args] of [
        ["senado_votacoes_senador", { codigoSenador: 5672 }],
        ["senado_search_votacoes", { codigoParlamentar: 5672, limite: 100 }],
      ] as const) {
        const { estruturado: s } = await cliente.chamarTool(tool, { ...periodo, ...args });
        expect(s.periodosNaoLidos).toEqual(["2024-01-01/2024-12-31"]);
        expect(s.aviso).toBeTruthy();
        if (s.votos) expect(s).toMatchObject({ count: 141, resumo: { secretas: 91 } });
        else expect(s.avisoPlacar).toBeTruthy();
      }
      expect(mock).toHaveBeenCalledTimes(4);
    } finally { mock.mockRestore(); }
  });

  it("A01 — contratos ausentes da lista padrão aparecem nas empresas", async () => {
    const lista = "contratos-cnpj-vincora";
    const geral = new Set((captura(lista).interacoes[0].json as any[]).map(c => c.id));
    const empresas = captura("empresas_contratadas-cnpj-vincora").interacoes[0].json as any[];
    const ct = empresas.flatMap(e => e.contratos ?? []).filter(c => c.sub_especie?.sigla === "CT");
    const ids = new Set(ct.map(c => c.id));
    expect(ids.size).toBe(3402);
    expect([...ids].filter(id => !geral.has(id))).toHaveLength(2913);
    expect(geral.has(7989)).toBe(false);
    const numero = "CT-CT/20240202";
    expect(ct.find(c => c.id === 7989)?.numero_formatado).toBe(numero);
    const s = await ler(lista, { numero });
    expect(s.total).toBe(0);
    expect(s.cobertura).toMatch(/lista padrão.*não comprova/i);
  });

  it.each(["contratos", "atas_registro_preco", "notas_empenho"])(
    "A01 — distingue seção vazia, cobertura e falha de conferência em %s", async tipo => {
      const chamar = () => cliente.chamarTool("senado_contratacao_detalhe", { id: 7989, secao: "itens", tipo });
      const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => { throw Error("Leitura extra"); });
      try {
        for (const status of [200, 404]) {
          for (const estado of ["confirmada", "cobertura", "falha"]) {
            mock.mockResolvedValueOnce(status === 200 ? Response.json([]) : new Response("", { status }));
            mock.mockResolvedValueOnce(estado === "falha" ? new Response("", { status: 400 })
              : Response.json(estado === "confirmada" ? [{ id: 7989 }] : []));
            const { estruturado: s } = await chamar();
            if (estado === "confirmada") expect(s).toMatchObject({ existencia: "confirmada", total: 0, count: 0 });
            else {
              expect(s).toMatchObject({ existencia: "indeterminada", motivo: estado, total: null });
              expect(s.aviso).toMatch(/indeterminada/);
            }
          }
        }
        expect(mock).toHaveBeenCalledTimes(12);
        mock.mockResolvedValueOnce(Response.json([{ id: 1 }]));
        expect((await chamar()).estruturado.total).toBe(1);
        mock.mockResolvedValueOnce(Response.json({ detail: "No static resource api/itens." }, { status: 404 }));
        await expect(chamar()).rejects.toThrow(/rota|caminho/i);
        expect(mock).toHaveBeenCalledTimes(14);
      } finally { mock.mockRestore(); }
    },
  );

  it("A01 — 404 sintético de 7989 cruzado com a lista gravada", async () => {
    const [lista] = captura("contratos-cnpj-vincora").interacoes;
    const replay = reproduzirFetch([
      { metodo: "GET", url: lista.url + "/7989/itens", status: 404, texto: "" }, lista,
    ]);
    try {
      const { estruturado: s } = await cliente.chamarTool("senado_contratacao_detalhe", { id: 7989, secao: "itens" });
      expect(s).toMatchObject({ existencia: "indeterminada", motivo: "cobertura", total: null });
      expect(replay.naoGravados).toEqual([]);
      expect(replay.pendentes()).toEqual([]);
    } finally { replay.parar(); }
  });

  it("C02 — o agrupamento amplo distingue Casa e espécie", async () => {
    const id = "listar_comissoes-permanente";
    const ampla = await ler(id);
    expect(ampla.count).toBe(34);
    expect(ampla.porCasaETipo).toHaveLength(3);
    for (const [casa, especie, count] of [
      ["SF", "Comissão Permanente", 16], ["SF", "Subcomissão Permanente", 13], ["CN", "Comissão Permanente", 5],
      ["SF", "Comissão Temporária Externa", 3], ["SF", "Comissão Temporária Interna", 2], ["SF", "Subcomissão Temporária", 3],
    ] as const) {
      if (especie.includes("Permanente")) expect(ampla.porCasaETipo).toContainEqual({ casa, tipo: especie, count });
      const s = await ler(id, { casa, especie });
      expect(s.count).toBe(count);
      expect(s.comissoes.every((c: any) => c.casa === casa && c.tipo === especie)).toBe(true);
    }
    expect((await ler(id, { tipo: "temporaria" })).count).toBe(8);
    expect((await ler(id, {})).count).toBe(213);
    const ccj = await ler("obter_comissao-ccj");
    expect(ccj).toMatchObject({ totalMembros: 54, titulares: 27, suplentes: 27 });
    expect(ccj.criterioMembros).toMatch(/titulares.*suplentes/i);
    expect(ccj.aviso).toBeTruthy();
  });

  it("C02 — cadastro ativo e sigla ambígua não permitem inferências", async () => {
    const replay = reproduzirFetch([]);
    try {
      await expect(cliente.chamarTool("senado_listar_comissoes", { ativa: false })).rejects.toThrow(/ativos/i);
      expect(replay.naoGravados).toEqual([]);
    } finally { replay.parar(); }
    const g = captura("listar_comissoes-permanente");
    const lista = (g.interacoes[0].json as any).ListaColegiados.Colegiados.Colegiado;
    for (let i = 0; i < 2; i++) {
      const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(g.interacoes[0].json));
      try {
        await expect(cliente.chamarTool("senado_obter_comissao", { sigla: "PLEN" })).rejects.toThrow(/ambígua.*casa/i);
        expect(mock).toHaveBeenCalledTimes(1);
      } finally { mock.mockRestore(); }
      lista.reverse();
    }
  });

  it("P06 — mais votos e maior concentração são perguntas diferentes", async () => {
    const id = "ecidadania_consultas_analise-consenso-aberta";
    const args = { status: "aberta", limite: 1 };
    const consenso = await ler(id, args);
    expect(consenso.consultas[0]).toMatchObject({ id: 176383, totalVotos: 9748, percentualNao: 97.8 });
    const volume = await ler(id, { ...args, modo: "volume" });
    expect(volume.consultas[0]).toMatchObject({ id: 175339, totalVotos: 20018 });
    expect(volume.total).toBeNull();
    expect(volume.aviso).toContain("Lista PARCIAL");
    expect(volume.cobertura).toMatch(/5 destaques/);
    expect(volume.provenance.derived).toBe(true);
    expect((await ler(id, { ...args, modo: "volume", pagina: 2 })).consultas[0].id).toBe(176383);
  });

  it("P06 — ordena o acervo inteiro antes de paginar, inclusive os itens fora da projeção", async () => {
    const tool = "senado_ecidadania_consultas_analise";
    const fonte = [
      { id: 9, votosFavor: "0", votosContra: "0", totalVotos: "0" },
      { id: 8, votosFavor: "6", votosContra: "4", totalVotos: "10" },
      { id: 4, votosFavor: "5", votosContra: "5", totalVotos: "10" },
      { id: 2, votosFavor: "9", votosContra: "11", totalVotos: "20" },
    ];
    const linhas = fonte.map(x => ({
      id: x.id, status: "aberta", votosSim: +x.votosFavor, votosNao: +x.votosContra, totalVotos: +x.totalVotos,
      percentualSim: +x.totalVotos ? 100 * +x.votosFavor / +x.totalVotos : 0,
      percentualNao: +x.totalVotos ? 100 * +x.votosContra / +x.totalVotos : 0,
      origemResumo: "arquivo", coletadoEmResumo: "2026-11-21T10:00:00.000Z",
    }));
    const db = bancoC3({ "consultas/consultas": [
      linhas[0], linhas[1], linhas[3], { ...linhas[3], id: 10, status: "encerrada", totalVotos: 100 },
    ] }, [{ entidade: "consultas", id: 4, scrapedAt: "2026-11-22T11:00:00.000Z", payload: linhas[2] }]);
    const local = criarClienteDeTeste({
      criarServidor: () => createServer({ ECIDADANIA_DB: d1De(db) } as Env, undefined, { toolProfile }),
      antesDeCadaChamada: _resetStore,
    });
    const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(fonte));
    try {
      for (const c of [local, cliente]) {
        const ids: number[] = [];
        for (const pagina of [1, 2, 3, 4]) {
          const { estruturado: s } = await c.chamarTool(tool, { modo: "volume", pagina, limite: 1 });
          ids.push(s.consultas[0].id);
          expect(s.total).toBe(c === local ? 4 : null);
          if (c === local) expect(s.consultas[0].origemResumo).toBe(pagina === 2 ? "corpus" : "arquivo");
        }
        expect(ids).toEqual([2, 4, 8, 9]);
        const polar = (await c.chamarTool(tool, { modo: "polarizada", minimoVotos: 0 })).estruturado;
        expect(polar.consultas.map((v: any) => v.id)).toEqual([4, 2]);
        if (c === local) expect(mock).not.toHaveBeenCalled();
      }
    } finally { mock.mockRestore(); await local.fechar(); db.close(); }
  });
});
