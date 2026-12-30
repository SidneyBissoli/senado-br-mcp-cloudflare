/** Projeção opcional das linhas de textoResultado. A fonte também inclui votações
 * de destaques, emendas e requerimentos avulsos no mesmo texto. Nunca procure um
 * placar adiante se o da decisão não estiver imediatamente abaixo dela. */
function placarNominal(linhas: string[], inicio: number) {
  if (!/^Votação nominal:$/i.test(linhas[inicio])) return null;
  const campos = new Map<string, number>();
  for (let i = inicio + 1; i < linhas.length; i++) {
    const campo = /^(Sim|Não|Abstenção|Presidente|Total):\s*(.*)$/i.exec(linhas[i]);
    if (!campo) break;
    const chave = campo[1].toLowerCase();
    if (campos.has(chave) || !/^\d{1,5}$/.test(campo[2])) return null;
    campos.set(chave, Number(campo[2]));
  }
  const sim = campos.get("sim"), nao = campos.get("não");
  if (sim == null || nao == null) return null;
  const abstencao = campos.get("abstenção") ?? null;
  const presidente = campos.get("presidente") ?? null;
  const total = campos.get("total") ?? null;
  const conhecidos = sim + nao + (abstencao ?? 0) + (presidente ?? 0);
  if (total != null && (conhecidos > total ||
    (abstencao != null && presidente != null && conhecidos !== total))) return null;
  return { sim, nao, abstencao, presidente, total };
}

export function extrairDeliberacao(texto: string | null, conjunta = false) {
  if (!texto) return {};
  const linhas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const turnos = [];
  let ambiguo = false;
  for (const [i, linha] of linhas.entries()) {
    const resultado = /^Resultado(?: da matéria)?:\s*(.+)$/i.exec(linha)?.[1];
    if (!resultado || !/^(Aprovad[ao]|Rejeitad[ao]) (a proposta|a emenda|a matéria|o projeto|o substitutivo|o texto)\b/i.test(resultado)) continue;
    const marcador = /\bem (primeiro|segundo) turno\b/i.exec(resultado);
    if (!marcador) continue;
    const turno = marcador[1].toLowerCase() === "primeiro" ? 1 : 2;
    // Preserve apenas o texto original se houver mais de uma interpretação
    // ou se a duplicação de uma linha extensa comprometer a paginação.
    if (resultado.length > 512 || (resultado.match(/\bturno\b/gi) ?? []).length !== 1 ||
      (turnos.at(-1)?.turno ?? 0) >= turno) {
      ambiguo = true;
      break;
    }
    turnos.push({ turno, resultado, placar: placarNominal(linhas, i + 1) });
  }
  // Uma referência incidental a outra Casa não comprova o destino.
  const ultima = linhas.at(-1);
  const decisoes = linhas.filter(l => /^Resultado da matéria:/i.test(l));
  const ambas = conjunta && decisoes.length === 1 &&
    /^Resultado da matéria:\s*Aprovado o projeto, na Câmara dos Deputados e no Senado Federal(?:,|\.)/i.test(decisoes[0]);
  const encaminhamento = ultima && (/^A matéria (vai|retorna|segue) (à Câmara dos Deputados|ao Senado Federal|à promulgação|à sanção)\.$/i.test(ultima) || (ambas && /^O PLN vai à sanção\.$/i.test(ultima)))
    ? ultima : null;
  // Mostrar a decisão de cada turno e o destino juntos, sem inventar
  // quórum, aprovação definitiva ou um placar quando a linha é ambígua.
  const sinteseTurnos = !ambiguo && turnos.length > 1
    ? turnos.map(({ turno, resultado, placar }) => {
        const voto = placar ? ` (${placar.sim} sim, ${placar.nao} não)` : "";
        return `${turno}º turno — ${resultado.split(" ", 1)[0]}${voto}.`;
      }).concat(encaminhamento ? [encaminhamento] : []).join(" ")
    : null;
  return {
    ...(ambas && { casasDecisoras: ["CD", "SF"] }),
    ...(sinteseTurnos && { sinteseTurnos }),
    ...(!ambiguo && turnos.length > 0 && { turnos }),
    ...(encaminhamento && { encaminhamento }),
  };
}
