import { CONTACT_EMAIL, PORTAL, ORIGINAL, REPOSITORY } from "./institutional.js";

const styles = `
*{box-sizing:border-box}
body{margin:0;color:#263a4b;font:1rem/1.6 "Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:anywhere}
.wrap{width:min(1100px,90%);margin:auto}
a{color:#005b9e;text-underline-offset:3px}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid #efab17;outline-offset:4px}
.skip{position:absolute;top:-8em;background:white;padding:10px}
.skip:focus{top:0}
header{background:#005b9e;color:white}
header .wrap,nav,.address,.foot{display:flex;align-items:center;justify-content:space-between;gap:20px}
header .wrap{min-height:62px}
header img{display:block;width:169px;height:23px}
header a,footer a{color:white}
nav a{font-size:.94rem;text-decoration:none}
nav a:hover{text-decoration:underline}
.bar{border-bottom:1px solid #d7e0e7;background:#f5f8fa}
.crumb{display:flex;align-items:center;gap:12px;padding:13px 0;font-size:.89rem}
.crumb span{color:#647789}
main{padding:34px 0 50px}
h1,h2,h3{color:#00305c;line-height:1.2}
h1{font-size:clamp(1.85rem,4vw,2.6rem);margin:0 0 16px;letter-spacing:-.025em}
h2{font-size:1.45rem;margin:32px 0 14px}
p{margin:0 0 16px}
.lead{max-width:780px;font-size:1.17rem}
.columns{display:grid;grid-template-columns:minmax(0,1fr) 275px;gap:6%}
aside{border-top:4px solid #007db8;margin-top:6px}
aside h2{margin-top:20px;font-size:1.2rem}
aside a{display:block;padding:10px 0;border-bottom:1px solid #d7e0e7;text-decoration:none}
aside a:hover{text-decoration:underline}
aside p{margin:26px 0 0}
.endpoint{background:#eef6fb;padding:18px 20px;border-left:4px solid #007db8;margin:26px 0}
.endpoint h2{font-size:1rem;margin:0 0 10px}
.address{gap:12px}
#endpoint{min-width:0;user-select:all;color:#00305c}
.address button{flex-shrink:0}
button{background:#005b9e;font:inherit;font-size:.94rem;font-weight:600;color:white;padding:10px 15px;border:none;border-radius:4px;cursor:pointer;max-width:100%}
button:hover{background:#003f73}
button svg{vertical-align:middle;margin-right:7px}
ol,ul{padding-left:1.4em}
li{margin:9px 0;padding-left:5px}
li::marker{color:#005b9e;font-weight:bold}
details{border-top:1px solid #ccd9e2;padding:14px 0}
summary{color:#005b9e;cursor:pointer;font-weight:600}
details p{margin:12px 0 0}
footer{background:#00305c;color:white;padding:26px 0;font-size:.94rem}
footer p{margin:0}
footer .links{display:flex;gap:20px;flex-wrap:wrap}
@media(max-width:840px){
.columns{display:block}aside{margin-top:32px}.foot,.address{flex-direction:column;align-items:start}
nav a:first-child{display:none}.crumb{font-size:.82rem;gap:7px;flex-wrap:wrap}
main{padding:24px 0}header .wrap{gap:10px}header img{width:144px;height:auto}
.endpoint{padding:16px}.lead{font-size:1.06rem}
}
`;

export function htmlPage(title: string, body: string, path: string, head = ""): string {
  const home = path || "/";
  const current = !head ? `<a href="${home}">Servidor MCP</a> <span aria-hidden="true">›</span> ${title}` : "Servidor MCP";
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
${head}
  <style>${styles}</style>
</head>
<body>
<a class="skip" href="#conteudo">Ir para o conteúdo</a>
<header><div class="wrap">
  <a href="https://www.senado.leg.br/"><img src="https://www.senado.leg.br/noticias/essencial/images/senado.svg" alt="Senado Federal" width="169" height="23"></a>
  <nav aria-label="Senado Federal"><a href="${PORTAL}">Portal da Transparência</a><a href="mailto:${CONTACT_EMAIL}">Contato</a></nav>
</div></header>
<div class="bar"><div class="wrap crumb"><a href="${PORTAL}">Transparência</a><span aria-hidden="true">›</span> ${current}</div></div>
<main class="wrap columns" id="conteudo">
  <article>${body}</article>
  <aside aria-label="Informações complementares">
    <h2>Sobre o serviço</h2>
    <a href="${home}">Como conectar</a>
    <a href="${path}/status">Versão do serviço</a>
    <a href="${path}/health">Disponibilidade</a>
    <a href="${REPOSITORY}">Código do DataSenado</a>
    <h2>Contato</h2>
    Secretaria de Transparência
    <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>
    <p>O DataSenado adaptou o projeto de Sidney da Silva Pereira Bissoli.</p>
    <a href="${ORIGINAL}">Projeto original no GitHub</a>
  </aside>
</main>
<footer><div class="wrap foot"><p><strong>Senado Federal</strong><br>Secretaria de Transparência</p>
  <div class="links"><a href="${path}/privacy">Privacidade</a><a href="${path}/terms">Termos de uso</a></div>
</div></footer>
</body>
</html>`;
}
