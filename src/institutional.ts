// Endereços da instalação do DataSenado. Não usar Host ou X-Forwarded-Host no HTML.
export const CONTACT_EMAIL = "transparencia@senado.leg.br";
export const SITE_URL = "https://mcp.senado.leg.br/transparencia";
export const PORTAL = "https://www12.senado.leg.br/transparencia";
export const ORIGINAL = "https://github.com/SidneyBissoli/senado-br-mcp-cloudflare";
export const REPOSITORY = "https://github.com/DataSenado/senado-br-mcp";

export function publicSite(context?: string) {
  if (!context) return { base: SITE_URL, path: "" };
  const path = /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(context) ? context : "";
  const origin = path === "/mcp-datasenado" ? "https://www6ghml.senado.gov.br" : "https://mcp.senado.leg.br";
  return { base: origin + path, path };
}
