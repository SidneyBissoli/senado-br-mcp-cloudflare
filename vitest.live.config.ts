import { defineConfig } from "vitest/config";

// Camada 2 (ao vivo) do plano de quatro camadas: cada caso de
// tests/support/tool-cases.ts contra as fontes reais. Fora do `npm test`
// (exclude em vitest.config.ts): `npm run test:tools-live`, no cron semanal.
export default defineConfig({
  test: {
    include: ["tests/live/**/*.live.test.ts"],
    globals: true,
    // Um arquivo só e casos em série: o Senado bloqueia endereço que dispara demais.
    fileParallelism: false,
  },
});
