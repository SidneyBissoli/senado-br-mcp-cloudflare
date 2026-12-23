import { describe, expect, it } from "vitest";
import { fonteLocal, corpo } from "../support/fonte-local.js";
import { parseVotacaoItem } from "../../src/tools/votacoes.js";

describe.each(["full", "openai-app"] as const)("L02 no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("L02 recompõe as votações da projeção anual e separa participação e voto", async () => {
    const originais = corpo("obter_votacao-6773", 1).filter((v: any) => v.codigoSessao === 375981);
    const votos = [];
    for (let pagina = 1; pagina <= 18; pagina++) {
      const p = await chamar("obter_votacao", { codigoVotacao: 375981, pagina }, () => originais);
      expect(p.total).toBe(17);
      votos.push(...p.votacoes);
      if (!p.temMais) break;
    }
    expect(votos.map(v => v.codigoVotacao)).toEqual(Array.from({ length: 17 }, (_, i) => 6784 + i));
    expect(votos.every(v => v.codigoSessao === 375981 && v.votos.length === 81)).toBe(true);
    expect(votos.filter(v => v.secreta)).toHaveLength(12);
    expect(votos).toEqual(originais.map((v: any) => parseVotacaoItem(v, true)));
    const linhas = votos.flatMap(v => v.votos);
    expect(linhas).toHaveLength(1377);
    expect(linhas.filter(r => r.classe === "outro")).toHaveLength(411);
    expect(linhas.filter(r => r.classe === "participação")).toHaveLength(654);
    expect(linhas.filter(r => r.classe === "divulgado")).toHaveLength(312);
    expect(votos.filter(v => v.secreta).some(v => v.votos.some((r: any) => r.classe === "divulgado"))).toBe(false);
  });

  it("L02 preserva uma votação direta e reparte os votos de uma matéria muito extensa", async () => {
    const v = { codigoSessaoVotacao: 44, votos: [{ siglaVotoParlamentar: "Sim" }] };
    const unica = await chamar("obter_votacao", { codigoVotacao: 456789 }, () => [v]);
    expect(unica).toMatchObject({ codigoVotacao: 44, totalSim: 1, temMais: false });
    const grande = { ...v, votos: Array.from({ length: 500 }, (_, i) => ({ codigoParlamentar: i + 1, siglaVotoParlamentar: "Sim" })) };
    const ids = [];
    for (let pagina = 1; pagina <= 10; pagina++) {
      const r = await chamar("votos_materia", { codigoMateria: 1, incluirVotos: true, pagina }, () => [grande]);
      expect(r.trecho.inicio).toBe(ids.length + 1);
      expect(r.votacoes[0].totalSim).toBe(500);
      ids.push(...r.votacoes[0].votos.map((x: any) => x.codigoSenador));
      if (!r.temMais) break;
    }
    expect(ids).toEqual(grande.votos.map(v => v.codigoParlamentar));
  });
});
