/**
 * SENTINELA DOS OVERRIDES (05/12/2026): avisa quando o conserto do terceiro chegou.
 *
 * Todo `overrides` do package.json é um remendo: força uma versão consertada de uma
 * dependência transitiva que o pacote do meio (exceljs, archiver, miniflare…) ainda pede
 * na faixa vulnerável. O remendo continua CORRETO quando o terceiro conserta — só fica
 * inócuo —, e por isso ninguém o tira: na primeira medição, três dos nove (undici,
 * postcss, sharp) já não faziam nada havia semanas.
 *
 * O lockfile guarda, para cada pacote instalado, a faixa que ELE declara para cada
 * dependência. Um override é redundante quando TODO pacote que puxa a dependência (no
 * override aninhado `pai: { dep }`, todo pacote da subárvore do pai) já declara uma
 * faixa contida na do override: sem ele, o npm instalaria o mesmo. Este teste reprova
 * nesse caso, dizendo qual remover. Ele roda no CI de todo PR — o do Dependabot que
 * traz o pai consertado reprova com a instrução, no momento em que alguém decide o merge.
 *
 * Fora da conta: a raiz (a dependência direta é escolha nossa, não remendo) e o peer
 * OPCIONAL (não instala nada; usa o que já está lá).
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const semver = require("semver") as { subset(a: string, b: string): boolean };

interface Entrada {
  version?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { overrides?: Record<string, string | Record<string, string>> };
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as { packages: Record<string, Entrada> };

/** Resolução do Node: procura `nome` subindo de `caminho` pelas pastas node_modules. */
function resolve(caminho: string, nome: string): string | null {
  let base = caminho;
  for (;;) {
    const cand = base ? `${base}/node_modules/${nome}` : `node_modules/${nome}`;
    if (lock.packages[cand]) return cand;
    if (!base) return null;
    const i = base.lastIndexOf("/node_modules/");
    base = i < 0 ? "" : base.slice(0, i);
  }
}

function faixasDeclaradas(e: Entrada, dep: string): string[] {
  const r = [e.dependencies?.[dep], e.optionalDependencies?.[dep]];
  if (e.peerDependencies?.[dep] && !e.peerDependenciesMeta?.[dep]?.optional) r.push(e.peerDependencies[dep]);
  return r.filter((x): x is string => !!x);
}

/** Caminhos do lockfile que entram na conta: todos (override de topo) ou a subárvore do pai. */
function escopo(pai: string | null): string[] {
  if (!pai) return Object.keys(lock.packages).filter((p) => p !== "");
  const raiz = resolve("", pai);
  if (!raiz) return [];
  const vistos = new Set([raiz]);
  const fila = [raiz];
  while (fila.length) {
    const p = fila.shift()!;
    const e = lock.packages[p];
    for (const nome of Object.keys({ ...e.dependencies, ...e.optionalDependencies })) {
      const alvo = resolve(p, nome);
      if (alvo && !vistos.has(alvo)) { vistos.add(alvo); fila.push(alvo); }
    }
  }
  return [...vistos];
}

const overrides = Object.entries(pkg.overrides ?? {}).flatMap(([k, v]) =>
  typeof v === "string" ? [{ pai: null as string | null, dep: k, faixa: v }]
    : Object.entries(v).map(([dep, faixa]) => ({ pai: k, dep, faixa })));

describe("sentinela dos overrides: o remendo sai quando o terceiro conserta", () => {
  it("há overrides a vigiar (o package.json foi lido)", () => {
    expect(overrides.length).toBeGreaterThan(0);
  });

  it.each(overrides.map((o) => [`${o.pai ? `${o.pai} > ` : ""}${o.dep} ${o.faixa}`, o] as const))(
    "%s ainda é necessário",
    (_nome, o) => {
      const pedidos = escopo(o.pai).flatMap((p) =>
        faixasDeclaradas(lock.packages[p], o.dep).map((faixa) => ({ quem: p.replace(/^.*node_modules\//, ""), faixa })));
      const precisa = pedidos.filter(({ faixa }) => { try { return !semver.subset(faixa, o.faixa); } catch { return true; } });
      expect(
        precisa.length,
        pedidos.length === 0
          ? `ninguém mais puxa ${o.dep}${o.pai ? ` sob ${o.pai}` : ""}: o override é órfão — remova-o do package.json e rode npm install`
          : `o terceiro consertou: todo pacote que puxa ${o.dep} já pede dentro de ${o.faixa} ` +
            `(${pedidos.map((x) => `${x.quem} ${x.faixa}`).join(", ")}). Remova o override do package.json, ` +
            `rode npm install e registre no CHANGELOG`,
      ).toBeGreaterThan(0);
    },
  );
});
