import type { McpServer } from "@modelcontextprotocol/server";
import {
  OPENAI_APP_WIDGET_DOMAIN,
  OPENAI_APP_WIDGET_URI,
} from "./app-surface.js";

export const OPENAI_APP_WIDGET_RESOURCE_NAME = "senado-openai-app-dashboard";
export const OPENAI_APP_WIDGET_MIME_TYPE = "text/html;profile=mcp-app";
export const OPENAI_APP_WIDGET_DESCRIPTION =
  "Painel compacto para resultados de dados abertos do Senado, com metricas, itens principais e fonte.";

export const OPENAI_APP_WIDGET_META = {
  ui: {
    prefersBorder: true,
    domain: OPENAI_APP_WIDGET_DOMAIN,
    csp: {
      connectDomains: [],
      resourceDomains: [],
    },
  },
  "openai/widgetDescription": OPENAI_APP_WIDGET_DESCRIPTION,
  "openai/widgetPrefersBorder": true,
  "openai/widgetCSP": {
    connect_domains: [],
    resource_domains: [],
  },
  "openai/widgetDomain": OPENAI_APP_WIDGET_DOMAIN,
};

export const OPENAI_APP_WIDGET_HTML = String.raw`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root {
      color-scheme: light dark;
      --bg: #fafafa;
      --panel: #ffffff;
      --text: #1f2933;
      --muted: #5f6f7a;
      --line: #d8dee4;
      --accent: #0f766e;
      --accent-soft: #e0f2f1;
      --gold: #9a6700;
      --gold-soft: #fff4ce;
      --chip: #eef2f7;
      --shadow: 0 14px 40px rgba(15, 23, 42, 0.08);
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #101418;
        --panel: #171c21;
        --text: #edf2f7;
        --muted: #a5b4bf;
        --line: #303944;
        --accent: #2dd4bf;
        --accent-soft: #123d3a;
        --gold: #f4c430;
        --gold-soft: #403616;
        --chip: #222b34;
        --shadow: none;
      }
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font: 14px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    .notice {
      margin: 8px 14px;
      border-left: 3px solid currentColor;
      padding: 4px 10px;
      overflow-wrap: anywhere;
    }

    .wrap {
      padding: 14px;
    }

    .panel {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      overflow: hidden;
    }

    .head {
      display: grid;
      gap: 6px;
      padding: 16px;
      border-bottom: 1px solid var(--line);
      background: linear-gradient(90deg, var(--accent-soft), transparent 64%);
    }

    .eyebrow {
      color: var(--accent);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0;
      text-transform: uppercase;
    }

    h1 {
      margin: 0;
      font-size: 18px;
      line-height: 1.2;
      letter-spacing: 0;
    }

    .sub {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
    }

    .metrics {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
      gap: 8px;
      padding: 12px 16px 4px;
    }

    .metric {
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--chip);
      padding: 9px 10px;
    }

    .metric b {
      display: block;
      overflow-wrap: anywhere;
      font-size: 15px;
      line-height: 1.15;
    }

    .metric span {
      display: block;
      margin-top: 3px;
      color: var(--muted);
      font-size: 12px;
    }

    .items {
      display: grid;
      gap: 8px;
      padding: 12px 16px 16px;
    }

    .item {
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 10px;
      background: var(--panel);
    }

    .item-title {
      margin: 0 0 8px;
      font-weight: 700;
      overflow-wrap: anywhere;
    }

    .kv {
      display: grid;
      grid-template-columns: minmax(86px, 0.36fr) minmax(0, 1fr);
      gap: 5px 10px;
      font-size: 12px;
    }

    .k {
      color: var(--muted);
      overflow-wrap: anywhere;
    }

    .v {
      overflow-wrap: anywhere;
    }

    .source {
      display: grid;
      overflow-wrap: anywhere;
      gap: 4px;
      padding: 12px 16px 16px;
      border-top: 1px solid var(--line);
      color: var(--muted);
      font-size: 12px;
    }

    .source strong {
      color: var(--gold);
      font-weight: 700;
    }

    .empty {
      padding: 18px 16px;
      color: var(--muted);
    }

    @media (max-width: 480px) {
      .wrap {
        padding: 10px;
      }

      .head,
      .metrics,
      .items,
      .source {
        padding-left: 12px;
        padding-right: 12px;
      }

      .kv {
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <main class="panel" id="app" aria-live="polite"></main>
  </div>
  <script>
    (() => {
      const appRoot = document.getElementById("app");
      const hiddenKeys = new Set(["provenance", "attribution", "meta", "aviso", "avisos", "abreviados", "temMais", "proximaPagina"]);
      const preferredTitleKeys = ["nome", "nomeParlamentar", "identificacao", "sigla", "titulo", "descricao", "ementa"];
      const priorityDetailKeys = [
        "identificacao",
        "dataApresentacao",
        "ementa",
        "autor",
        "situacao",
        "tramitando",
        "url",
        "idProcesso",
        "codigo",
      ];
      let latestToolResult = null;

      function bridge() {
        return window.openai || {};
      }

      function readOutput() {
        const openai = bridge();
        const metadata = openai.toolResponseMetadata || {};
        if (latestToolResult) return latestToolResult;
        return openai.toolOutput ||
          metadata.mcp_tool_result?.structuredContent ||
          metadata.call_tool_result?.structuredContent ||
          null;
      }

      function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
      }

      function labelFor(key) {
        if (key === "dataApresentacao") return "Data de apresentação";
        if (key === "dataDeliberacao") return "Data de deliberação";
        if (key === "siglaTipoDeliberacao") return "Tipo de deliberação";
        return String(key)
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .replace(/[_-]+/g, " ")
          .replace(/\b\w/g, (m) => m.toUpperCase());
      }

      function asText(value) {
        if (value === null || value === undefined || value === "") return "Não informado";
        if (typeof value === "boolean") return value ? "Sim" : "Nao";
        if (typeof value === "number") return new Intl.NumberFormat("pt-BR").format(value);
        if (Array.isArray(value)) return value.length + " itens";
        if (typeof value === "object") {
          const pairs = Object.entries(value)
            .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
            .slice(0, 3)
            .map(([k, v]) => labelFor(k) + ": " + asText(v));
          return pairs.length ? pairs.join(" · ") : "Dados estruturados";
        }
        const text = String(value).replace(/\s+/g, " ").trim();
        return text.length > 180 ? text.slice(0, 177) + "..." : text;
      }

      function publicEntries(data) {
        if (!data || typeof data !== "object" || Array.isArray(data)) return [];
        return Object.entries(data).filter(([key]) => !hiddenKeys.has(key));
      }

      function consultaPublica(row) {
        return row && typeof row === "object" && "id" in row && "materia" in row &&
          "totalVotos" in row && "percentualSim" in row && "percentualNao" in row;
      }

      function firstCollection(data) {
        // A série não representa o total da consulta. Os vínculos também têm seção própria.
        if (consultaPublica(data)) return null;
        // O quadro por Casa pode aparecer antes da lista das comissões.
        const listas = publicEntries(data).filter(([key, value]) => !/^aviso/i.test(key) && Array.isArray(value));
        return listas.find(([key]) => key === "comissoes" || key === "sessoes") ||
          listas.find(([, rows]) => rows.length === data.count) ||
          listas.find(([, rows]) => rows.length > 0) || null;
      }

      function titleFromRecord(record, fallback) {
        if (!record || typeof record !== "object" || Array.isArray(record)) return fallback;
        for (const key of preferredTitleKeys) {
          if (record[key]) return asText(record[key]);
        }
        return fallback;
      }

      function titleFor(data, collection) {
        if (consultaPublica(data)) return "Consulta pública";
        if (data?.identificacao || data?.nome || data?.titulo) {
          return titleFromRecord(data, "Resultado do Senado");
        }
        if (collection) return labelFor(collection[0]);
        return "Resultado do Senado";
      }

      function subtitleFor(data, collection) {
        if (consultaPublica(data)) return data.materia || "Consulta " + data.id;
        if (detalheDeIdeia(data)) {
          if (!collection) return "Ideia legislativa";
          const n = collection[1].length;
          return "Ideia legislativa · " + labelFor(collection[0]) + " — " + Math.min(n, 10) + " de " + n;
        }
        if (!collection) return "Dados oficiais retornados pela ferramenta";
        const n = collection[1].length;
        const cards = Math.min(n, 10);
        const unidade = collection[0] === "sessoes" ? "sessões" : data.unidade || labelFor(collection[0]).toLowerCase();
        const total = typeof data.total === "number" ? " · Total de " + unidade + " — " + data.total : "";
        return cards + (cards === 1 ? " cartão" : " cartões") + " · " +
          n + (n === 1 ? " registro recebido" : " registros recebidos") + total;
      }

      function renderNotices(data, parent) {
        const messages = new Set();
        if (Array.isArray(data.ideias) && data.ordenacao) {
          const { campo, ordem } = data.ordenacao;
          const criterio = campo === "dataProposta" ? "data da proposta" : campo === "apoios" ? "apoios" : campo === "id" ? "ID" : null;
          if (criterio && (ordem === "asc" || ordem === "desc")) {
            messages.add("Ordem " + (ordem === "asc" ? "crescente" : "decrescente") + " por " + criterio + ".");
          }
        }
        for (const [key, value] of Object.entries(data)) {
          if (/^aviso/i.test(key)) {
            for (const text of Array.isArray(value) ? value : [value]) {
              if (typeof text === "string" && text) messages.add(text);
            }
          }
        }
        if (data.meta?.possivelDesatualizacao) messages.add("Os dados podem estar desatualizados. Confira a data da coleta.");
        if (data.meta?.amostraParcial && !/amostra/i.test(String(data.aviso))) messages.add("Amostra parcial. Os resultados abrangem apenas os destaques.");
        if (Number.isInteger(data.proximaPagina) && !String(data.aviso).includes("pagina=" + data.proximaPagina)) {
          messages.add("Para continuar use pagina=" + data.proximaPagina + " com os mesmos filtros e limite.");
        }
        if (data.trecho && data.primeiroRegistro > 0) messages.add("Trecho do registro " + data.primeiroRegistro + " · " + data.trecho.inicio + " a " + data.trecho.fim + " de " + data.trecho.total);
        if (data.sessoesSemItensOmitidas) messages.add("Sessões sem itens omitidas no mês — " + data.sessoesSemItensOmitidas);
        if (typeof data.meta === "number") messages.add("Meta de apoios — " + asText(data.meta));
        for (const text of messages) parent.appendChild(el("p", "notice", text));
      }

      function detalheDeIdeia(data) {
        return "dataProposta" in data && "prazoApoios" in data && "apoios" in data;
      }

      function metricEntries(data, collection) {
        // No detalhe o cartão principal já traz os valores, inclusive zeros e ausências.
        if (detalheDeIdeia(data) || consultaPublica(data)) return [];
        const skip = new Set(collection ? [collection[0]] : []);
        const metrics = publicEntries(data)
          .filter(([key, value]) => !skip.has(key) && !/^aviso/i.test(key) && (typeof value === "number" || typeof value === "boolean" || typeof value === "string"))
          .slice(0, 4);
        if (collection && !metrics.some(([key]) => key === "count")) {
          metrics.unshift(["itens", collection[1].length]);
        }
        return metrics.slice(0, 4);
      }

      // A data da proposta pode vir depois das nove primeiras chaves. O prazo é outro campo.
      const ideaKeys = ["id", "dataProposta", "prazoApoios", "apoios", "status", "url", "autorUf", "plConvertido", "descricao"];
      function detailEntries(record, keys) {
        if (!record || typeof record !== "object" || Array.isArray(record)) return [];
        const seen = new Set();
        const prioritized = keys
          .filter((key) => Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined)
          .map((key) => {
            seen.add(key);
            return [key, record[key]];
          });
        const rest = Object.entries(record)
          .filter(([key, value]) => !hiddenKeys.has(key) && !seen.has(key) && value !== undefined);
        // As duas chaves da decisão ficam fora dos nove campos usuais.
        // Mostre-as junto da apresentação sem deslocar o código nem o ID do processo.
        const entries = prioritized.concat(rest).slice(0, 9);
        if (record.dataDeliberacao || record.siglaTipoDeliberacao) {
          const index = entries.findIndex(([key]) => key === "dataApresentacao");
          const decision = ["dataDeliberacao", "siglaTipoDeliberacao"]
            .filter(key => key in record && !entries.some(([k]) => k === key))
            .map(key => [key, record[key]]);
          entries.splice(index + 1, 0, ...decision);
        }
        return entries;
      }

      const consultaLabels = {
        id: "ID", materia: "Matéria", votosSim: "Votos SIM", votosNao: "Votos NÃO", totalVotos: "Total de votos",
        percentualSim: "Percentual SIM", percentualNao: "Percentual NÃO", status: "Status",
        coletadoEmResumo: "Coleta do resumo", coletadoEmDetalhe: "Coleta do detalhe",
        origemResumo: "Origem do resumo", origemDetalhe: "Origem do detalhe", autor: "Autor", url: "URL",
      };

      function renderItems(data, collection, parent) {
        const section = el("section", "items");
        const rows = collection ? collection[1].slice(0, 10) : [data];

        for (const [index, row] of rows.entries()) {
          const card = el("article", "item");
          card.appendChild(el("p", "item-title", titleFromRecord(row, "Item " + (index + 1))));

          const grid = el("div", "kv");
          const detalhe = !collection && detalheDeIdeia(row);
          const ideia = collection?.[0] === "ideias" || detalhe;
          const consulta = (!collection || collection[0] === "consultas") && consultaPublica(row);
          const entries = consulta
            ? Object.keys(consultaLabels).filter(k => k in row).map(k => [k, row[k]])
            : detalhe
            ? ["id", "dataProposta", "prazoApoios", "apoios", "status", "url", "autor", "plConvertido", "descricao"]
                .filter(k => k in row).map(k => [k, row[k]])
            : detailEntries(row, ideia ? ideaKeys : priorityDetailKeys);
          if (entries.length === 0) {
            grid.appendChild(el("span", "k", "Valor"));
            grid.appendChild(el("span", "v", asText(row)));
          } else {
            for (const [key, value] of entries) {
              const label = consulta ? consultaLabels[key] :
                collection?.[0] === "serieVotos" && key === "votosNao" ? "Votos NÃO" :
                ideia && key === "dataProposta" ? "Data da proposta" :
                ideia && key === "prazoApoios" ? "Prazo para apoios" : labelFor(key);
              grid.appendChild(el("span", "k", label));
              const codigo = (consulta && key === "id") || (collection?.[0] === "materiasOficiais" && key === "codigo");
              const text = codigo && value != null ? String(value) : asText(value);
              grid.appendChild(el("span", "v", consulta && key.startsWith("percentual") && typeof value === "number" ? text + "%" : text));
            }
          }
          card.appendChild(grid);
          section.appendChild(card);
        }

        parent.appendChild(section);
      }

      function renderConsulta(data, parent) {
        renderItems(data, null, parent);
        const vinculos = data.materiasOficiais;
        if (Array.isArray(vinculos) && vinculos.length) {
          parent.appendChild(el("h2", null, "Matérias oficiais"));
          renderItems(data, ["materiasOficiais", vinculos], parent);
        }
        const serie = data.serieVotos;
        if (Array.isArray(serie) && serie.length) {
          const ultimos = serie.slice(-10);
          parent.appendChild(el("h2", null, "Série de votos"));
          parent.appendChild(el("p", "sub", "Pontos mais recentes — " + ultimos.length + " de " + serie.length + " recebidos"));
          renderItems(data, ["serieVotos", ultimos], parent);
        }
      }

      function renderSource(data, parent) {
        const source = data?.provenance;
        const urls = Array.isArray(data?.attribution) ? data.attribution : [];
        if (!source && urls.length === 0) return;

        const box = el("footer", "source");
        const title = el("strong", null, source?.source || "Fonte");
        box.appendChild(title);
        if (source?.source_url || urls[0]) box.appendChild(el("span", null, source?.source_url || urls[0]));
        if (source?.retrieved_at) box.appendChild(el("span", null, "Extraido em " + source.retrieved_at));
        if (source?.data_vintage) box.appendChild(el("span", null, "Dados de " + source.data_vintage));
        parent.appendChild(box);
      }

      function render() {
        const data = readOutput();
        appRoot.replaceChildren();

        if (!data || typeof data !== "object") {
          appRoot.appendChild(el("div", "empty", "Aguardando dados do Senado."));
          return;
        }

        const collection = firstCollection(data);
        const head = el("header", "head");
        head.appendChild(el("div", "eyebrow", "Dados Abertos Senado BR"));
        head.appendChild(el("h1", null, titleFor(data, collection)));
        head.appendChild(el("p", "sub", subtitleFor(data, collection)));
        appRoot.appendChild(head);

        renderNotices(data, appRoot);
        const metrics = metricEntries(data, collection);
        if (metrics.length > 0) {
          const metricGrid = el("section", "metrics");
          for (const [key, value] of metrics) {
            const metric = el("div", "metric");
            metric.appendChild(el("b", null, asText(value)));
            metric.appendChild(el("span", null, labelFor(key)));
            metricGrid.appendChild(metric);
          }
          appRoot.appendChild(metricGrid);
        }

        // A primeira coleção pode ser de proposições, acontecimentos ou apoios.
        // Conservar esses cartões depois do resumo da própria ideia.
        if (collection && detalheDeIdeia(data)) renderItems(data, null, appRoot);
        if (consultaPublica(data)) {
          renderConsulta(data, appRoot);
        } else if (data.integra && typeof data.texto === "string") {
          appRoot.appendChild(el("p", "notice", data.texto));
        } else if (!collection || collection[1].length) {
          renderItems(data, collection, appRoot);
        }
        renderSource(data, appRoot);
      }

      document.addEventListener("DOMContentLoaded", render);
      window.addEventListener("message", (event) => {
        if (event.source !== window.parent || !event.data || typeof event.data !== "object") {
          window.setTimeout(render, 0);
          return;
        }

        const message = event.data;
        if (message.jsonrpc === "2.0" && message.method === "ui/notifications/tool-result") {
          latestToolResult = message.params?.structuredContent ||
            message.params?.result?.structuredContent ||
            message.params?.mcp_tool_result?.structuredContent ||
            null;
        }
        window.setTimeout(render, 0);
      });

      let attempts = 0;
      const timer = window.setInterval(() => {
        render();
        attempts += 1;
        if (readOutput() || attempts > 20) window.clearInterval(timer);
      }, 250);
      render();
    })();
  </script>
</body>
</html>`;

export function registerOpenAiAppWidget(server: McpServer) {
  server.registerResource(
    OPENAI_APP_WIDGET_RESOURCE_NAME,
    OPENAI_APP_WIDGET_URI,
    {
      title: "Painel de dados do Senado",
      description: OPENAI_APP_WIDGET_DESCRIPTION,
      mimeType: OPENAI_APP_WIDGET_MIME_TYPE,
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: OPENAI_APP_WIDGET_MIME_TYPE,
          text: OPENAI_APP_WIDGET_HTML,
          _meta: OPENAI_APP_WIDGET_META,
        },
      ],
    }),
  );
}
