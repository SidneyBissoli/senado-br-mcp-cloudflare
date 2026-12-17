import { describe, expect, it } from "vitest";

import { buildLandingBody, HTML_TITLE, landingResponseForPath } from "../src/landing.js";
import { CONTACT_EMAIL, legalResponseForPath } from "../src/legal.js";
import { USER_AGENT, VERSION } from "../src/version.js";

function landing(path: string, method = "GET", accept = "*/*") {
  const request = new Request("https://example.com/", { method, headers: { Accept: accept } });
  return landingResponseForPath(path, request);
}

async function corpo(pathname: string): Promise<string> {
  const resposta = landing(pathname) ?? legalResponseForPath(pathname);
  expect(resposta, `nada servido em ${pathname}`).not.toBeNull();
  return await resposta!.text();
}

describe("landing page — identificação do cliente", () => {
  // Este é o trabalho ORIGINAL da página, e ele não pode ser perdido de vista
  // ao acrescentar o trabalho de descoberta: a URL raiz aparece no User-Agent
  // das chamadas upstream, e um sysadmin do Senado que a encontre nos logs tem
  // de identificar o serviço e achar o contato sem sair daqui.
  it("serve a raiz como HTML em pt-BR, cacheável", async () => {
    const resposta = landing("/");
    expect(resposta).toBeInstanceOf(Response);
    expect(resposta!.status).toBe(200);
    expect(resposta!.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(resposta!.headers.get("Cache-Control")).toContain("public");
    const html = await resposta!.text();
    expect(html).toContain('lang="pt-BR"');
    expect(html).toContain("Dados Abertos Senado BR MCP");
  });

  it("preserva a navegação e separa o GET de eventos no cache", () => {
    expect(landing("/", "GET", "text/html, */*")?.headers.get("Vary")).toBe("Accept");
    expect(landing("/", "HEAD")?.status).toBe(200);
    expect(landing("/", "GET", "text/html, text/event-stream;q=0")?.status).toBe(200);
    expect(landing("/", "GET", "application/json, Text/Event-Stream; q=0.9")).toBeNull();
  });

  it.each(["POST", "OPTIONS", "DELETE"])("deixa %s na raiz para o handler MCP", (method) => {
    expect(landing("/", method)).toBeNull();
  });

  it("mostra o User-Agent exato, a versão e o e-mail de contato", () => {
    const corpo = buildLandingBody();
    expect(corpo).toContain(USER_AGENT);
    expect(corpo).toContain(VERSION);
    expect(corpo).toContain(`mailto:${CONTACT_EMAIL}`);
  });

  it("liga os endpoints operacionais", async () => {
    const corpo = await landing("/")!.text();
    expect(corpo).toContain("/status");
    expect(corpo).toContain("/health");
  });

  it("ignora caminhos que não são a raiz", () => {
    expect(landing("/mcp")).toBeNull();
    expect(landing("/health")).toBeNull();
    expect(landing("")).toBeNull();
  });
});

describe("landing page — superfície de descoberta", () => {
  it("tem meta description e canonical no domínio próprio", async () => {
    const html = await corpo("/");
    expect(html).toMatch(/<meta name="description" content="[^"]{60,}">/);
    expect(html).toContain('<link rel="canonical" href="https://mcp.senado.leg.br/transparencia/">');
  });

  it("publica dados estruturados válidos", async () => {
    const html = await corpo("/");
    // `?.[1]` e nao `m![1]`: com noUncheckedIndexedAccess o grupo capturado e
    // `string | undefined`, e o `tsc` do CI reprova o nao-nulo direto.
    const bruto = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1];
    expect(bruto, "landing sem bloco JSON-LD").toBeTruthy();
    const dados = JSON.parse(bruto as string) as Record<string, unknown>;
    expect(dados["@type"]).toBe("SoftwareApplication");
    expect(dados.url).toBe("https://mcp.senado.leg.br/transparencia");
    expect(dados.inLanguage).toBe("pt-BR");
    // A descrição do JSON-LD é a mesma da meta: uma fonte, dois canais.
    expect(html).toContain(`<meta name="description" content="${dados.description as string}">`);
  });

  it("mostra perguntas reais que o produto responde, em português", async () => {
    const html = await corpo("/");
    expect(html).toContain("Exemplos de perguntas");
    expect(html).toContain("em exercício");
    expect(html).toContain("CEAPS");
  });

  it("traz o produto em inglês, com resumo e exemplos próprios", async () => {
    const html = await corpo("/");
    expect(html).toContain('<details lang="en">');
    expect(html).toContain("Instructions in English");
    expect(html).toMatch(/read-only MCP server for Brazilian Federal Senate open data/);
  });

  it("leva a quem chega para o repositório, o pacote e o endpoint", async () => {
    const html = await corpo("/");
    expect(html).toContain("github.com/SidneyBissoli/senado-br-mcp-cloudflare");
    expect(html).toContain("npmjs.com/package/senado-br-mcp");
    expect(html).toContain("Copiar endereço");
  });
});

describe("páginas de obrigação não disputam a busca", () => {
  for (const rota of ["/privacy", "/terms"]) {
    it(`${rota} não leva o cabeçalho de descoberta`, async () => {
      const html = await corpo(rota);
      expect(html).not.toContain('<meta name="description"');
      expect(html).not.toContain("application/ld+json");
      expect(html).not.toContain('property="og:');
    });
  }
});

describe("título da página (Bing: 'title too short', 18/11/2026)", () => {
  it("<title> e og:title levam o HTML_TITLE; o h1 segue o nome do produto", async () => {
    const html = await corpo("/");
    expect(html).toContain(`<title>${HTML_TITLE}</title>`);
    expect(html).toContain(`<meta property="og:title" content="${HTML_TITLE}">`);
    expect(html).toContain("<h1>Servidor MCP da Transparência</h1>");
    expect(HTML_TITLE.startsWith("Servidor MCP da Transparência")).toBe(true);
  });

  it("o título tem entre 50 e 60 caracteres, a faixa que o Bing recomenda", () => {
    const n = [...HTML_TITLE].length;
    expect(n).toBeGreaterThanOrEqual(50);
    expect(n).toBeLessThanOrEqual(60);
  });
});

describe("DataSenado", () => {
  it.each(["/mcp-datasenado", "/transparencia"])("preserva o prefixo %s nas páginas públicas", async (path) => {
    const response = landingResponseForPath("/", new Request("https://example.org/"), path);
    const html = await response!.text();
    expect(html).toContain(`<code>${path}</code>`);
    expect(html).not.toMatch(/homologaç|www6ghml/i);
    expect(html).toContain("Streamable HTTP");
    for (const page of [html, await legalResponseForPath("/privacy", path)!.text(), await legalResponseForPath("/terms", path)!.text()]) {
      expect(page).toContain("mailto:transparencia@senado.leg.br");
      expect(page).toContain("Secretaria de Transparência");
      expect(page).not.toContain("gmail.com");
      expect(page).not.toContain("sidneybissoli.com");
      for (const route of ["health", "status", "terms", "privacy"]) {
        expect(page).toContain(`href="${path}/${route}"`);
      }
    }
  });
});
