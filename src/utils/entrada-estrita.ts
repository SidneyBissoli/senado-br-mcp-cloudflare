import { z } from "zod";

// A chave recebida só seleciona uma orientação fixa. Até um nome de parâmetro
// pode conter texto livre, dados pessoais ou instruções dirigidas ao cliente.
const correcoes = new Map<string, string>([
  ["senado_ecidadania_consultas_votos.codigoMateria", 'Troque codigoMateria por materia e envie texto ou inteiro positivo, por exemplo {"materia":134775}.'],
  ["senado_resultado_veto.veto", 'Troque veto pelo par {"numero":60,"ano":2019} ou use o codigo interno de senado_vetos, por exemplo {"codigo":12985}.'],
  ["senado_listar_comissoes.limite", "Retire limite. A lista não é paginada. Filtre por tipo, casa ou especie."],
  ["senado_reunioes_comissao.limite", "Retire limite. Informe sigla e, para delimitar o período, dataInicio e dataFim."],
  ["senado_search_processos.palavraChave", "Para pesquisar por palavraChave, use senado_buscar_materias."],
  ["senado_obter_processo.id", "Troque id por idProcesso."],
  ["senado_listar_senadores.sigla", "Retire sigla. Para filtrar por estado, use uf."],
  ["senado_discursos_senador.ano", "Troque ano pelo intervalo dataInicio e dataFim no formato AAAAMMDD ou AAAA-MM-DD."],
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
  if (nome === "senado_obter_legislacao" && campo === "codigo") {
    return 'Busque a norma em senado_buscar_legislacao. Confirme o ano e copie o codigo interno, por exemplo {"codigo":33382036} para a Lei 14.133/2021.';
  }
  if (nome === "senado_obter_materia" && campo === "codigoMateria") {
    return 'Copie codigo de senado_buscar_materias para codigoMateria. Para a PEC 45/2019 use {"codigoMateria":158930}. idProcesso é outra chave.';
  }
  if (nome === "senado_ecidadania_consultas_votos" && campo === "materia") {
    return 'Informe materia como texto ou inteiro positivo exato, por exemplo {"materia":134775}. Preserve zeros iniciais em texto.';
  }
  switch (erro.code) {
    case "too_big":
      if (campo === "limite" && erro.inclusive && Object.hasOwn(shape, "pagina")) {
        return `Use limite de até ${erro.maximum}. Comece com {"limite":${erro.maximum},"pagina":1}. Mantenha o limite e os filtros ao mudar de página.`;
      }
      if (nome === "senado_requerimentos_cpi" && campo === "tamanho") {
        return 'Use tamanho de 5 a 30. Comece com {"siglaCpi":"CPIVD","pagina":0,"tamanho":20}. Mantenha o tamanho nas próximas páginas.';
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
      if (erro.pattern === String(/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/)) {
        return `Informe ${campo} como AAAAMMDD ou AAAA-MM-DD, por exemplo 2026-12-01.`;
      }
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
