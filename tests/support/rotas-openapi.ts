import { join } from "node:path";
import operacoes from "../fixtures/operacoes-openapi.json";
import type { PropriedadeAnunciada } from "./chamar-tool.js";
import { lerGravacao } from "./gravacao.js";
import type { Modo } from "./modos-openapi.js";
import { TOOL_CASES } from "./tool-cases.js";

export type Esquemas = Map<string, Record<string, PropriedadeAnunciada>>;

export const ativas = new Set(Object.entries(operacoes).flatMap(([api, rotas]) =>
  rotas.ativas.map(caminho => api + " " + caminho),
));

const rotas = Object.entries(operacoes).flatMap(([api, { ativas, descontinuadas }]) =>
  [...ativas, ...descontinuadas].map(caminho => {
    const partes = caminho.split("/");
    const literais = partes.filter(p => !p.startsWith("{")).length;
    return { api, partes, literais, chave: api + " " + caminho };
  }),
).sort((a, b) => b.literais - a.literais);

// Inclui as descontinuadas na resolução para que uma rota antiga não prove uma ativa genérica.
export function resolver(endereco: string) {
  const { origin, pathname } = new URL(endereco);
  const api = origin === "https://adm.senado.gov.br" && pathname.startsWith("/adm-dadosabertos/") ? "adm"
    : origin === "https://legis.senado.leg.br" && pathname.startsWith("/dadosabertos/") ? "legis" : null;
  if (!api) return;
  const partes = (api === "adm" ? pathname.slice("/adm-dadosabertos".length)
    : pathname.replace(/\.(json|xml)$/, "")).split("/");
  const candidatas = rotas.filter(r => r.api === api && r.partes.length === partes.length &&
    r.partes.every((p, i) => p.startsWith("{") ? partes[i] !== "" : p === partes[i]));
  const [rota, outra] = candidatas;
  if (!rota) throw new Error("GET fora do retrato: " + pathname);
  if (outra?.literais === rota.literais) throw new Error("GET ambíguo: " + pathname);
  return rota.chave;
}

export function conferirConsulta(chave: string, { ferramenta, parametros }: Modo, esquemas: Esquemas, erros: string[]) {
  const esquema = esquemas.get(ferramenta);
  if (!esquema) {
    erros.push(chave + ": ferramenta inexistente " + ferramenta);
    return;
  }
  for (const [nome, valor] of Object.entries(parametros)) {
    const campo = esquema[nome];
    const tipos = Array.isArray(campo?.type) ? campo.type : [campo?.type];
    if (!campo || (campo.enum && !campo.enum.includes(valor)) ||
        (campo.type && !tipos.includes(typeof valor) && !(tipos.includes("integer") && Number.isInteger(valor)))) {
      erros.push(chave + ": modo inválido em " + ferramenta + " " + nome + "=" + valor);
    }
  }
}

export function lerRotasGravadas() {
  const gravadas = new Map<string, Set<string>>();
  for (const { id, tool } of TOOL_CASES) {
    const g = lerGravacao(join(process.cwd(), "tests/fixtures/tools", id));
    if (!g || g.tool !== tool) throw new Error("Gravação ausente ou de outra ferramenta: " + id);
    for (const i of g.interacoes) {
      if (i.metodo !== "GET" || i.status < 200 || i.status >= 300) continue;
      const chave = resolver(i.url);
      if (!chave) continue;
      if (!gravadas.has(chave)) gravadas.set(chave, new Set());
      gravadas.get(chave)!.add(tool);
    }
  }
  return gravadas;
}

// Verifica as operações usadas pelas ferramentas contra o contrato oficial.
// Uma declaração de modo identifica a rota no código, sem executar a consulta.
export function validarRotas(
  gravadas: Map<string, Set<string>>,
  modos: Record<string, Modo>,
  esquemas: Esquemas,
) {
  const erros: string[] = [];
  for (const [chave, ferramentas] of gravadas) {
    if (!ativas.has(chave)) erros.push("GET inexistente ou descontinuado: " + chave);
    for (const ferramenta of ferramentas) {
      if (!esquemas.has(ferramenta)) erros.push(chave + ": ferramenta inexistente " + ferramenta);
    }
  }
  for (const [chave, modo] of Object.entries(modos)) {
    if (!ativas.has(chave)) erros.push("GET inexistente ou descontinuado: " + chave);
    if (gravadas.has(chave)) erros.push("Remova a declaração manual da rota já gravada: " + chave);
    if (!Object.keys(modo.parametros).length) erros.push("Modo sem parâmetros: " + chave);
    conferirConsulta(chave, modo, esquemas, erros);
  }
  return erros;
}
