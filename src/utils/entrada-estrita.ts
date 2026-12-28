import { z } from "zod";

// A chave recebida só seleciona uma orientação fixa. Até um nome de parâmetro
// pode conter texto livre, dados pessoais ou instruções dirigidas ao cliente.
const correcoes = new Map<string, string>([
  ["senado_ecidadania_consultas_votos.codigoMateria", 'Troque codigoMateria por materia e envie o código como texto, por exemplo {"materia":"134775"}.'],
  ["senado_listar_comissoes.limite", "Retire limite. A lista não é paginada. Filtre por tipo, casa ou especie."],
  ["senado_reunioes_comissao.limite", "Retire limite. Informe sigla e, para delimitar o período, dataInicio e dataFim."],
  ["senado_search_processos.palavraChave", "Para pesquisar por palavraChave, use senado_buscar_materias."],
  ["senado_obter_processo.id", "Troque id por idProcesso."],
  ["senado_listar_senadores.sigla", "Retire sigla. Para filtrar por estado, use uf."],
  ["senado_discursos_senador.ano", "Troque ano pelo intervalo dataInicio e dataFim no formato AAAAMMDD."],
  ["search.ano", "Retire ano. Use query para buscar senadores em exercício ou colegiados ativos."],
]);

function orientar(nome: string, shape: z.ZodRawShape, erro: z.ZodIssue): string {
  if (erro.code === "unrecognized_keys") {
    for (const chave of erro.keys) {
      const dica = correcoes.get(nome + "." + chave);
      if (dica) return dica;
    }
    const campos = Object.keys(shape);
    if (!campos.length) return "Envie um objeto vazio. Esta ferramenta não recebe parâmetros.";
    return campos.length <= 6
      ? "Retire parâmetros desconhecidos. Use apenas " + campos.join(", ") + "."
      : "Retire parâmetros ausentes do inputSchema desta ferramenta em tools/list.";
  }
  const campo = erro.path[0];
  if (typeof campo !== "string" || !Object.hasOwn(shape, campo)) return "Confira os parâmetros em tools/list.";
  switch (erro.code) {
    case "too_big":
      if (campo === "limite" && erro.inclusive && Object.hasOwn(shape, "pagina")) {
        return `Use limite de até ${erro.maximum}. Mantenha o limite e os filtros ao mudar de página.`;
      }
      if (erro.origin === "string") return `Use até ${erro.maximum} caracteres em ${campo}.`;
      return `Use ${campo} menor ${erro.inclusive ? "ou igual a" : "que"} ${erro.maximum}.`;
    case "too_small":
      if (erro.origin === "string") return `Preencha ${campo} com pelo menos ${erro.minimum} ${erro.minimum === 1 ? "caractere" : "caracteres"}.`;
      return `Use ${campo} maior ${erro.inclusive ? "ou igual a" : "que"} ${erro.minimum}.`;
    case "invalid_type": {
      const tipo = { number: "um número", int: "um número inteiro", string: "texto", boolean: "true ou false" };
      if (Object.hasOwn(tipo, erro.expected)) return `Informe ${campo} como ${tipo[erro.expected as keyof typeof tipo]}.`;
      break;
    }
    case "invalid_value": {
      if (nome === "senado_ecidadania_listar_ideias" && campo === "ordenarPor") {
        return "Use ordenarPor=data para ordenar por dataProposta ou ordenarPor=apoios para a contagem.";
      }
      // Valores declarados pelo esquema, nunca o valor recebido.
      const opcoes = erro.values.join(", ");
      if (opcoes.length <= 120) return `Em ${campo}, escolha uma das opções entre ${opcoes}.`;
      break;
    }
    case "invalid_format":
      if (erro.pattern === String(/^\d{8}$/)) return `Informe ${campo} no formato AAAAMMDD.`;
      break;
  }
  return `Confira ${campo} no inputSchema desta ferramenta em tools/list.`;
}

/** Standard Schema preserva o JSON Schema do Zod e a recusa do SDK antes do
 * callback. Não reproduzir mensagens originais ou caminhos enviados pelo cliente. */
export function entradaEstrita(nome: string, shape: z.ZodRawShape) {
  const esquema = z.object(shape).strict();
  return {
    "~standard": {
      ...esquema["~standard"],
      async validate(valor: unknown) {
        const r = await esquema.safeParseAsync(valor);
        if (r.success) return { value: r.data };
        const mensagens = r.error.issues.slice(0, 2).map(erro => orientar(nome, shape, erro));
        return { issues: [{ message: mensagens.join(" ") }] };
      },
    },
  };
}
