import { describe, expect, it } from "vitest";
import { captura, fonteLocal } from "../support/fonte-local.js";
import { REQUERIMENTOS_CPI_AVISO_VAZIO } from "../../src/tools/comissoes.js";

const nome = "requerimentos_cpi";
const cpi = { siglaCpi: "CPIVD" };
const caminho = "/comissao/cpi/CPIVD/requerimentos.json?pagina=";
const base = "https://legis.senado.leg.br/dadosabertos";
const lista = (n: number) => Array.from({ length: n }, (_, i) => ({ numero: i + 1 }));

describe("C09 — páginas da fonte e partes da resposta de requerimentos", () => {
  const { chamar, recusar, urls } = fonteLocal("full", true);

  it.each([0, 1])("distingue falta de corpo de parte inválida na página %i", async pagina => {
    const r = await chamar(nome, { ...cpi, pagina, parte: 2 }, () => new Response(""));
    expect(r).toMatchObject({ situacaoFonte: "sem_corpo", total: null, count: 0, proximaParte: null, proximaPaginaPossivel: null });
    expect(r.aviso).toMatch(/não é possível confirmar o primeiro requerimento/i);
    expect(r).toMatchObject({ argumentosProximaPagina: null, argumentosProximaParte: null });
    const ok = await chamar(nome, { ...cpi, pagina }, () => lista(1));
    expect(urls).toHaveLength(1);
    expect(ok.count).toBe(1);
  });

  it("mantém a gravação do HTTP 200 sem corpo e a ressalva na primeira página", async () => {
    const [i] = captura("requerimentos_cpi-cpivd").interacoes;
    const r = await chamar(nome, cpi, () => new Response(i.texto, { status: i.status }));
    expect(r.aviso).toMatch(/sem corpo/i);
    expect(r.situacaoFonte).toBe("sem_corpo");
    const recuperado = await chamar(nome, cpi, () => lista(1));
    expect(urls).toEqual([caminho + "0"]);
    expect(recuperado.count).toBe(1);
    expect(recuperado.situacaoFonte).toBe("registros");
    expect(r.provenance.source_url).toBe(i.url);
    expect(r).toMatchObject({ pagina: 0, tamanho: 20, recebidosNaPagina: 0, count: 0, total: null, requerimentos: [] });
  });

  it("distingue uma coleção vazia válida da falta de corpo", async () => {
    const r = await chamar(nome, cpi, () => []);
    expect(r.situacaoFonte).toBe("colecao_vazia");
    expect(r).toMatchObject({ argumentosProximaPagina: null, argumentosProximaParte: null });
    expect(r.aviso).toBe(REQUERIMENTOS_CPI_AVISO_VAZIO);
    expect(r.total).toBeNull();
    await chamar(nome, cpi, () => lista(1));
    expect(urls).toHaveLength(0);
  });

  // Nenhuma das páginas preenchidas é uma captura da fonte.
  it("sugere uma tentativa na última cheia, sem confirmar outra página ou o fim", async () => {
    const r = await chamar(nome, cpi, () => lista(20));
    expect(urls).toEqual([caminho + "0"]);
    expect(r).toMatchObject({ pagina: 0, tamanho: 20, count: 20, recebidosNaPagina: 20, total: null,
      proximaPaginaPossivel: 1, proximaParte: null, requerimentos: lista(20) });
    expect(r.aviso).toMatch(/pode.*pagina=1.*tamanho=20/i);
    expect(r.temMais).toBeUndefined();
    expect(r.provenance.derived).toBe(true);
    expect(r.argumentosProximaParte).toBeNull();
    expect(r.argumentosProximaPagina).toEqual({ ...cpi, pagina: 1, tamanho: 20, parte: 1 });
    const v = await chamar(nome, r.argumentosProximaPagina);
    expect(urls).toEqual([caminho + "1"]);
    expect(v).toMatchObject({ count: 0, total: null, proximaPaginaPossivel: null });
    expect(v.aviso).toMatch(/página 1.*não confirma/i);
    expect(v.provenance.source_url).toBe(base + caminho + "1");
    const outra = await chamar(nome, { siglaCpi: "cpivd", pagina: 0, tamanho: 20, parte: 1 });
    expect(urls).toEqual([]);
    expect(outra.requerimentos).toEqual(r.requerimentos);
    expect(outra.provenance.retrieved_at).toBe(r.provenance.retrieved_at);
  });

  it.each([5, 20, 30])("não atribui total à página curta de tamanho %i", async tamanho => {
    const r = await chamar(nome, { ...cpi, pagina: 3, tamanho }, () => lista(1));
    expect(r).toMatchObject({ pagina: 3, tamanho, recebidosNaPagina: 1, count: 1, total: null,
      proximaParte: null, proximaPaginaPossivel: null });
    expect(r.temMais).toBeUndefined();
    expect(r.orientacao).toMatch(/não confirma/i);
    expect(r).toMatchObject({ argumentosProximaPagina: null, argumentosProximaParte: null });
  });

  it("varia a URL e o cache por tamanho e conserva a ordem da fonte", async () => {
    for (const tamanho of [5, 30, 5]) {
      const r = await chamar(nome, { ...cpi, tamanho, pagina: 2 }, () => lista(tamanho));
      expect(r.requerimentos).toEqual(lista(tamanho));
      expect(r.provenance.source_url).toBe(base + caminho + "2&tamanho=" + tamanho);
      expect(r.proximaPaginaPossivel).toBe(3);
      expect(r.aviso).toContain("tamanho=" + tamanho);
    }
    expect(urls).toEqual([]);
  });

  it("não propõe página fora de int32", async () => {
    const r = await chamar(nome, { ...cpi, pagina: 2147483647 }, () => lista(20));
    expect(r.proximaPaginaPossivel).toBeNull();
    expect(r.aviso).toMatch(/limite/i);
    expect(r.argumentosProximaPagina).toBeNull();
  });

  it.each([{ tamanho: 4 }, { tamanho: 31 }, { tamanho: 5.5 }, { pagina: -1 }, { pagina: 2147483648 },
    { parte: 0 }, { parte: 1.5 }, { siglaCpi: "CPI?pagina=2" }])("recusa %j antes de consultar", async extra => {
    await recusar(nome, { ...cpi, ...extra }, /invalid|inválid|small|big|expected|minimum|maximum/i);
  });

  it("não troca requerimentos por listas auxiliares ou documentos", async () => {
    const req = { numero: 7, documentos: [{ id: 1 }, { id: 2 }] };
    const r = await chamar(nome, cpi, () => ({ avisos: [], requerimentos: [req] }));
    expect(r.requerimentos).toEqual([req]);
  });

  it.each([null, false, "erro", {}, { mensagens: [] }, { erro: "falha", requerimentos: [] },
    { error: true, Requerimentos: lista(1) }, { erro: "indisponível" }, { documentos: lista(1) },
    { requerimentos: "inválido" }, [null], [[]], [{}], [{ erro: "indisponível" }], [1], [lista(1)[0], null]]
    .map(valor => ({ valor })))("falha sem guardar a resposta inválida $valor", async ({ valor }) => {
    await expect(chamar(nome, cpi, () => valor)).rejects.toThrow(/estrutura inesperada/i);
    const r = await chamar(nome, cpi, () => lista(1));
    expect(urls).toEqual([caminho + "0"]);
    expect(r.count).toBe(1);
  });

  it("aceita a lista nomeada dentro do envelope de requerimentos", async () => {
    const r = await chamar(nome, cpi, () => ({ Requerimentos: { Requerimento: lista(2) } }));
    expect(r.requerimentos).toEqual(lista(2));
  });

  it("preserva registros em excesso sem sugerir um deslocamento inseguro", async () => {
    const r = await chamar(nome, { ...cpi, tamanho: 5 }, () => lista(6));
    expect(r).toMatchObject({ tamanho: 5, count: 6, recebidosNaPagina: 6, total: null,
      proximaPaginaPossivel: null, requerimentos: lista(6) });
    expect(r.aviso).toMatch(/excedeu/i);
    expect(r.argumentosProximaPagina).toBeNull();
  });

  it.each([
    ["colecao_ausente", () => ({ mensagens: [] })],
    ["colecao_invalida", () => ({ requerimentos: "ilegível" })],
    ["json_invalido", () => new Response("{")],
  ] as const)("explicita o total desconhecido no erro %s e aceita a leitura seguinte", async (situacao, resposta) => {
    await expect(chamar(nome, cpi, resposta)).rejects.toThrow(
      new RegExp(`"total":null.*"situacaoFonte":"${situacao}".*"aviso":".*desconhecidos`));
    const recuperado = await chamar(nome, cpi, () => lista(1));
    expect(urls).toHaveLength(1);
    expect(recuperado.count).toBe(1);
  });

  it("não confunde JSON inválido nem erro HTTP com o corpo vazio", async () => {
    await expect(chamar(nome, cpi, () => new Response("{"))).rejects.toThrow(/JSON/);
    await expect(chamar(nome, cpi, () => new Response("", { status: 404 }))).rejects.toThrow(/404/);
  });

  it("entrega todas as partes antes de sugerir a próxima página, sem trocar a janela", async () => {
    const rows = lista(5).map(r => ({ ...r, documentos: [{ texto: "ç".repeat(17500) }] }));
    const vistos: unknown[] = [];
    let parte = 1;
    let args = { ...cpi, tamanho: 5, pagina: 4, parte };
    for (;;) {
      const r = await chamar(nome, args, () => rows);
      expect(r).toMatchObject({ recebidosNaPagina: 5, pagina: 4, tamanho: 5, parte, primeiroRegistro: vistos.length + 1 });
      expect(r.count).toBe(r.requerimentos.length);
      expect(urls).toEqual(parte === 1 ? [caminho + "4&tamanho=5"] : []);
      vistos.push(...r.requerimentos);
      if (!r.proximaParte) {
        expect(r.proximaPaginaPossivel).toBe(5);
        expect(r.argumentosProximaParte).toBeNull();
        expect(r.argumentosProximaPagina).toEqual({ ...cpi, pagina: 5, tamanho: 5, parte: 1 });
        expect(r.aviso).toContain("parte=1");
        break;
      }
      expect(r.proximaPaginaPossivel).toBeNull();
      expect(r.proximaParte).toBe(++parte);
      expect(r.argumentosProximaPagina).toBeNull();
      expect(r.argumentosProximaParte).toEqual({ ...cpi, pagina: 4, tamanho: 5, parte });
      args = r.argumentosProximaParte;
      expect(r.aviso).toContain("parte=" + parte);
      expect(parte).toBeLessThanOrEqual(5);
    }
    expect(parte).toBeGreaterThan(1);
    expect(vistos).toEqual(rows);
  });

  it("reconstitui um documento gigante sem confundir fragmento com página vazia", async () => {
    const row = { numero: 1, documentos: [{ texto: '🎤"'.repeat(23000) + "FIM" }] };
    let texto = "";
    for (let parte = 1; parte <= 10; parte++) {
      const r = await chamar(nome, { ...cpi, parte }, () => [row]);
      expect(r).toMatchObject({ total: null, count: 0, recebidosNaPagina: 1, primeiroRegistro: 1, requerimentos: [] });
      expect(r.aviso).toContain("fragmento.texto");
      expect(r.fragmento.inicio).toBe(texto.length + 1);
      texto += r.fragmento.texto;
      expect(r.fragmento.fim).toBe(texto.length);
      if (!r.proximaParte) break;
      expect(r.proximaParte).toBe(parte + 1);
    }
    expect(JSON.parse(texto)).toEqual(row);
  });

  it("distingue parte inexistente de página vazia", async () => {
    await expect(chamar(nome, { ...cpi, parte: 2 }, () => lista(1))).rejects.toThrow(/parte 2/i);
    await expect(chamar(nome, { ...cpi, pagina: 1, parte: 2 })).rejects.toThrow(/parte 2/i);
  });
});
