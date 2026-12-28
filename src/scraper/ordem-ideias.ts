import type { IdeiaResumo } from "./ecidadania.js";

/** A projeção pode ter a data real. Não gravar campos derivados no resumo persistido. */
export type IdeiaDaLista = Omit<IdeiaResumo, "apoios"> & {
  apoios: number | null;
  dataProposta?: string | null;
  prazoApoios?: string | null;
};

export type OrdemIdeias = {
  campo: "id" | "apoios" | "dataProposta";
  ordem: "asc" | "desc";
};

export function ordemDasIdeias(ordenarPor?: "data" | "apoios" | "comentarios", ordem: "asc" | "desc" = "desc"): OrdemIdeias {
  if (ordenarPor === "comentarios") return { campo: "id", ordem: "desc" };
  return { campo: ordenarPor === "data" ? "dataProposta" : ordenarPor ?? "id", ordem };
}

/** Mesmas chaves antes do LIMIT e na união com o corpus. A data da projeção é ISO. */
export function ordenarIdeias({ campo, ordem }: OrdemIdeias) {
  const coluna = campo === "dataProposta" ? "dataProposta" : campo === "apoios" ? "apoios" : "id";
  const direcao = ordem === "asc" ? "ASC" : "DESC";
  const sql = coluna === "id" ? `id ${direcao}` : `${coluna} ${direcao} NULLS LAST, id DESC`;
  function comparar(a: IdeiaDaLista, b: IdeiaDaLista) {
    const x = a[campo], y = b[campo];
    if (x == null || y == null) return Number(x == null) - Number(y == null) || b.id - a.id;
    if (x === y) return b.id - a.id;
    return (x < y ? -1 : 1) * (ordem === "asc" ? 1 : -1);
  }
  return { sql, comparar, coluna } as const;
}
