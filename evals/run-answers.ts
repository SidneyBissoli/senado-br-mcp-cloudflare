/**
 * Executor da avaliação de respostas (camada 4b; perguntas em `answers.ts`).
 *
 *   npm run eval:answers                                     # produção
 *   npm run eval:answers -- --url http://localhost:8787/mcp
 *   npm run eval:answers -- --only a-ceaps a-mesa
 *
 * Desde 02/12/2026 o executor mora no `@sbissoli/mcp-evals/answers` (extraído daqui e do medical): cada
 * pergunta é uma sessão `claude -p` que enxerga SÓ este servidor, na ASSINATURA da CLI (o executor tira
 * ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN do ambiente do filho). Rodada parcial (`--only`) se acrescenta
 * ao relatório do dia (`evals/results/answers-<data>.md`). Sai com 1 se alguma pergunta falhar.
 */

import { passed, runAnswerEval } from '@sbissoli/mcp-evals/answers';
import { ANSWER_QUESTIONS } from './answers.js';

const { outcomes, file } = await runAnswerEval({
  server: 'senado',
  defaultUrl: 'https://senado.sidneybissoli.com/mcp',
  questions: ANSWER_QUESTIONS,
});
const falhas = outcomes.filter((o) => !passed(o)).length;
console.log(`\n${outcomes.length - falhas}/${outcomes.length} passaram — ${file}`);
process.exit(falhas > 0 ? 1 : 0);
