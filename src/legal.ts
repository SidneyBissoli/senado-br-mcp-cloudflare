import { CONTACT_EMAIL, SITE_URL, publicSite } from "./institutional.js";
import { htmlPage } from "./public-page.js";

export { CONTACT_EMAIL };
export const PRIVACY_PATHS = new Set(["/privacy", "/privacy-policy"]);
export const TERMS_PATHS = new Set(["/terms", "/terms-of-use"]);
export const PRIVACY_URL = SITE_URL + "/privacy";
export const TERMS_URL = SITE_URL + "/terms";

const policy = '<a href="https://www12.senado.leg.br/institucional/documentos/politica-de-uso-do-portal-do-senado-federal">Política de uso do Portal do Senado Federal</a>';
const contact = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;

const privacyBody = `
  <h1>Privacidade</h1>
  <p class="lead">O servidor MCP consulta informações públicas do Senado Federal. Envie apenas os dados necessários para a pesquisa.</p>
  <h2>O que o serviço recebe</h2>
  <p>Seu aplicativo envia os parâmetros da consulta, como nomes de senadores, datas, estados e números de matérias. Evite incluir senhas, documentos pessoais ou informações sigilosas.</p>
  <h2>Consultas e registros técnicos</h2>
  <p>O serviço consulta fontes públicas e mantém cópias de dados para agilizar as respostas. Os resultados podem conter dados pessoais já publicados na fonte, como nomes e remunerações.</p>
  <p>O processamento pode gerar registros técnicos, como horário, ferramenta utilizada, tempo de resposta e erros. Esses registros ajudam a acompanhar a disponibilidade do serviço e a investigar falhas.</p>
  <h2>Aplicativos de terceiros</h2>
  <p>O aplicativo que você usa para acessar o servidor pode tratar as mensagens e os resultados de acordo com a própria política de privacidade. Consulte essa política antes de conectar o serviço.</p>
  <h2>Onde obter orientação</h2>
  <p>Consulte a ${policy}. Para esclarecer dúvidas sobre o servidor MCP, escreva à Secretaria de Transparência pelo e-mail ${contact}.</p>`;

const termsBody = `
  <h1>Termos de uso</h1>
  <p class="lead">Use o servidor MCP para pesquisar, comparar e citar dados públicos do Senado Federal.</p>
  <h2>Verifique os resultados</h2>
  <p>O serviço organiza dados de diferentes fontes. A atualização das informações pode variar, e assistentes de inteligência artificial podem interpretar resultados de forma incorreta.</p>
  <p>Antes de citar uma votação, despesa, prazo ou decisão, confira o registro original e a data da consulta. A resposta do assistente não substitui a publicação oficial.</p>
  <h2>Uso responsável</h2>
  <p>Evite consultas automáticas em volume que prejudique o acesso de outras pessoas. Respeite as condições das fontes consultadas e do aplicativo utilizado. A disponibilidade das consultas depende também dos sistemas de origem.</p>
  <h2>Código e dados</h2>
  <p>A licença MIT do projeto se aplica ao código. Para reutilizar os dados, consulte as condições da fonte e a ${policy}.</p>
  <h2>Dúvidas</h2>
  <p>Entre em contato com a Secretaria de Transparência pelo e-mail ${contact}.</p>`;

export function legalResponseForPath(pathname: string, context?: string): Response | null {
  const privacy = PRIVACY_PATHS.has(pathname);
  if (!privacy && !TERMS_PATHS.has(pathname)) return null;
  const title = privacy ? "Privacidade" : "Termos de uso";
  return new Response(htmlPage(title, privacy ? privacyBody : termsBody, publicSite(context).path), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
