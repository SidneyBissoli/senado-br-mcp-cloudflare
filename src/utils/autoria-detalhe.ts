import { ensureArray } from "./validation.js";

/** Conserva a ordem publicada e as chaves para seguir cada vínculo.
 * Um resumo de texto não substitui uma relação de autores ausente. */
function autores(valor: unknown) {
  const lista = ensureArray(valor).filter((a): a is Record<string, unknown> =>
    !!a && typeof a === "object" && !Array.isArray(a));
  if (!lista.length) return null;
  return lista.map(a => ({
    autor: typeof a.autor === "string" ? a.autor.trim() || null : null,
    ordem: a.ordem,
    descricaoTipo: a.descricaoTipo,
    siglaTipo: a.siglaTipo,
    codigoParlamentar: a.codigoParlamentar,
    siglaPartido: a.siglaPartido,
    siglaUf: a.siglaUf,
    idEnte: a.idEnte,
    siglaEnte: a.siglaEnte,
    casaEnte: a.casaEnte,
    outrosAutoresNaoInformados: a.outrosAutoresNaoInformados,
  }));
}

export function autoriaDetalhe(p: any) {
  return {
    autoriaIniciativa: autores(p.autoriaIniciativa),
    autoriaDocumento: autores(p.documento?.autoria),
    idDocumento: p.documento?.id ?? null,
    idProcessoCasaInicial: p.idProcessoCasaInicial ?? null,
    identificacaoProcessoInicial: p.identificacaoProcessoInicial ?? null,
    siglaCasaIniciadora: p.siglaCasaIniciadora ?? null,
  };
}
