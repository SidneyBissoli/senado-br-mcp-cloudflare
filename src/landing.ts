import { htmlPage } from "./public-page.js";
import { CONTACT_EMAIL, REPOSITORY, SITE_URL, publicSite } from "./institutional.js";
import { VERSION, USER_AGENT } from "./version.js";

export { SITE_URL };
const NPM_URL = "https://www.npmjs.com/package/senado-br-mcp";
const PAGE_TITLE = "Servidor MCP da Transparência";
export const HTML_TITLE = "Servidor MCP da Transparência | Dados do Senado Federal";

const RESUMO =
  "Servidor MCP dos dados abertos do Senado Federal: senadores, matérias, votações, " +
  "comissões, e-Cidadania e dados administrativos, com fonte citada.";

function seoHead(): string {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: PAGE_TITLE,
    description: RESUMO,
    url: SITE_URL,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any",
    inLanguage: "pt-BR",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    license: "https://opensource.org/licenses/MIT",
    author: { "@type": "Person", name: "Sidney da Silva Pereira Bissoli" },
    codeRepository: REPOSITORY,
  };
  return `  <meta name="description" content="${RESUMO}">
  <link rel="canonical" href="${SITE_URL}/">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${PAGE_TITLE}">
  <meta property="og:title" content="${HTML_TITLE}">
  <meta property="og:description" content="${RESUMO}">
  <meta property="og:url" content="${SITE_URL}/">
  <meta property="og:locale" content="pt_BR">
  <meta name="twitter:card" content="summary">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`;
}

export function buildLandingBody(context?: string): string {
  const { path } = publicSite(context);
  return `
    <h1>Servidor MCP da Transparência</h1>
    <p class="lead">Consulte dados do Senado Federal pelo seu assistente de inteligência artificial. Pesquise votações, matérias, despesas parlamentares e ideias legislativas no e‑Cidadania.</p>
    <section class="endpoint" aria-labelledby="address-title">
      <h2 id="address-title">Endereço para conexão</h2>
      <div class="address">
        <span id="endpoint">Use o endereço desta página no seu aplicativo.</span>
        <button type="button" hidden id="copy"><svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5" y="5" width="10" height="12" rx="1"/><path d="M11 3V1H1v12h2"/></svg><span aria-live="polite">Copiar endereço</span></button>
      </div>
    </section>
    <script>
      const button = document.getElementById('copy');
      const endpoint = document.getElementById('endpoint');
      const address = location.origin + location.pathname.replace(/[/]$/, '');
      const label = button.querySelector('span');
      button.hidden = false;
      button.onclick = async () => {
        try {
          await navigator.clipboard.writeText(address);
          label.textContent = 'Copiado!';
        } catch {
          endpoint.textContent = address;
          const range = document.createRange();
          range.selectNodeContents(endpoint);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          label.textContent = 'Copie o texto selecionado';
        }
      };
    </script>
    <h2>Como conectar</h2>
    <ol>
      <li>Abra as configurações do seu assistente e procure a opção de adicionar um servidor MCP remoto.</li>
      <li>Cole o endereço que você copiou. Se o aplicativo pedir o tipo de conexão, selecione <strong>Streamable HTTP</strong>.</li>
      <li>Salve a conexão e habilite as ferramentas do Senado. Abra uma conversa e faça sua pergunta.</li>
    </ol>
    <h2>Exemplos de perguntas</h2>
    <ul>
      <li>Quais senadores estão em exercício pelo meu estado?</li>
      <li>Como cada senador votou na última votação nominal do Plenário?</li>
      <li>Quais foram as despesas com a cota parlamentar (CEAPS) em 2025?</li>
    </ul>
    <p>Peça ao assistente os links das fontes e confira os dados antes de citá-los.</p>
    <details><summary>O que é MCP?</summary>
      <p>O <a href="https://modelcontextprotocol.io/">Model Context Protocol</a> permite que aplicativos de inteligência artificial consultem fontes externas. Este servidor oferece acesso de leitura aos dados do Senado.</p>
    </details>
    <details><summary>Informações técnicas</summary>
      <p>Dados Abertos Senado BR MCP · Versão ${VERSION}. Caminho do serviço <code>${path || "/"}</code>. Clientes configurados com o sufixo <code>/mcp</code> continuam funcionando.</p>
      <p>O serviço usa cache para reduzir as consultas às fontes. Identificação nas requisições (User-Agent) <code>${USER_AGENT}</code>.</p>
      <p>Para relatar falhas, escreva para <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
      <p><a href="${NPM_URL}">Pacote npm do projeto original</a></p>
    </details>
    <details lang="en"><summary>Instructions in English</summary>
      <p>This read-only MCP server for Brazilian Federal Senate open data works with remote MCP clients. Copy the address above, add a Streamable HTTP connection and enable the tools. Ask, for example, how senators voted in the latest roll call.</p>
    </details>`;
}

export function landingResponseForPath(pathname: string, request: Request, context?: string): Response | null {
  if (pathname !== "/" || (request.method !== "GET" && request.method !== "HEAD")) {
    return null;
  }
  // GET de Streamable HTTP segue para o mesmo handler autenticado de /mcp.
  const acceptsStream = request.headers.get("Accept")?.split(",").some((entry) => {
    const [type, ...params] = entry.split(";");
    return type.trim().toLowerCase() === "text/event-stream" &&
      !params.some((p) => /^q\s*=\s*0(?:\.0*)?$/i.test(p.trim()));
  });
  if (acceptsStream) {
    return null;
  }
  const { path } = publicSite(context);
  return new Response(htmlPage(HTML_TITLE, buildLandingBody(context), path, seoHead()), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      Vary: "Accept",
    },
  });
}
