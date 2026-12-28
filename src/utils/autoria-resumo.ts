/** O /processo publica texto livre. Vírgulas internas de uma comissão
 * não separam autores. A fonte distingue a omissão de nomes com "e outros". */
const CORTE = /(?:^|\s+)e\s+outr[oa]s\b[.\s…]*$/i;

export function textoDaAutoria(valor: unknown) {
  const texto = typeof valor === "string" ? valor.trim() : "";
  // A fonte pode publicar uma mensagem no lugar dos nomes. Preservar o texto
  // original para consulta, sem contá-lo como uma pessoa ou instituição.
  if (/^autoria não (?:informada|registrada)\.?$/iu.test(texto)) {
    return { texto, nomes: "", situacaoAutoria: "indisponivel" } as const;
  }
  const nomes = texto.replace(CORTE, "").replace(/,\s*$/, "").trim();
  const situacaoAutoria = !nomes ? "indisponivel" : CORTE.test(texto) ? "parcial" : "completa";
  return { texto, nomes, situacaoAutoria } as const;
}

export function lerAutoriaResumo(valor: unknown) {
  const { texto, nomes, situacaoAutoria } = textoDaAutoria(valor);
  const autores = nomes.split(/(?<=\))\s*,\s*|,\s*(?=(?:Senadora?|Deputad[oa]|Líder|Cidadão|Cidadã|Comissão)\s)/i)
    .map(s => s.trim()).filter(Boolean);
  return { texto, autores, situacaoAutoria } as const;
}
