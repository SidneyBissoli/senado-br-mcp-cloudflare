import { cachedFetchWithMeta } from "../cache/manager.js";
import { UpstreamError, upstreamFetch } from "../throttle/upstream.js";
import { CACHE_DYNAMIC, CACHE_ON_DEMAND } from "../types.js";
import { ensureArray } from "./validation.js";

// Os detalhes usam o local atual. A tramitação usa também os informes.
// Só as autuações brutas da PEC 45/2019 já ultrapassam os 256 KiB do L0.
// Conservar os outros campos, inclusive os vínculos de iniciativa e documento.
export function projetarProcesso(p: any) {
  return {
    ...p,
    autuacoes: ensureArray(p.autuacoes).map((a: any) => a && ({
      nomeEnteControleAtual: a.nomeEnteControleAtual,
      informesLegislativos: ensureArray(a.informesLegislativos).map((i: any) => i && ({
        data: i.data,
        descricao: i.descricao,
        colegiado: i.colegiado && { nome: i.colegiado.nome },
        enteAdministrativo: i.enteAdministrativo && { nome: i.enteAdministrativo.nome },
      })),
    })),
  };
}

// Uma chave por GET. Mesmo quando a tramitação chega primeiro, o detalhe
// pode aproveitar a mesma coleta por até 120 s. A tramitação só aceita 60 s.
export function lerDetalheProcesso(baseUrl: string, id: number, secao: "detalhe" | "tramitacao" = "detalhe") {
  const path = `/processo/${id}`;
  const prazo = secao === "tramitacao" ? CACHE_DYNAMIC : CACHE_ON_DEMAND;
  return cachedFetchWithMeta("processo_projetado_v3", { baseUrl, path },
    { ...prazo, retencao: CACHE_ON_DEMAND }, async () => {
      const p: any = await upstreamFetch(path, {}, baseUrl);
      if (!p || typeof p !== "object" || Array.isArray(p) || (p.id != null && String(p.id) !== String(id))) {
        throw new UpstreamError("Vínculo indisponível. Processo inválido ou divergente do pedido.", 502, false);
      }
      return projetarProcesso(p);
    });
}
