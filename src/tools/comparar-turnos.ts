import { normalizeText } from "../utils/validation.js";

type Voto = { codigoSenador: number; nomeSenador: string; voto: string; classe: string };
type Votacao = {
  codigoMateria: number; codigoVotacao: number; descricao: string | null; secreta: boolean; votos?: Voto[];
};

// Só o par nominal explícito da mesma PEC. Um destaque ou um requerimento não é um turno da proposta.
export function compararTurnos(votacoes: Votacao[], codigo: number) {
  const par = new Map<string, Votacao>();
  let objeto: string | undefined;
  for (const v of votacoes) {
    if (v.codigoMateria !== codigo) continue;
    const m = /^Votação nominal da (Proposta de Emenda à Constituição nº \d+, de \d{4}), (?:nos termos (?:dos pareceres|do parecer da Comissão Diretora), )?em (primeiro|segundo) turno\.?$/i.exec(v.descricao?.trim() ?? "");
    if (!m) continue;
    const chave = normalizeText(m[1]), turno = m[2].toLowerCase();
    if ((objeto && objeto !== chave) || par.has(turno) || v.secreta || !v.votos?.length ||
        !Number.isSafeInteger(v.codigoVotacao) || v.codigoVotacao <= 0) return null;
    objeto = chave;
    par.set(turno, v);
  }
  const a = par.get("primeiro"), b = par.get("segundo");
  if (!a || !b || a.codigoVotacao === b.codigoVotacao) return null;
  function indice(v: Votacao) {
    const mapa = new Map<number, Voto>();
    for (const voto of v.votos ?? []) {
      const id = voto.codigoSenador;
      if (!Number.isSafeInteger(id) || id <= 0 || mapa.has(id)) return null;
      mapa.set(id, voto);
    }
    return mapa;
  }
  const primeiro = indice(a), segundo = indice(b);
  if (!primeiro || !segundo) return null;
  const diferencas = [];
  for (const codigoSenador of new Set([...primeiro.keys(), ...segundo.keys()])) {
    const x = primeiro.get(codigoSenador), y = segundo.get(codigoSenador);
    if (x && y && x.voto === y.voto && x.classe === y.classe) continue;
    const escolha = (v?: Voto) => v?.classe === "divulgado" && ["sim", "nao", "abstencao"].includes(normalizeText(v.voto));
    diferencas.push({ codigoSenador, nome: x?.nomeSenador || y?.nomeSenador || null,
      primeiro: x?.voto || null, segundo: y?.voto || null,
      mudouVoto: escolha(x) && escolha(y) ? normalizeText(x!.voto) !== normalizeText(y!.voto) : null });
  }
  return { primeiroTurno: a.codigoVotacao, segundoTurno: b.codigoVotacao, diferencas,
    criterio: "Registros diferentes por parlamentar. Voto nulo indica registro ausente ou vazio. Mudança nula indica escolhas não comparáveis." };
}
