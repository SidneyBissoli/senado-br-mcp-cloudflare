import { defineConfig, configDefaults } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Upstream shape-drift contract tier lives in its own config
    // (vitest.contract.config.ts) and must not run in the default suite.
    exclude: [...configDefaults.exclude, "tests/contract/**", "tests/live/**"],
    globals: true,
    // Vários testes sobem o servidor inteiro (69 tools); com a bateria toda em paralelo numa máquina
    // ocupada, passavam dos 5 s padrão (medido em 15/12/2026, também sem mudança nenhuma no código).
    testTimeout: 20_000,
  },
});
