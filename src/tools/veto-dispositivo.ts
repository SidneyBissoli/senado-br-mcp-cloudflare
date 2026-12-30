import { paginarPorTamanho } from "../utils/paginar-tamanho.js";
import { colecaoOficial, RootNotFoundError } from "../utils/upstream-parse.js";

const casas = ["Camara", "Senado"] as const;
type Linha = { casa: typeof casas[number]; voto: Record<string, unknown> };

export function lerVotacaoDispositivo(resposta: any) {
  const votacao = resposta?.ResultadoVetoDispositivoCN?.Votacao;
  if (typeof votacao?.ParteVetada !== "string" || !votacao.ParteVetada.trim() ||
      casas.every(casa => votacao[casa] == null)) {
    throw new RootNotFoundError("votação do dispositivo");
  }
  const linhas: Linha[] = [];
  for (const casa of casas) {
    if (votacao[casa] == null) continue;
    const votos = colecaoOficial(votacao[casa], ["Voto"], "votos da Casa",
      v => typeof v.TipoVoto === "string" && !!v.TipoVoto.trim());
    for (const voto of votos) linhas.push({ casa, voto });
  }
  return { votacao, linhas };
}

/** A rota nominal não repete o código do dispositivo. Uma Casa nula permanece nula. */
export function paginaDispositivo(resposta: unknown, pagina: number, limite: number) {
  const { votacao, linhas } = lerVotacaoDispositivo(resposta);
  const projetar = (parte: Linha[]) => {
    const v = { ...votacao };
    for (const casa of casas) {
      if (v[casa] != null) v[casa] = {
        ...v[casa], Voto: parte.filter(l => l.casa === casa).map(l => l.voto),
      };
    }
    return { Votacao: v };
  };
  const contexto = "O código consultado vem da URL. Confira ParteVetada. Uma Casa sem dados não indica zero votos.";
  const cabecalho = JSON.stringify(projetar([]), null, 2).length;
  if (cabecalho > 24_000) {
    const { itens, ...p } = paginarPorTamanho([{ Votacao: votacao }], 1, pagina, "resultados", "", 24_000);
    return { ...p, unidadeResultado: "votação completa", resultado: itens[0] ?? null, aviso: ["O total conta a votação inteira.", contexto, p.aviso].filter(Boolean).join(" ") };
  }
  const { itens, ...p } = paginarPorTamanho(linhas, limite, pagina, "resultados", "", 32_000);
  const nota = p.fragmento ? "O registro em partes contém casa e voto." : "";
  const contagem = "O campo total soma os registros das Casas com dados. O campo count indica os registros inteiros desta página. " +
    "Uma lista vazia na página pode ter registros em outras páginas.";
  return {
    ...p, unidadeResultado: "registros de votação", resultado: projetar(itens),
    aviso: [contagem, contexto, nota, p.aviso].filter(Boolean).join(" "),
  };
}
