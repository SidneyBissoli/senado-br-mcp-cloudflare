/**
 * Executor da avaliação de respostas (camada 4b; perguntas em `answers.ts`).
 *
 *   npm run eval:answers                                     # produção
 *   npm run eval:answers -- --url http://localhost:8787/mcp
 *   npm run eval:answers -- --only a-ceaps a-mesa
 *
 * Cada pergunta é uma sessão `claude -p` que enxerga SÓ este servidor
 * (`--strict-mcp-config`, conectores do claude.ai desligados, `--restricted`:
 * sem configurações de usuário/projeto, hooks ou tools que rodam código,
 * `--tools ""`: nenhuma tool embutida). O modelo responde por este servidor
 * ou não responde.
 *
 * CUSTO: roda na ASSINATURA Claude da CLI logada, NÃO na API — mas só se
 * ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN estiverem ausentes: com chave no
 * ambiente o Claude Code cobra a API (lição do portfólio de 07/09/2026). O
 * executor tira as duas do ambiente do filho. O "total_cost_usd" que a CLI
 * informa é equivalente informativo, não cobrança. `--bare` NÃO é usado: ele
 * só autentica por chave de API.
 *
 * Uma pergunta passa quando todo `mustMatch` casa com a resposta final,
 * nenhum `mustNotMatch` casa, e a tool pretendida (ou uma `alsoOk`) foi
 * chamada. Resultado: evals/results/answers-<data>.md. Sai com 1 se alguma
 * pergunta falhar.
 */

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANSWER_QUESTIONS, type AnswerQuestion } from './answers.js';

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const URL = flag('--url') ?? 'https://senado.sidneybissoli.com/mcp';
const MODEL = flag('--model') ?? 'sonnet';
const CONCURRENCY = Number(flag('--concurrency') ?? 3);
const onlyIdx = argv.indexOf('--only');
const ONLY = onlyIdx >= 0 ? argv.slice(onlyIdx + 1).filter((a: string) => !a.startsWith('--')) : [];
const SERVER = 'senado';
const PREFIX = `mcp__${SERVER}__`;

// A neutral working directory: no CLAUDE.md, no project memory.
const workdir = mkdtempSync(join(tmpdir(), 'senado-answers-'));
const mcpConfig = join(workdir, 'mcp.json');
writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: URL } } }));

interface Outcome {
  q: AnswerQuestion;
  answer: string;
  toolsCalled: string[];
  toolOk: boolean;
  missing: string[];
  forbidden: string[];
  error?: string;
  seconds: number;
}

function ask(q: AnswerQuestion): Promise<Outcome> {
  const env: NodeJS.ProcessEnv = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  const args = [
    '-p', q.question,
    '--restricted', '--strict-mcp-config', '--mcp-config', mcpConfig,
    '--allowedTools', `${PREFIX}*`, '--tools', '',
    '--model', MODEL, '--output-format', 'stream-json', '--verbose',
  ];
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: workdir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => child.kill(), 300_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const seconds = Math.round((Date.now() - t0) / 1000);
      const toolsCalled: string[] = [];
      let answer = '';
      let error: string | undefined;
      for (const line of out.split('\n')) {
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.type === 'assistant') {
          for (const c of msg.message?.content ?? []) {
            if (c.type === 'tool_use' && String(c.name).startsWith(PREFIX)) toolsCalled.push(c.name.slice(PREFIX.length));
          }
        }
        if (msg.type === 'result') {
          answer = String(msg.result ?? '');
          if (msg.is_error) error = `result error: ${msg.subtype}`;
        }
      }
      if (!answer && !error) error = `exit ${code}: ${err.trim().slice(0, 300)}`;
      const accepted = [q.tool, ...(q.alsoOk ?? [])];
      resolve({
        q,
        answer,
        toolsCalled,
        toolOk: toolsCalled.some((t) => accepted.includes(t)),
        missing: q.mustMatch.filter((r) => !r.test(answer)).map(String),
        forbidden: (q.mustNotMatch ?? []).filter((r) => r.test(answer)).map(String),
        error,
        seconds,
      });
    });
  });
}

const questions = ONLY.length > 0 ? ANSWER_QUESTIONS.filter((q) => ONLY.includes(q.id)) : ANSWER_QUESTIONS;
const outcomes: Outcome[] = [];
let next = 0;
async function worker(): Promise<void> {
  while (next < questions.length) {
    const q = questions[next++];
    const o = await ask(q);
    const pass = !o.error && o.toolOk && o.missing.length === 0 && o.forbidden.length === 0;
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${q.id} (${o.seconds}s) tools=[${o.toolsCalled.join(',')}]${o.error ? ' ' + o.error : ''}${o.missing.length ? ' missing ' + o.missing.join(' ') : ''}${o.forbidden.length ? ' forbidden ' + o.forbidden.join(' ') : ''}`);
    outcomes.push(o);
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, questions.length) }, worker));

outcomes.sort((a, b) => ANSWER_QUESTIONS.indexOf(a.q) - ANSWER_QUESTIONS.indexOf(b.q));
const failed = outcomes.filter((o) => o.error || !o.toolOk || o.missing.length || o.forbidden.length);
const date = new Date().toISOString().slice(0, 10);
const lines = [
  `# Answer eval — ${date}`,
  '',
  `Endpoint: ${URL} · model: ${MODEL} · ${outcomes.length - failed.length}/${outcomes.length} passed`,
  '',
  '| Question | Result | Tools called | Problem |',
  '|---|---|---|---|',
  ...outcomes.map((o) => {
    const ok = !(o.error || !o.toolOk || o.missing.length || o.forbidden.length);
    const problem = [
      o.error,
      !o.toolOk ? `expected ${[o.q.tool, ...(o.q.alsoOk ?? [])].join(' or ')}` : '',
      o.missing.length ? `missing ${o.missing.join(' ')}` : '',
      o.forbidden.length ? `forbidden ${o.forbidden.join(' ')}` : '',
    ].filter(Boolean).join('; ');
    // Escape the backslash first, then the pipe, so a cell cannot break the table.
    const cell = problem.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
    return `| ${o.q.id} | ${ok ? 'pass' : '**FAIL**'} | ${o.toolsCalled.join(', ')} | ${cell} |`;
  }),
  '',
  // Four-backtick fence: the model's answer may itself contain ``` blocks.
  ...failed.flatMap((o) => [`## ${o.q.id}`, '', `> ${o.q.question}`, '', '````', o.answer.slice(0, 3000), '````', '']),
];
mkdirSync(join(process.cwd(), 'evals', 'results'), { recursive: true });
const file = join(process.cwd(), 'evals', 'results', `answers-${date}.md`);
// Rodada parcial (`--only`) se ACRESCENTA ao relatório do dia: gravada por cima, apagava o registro
// de outra rodada parcial do mesmo dia (01/12/2026: a da B03 sumiu sob a do F08). A completa
// continua gravando por cima — ela é o retrato inteiro.
if (ONLY.length > 0 && existsSync(file)) {
  const hora = new Date().toISOString().slice(11, 16);
  lines[0] = `# Answer eval — ${date} ${hora} UTC (parcial: ${ONLY.join(' ')})`;
  appendFileSync(file, `\n\n---\n\n${lines.join('\n')}`);
} else {
  writeFileSync(file, lines.join('\n'));
}
console.log(`\n${outcomes.length - failed.length}/${outcomes.length} passed — ${file}`);
process.exit(failed.length > 0 ? 1 : 0);
