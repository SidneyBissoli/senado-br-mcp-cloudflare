import { expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";
import { MAX_RESPONSE_SIZE } from "../../src/types.js";

const { chamar, urls } = fonteLocal("full", true);
const exemplo = { casa: "CD", codigoDeputado: 304, uf: "df" };
const filtro = { casa: "CD", vigente: "N", limite: 1 };

it("lê o histórico inteiro antes de paginar e permite retomar a última página acima do limite de L0", async () => {
  const dados = Array.from({ length: 12225 }, (_, i) =>
    ({ ...exemplo, codigoDeputado: i + 1, campoExtra: "a".repeat(590) }));
  const captura = JSON.stringify(dados);
  expect(captura.length).toBeGreaterThan(MAX_RESPONSE_SIZE);
  const primeira = await chamar("liderancas", filtro, () => dados);
  expect(urls).toEqual(["/composicao/lideranca.json?casa=CD&vigente=N"]);
  expect(primeira.total).toBe(12225);
  expect(primeira.liderancas[0].parlamentar).toMatchObject({ codigoDeputado: 1, codigo: null, uf: "DF" });
  const ultima = await chamar("liderancas", { ...filtro, pagina: 12225 }, () => dados);
  expect(ultima.liderancas[0].parlamentar.codigoDeputado).toBe(12225);
  expect(urls.length).toBe(1);
});

it.each(["S", "N"])("preserva o limite da leitura com vigente=%s e permite recuperação", async vigente => {
  const args = { ...filtro, vigente };
  const tamanho = (vigente === "N" ? 2 : 1) * MAX_RESPONSE_SIZE + 1;
  await expect(chamar("liderancas", args, () => Response.json([exemplo],
    { headers: { "Content-Length": String(tamanho) } }))).rejects.toThrow(/excede o limite/);
  const ok = await chamar("liderancas", args, () => [exemplo]);
  expect(ok.total).toBe(1);
  expect(urls.length).toBe(1);
});
