import { describe, expect, it } from "vitest";
import { fonteLocal, corpo } from "../support/fonte-local.js";
import { parseOficio } from "../../src/tools/orcamento.js";

describe("A07 no perfil completo", () => {
  const { chamar } = fonteLocal("full");

  it.each([[2023, 18, 8365], [2020, 23, 7106]])("A07 ofício do orçamento de %i", async (ano, primeira, id) => {
    const fonte = corpo("orcamento_parlamentar-oficios-2023");
    const esperado = parseOficio(fonte.find((r: any) => r.id === id), ano, true);
    const emendas = [];
    for (let pagina = primeira; pagina < primeira + 15; pagina++) {
      const p = await chamar("orcamento_parlamentar", { tipo: "oficios", ano, incluirEmendas: true, limite: 1, pagina }, () => fonte);
      expect(p.oficios[0].id).toBe(id);
      expect(p.trecho.inicio).toBe(emendas.length + 1);
      emendas.push(...p.oficios[0].emendas);
      if (p.trecho.fim === p.trecho.total) break;
    }
    expect(emendas).toEqual(esperado.emendas);
  }, 30000);

  it("A07 mantém linhas iguais, inclusive um ato grande e a ressalva de estatísticas", async () => {
    const atos = Array.from({ length: 80 }, (_, i) => ({ i, texto: "x".repeat(1000) }));
    const fonte = [{ codigo: 1, atosConcessao: atos }, { codigo: 1 }, { codigo: 1 }];
    const linhas = [], recuperados = [];
    for (let pagina = 1; pagina <= 8; pagina++) {
      const p = await chamar("suprimento_fundos", { ano: 2023, limite: 90, pagina, estatisticas: true }, () => fonte);
      expect(p.total).toBe(3);
      expect(p.aviso).toMatch(/estatísticas indisponíveis/);
      if (p.trecho) recuperados.push(...p.registros[0].atosConcessao);
      else linhas.push(...p.registros);
      if (!p.temMais) break;
    }
    expect(recuperados).toEqual(atos);
    expect(linhas).toEqual(fonte.slice(1));
  });

  it("A07 permite reunir o detalhe diário e mantém o total mensal", async () => {
    const dias = Array.from({ length: 100 }, (_, i) => ({ dia: i, setor: "a".repeat(800) }));
    const fonte = [{ nome: "Teste", horas_extras: dias, valorTotal: "2,00" }];
    const recuperados = [];
    for (let pagina = 1; pagina <= 8; pagina++) {
      const p = await chamar("horas_extras", { ano: 2025, mes: 1, nome: "Teste", pagina }, () => fonte);
      expect(p.valorTotal).toBe(2);
      recuperados.push(...p.horasExtras[0].horasExtras);
      if (!p.temMais) break;
    }
    expect(recuperados).toEqual(dias);
  });

  it("A07 recompõe até um campo indivisível maior que o orçamento", async () => {
    const linha = { codigo: 1, texto: '😀"'.repeat(30000) };
    let json = "";
    for (let pagina = 1; pagina < 15; pagina++) {
      const p = await chamar("suprimento_fundos", { ano: 2023, pagina }, () => [linha]);
      expect(p.fragmento.inicio).toBe(json.length + 1);
      json += p.fragmento.texto;
      if (!p.temMais) break;
    }
    expect(JSON.parse(json)).toEqual(linha);
  });
});
