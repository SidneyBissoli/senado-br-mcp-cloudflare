import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cabecalhoDaLista, porVolume } from "../../src/tools/ecidadania.js";
import { errorFrom } from "../../src/utils/validation.js";
import { buildConsultaResumo, comPercentuaisDeUmaCasa, percentualDeVotos } from "../../src/scraper/ecidadania.js";
import { percentual as percentualDoDataset } from "../../scripts/publicacao/comum.js";

describe("obter_evento comentarios splice (BUG-020)", () => {
  // The static detail scrape returns comentarios 0 (AJAX-loaded); splice from the corpus.
  const spliceComentarios = (detalhe: { comentarios: number }, corpus: { id: number; comentarios: number }[], id: number) => {
    const item = corpus.find((e) => e.id === id);
    return { ...detalhe, comentarios: item ? item.comentarios : null };
  };
  it("uses the corpus count over the detail's spurious 0", () => {
    const corpus = [{ id: 39730, comentarios: 52 }];
    expect(spliceComentarios({ comentarios: 0 }, corpus, 39730).comentarios).toBe(52);
  });
  it("returns null (unknown) when the event is not in the corpus", () => {
    expect(spliceComentarios({ comentarios: 0 }, [], 999).comentarios).toBeNull();
  });
});

describe("e-Cidadania pagination offset (BUG-018)", () => {
  // listar_consultas/listar_ideias sliced [0, limite], ignoring `pagina`.
  const page = <T>(arr: T[], pagina: number, limite: number) =>
    arr.slice((pagina - 1) * limite, pagina * limite);
  it("returns disjoint pages via OFFSET", () => {
    const items = Array.from({ length: 12 }, (_, i) => i);
    expect(page(items, 1, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(page(items, 2, 5)).toEqual([5, 6, 7, 8, 9]);
    expect(page(items, 3, 5)).toEqual([10, 11]); // last partial page
    const p1 = page(items, 1, 5);
    expect(page(items, 2, 5).some((x) => p1.includes(x))).toBe(false); // disjoint
  });
});

import {
  parseBrNum,
  extractId,
  normalizeEcidadaniaUrl,
  stripHtml,
  extractDate,
  extractTime,
  ECIDADANIA_BASE,
  listarConsultasInternal,
  obterConsultaInternal,
  listarIdeiasInternal,
  obterIdeiaInternal,
  listarEventosInternal,
  obterEventoInternal,
  formatIntBR,
  buildConsultaDetalheResult,
  OBTER_CONSULTA_DATAS_AVISO,
  estimarCriacaoIdeia,
  IDEIA_PRAZO_APOIOS_DIAS,
  AVISO_DATAS_IDEIA,
  AVISO_DATAS_IDEIA_DETALHE,
  montarDetalheDaIdeia,
} from "../../src/tools/ecidadania.js";
import { lerIdeiaDetalhe, IdeiaDetalheForaDoMoldeError } from "../../src/scraper/ideia-detalhe.js";
import { classeAnexada } from "../../src/call-shape.js";
import { tagUntrustedFields, neutralizeUntrustedText } from "../../src/utils/untrusted.js";
import ideiaAberta from "../fixtures/ecidadania/ideias-detalhe-2026-10/aberta-221186.html?raw";
import ideiaSemApoio from "../fixtures/ecidadania/ideias-detalhe-2026-10/sem-apoio-101185.html?raw";
import ideiaRejeitadaAdotada from "../fixtures/ecidadania/ideias-detalhe-2026-10/rejeitada-adotada-136304.html?raw";

// 09/10/2026: `dataPublicacao` de ideia é a "Data limite para receber 20.000 apoios" — a única data
// da página — e aparecia como publicação, no futuro para ideia aberta. A criação é derivada:
// limite − 120 dias, medido exato em 4 ideias convertidas (proposição na base de Pereira/UFPE 2024).
describe("estimarCriacaoIdeia (data limite − 120 dias)", () => {
  it("o prazo é de 120 dias, não 4 meses de calendário", () => {
    expect(IDEIA_PRAZO_APOIOS_DIAS).toBe(120);
  });

  it("reproduz as 4 ideias medidas (limite → proposição)", () => {
    expect(estimarCriacaoIdeia("2018-01-10")).toBe("2017-09-12"); // SUG 49/2017
    expect(estimarCriacaoIdeia("2020-02-11")).toBe("2019-10-14"); // SUG 43/2019
    expect(estimarCriacaoIdeia("2019-11-28")).toBe("2019-07-31"); // SUG 49/2019
    expect(estimarCriacaoIdeia("2020-09-30")).toBe("2020-06-02"); // SUG 21/2020
  });

  it("atravessa ano bissexto e virada de ano sem fuso", () => {
    expect(estimarCriacaoIdeia("2024-03-01")).toBe("2023-11-02"); // 2024 é bissexto (29/02 conta)
    expect(estimarCriacaoIdeia("2026-01-05")).toBe("2025-09-07");
  });

  it("ausente ou inválida → null, nunca data inventada", () => {
    expect(estimarCriacaoIdeia(null)).toBeNull();
    expect(estimarCriacaoIdeia(undefined)).toBeNull();
    expect(estimarCriacaoIdeia("")).toBeNull();
    expect(estimarCriacaoIdeia("10/01/2018")).toBeNull();
    expect(estimarCriacaoIdeia("2026-02-31")).toBeNull(); // o Date "corrigiria" para 03/03
    expect(estimarCriacaoIdeia("2026-13-01")).toBeNull();
  });

  it("o aviso diz o que cada data é e que a criação é estimativa", () => {
    expect(AVISO_DATAS_IDEIA).toMatch(/data limite/);
    expect(AVISO_DATAS_IDEIA).toMatch(/120 dias/);
    expect(AVISO_DATAS_IDEIA).toMatch(/estimativa/);
  });
});

describe("buildConsultaDetalheResult (achado #10)", () => {
  // A página visualizacaomateria não publica o período da consulta; o aviso
  // explica os campos sempre-null. Só a RESPOSTA ganha aviso/comentarios null —
  // o payload do write-through (corpus) fica intacto (contentHash estável).
  it("anexa o aviso fixo e serve comentarios null (OBS-9)", () => {
    const raspado = {
      id: 173613, materia: "PL 1234/2026", votosSim: 61230, votosNao: 228,
      dataAbertura: null, dataEncerramento: null, comissao: null, comentarios: 0,
    };
    const r = buildConsultaDetalheResult(raspado);
    expect(r.aviso).toBe(OBTER_CONSULTA_DATAS_AVISO);
    expect(r.comentarios).toBeNull();
    expect(r.votosSim).toBe(61230);
  });

  it("não muta o objeto raspado (payload persistido no corpus)", () => {
    const raspado: Record<string, unknown> = { id: 1, comentarios: 0 };
    buildConsultaDetalheResult(raspado);
    expect(raspado.comentarios).toBe(0);
    expect("aviso" in raspado).toBe(false);
  });

  it("percentuais com uma casa, como a camada 3 (o raspado grava inteiro); o raspado fica intacto", () => {
    const raspado = { id: 1, votosSim: 2, votosNao: 1, totalVotos: 3, percentualSim: 67, percentualNao: 33 };
    const r = buildConsultaDetalheResult(raspado);
    expect([r.percentualSim, r.percentualNao]).toEqual([66.7, 33.3]);
    expect(raspado.percentualSim).toBe(67);
  });
});

describe("percentualDeVotos / comPercentuaisDeUmaCasa (varredura, item 3)", () => {
  it("a conta do dataset: uma casa, 0 sem votos", () => {
    expect(percentualDeVotos(2, 3)).toBe(66.7);
    expect(percentualDeVotos(61230, 61458)).toBe(99.6);
    expect(percentualDeVotos(0, 0)).toBe(0);
    // Mesmo resultado de scripts/publicacao/comum.ts (o dataset), que a camada 3 serve.
    for (const [p, t] of [[1, 3], [5, 8], [1234, 98765], [7, 7]] as const) {
      expect(percentualDeVotos(p, t)).toBe(percentualDoDataset(p, t));
    }
  });

  it("sem votos numéricos, não usa percentuais sem base", () => {
    const c: { id: number; percentualSim: number; votosSim?: number } = { id: 1, percentualSim: 50 };
    expect(comPercentuaisDeUmaCasa(c)).toMatchObject({ percentualSim: null, percentualNao: null });
  });

  it("o resumo gravado continua inteiro (contentHash estável)", () => {
    const r = buildConsultaResumo({ id: 1, votosSim: 2, votosNao: 1 });
    expect([r.percentualSim, r.percentualNao]).toEqual([67, 33]);
    expect(comPercentuaisDeUmaCasa(r)).toMatchObject({ percentualSim: 66.7, percentualNao: 33.3 });
  });
});

describe("formatIntBR (OBS-12)", () => {
  it("groups thousands with pt-BR dots", () => {
    expect(formatIntBR(253804)).toBe("253.804");
    expect(formatIntBR(1000)).toBe("1.000");
    expect(formatIntBR(999)).toBe("999");
    expect(formatIntBR(1234567)).toBe("1.234.567");
  });
});

// ── Pure function tests ──────────────────────────────────────────────────

describe("parseBrNum", () => {
  it("parses simple number", () => {
    expect(parseBrNum("123")).toBe(123);
  });

  it("parses Brazilian-formatted number with dots", () => {
    expect(parseBrNum("1.234.567")).toBe(1234567);
  });

  it("returns 0 for empty string", () => {
    expect(parseBrNum("")).toBe(0);
  });

  it("returns 0 for non-numeric string", () => {
    expect(parseBrNum("abc")).toBe(0);
  });

  it("parses number with single dot separator", () => {
    expect(parseBrNum("12.345")).toBe(12345);
  });

  it("handles large numbers", () => {
    expect(parseBrNum("1.000.000")).toBe(1000000);
  });
});

describe("extractId", () => {
  it("extracts ID from href with id= parameter", () => {
    expect(extractId("visualizacaomateria?id=1234")).toBe(1234);
  });

  it("extracts ID from complex URL", () => {
    expect(extractId("/ecidadania/visualizacaomateria?id=56789&other=val")).toBe(56789);
  });

  it("returns null when no id parameter", () => {
    expect(extractId("/ecidadania/page")).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(extractId("")).toBeNull();
  });
});

describe("normalizeEcidadaniaUrl", () => {
  it("constructs URL from href with id parameter", () => {
    const result = normalizeEcidadaniaUrl("visualizacaomateria?id=123", "visualizacaomateria");
    expect(result).toBe(`${ECIDADANIA_BASE}/visualizacaomateria?id=123`);
  });

  it("handles duplicate /ecidadania/ prefix", () => {
    const result = normalizeEcidadaniaUrl("/ecidadania/visualizacaoideia?foo=bar", "visualizacaoideia");
    expect(result).toBe(`${ECIDADANIA_BASE}/visualizacaoideia?foo=bar`);
  });

  it("trims leading spaces", () => {
    const result = normalizeEcidadaniaUrl("  /ecidadania/visualizacaoaudiencia?id=5", "visualizacaoaudiencia");
    expect(result).toBe(`${ECIDADANIA_BASE}/visualizacaoaudiencia?id=5`);
  });

  it("handles plain path", () => {
    const result = normalizeEcidadaniaUrl("somepath/page", "visualizacaomateria");
    expect(result).toBe(`${ECIDADANIA_BASE}/somepath/page`);
  });
});

describe("stripHtml", () => {
  it("removes HTML tags", () => {
    expect(stripHtml("<p>Hello <b>world</b></p>")).toBe("Hello world");
  });

  it("collapses whitespace", () => {
    expect(stripHtml("<p>  Multiple   spaces  </p>")).toBe("Multiple spaces");
  });

  it("handles empty string", () => {
    expect(stripHtml("")).toBe("");
  });

  it("handles plain text (no tags)", () => {
    expect(stripHtml("Plain text")).toBe("Plain text");
  });

  it("handles nested tags", () => {
    expect(stripHtml("<div><p><span>Deep</span></p></div>")).toBe("Deep");
  });
});

describe("extractDate", () => {
  it("extracts DD/MM/YYYY date", () => {
    expect(extractDate("15/03/2024")).toBe("2024-03-15");
  });

  it("extracts DD/MM/YY date with 20xx prefix", () => {
    expect(extractDate("15/03/24")).toBe("2024-03-15");
  });

  it("extracts date from mixed text", () => {
    expect(extractDate("Data: 01/12/2023 às 10:00")).toBe("2023-12-01");
  });

  it("returns null when no date found", () => {
    expect(extractDate("No date here")).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(extractDate("")).toBeNull();
  });
});

describe("extractTime", () => {
  it("extracts HH:MM time", () => {
    expect(extractTime("10:30")).toBe("10:30");
  });

  it("extracts time from mixed text", () => {
    expect(extractTime("Data: 15/03/2024 - 14:00")).toBe("14:00");
  });

  it("returns null when no time found", () => {
    expect(extractTime("No time here")).toBeNull();
  });

  it("handles midnight", () => {
    expect(extractTime("00:00")).toBe("00:00");
  });
});

// ── Scraping function tests (mocked fetch) ───────────────────────────────

const mockFetch = vi.fn();

describe("listarConsultasInternal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches and parses consultas from REST API", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 100,
            identificacaoBasica: "PLP 183/2019",
            ementa: "Reforma tributária",
            votosFavor: "10.000",
            votosContra: "5.000",
            totalVotos: "15.000",
          },
          {
            id: 101,
            identificacaoBasica: "PL 200/2023",
            ementa: "Saúde pública",
            votosFavor: "8.000",
            votosContra: "2.000",
            totalVotos: "10.000",
          },
        ]),
        { status: 200 },
      ),
    );

    const result = await listarConsultasInternal({ limite: 10 });
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(100);
    expect(result[0].votosSim).toBe(10000);
    expect(result[0].votosNao).toBe(5000);
    expect(result[0].totalVotos).toBe(15000);
    expect(result[0].percentualSim).toBe(67);
    expect(result[0].percentualNao).toBe(33);
    expect(result[0].status).toBeNull();
    expect(result[0].url).toContain("visualizacaomateria?id=100");
  });

  it("respects limite parameter", async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      identificacaoBasica: `PL ${i}/2024`,
      ementa: `Ementa ${i}`,
      votosFavor: "100",
      votosContra: "50",
      totalVotos: "150",
    }));
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify(items), { status: 200 }));

    const result = await listarConsultasInternal({ limite: 3 });
    expect(result).toHaveLength(3);
  });
});

describe("obterConsultaInternal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // HTML SINTÉTICO. A linha "Relatora:" não existe na página real (só Autoria e Ementa — medição de
  // 18/10/2026; ver o teste da página real em tests/scraper/ecidadania-comentarios.test.ts): fica aqui
  // só para o leitor seguir pegando o rótulo se o portal um dia passar a publicá-lo.
  it("parses consulta detail from HTML", async () => {
    const html = `
      <html>
      <input id="materiaId" value="100"><div id="barra-voto"><a data-voto="favor">SIM</a><a data-voto="contra">NÃO</a></div>
      <section class="materia-identificacao"><span>PLP 183/2019</span></section>
      <b>Ementa: </b><span>Reforma tributária sobre bens</span>
      <figure class="grafico-consulta-publica">
        <footer>
          <span class="contabilizacao-favor">10.000</span>
          <span class="contabilizacao-contra">5.000</span>
        </footer>
      </figure>
      <b>Autoria: </b><span>Senador Fulano</span>
      <b>Relatora: </b><span>Senadora Ciclana</span>
      <p>15 comentários sobre esta matéria</p>
      </html>
    `;
    mockFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await obterConsultaInternal(100);
    expect(result.id).toBe(100);
    expect(result.materia).toBe("PLP 183/2019");
    expect(result.ementa).toContain("Reforma tributária");
    expect(result.votosSim).toBe(10000);
    expect(result.votosNao).toBe(5000);
    expect(result.totalVotos).toBe(15000);
    expect(result.percentualSim).toBe(67);
    expect(result.autor).toBe("Senador Fulano");
    expect(result.relator).toBe("Senadora Ciclana");
    expect(result.comentarios).toBe(15);
    expect(result.status).toBe("aberta");
  });

  it("detects encerrada status", async () => {
    const html = `<html><input id="materiaId" value="200"><div class="tramitacao-encerrada">TRAMITAÇÃO ENCERRADA</div></html>`;
    mockFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await obterConsultaInternal(200);
    expect(result.status).toBe("encerrada");
  });
});

describe("listarIdeiasInternal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches and parses ideias from REST API", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { id: 500, titulo: "Ideia Popular", apoiamentos: "17.978" },
          { id: 501, titulo: "Outra Ideia", apoiamentos: "5.000" },
        ]),
        { status: 200 },
      ),
    );

    const result = await listarIdeiasInternal({ limite: 10 });
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(500);
    expect(result[0].titulo).toBe("Ideia Popular");
    expect(result[0].apoios).toBe(17978);
    expect(result[0].url).toContain("visualizacaoideia?id=500");
  });

  it("sorts by apoios desc", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { id: 1, titulo: "A", apoiamentos: "100" },
          { id: 2, titulo: "B", apoiamentos: "500" },
          { id: 3, titulo: "C", apoiamentos: "200" },
        ]),
        { status: 200 },
      ),
    );

    const result = await listarIdeiasInternal({ ordenarPor: "apoios", ordem: "desc", limite: 10 });
    expect(result[0].apoios).toBe(500);
    expect(result[1].apoios).toBe(200);
    expect(result[2].apoios).toBe(100);
  });
});

describe("obterIdeiaInternal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lê a página redesenhada (12/10/2026) pelo leitor novo", async () => {
    mockFetch.mockResolvedValueOnce(new Response(ideiaAberta, { status: 200 }));
    const lida = await obterIdeiaInternal(221186);
    expect(lida).toMatchObject({ apoios: 5145, autorNome: "NILTON R. D. A.", autorUf: "RJ", dataProposta: "2026-06-25", prazoApoios: "2026-10-23" });
  });

  it("página fora do molde (o markup antigo, sem linha do tempo) lança não retentável, classe defeito", async () => {
    const antigo = `<html><article id="ideia-legislativa"><b><div>Ideia</div></b><div>desc</div></article>
      <section title="Situação da Ideia"><em>Aberta</em></section></html>`;
    mockFetch.mockResolvedValueOnce(new Response(antigo, { status: 200 }));
    const err = await obterIdeiaInternal(500).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IdeiaDetalheForaDoMoldeError);
    const env = errorFrom(err, "Erro ao acessar e-Cidadania");
    expect((env.structuredContent as { retryable: boolean }).retryable).toBe(false);
    expect(classeAnexada(env)).toBe("defeito");
  });

  // 06/10/2026: ideia retirada do portal responde 410 ("Ideia Legislativa não encontrada!", medido em
  // 32 ideias). A mensagem genérica mandava o cliente "verificar os parâmetros" — o id estava certo.
  it("HTTP 410 diz que a ideia foi removida, sem sugerir parâmetro errado nem fonte fora", async () => {
    mockFetch.mockResolvedValueOnce(new Response("<html>Ideia Legislativa não encontrada!</html>", { status: 410 }));
    const err = await obterIdeiaInternal(220396).catch((e: unknown) => e as Error & { retryable?: boolean });
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/removido do portal \(HTTP 410\)/);
    expect((err as Error).message).toMatch(/não é erro de parâmetro/);
    expect((err as { retryable?: boolean }).retryable).toBe(false);

    // O ENVELOPE que o cliente recebe — o mesmo caminho de `ecidadaniaError` na tool. No ar, em
    // 06/10/2026, a mensagem estava certa mas o `hint` ao lado ainda dizia "verifique os parâmetros
    // … a fonte pode estar indisponível", e o sufixo produzia ponto duplo.
    const env = errorFrom(err, "Erro ao acessar e-Cidadania", ". As demais funcionalidades (senadores, matérias, votações) continuam operacionais.")
      .structuredContent as { error: string; retryable: boolean; hint: string };
    expect(env.error).not.toMatch(/\.\./);
    expect(env.retryable).toBe(false);
    expect(env.hint).toMatch(/retirou o recurso/);
    expect(env.hint).toMatch(/status: "removida"/);
    expect(env.hint).not.toMatch(/verifique os parâmetros|indisponível/);
  });

});

describe("montarDetalheDaIdeia — saída de obter_ideia (A4, aditiva)", () => {
  const aberta = lerIdeiaDetalhe(ideiaAberta);

  it("a situação vem do corpus (categoria do portal) quando existe; senão é derivada e dita", () => {
    const rej = lerIdeiaDetalhe(ideiaRejeitadaAdotada);
    expect(montarDetalheDaIdeia(136304, rej, "encerrada")).toMatchObject({ status: "encerrada", origemStatus: "categoria do portal (listagem)" });
    // Mesmo com o derivado discordando, o do corpus prevalece.
    expect(montarDetalheDaIdeia(136304, rej, "convertida").status).toBe("convertida");
    expect(montarDetalheDaIdeia(221186, aberta, null)).toMatchObject({ status: "aberta", origemStatus: "derivado da linha do tempo" });
  });

  it("campos mantêm a ordem e apoios desconhecidos ficam nulos", () => {
    const r = montarDetalheDaIdeia(221186, aberta, "aberta");
    expect(Object.keys(r).slice(0, 13)).toEqual([
      "id", "titulo", "descricao", "apoios", "dataPublicacao", "status", "origemStatus", "autor", "url", "problema", "solucao", "comentarios", "dataEncerramento",
    ]);
    expect(r).toMatchObject({ id: 221186, apoios: 5145, dataPublicacao: "2026-10-23", autor: "NILTON R. D. A. (RJ)", comentarios: null, dataEncerramento: null, plConvertido: null });
    expect(typeof r.descricao).toBe("string");
    const sem = montarDetalheDaIdeia(1, { ...aberta, descricao: null, apoios: null }, "aberta");
    expect(sem.descricao).toBe("");
    expect(sem.apoios).toBeNull();
    expect(sem.avisos.at(-1)).toMatch(/não publica a contagem de apoios/);
  });

  it("campos novos: data de proposição da fonte, linha do tempo, Sugestão e encerramento", () => {
    const enc = montarDetalheDaIdeia(101185, lerIdeiaDetalhe(ideiaSemApoio), "encerrada");
    expect(enc.dataEncerramento).toBe("2018-06-26");
    expect(enc.encerramento).toEqual({ data: "2018-06-26", apoios: 17255, terminouEm: "2018-06-26" });
    expect(enc.linhaDoTempo.map((e) => e.tipo)).toEqual(["prazoEncerrado", "prazo", "proposta"]);
    const r = montarDetalheDaIdeia(136304, lerIdeiaDetalhe(ideiaRejeitadaAdotada), "encerrada");
    expect(r.plConvertido).toBe("SUG 11/2020");
    expect(r.proposicoes).toHaveLength(3);
    expect(r.dataProposta).toBe("2020-06-01");
    expect(r.avisoDatas).toBe(AVISO_DATAS_IDEIA_DETALHE);
  });

  it("texto de cidadão demarcado: título, descrição, autor, nome e o texto da linha do tempo", () => {
    const r = tagUntrustedFields("ideias", montarDetalheDaIdeia(221186, aberta, "aberta"));
    const cru = montarDetalheDaIdeia(221186, aberta, "aberta");
    for (const campo of ["titulo", "descricao", "autor", "autorNome"] as const) {
      expect(r[campo], campo).toBe(neutralizeUntrustedText(cru[campo] as string));
      expect(r[campo], campo).not.toBe(cru[campo]);
    }
    expect(r.linhaDoTempo[1].texto).toBe(neutralizeUntrustedText("Ideia proposta por NILTON R. D. A. (RJ)"));
  });
});

describe("listarEventosInternal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches and parses eventos from REST API", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 300,
            titulo: "Audiência sobre educação",
            dataPublicacao: "23/02/26 10:00",
            sigla: "CE",
            qtdComentario: 42,
            situacaoAudienciaId: 2,
          },
        ]),
        { status: 200 },
      ),
    );

    const result = await listarEventosInternal({ limite: 10 });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(300);
    expect(result[0].titulo).toBe("Audiência sobre educação");
    expect(result[0].data).toBe("2026-02-23");
    expect(result[0].hora).toBe("10:00");
    expect(result[0].comissao).toBe("CE");
    expect(result[0].comentarios).toBe(42);
    expect(result[0].status).toBe("agendado");
  });

  it("translates every situacaoAudienciaId of the portal's legend", async () => {
    const ids = [1, 2, 3, 4, 5, 6];
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify(ids.map((n) => ({ id: n, titulo: "A", situacaoAudienciaId: n, qtdComentario: 0, dataPublicacao: "" }))), { status: 200 }),
    );
    expect((await listarEventosInternal({ limite: 10 })).map((e) => e.status)).toEqual([
      "sem data prevista", "agendado", "em andamento", "encerrado", "cancelado", "suspenso",
    ]);
  });

  it("filters by status", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { id: 1, titulo: "A", situacaoAudienciaId: 2, qtdComentario: 0, dataPublicacao: "" },
          { id: 2, titulo: "B", situacaoAudienciaId: 3, qtdComentario: 0, dataPublicacao: "" },
        ]),
        { status: 200 },
      ),
    );

    const result = await listarEventosInternal({ status: "agendado", limite: 10 });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(1);
  });

  it("filters by comissao", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { id: 1, titulo: "A", sigla: "CE", qtdComentario: 0, dataPublicacao: "" },
          { id: 2, titulo: "B", sigla: "CCJ", qtdComentario: 0, dataPublicacao: "" },
        ]),
        { status: 200 },
      ),
    );

    const result = await listarEventosInternal({ comissao: "CE", limite: 10 });
    expect(result).toHaveLength(1);
    expect(result[0].comissao).toBe("CE");
  });
});

describe("obterEventoInternal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses evento detail from HTML", async () => {
    const html = `
      <html>
      <div class="audiencia-titulo">Audiência Pública sobre IA</div>
      <div class="audiencia-finalidade">Debate sobre regulamentação</div>
      <span class="audiencia-data">23/02/2026 - 10:00</span>
      <span class="audiencia-tag">Audiência Pública</span>
      <span class="audiencia-tag">CE</span>
      <div class="audiencia-comissao">Comissão de Educação</div>
      <div class="audiencia-local">Plenário 14</div>
      <div class="situacao-audiencia-AGENDADO"></div>
      <p class="titulo-convidados"><span>Dr. João</span></p>
      <p class="titulo-convidados"><span>Dra. Maria</span></p>
      <div class="audiencia-pauta">Tema 1; Tema 2; Tema 3</div>
      <p>25 comentários</p>
      </html>
    `;
    mockFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await obterEventoInternal(300);
    expect(result.id).toBe(300);
    expect(result.titulo).toBe("Audiência Pública sobre IA");
    expect(result.descricao).toBe("Debate sobre regulamentação");
    expect(result.data).toBe("2026-02-23");
    expect(result.hora).toBe("10:00");
    expect(result.comissao).toBe("CE");
    expect(result.comissaoNomeCompleto).toBe("Comissão de Educação");
    expect(result.local).toBe("Plenário 14");
    expect(result.status).toBe("agendado");
    expect(result.convidados).toEqual(["Dr. João", "Dra. Maria"]);
    expect(result.pauta).toContain("Tema 1");
    expect(result.comentarios).toBe(25);
  });

  it("detects encerrado status via CSS class", async () => {
    const html = `
      <html>
      <div class="audiencia-titulo">Evento</div>
      <div class="situacao-audiencia-REALIZADO"></div>
      </html>
    `;
    mockFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await obterEventoInternal(400);
    expect(result.status).toBe("encerrado");
  });

  it.each([
    ["the CSS class", '<div class="situacao-audiencia-EM_ANDAMENTO"></div>', "em andamento"],
    ["the visible tag, without the class", '<span class="audiencia-tag">Sabatina</span><span class="audiencia-tag">CRE</span><span class="audiencia-tag">Em andamento</span>', "em andamento"],
    ["the visible tag, without the class", '<span class="audiencia-tag">Sabatina</span><span class="audiencia-tag">CRE</span><span class="audiencia-tag">Cancelado</span>', "cancelado"],
    ["the visible tag, without the class", '<span class="audiencia-tag">Sabatina</span><span class="audiencia-tag">CRE</span><span class="audiencia-tag">Sem data prevista</span>', "sem data prevista"],
    ["the class REGISTRADO", '<div class="situacao-audiencia-REGISTRADO"></div>', "sem data prevista"],
    ["the class SUSPENSO", '<div class="situacao-audiencia-SUSPENSO"></div>', "suspenso"],
    ["an unknown class", '<div class="situacao-audiencia-OUTRA"></div>', null],
  ])("reads the status from %s", async (_de, marca, esperado) => {
    mockFetch.mockResolvedValueOnce(new Response(`<html><div class="audiencia-titulo">Evento</div>${marca}</html>`, { status: 200 }));
    expect((await obterEventoInternal(401)).status).toBe(esperado);
  });

  it("extracts YouTube video URL", async () => {
    const html = `
      <html>
      <div class="audiencia-titulo">Evento</div>
      <iframe src="https://www.youtube.com/embed/abc123?autoplay=1"></iframe>
      </html>
    `;
    mockFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await obterEventoInternal(500);
    expect(result.videoUrl).toBe("https://www.youtube.com/embed/abc123");
  });
});

// ── Consensus & Polarization math ────────────────────────────────────────

describe("consensus/polarization math", () => {
  it("identifies consensus (>85% in one direction)", () => {
    const consultas = [
      { percentualSim: 90, percentualNao: 10, totalVotos: 5000 },
      { percentualSim: 50, percentualNao: 50, totalVotos: 5000 },
      { percentualSim: 10, percentualNao: 90, totalVotos: 5000 },
    ];
    const consensuais = consultas.filter(
      (c) => c.totalVotos >= 1000 && Math.max(c.percentualSim, c.percentualNao) >= 85,
    );
    expect(consensuais).toHaveLength(2); // 90/10 and 10/90
  });

  it("identifies polarization (diff < 15%)", () => {
    const consultas = [
      { percentualSim: 52, percentualNao: 48, totalVotos: 5000 },
      { percentualSim: 90, percentualNao: 10, totalVotos: 5000 },
      { percentualSim: 45, percentualNao: 55, totalVotos: 5000 },
    ];
    const polarizados = consultas.filter(
      (c) => c.totalVotos >= 1000 && Math.abs(c.percentualSim - c.percentualNao) <= 15,
    );
    expect(polarizados).toHaveLength(2); // 52/48 (diff=4) and 45/55 (diff=10)
  });

  it("filters by minimum votes", () => {
    const consultas = [
      { percentualSim: 90, percentualNao: 10, totalVotos: 500 },
      { percentualSim: 90, percentualNao: 10, totalVotos: 5000 },
    ];
    const consensuais = consultas.filter(
      (c) => c.totalVotos >= 1000 && Math.max(c.percentualSim, c.percentualNao) >= 85,
    );
    expect(consensuais).toHaveLength(1);
    expect(consensuais[0].totalVotos).toBe(5000);
  });

  it("percentage calculation is correct", () => {
    const votosSim = 7500;
    const votosNao = 2500;
    const total = votosSim + votosNao;
    const pctSim = Math.round((votosSim / total) * 100);
    const pctNao = Math.round((votosNao / total) * 100);
    expect(pctSim).toBe(75);
    expect(pctNao).toBe(25);
  });
});

describe("cabecalhoDaLista — amostra ao vivo não passa por universo (3.33.1)", () => {
  it("acervo lido: total do conjunto e aviso de página", () => {
    expect(cabecalhoDaLista({ fonte: "camada3" }, 7776, 3, 3, 1, "consultas")).toEqual({
      total: 7776,
      count: 3,
      pagina: 1,
      aviso: "Exibindo 3 de 7776 consultas (página 1). Use pagina=2 para os próximos.",
    });
  });

  it("amostra parcial: total null e o aviso DA AMOSTRA no topo, nunca 'Exibindo 3 de 5'", () => {
    const meta = { fonte: "ao-vivo", amostraParcial: true, aviso: "Lista PARCIAL: ..." };
    expect(cabecalhoDaLista(meta, 5, 3, 3, 1, "consultas")).toEqual({
      total: null, count: 3, pagina: 1,
      aviso: "Lista PARCIAL: ... Use pagina=2 com os mesmos filtros e limite para continuar na amostra.",
    });
    expect(cabecalhoDaLista(meta, 5, 2, 3, 2, "consultas")).toEqual({ total: null, count: 2, pagina: 2, aviso: meta.aviso });
  });
});

it("P06 — empates por ID, mínimo inclusivo e líder após a posição 100", () => {
  const linhas = Array.from({ length: 110 }, (_, i) => ({ id: i, totalVotos: 1 }));
  linhas.push({ id: 200, totalVotos: 9 }, { id: 111, totalVotos: 9 });
  expect(porVolume(linhas, 9).map(v => v.id)).toEqual([111, 200]);
  expect(linhas[0].id).toBe(0);
});
