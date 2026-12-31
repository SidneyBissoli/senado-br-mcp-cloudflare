# Servidor MCP da Transparência · DataSenado

O **Senado Federal** institucionalizou este projeto a partir do [MCP original desenvolvido por Sidney da Silva Pereira Bissoli](https://github.com/SidneyBissoli/senado-br-mcp-cloudflare). O Instituto de Pesquisa DataSenado mantém esta versão, que permite consultar dados públicos do Senado por meio de assistentes de inteligência artificial.

Para dúvidas, sugestões ou relatos de problemas sobre a versão institucional, escreva para o DataSenado em [datasenado@senado.leg.br](mailto:datasenado@senado.leg.br).

**Endereço de produção** · [https://mcp.senado.leg.br/transparencia](https://mcp.senado.leg.br/transparencia)

Para conectar seu assistente, adicione um servidor MCP remoto, cole o endereço acima e selecione **Streamable HTTP**. O sufixo `/mcp` é opcional. Ao abrir o endereço no navegador, você poderá copiar a URL da página.

**Para quem configura clientes MCP** — Atualize o catálogo ao migrar para 6.6.3. Os perfis completo e de aplicativo oferecem 69 e 27 ferramentas. O catálogo compacto publica `outputSchema` em 12 e 6 delas, respectivamente. Consulte `tools/list` uma vez por sessão, reutilize a conexão e valide a entrada antes de enviar. Se a descoberta expirar, a disponibilidade da ferramenta fica indeterminada. Ao receber `argumentosProximaPagina`, passe esse objeto sem alterações à mesma ferramenta até obter `null`. Confira as [mudanças de contrato](CHANGELOG.md).

**Leitura completa na 6.6.3** — Em `senado_contratacao_detalhe`, mantenha o limite e siga `proximaPagina` até nulo. Reúna documentos de uma mesma cobrança por `primeiroRegistro` e `trecho.inicio`. Para um registro em fragmentos, concatene `fragmento.texto` em ordem antes de interpretar o JSON, mesmo com `count=0`. Uma cobrança não comprova desembolso. Em `senado_notas_taquigraficas` com `modo=texto`, siga `proximaParteTexto` em `parteTexto` com a sequência exata em `sequenciaInicio` e os mesmos filtros. Concatene o texto antes de retirar `parteTexto` e avançar para `proximaSequencia`. As posições de `trechoTexto` são inclusivas em unidades UTF-16 a partir de 1.

Em `senado_resultado_plenario`, copie a referência de `abreviados` em `integra` com os mesmos filtros. O item é a posição na sessão inteira a partir de 1. Nas estatísticas monetárias com valores em centavos inteiros, o empate em meio centavo arredonda para cima, inclusive nos estornos. A instituição adota o contrato atual sem duplicar formatos para clientes MCP antigos.

**Filtros na 6.6.2** — Em `senado_tabelas_processo` e `senado_tabelas_plenario`, o filtro pesquisa os valores de cada linha, inclusive os aninhados, antes de paginar. Ignora diferenças entre maiúsculas e minúsculas e distingue acentos. Nomes de campos e marcadores nulos ficam fora da busca.

**Apartes e vetos na 6.6.1** — Em `senado_discursos_senador` com `tipo=apartes`, `nomeAparteante` identifica quem interveio. O resumo e a íntegra são do orador principal, indicado por `nomeParlamentar` e `codigoParlamentar` quando conhecidos. Em `senado_resultado_veto`, use `codigoMateriaVeto` da lista simples para `tipo=materia`. Para `tipo=dispositivo`, copie o código do dispositivo, confira `ParteVetada` e siga `argumentosProximaPagina` até nulo, inclusive nos fragmentos. Reúna a votação por Casa. Uma Casa sem dados não indica zero votos.

**Panorama e decisões na 6.6.0** — Para o mês civil, envie `{"data":"20261201","escopo":"mes","panorama":true}` em `senado_resultado_plenario`. O modo omite ementas e pareceres, mantém os resultados e usa a mesma origem. Confira `mesCivil.porCasa`, os códigos das sessões e cada página até esgotar a continuação. A última sessão não delimita o período. Declare a janela, as páginas faltantes e o critério de seleção dos destaques. O recorte de Plenário exclui comissões. Confira as Casas que decidiram no texto de cada item.

Para uma PEC, use `compararTurnos=true` em `senado_votos_materia`. A comparação vem na primeira página quando há um par inequívoco. Escolha não publicada, falta e presença sem voto não equivalem a abstenção. Na pauta, `mencoesNaEmenta` indica citação textual. Confira o objeto da decisão e distinga a aprovação de um requerimento da aprovação de sua apresentação. Para votos do e-Cidadania cite a referência do arquivo, separada da coleta. Na CEAPS, quando solicitado, exiba apenas o nome de apresentação e o valor, sem a chave ou documentos.

[Histórico do DataSenado](https://github.com/DataSenado/senado-br-mcp/commits/master/) · [Status](https://mcp.senado.leg.br/transparencia/status) · [Privacidade](https://mcp.senado.leg.br/transparencia/privacy) · [Termos de uso](https://mcp.senado.leg.br/transparencia/terms)

![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-1f6feb)
![Tools](https://img.shields.io/badge/tools-69-2ea44f)
[![CI](https://github.com/DataSenado/senado-br-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/DataSenado/senado-br-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/DataSenado/senado-br-mcp)](LICENSE)

🇺🇸 [Read in English](README.md)

O servidor MCP do DataSenado permite que assistentes de inteligência artificial consultem os dados abertos do Senado Federal via Streamable HTTP.

Expõe **69 ferramentas**, **4 prompts** e **5 recursos** em dois domínios:

- **Legislativo** — senadores; matérias e sua tramitação; votações; comissões; sessões plenárias, resultados e vetos presidenciais; orientação de bancada nas votações; discursos e notas taquigráficas; blocos e lideranças; legislação federal; e participação cidadã pelo portal e-Cidadania.
- **Administrativo** — despesas da cota parlamentar (CEAPS); auxílio-moradia; servidores e remunerações; horas extras; estagiários; contratos e licitações; terceirizados; suprimento de fundos; e execução orçamentária.

Os dados vêm de três fontes oficiais — a [API de dados abertos legislativos](https://legis.senado.leg.br/dadosabertos/), a [API de dados abertos administrativos](https://adm.senado.gov.br/adm-dadosabertos/swagger-ui/index.html) e o portal e-Cidadania. Todas as respostas das ferramentas são em português (pt-BR). Veja o [CHANGELOG.md](CHANGELOG.md) para o histórico de versões.

## Veja na prática

Aponte um cliente para o endpoint e pergunte, em português:

- *"Como os senadores de São Paulo votaram nas últimas votações do plenário?"* → `senado_search_votacoes`
- *"Mostre a tramitação da PEC 45/2019."* → `senado_buscar_materias` + `senado_obter_materia`
- *"Quanto foi gasto com a cota parlamentar (CEAPS) em 2024, por tipo de despesa?"* → `senado_ceaps`

As respostas vêm ao vivo das APIs oficiais de dados abertos do Senado — valores exatos com procedência, não números chutados a partir do treino.

## Comparação com as alternativas

Outros servidores MCP brasileiros também tocam o Senado — o [mcp-brasil](https://github.com/Mcp-Brasil/mcp-brasil) e o [mcp-dados-br](https://github.com/lucianoon/mcp-dados-br) são agregadores multifonte, em que o Senado é uma fonte entre várias. A diferença está na cobertura e na forma de uso. Medido no código de cada um em 11/10/2026:

| | Tools do Senado | Cobre | Onde roda |
| --- | --- | --- | --- |
| **senado-br-mcp** (este) | 69 | legislativo, administrativo (CEAPS, servidores, contratos, orçamento) e e-Cidadania, com proveniência em toda resposta | hospedado, sem instalar nem chave; ou `npx` |
| [mcp-brasil](https://github.com/Mcp-Brasil/mcp-brasil) 0.14.0 | 26 | legislativo (senadores, matérias, votações de plenário, comissões, agenda) — e dezenas de outras fontes do governo | local ou auto-hospedado (Python) |
| [mcp-dados-br](https://github.com/lucianoon/mcp-dados-br) 0.6.0 | 3 | senadores em exercício, lista de matérias, placar de votação — e IBGE, BCB, INMET, Câmara | local (Python) |

**Prefira um agregador** quando a pergunta cruzar o Senado com a Câmara, o TSE ou o Portal da Transparência. **Prefira este servidor** para gastos (CEAPS), pessoal, contratos, orçamento, discursos, votações em comissão, vetos ou e-Cidadania — áreas que os outros não cobrem. Tabela completa por área, exemplos lado a lado e como remedir: [`docs/comparativo-alternativas.md`](docs/comparativo-alternativas.md).

## Como conectar ao serviço do Senado

Use o endereço de produção em clientes compatíveis com Streamable HTTP.

```
https://mcp.senado.leg.br/transparencia
```

Use a URL como está, sem acrescentar `/mcp`. No navegador, ela exibe as instruções de conexão.

### Superficie para app OpenAI / ChatGPT

Para submissao e revisao pelo OpenAI Apps SDK, o Worker tambem expoe uma superficie MCP curada:

```
https://mcp.senado.leg.br/transparencia/mcp/openai-app-v2
```

O endereço principal oferece 69 ferramentas.
O perfil para o ChatGPT Apps reúne 27 ferramentas e consulta as mesmas fontes. O caminho legado `/mcp/openai-app` continua disponível.

Para ChatGPT Apps, essas 27 ferramentas tambem anunciam um template UI compartilhado do MCP Apps em
`ui://senado-br-mcp/openai-app-dashboard-v2.html`. O widget e autocontido e renderiza o
`structuredContent` retornado como painel compacto com metricas, registros principais e fonte/proveniencia,
sem adicionar outra ferramenta de dados visivel ao modelo.

URLs publicas legais para revisao do app:

- Politica de privacidade: `https://mcp.senado.leg.br/transparencia/privacy`
- Termos de uso: `https://mcp.senado.leg.br/transparencia/terms`

### ChatGPT (Deep Research)

O deep research do ChatGPT (e o company knowledge, e os workflows de pesquisa da API Responses) só usa um servidor MCP que exponha exatamente `search` e `fetch` — este servidor expõe, além das ferramentas `senado_*`, na superfície completa `/mcp` (não no perfil curado do app). Aponte o conector para o endpoint hospedado, sem chave:

```
https://mcp.senado.leg.br/transparencia
```

`search` ranqueia a consulta contra os senadores em exercício e as comissões ativas do Senado e do Congresso Nacional e devolve `{ id, title, url }` (`sen:<código>` / `com:<código>`); `fetch` devolve o documento em Markdown legível — a biografia e os mandatos do senador, ou o resumo e a mesa da comissão — com a página pública canônica (o perfil do senador em www25.senado.leg.br ou a página da comissão em legis.senado.leg.br), que é o que o ChatGPT cita. As duas carregam o mesmo bloco de proveniência das outras ferramentas, em `structuredContent` e `_meta` (o canal de texto é o JSON do contrato). No modo desenvolvedor do ChatGPT (Settings → Security and login → Developer mode) qualquer ferramenta é chamável — as `senado_*` continuam sendo as ferramentas para dados.

### Instalação (qualquer cliente)

Para clientes que iniciam servidores MCP como um comando — e para uma configuração de um único comando — use a
ponte [`mcp-remote`](https://www.npmjs.com/package/mcp-remote). **Sem build, sem config, sem chave:**

```bash
npx -y mcp-remote https://mcp.senado.leg.br/transparencia
```

- **URL remota nativa** (Claude Desktop/Code e outros clientes Streamable HTTP): veja [Conectando clientes MCP](#conectando-clientes-mcp).

Tudo abaixo de *Arquitetura* (Pré-requisitos, Configuração, Deploy) é **apenas para opcionalmente auto-hospedar a sua
própria instância** — **não** é necessário para usar este servidor público.

## Rodar localmente (npx · stdio)

Prefere não rotear suas consultas por um servidor de terceiros (ex.: política de uma redação)? O **mesmo
servidor** também roda como um **processo local stdio** que bate **direto nas APIs oficiais do governo** —
as mesmas 69 ferramentas, o mesmo envelope de proveniência, sem Cloudflare no caminho. É o canal npm/stdio,
publicado como [`senado-br-mcp`](https://www.npmjs.com/package/senado-br-mcp).

Aponte um cliente baseado em comando (Claude Desktop/Code, etc.) para o pacote — o npm baixa e executa,
sem clone nem build:

```json
{
  "mcpServers": {
    "senado-br": {
      "command": "npx",
      "args": ["-y", "senado-br-mcp"]
    }
  }
}
```

Para rodar direto ou mexer no código, use o checkout do fonte:

```bash
git clone https://github.com/DataSenado/senado-br-mcp
cd senado-br-mcp
npm install
npm run build
node dist/cli.js   # serve o MCP por stdio (Ctrl+C para parar)
```

**Paridade com o servidor hospedado:** as ferramentas legislativas e administrativas são **idênticas**
(mesmas APIs de origem, mesmo throttle/cache/proveniência) — localmente o cache L1 do Cloudflare vira
no-op, mas o L0 em memória continua funcionando, então o resultado é o mesmo. A **única** diferença são
as ferramentas de lista/corpus do e-Cidadania: sem D1, elas caem no scraping ao vivo dos ~5 destaques
REST, sinalizado por `meta.fonte` / `possivelDesatualizacao`; as de detalhe (`obter_*`) são idênticas.
Os logs vão para o **stderr** — o stdout carrega apenas o fluxo do protocolo JSON-RPC.

## Agent Skill (opcional)

Este repositório inclui uma [Agent Skill](https://platform.claude.com/docs/en/docs/agents-and-tools/agent-skills/overview)
do Claude em [`.claude/skills/senado-br/`](.claude/skills/senado-br/SKILL.md) que ensina o Claude **quando**
recorrer a este servidor e **como** usar bem as 69 ferramentas — um mapa de ferramentas por tema, playbooks de
pergunta→ferramenta, o contrato de proveniência e os gotchas (datas, a ponte `codigoMateria`, a listagem
só-abertas do e-Cidadania, paginação). Ela aponta para os recursos `senado://catalogo` / `senado://guia` do
próprio servidor em vez de duplicá-los.

O Claude Code a descobre automaticamente ao trabalhar neste repositório. Para usá-la em outro lugar, copie
`.claude/skills/senado-br/` para o seu `~/.claude/skills/`, ou compacte a pasta e faça upload no claude.ai
(Configurações → Recursos). A skill pressupõe o servidor MCP `senado-br` conectado (hospedado ou via npx).

## Arquitetura

- **Runtime:** Worker (ESM) em contêiner com Miniflare no Senado Federal.
- **Transporte:** Streamable HTTP (spec MCP 2025-03-26) via `createMcpHandler` de `agents/mcp`
- **Protocolo:** MCP sobre JSON-RPC — `/mcp` serve o catalogo publico completo; `/mcp/openai-app-v2` expoe um perfil curado de 27 ferramentas mais um widget MCP Apps compartilhado para revisao/submissao como app OpenAI (`/mcp/openai-app` permanece como alias legado)
- **SDK:** `@modelcontextprotocol/server` 2.x (instâncias de McpServer por requisição; o `@modelcontextprotocol/sdk` v1 não é instalado — o `agents` ainda o lista como peer, dispensado pelo `legacy-peer-deps`)
- **Validação:** schemas Zod para todas as entradas das ferramentas
- **Cache:** 2 camadas (L0 memória + L1 Cache API) com chaveamento SHA-256
- **Store do e-Cidadania:** banco D1 — toda ferramenta do e-Cidadania lê primeiro a cópia diária do conjunto de dados (camada 3, tabelas `c3_*`), com origem e instante de coleta por bloco; o corpus (renovado todo dia + Cron de 2h) responde só pelos itens que ainda não estão na cópia, e a raspagem ao vivo só quando nenhum dos dois os tem (veja [e-Cidadania](#e-cidadania-em-d1-atualizado-por-cron))
- **Rate limiting:** Token bucket — global (8 req/s) + por cliente (2 req/s)
- **Throttle de upstream:** Máx. 6 requisições simultâneas, timeout de 10s, retry com backoff exponencial
- **Auth:** Bearer token opcional (defina o secret `API_KEY`; acesso aberto quando ausente). Comparação em tempo constante.
- **Observabilidade:** Logging estruturado em JSON + contadores em memória expostos em `/metrics`
- **Testes:** testes unitários Vitest para parsers, helpers, cache, throttle e auth

## Auto-hospedagem (opcional)

Estas instruções de implantação na Cloudflare se aplicam a uma instância própria. O Senado executa o Worker em um contêiner.

### Pré-requisitos

- Node.js 22+ (`engines.node`)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) v4+
- Conta Cloudflare

### Configuração

#### 1. Instalar dependências

```bash
npm install
```

#### 2. Criar o namespace KV

```bash
# Cria o namespace KV
wrangler kv namespace create CACHE_KV

# Anote o ID da saída, ex.:
# { binding = "CACHE_KV", id = "abc123..." }
```

#### 3. Configurar o wrangler.toml

Substitua o ID placeholder do namespace KV:

```toml
[[kv_namespaces]]
binding = "CACHE_KV"
id = "YOUR_KV_NAMESPACE_ID_HERE"
```

Opcionalmente, defina `ALLOWED_ORIGIN` para restringir o CORS:

```toml
[vars]
ALLOWED_ORIGIN = "https://your-app.example.com"
```

O pipeline do e-Cidadania precisa de um **banco D1** e de um **Cron Trigger** (ambos já declarados no `wrangler.toml` — substitua o ID do banco):

```toml
[[d1_databases]]
binding = "ECIDADANIA_DB"
database_name = "senado-ecidadania"
database_id = "YOUR_D1_DATABASE_ID_HERE"

[triggers]
crons = ["0 */2 * * *"]
```

Crie o banco (cole o ID retornado acima) e aplique o schema:

```bash
npx wrangler d1 create senado-ecidadania
npx wrangler d1 migrations apply senado-ecidadania --remote
```

As ferramentas de listagem caem para scraping ao vivo quando o D1 está vazio, então o servidor funciona antes da primeira execução do Cron.

#### 4. (Opcional) Habilitar autenticação

```bash
wrangler secret put API_KEY
# Os clientes passam a enviar: Authorization: Bearer <key>
# Quando API_KEY não está definido, o servidor é de acesso aberto.
```

#### 5. Desenvolvimento local

```bash
npm run dev
# O servidor de dev roda localmente na porta 8787 (apenas local).
# Endereço de produção no Senado: https://mcp.senado.leg.br/transparencia
```

#### 6. Testes e typecheck

```bash
npm test             # roda todos os testes uma vez
npm run test:watch   # modo watch
npm run typecheck    # tsc --noEmit
```

#### 7. Deploy

```bash
npm run deploy
# Para sua própria implantação, use a URL informada pelo Wrangler.
```

## Endpoints

Os caminhos abaixo são relativos a `https://mcp.senado.leg.br/transparencia`. A própria URL base aceita requisições MCP.

| Caminho | Métodos | Descrição |
|------|---------|-------------|
| `/` | POST, GET, DELETE, OPTIONS | Servidor MCP completo. Ao abrir a página no navegador, você verá as instruções de conexão. |
| `/mcp` | POST, GET, DELETE, OPTIONS | Endereço alternativo para clientes já configurados. |
| `/health` | GET | Health check — retorna `ok` (sempre público) |
| `/metrics` | GET | Contadores em JSON: requisições, chamadas de ferramentas, acertos/erros de cache, chamadas/retries/erros de upstream, falhas de auth (sempre público) |

### Impressão digital da superfície, conferível pelo registro

Cada release publica, na sua entrada do [MCP Registry](https://registry.modelcontextprotocol.io),
o sha256 da superfície que `/mcp` serve (`initialize`, tools, resources e prompts do perfil
`full`) e quais métodos respondem ali sem credencial. Mudar a superfície sem subir a versão
reprova o build; a impressão digital no registro deixa o cliente conferir o mesmo do lado dele.
Forma canônica e procedimento:
[SPEC.md do `@sbissoli/mcp-surface`](https://github.com/SidneyBissoli/mcp-br-commons/blob/main/packages/mcp-surface/SPEC.md)
(em inglês). Para conferir por conta própria (Node 18+, sem dependência):

```sh
curl -sO https://raw.githubusercontent.com/SidneyBissoli/mcp-br-commons/main/packages/mcp-surface/exemplos/verify.mjs
node verify.mjs io.github.SidneyBissoli/senado-br-mcp-cloudflare
```

## Exemplos de requisição MCP

Todas as requisições vão para `POST /mcp` no formato JSON-RPC 2.0.

### Listar as ferramentas disponíveis

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/list"
}
```

### Chamar uma ferramenta — Listar senadores de SP

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "senado_listar_senadores",
    "arguments": {
      "uf": "SP",
      "emExercicio": true
    }
  }
}
```

### Chamar uma ferramenta — Buscar matérias por palavra-chave

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "senado_buscar_materias",
    "arguments": {
      "palavraChave": "inteligência artificial",
      "tramitando": true
    }
  }
}
```

### Chamar uma ferramenta — Votações recentes do plenário

```json
{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "tools/call",
  "params": {
    "name": "senado_search_votacoes",
    "arguments": {
      "dias": 7
    }
  }
}
```

### Chamar uma ferramenta — Ideias de cidadãos mais populares

```json
{
  "jsonrpc": "2.0",
  "id": 5,
  "method": "tools/call",
  "params": {
    "name": "senado_ecidadania_listar_ideias",
    "arguments": {
      "ordenarPor": "apoios",
      "ordem": "desc",
      "status": "aberta"
    }
  }
}
```

## Endpoints da API de origem (upstream)

O servidor consome duas classes de endpoints upstream da API do Senado:

### Endpoints legados (sufixo `.json`, respostas em PascalCase)

Usados pelos Grupos A, E, F, H, I, J, K, L, M, N. O sufixo `.json` é anexado automaticamente por `upstream.ts`. Nenhum deles está marcado como deprecated no upstream.

| Caminho upstream | Usado por |
|---------------|---------|
| `/senador/lista/atual` | `senado_listar_senadores` |
| `/senador/lista/legislatura/{legislatura}` | `senado_listar_senadores` (param `legislatura`; `emExercicio` cruzado com `/senador/lista/atual`) |
| `/senador/{codigo}` (+ `/mandatos`) | `senado_obter_senador` (biografia + mandatos via chamada extra) |
| `/senador/{codigo}/licencas`, `/comissoes`, `/cargos`, `/historicoAcademico`, `/filiacoes`, `/profissao` | `senado_senador_historico` (`tipo` enum) |
| `/senador/afastados` | `senado_senadores_afastados`, `senado_listar_senadores` (`emExercicio: false`) |
| `/senador/{codigo}/apartes` | `senado_discursos_senador` (`tipo=apartes`) |
| `/comissao/lista/colegiados` | `senado_listar_comissoes` (+ resolução sigla→código) |
| `/comissao/{codigo}` | `senado_obter_comissao` (`secao=resumo`; código numérico, não sigla) |
| `/composicao/comissao/{codigo}` (+ `?ativas=S`) | `senado_obter_comissao` (`secao=membros`) |
| `/comissao/agenda/{data}` | `senado_agenda_comissoes`, `senado_reunioes_comissao`, `senado_reuniao_comissao` |
| `/comissao/agenda/{dataInicio}/{dataFim}` | `senado_reunioes_comissao`, `senado_reuniao_comissao` (até 8 dias por leitura) |
| `/comissao/reuniao/{codigoReuniao}` | `senado_reuniao_comissao` |
| `/comissao/cpi/{sigla}/requerimentos` | `senado_requerimentos_cpi` (upstream costuma vir vazio mesmo para CPIs ativas — retorno vazio traz `aviso`) |
| `/materia/distribuicao/autoria`, `/distribuicao/relatoria/{sigla}` | `senado_distribuicao_materias` |
| `/plenario/agenda/dia/{data}`, `/agenda/mes/{data}`, `/agenda/cn/...` | `senado_agenda_plenario` |
| `/plenario/resultado/{data}`, `/resultado/cn/{data}`, `/resultado/mes/{data}` | `senado_resultado_plenario` |
| `/plenario/resultado/veto/{codigo}` (+ `/materia/`, `/dispositivo/`) | `senado_resultado_veto` |
| `/plenario/votacao/orientacaoBancada/{data}` (+ período) | `senado_orientacao_bancada` |
| `/plenario/encontro/{codigo}` (+ `/pauta`, `/resultado`, `/resumo`) | `senado_encontro_plenario` |
| `/plenario/tiposSessao`, `/lista/tiposComparecimento`, `/lista/legislaturas` | `senado_tabelas_plenario` |
| `/materia/vetos/{ano}`, `/vetos/aposrcn`, `/vetos/antesrcn`, `/vetos/encerrados` | `senado_vetos` |
| `/taquigrafia/notas/{sessao\|reuniao}/{id}` | `senado_notas_taquigraficas` |
| `/taquigrafia/videos/{sessao\|reuniao}/{id}` | `senado_videos_taquigrafia` |
| `/senador/{codigo}/discursos` | `senado_discursos_senador` |
| `/plenario/lista/discursos/{dataInicio}/{dataFim}` | `senado_discursos_plenario` |
| `/discurso/texto-integral/{codigo}` | `senado_discurso_texto` (texto puro, buscado diretamente) |
| `/senador/lista/tiposUsoPalavra` | `senado_tabelas_referencia` (`tabela=tipos-uso-palavra`) |
| `/composicao/lista/blocos` | `senado_listar_blocos` |
| `/composicao/bloco/{codigo}` | `senado_obter_bloco` |
| `/composicao/lideranca` | `senado_liderancas` |
| `/composicao/mesaSF` | `senado_mesa` (`casa=senado`) |
| `/composicao/mesaCN` | `senado_mesa` (`casa=congresso`) |
| `/orcamento/lista` | `senado_orcamento_parlamentar` (`tipo=emendas`) |
| `/orcamento/oficios` | `senado_orcamento_parlamentar` (`tipo=oficios`) |
| `/legislacao/lista` | `senado_buscar_legislacao` |
| `/legislacao/{codigo}` | `senado_obter_legislacao` |
| `/legislacao/tiposNorma` | `senado_tabelas_referencia` (`tabela=tipos-norma`) |
| `/votacaoComissao/comissao/{sigla}` | `senado_votacao_comissao` (`por=comissao`) |
| `/votacaoComissao/parlamentar/{codigo}` | `senado_votacao_comissao` (`por=senador`) |
| `/votacaoComissao/materia/{sigla}/{numero}/{ano}` | `senado_votacao_comissao` (`por=materia`) |
| `/autor/lista/atual` | `senado_autores_atuais` |

### Endpoints v3 (arrays/objetos JSON planos, camelCase)

Usados pelos Grupos B, C, D. As datas devem estar em **formato ISO** (`YYYY-MM-DD`) — as ferramentas aceitam `YYYYMMDD` e convertem. O query param `codigoMateria` faz a ponte de códigos de matéria legados para processos v3.

| Caminho upstream | Usado por |
|---------------|---------|
| `/votacao` | `senado_obter_votacao`, `senado_search_votacoes`, `senado_votos_materia`, `senado_votacoes_senador` |
| `/processo` | `senado_search_processos`, `senado_buscar_materias` |
| `/processo/{id}` | `senado_obter_processo`, `senado_obter_materia` (`secao=detalhe`/`tramitacao`) |
| `/processo/documento` | `senado_obter_materia` (`secao=textos`) |
| `/processo/emenda` | `senado_processo_detalhe` (`secao=emendas`) |
| `/processo/relatoria` | `senado_processo_detalhe` (`secao=relatorias`), `senado_obter_materia` (relator) |
| `/processo/prazo` | `senado_processo_detalhe` (`secao=prazos`) |
| `/processo/{siglas,assuntos,classes,destinos,entes,tipos-*}` | `senado_tabelas_processo` (12 tabelas de referência) |

### API administrativa (adm.senado.gov.br/adm-dadosabertos, JSON plano em snake_case)

Usada pelos Grupos O, P, Q, R via `admFetch` (sem sufixo `.json`; HTTP 404 tratado como coleção vazia). URL base configurável via `SENADO_ADM_BASE_URL`.

| Caminho upstream | Usado por |
|---------------|---------|
| `/api/v1/senadores/despesas_ceaps/{ano}` | `senado_ceaps` (~10 MB/ano, cacheado + agregado no Worker) |
| `/api/v1/senadores/{auxilio-moradia-imoveis-funcionais,escritorios-apoio,aposentados}` | `senado_senadores_admin` (`tipo` enum) |
| `/api/v1/servidores/servidores/{ativos,efetivos,comissionados,inativos}` | `senado_servidores` |
| `/api/v1/servidores/remuneracoes/{ano}/{mes}` | `senado_remuneracoes_servidores` (~5.5 MB/mês) |
| `/api/v1/servidores/horas-extras/{ano}/{mes}` | `senado_horas_extras` |
| `/api/v1/servidores/quantitativos/*`, `/previsao-aposentadoria`, `/api/v1/senadores/quantitativos/senadores` | `senado_pessoal_tabelas` (quantitativos) |
| `/api/v1/servidores/{pensionistas,lotacoes,cargos}`, `/api/v1/colaboradores/estagiarios` | `senado_pessoal_tabelas` (listas nominais) |
| `/api/v1/contratacoes/contratos` (+ `/{id}/aditivos`) | `senado_contratos`, `senado_contratacao_detalhe` |
| `/api/v1/contratacoes/{tipo}/{id}/{itens,pagamentos,garantias}` | `senado_contratacao_detalhe` |
| `/api/v1/contratacoes/licitacoes` | `senado_licitacoes` |
| `/api/v1/contratacoes/terceirizados` | `senado_terceirizados` |
| `/api/v1/contratacoes/empresas` | `senado_empresas_contratadas` (~13 MB, exige filtro) |
| `/api/v1/contratacoes/{atas_registro_preco,notas_empenho,menores_aprendizes}` | `senado_contratacoes_lista` |
| `/api/v1/supridos/{ano}` (+ atosConcessao, empenhos, movimentacoes, transacoes) | `senado_suprimento_fundos` |
| `senado.gov.br/bi-arqs/Arquimedes/Financeiro/{Despesa,Receitas}SenadoDadosAbertos.json` | `senado_execucao_orcamentaria` (feeds JSON diários, strings decimais brasileiras normalizadas) |

### e-Cidadania (em D1, atualizado por Cron)

Os dados de **listagem** do e-Cidadania ficam num **banco D1** (`ecidadania_current/_history/_scrape_runs`, discriminados por `entidade`; mais `ecidadania_comentarios` para o nível de comentário das audiências e `ecidadania_detalhe_cursor` para o preenchimento retomável dos detalhes) e são lidos de lá, em vez de raspados a cada chamada. **Três cadências** gravam nele:

- **GitHub Actions diárias fora do Worker** (`.github/workflows/ingest-ecidadania-*.yml`, uma por entidade) são donas do **corpus completo** das três entidades vivas (`consultas`, `eventos`, `ideias`; veja abaixo) — a fonte da verdade. Diárias porque a série de primeira aparição `MIN(scraped_at)` é o único sinal mensurável do ritmo de entrada, e cada dia pulado a encurta para sempre;
- uma **Action semanal de ingestão** (`.github/workflows/verify-consultas-votos.yml`) para o acervo `consultas_votos`: o Senado republica o CSV do Arquimedes de tempos em tempos, então a rodada semanal reingere o vintage corrente sob as mesmas guardas de anomalia dos outros corpora (veja abaixo);
- um **Cron Trigger** dentro do Worker (`0 */2 * * *`, `src/scraper/pipeline.ts → refreshEcidadania`) faz só uma **emenda direcionada de métricas** dos ~5 destaques REST de cada entidade viva (`restcolecaomaismateria/ideia/audiencia` — votos/comentários/apoios), registrada como `ok-metrica` para nunca quebrar a linha de base do corpus nem tocar a cauda longa. A emenda de eventos **preserva** a contagem canônica de comentários do corpus (a raspagem diária é a fonte da verdade de `comentarios`, então a emenda não a faz oscilar contra a contagem degradada do REST).

Os dois escritores montam o payload pelos construtores canônicos `buildXResumo` + o `contentHash` compartilhado, então suas linhas são idênticas byte a byte. Cada gravação:

- faz **upsert** em `ecidadania_current` (uma linha por item — o que as ferramentas leem),
- **acrescenta** em `ecidadania_history` só quando o `content_hash` do item muda (pronto para série temporal),
- registra cada rodada em `ecidadania_scrape_runs`.

Uma **guarda de anomalia** (`src/scraper/anomaly.ts`, `classifyRun`) garante que uma rodada de corpus falha ou anômala (zero linhas, ou menos de `ECIDADANIA_CORPUS_MIN_PCT`% da última rodada boa) **nunca sobrescreve** o último estado bom.

As **ferramentas de listagem/análise** (`listar_*`, `consultas_analise`, `sugerir_tema_enquete`, `consultas_votos`) leem do D1 via `resolveList` (`src/scraper/store.ts`): D1 primeiro. Como toda entidade é um corpus completo, um corpus velho é servido do D1 **com flag** (`possivelDesatualizacao: true`) em vez de cair para os ~5 destaques ao vivo; a raspagem ao vivo fica reservada a um D1 vazio (cold start, antes da primeira rodada). O frescor usa `ECIDADANIA_CORPUS_STALE_MAX_MIN` (~10 dias). Toda resposta de listagem traz um `meta` aditivo (`fonte`, `lastScrapedAt`, `possivelDesatualizacao`), para que quem chama sempre veja a idade real do dado e nunca receba dado velho em silêncio.

As **ferramentas de detalhe** (`obter_*`) ficam **ao vivo** (HTML raspado com regex direcionado por classe CSS) por frescor, e gravam o payload mais rico em `ecidadania_detalhe` em fire-and-forget (deduplicado por `content_hash`), para que o histórico de detalhe se acumule sem adicionar latência à resposta.

**As ferramentas leem a camada 3 primeiro.** O job diário de observações (`observacoes-ecidadania.yml`) projeta no D1, como tabelas `c3_*`, as tabelas do conjunto de dados publicado que ele monta (`scripts/publicacao/`) (`scripts/publicacao/projetar-d1.ts`; nomes em `src/scraper/camada3-tabelas.ts`; DDL gerado do dicionário do conjunto de dados), gravando só as linhas que mudaram desde a última projeção aplicada (um retrato chave × hash guardado no bucket privado). `src/scraper/camada3.ts` as lê: as listagens filtram, ordenam e paginam em SQL, `obter_ideia` acrescenta `serieApoios` e `situacaoNoTempo`, `obter_consulta` acrescenta `serieVotos` (só os pontos de mudança, até 60, com aviso de corte), e todo item diz de onde e quando veio cada bloco da página (`origem…`/`coletadoEm…`, os nomes do dicionário). Itens que ainda não estão na camada 3 vêm do corpus (marcados `corpus`); o `obter_*` de um item que não está em nenhum dos dois cai no caminho ao vivo acima. Sem as tabelas `c3_*` (canal stdio, D1 frio), toda ferramenta se comporta como descrito acima.

**`obter_consulta` e `obter_ideia` também devolvem `materiasOficiais`:** a matéria oficial a que cada item se liga (`codigoMateria` do Senado ou id de proposição da Câmara — o id da consulta já é o código da matéria; a proposição de uma ideia é lida do link que o portal publica, nunca pelo nome), sua identificação, a situação de leitura na fonte oficial e os autores com o papel de cada um (`iniciativa` = quem apresentou, `texto` = autor do texto em análise, `camara` = Câmara), `codigoParlamentar` (siga com `senado_obter_senador`) ou `idDeputado`. Lido de `c3_vinculos_materias` / `c3_vinculos_autores` (tabelas `vinculos/materias` e `vinculos/autores` do conjunto de dados, montadas a partir das respostas da API oficial que o job `autoria` arquiva todo dia); o D1 guarda só o que as ferramentas mostram (nenhum vínculo do acervo de votos por UF). Sem essas tabelas, o campo fica ausente.

#### Ingestão do corpus completo (fora do Worker)

Os três corpora vivos do e-Cidadania são de Actions **diárias** (`.github/workflows/ingest-ecidadania-*.yml`), cada um com seu orquestrador `scripts/ingest-ecidadania/index-*.ts`, emitindo `out-*.sql` em lotes que o passo de apply carrega:

- **`consultas`** — consultas abertas (detalhado abaixo). Cada matéria raspada também é **enriquecida pela página de detalhe** (`visualizacaomateria`) com `autoria`/`relator`; como esses campos são imutáveis, só as linhas ainda não enriquecidas são buscadas.
- **`eventos`** — audiências/eventos da listagem HTML `principalaudiencia?p=N`; a situação vem direto do bloco da listagem (sem ponte por `/processo`). Todo evento é **enriquecido pela página de detalhe** (`data`/`hora` canônicos + `comissaoNomeCompleto`/`local`/`descricao`/`pauta`/`convidados`/`videoUrl`) e pelo **fragmento AJAX de comentários** (contagem canônica + uma linha em `ecidadania_comentarios` por comentário, comparada com os hashes guardados e emitida como `out-eventos-comentarios-*.sql`).
- **`ideias`** — ideias legislativas (~113,7 mil) de `pesquisaideia?situacao=N&p=M`, raspadas **por faixa de `situacao`** (a listagem não traz a situação na linha) e emitidas em lotes de ~10 mil comandos. A raspagem da listagem **preserva** os campos imutáveis de detalhe, e um **preenchimento retomável separado** (`index-ideias-detalhe.ts`, rodado por `ingest:ecidadania:ideias-detalhe`) os completa um bloco por rodada — como ~113,7 mil buscas de detalhe não cabem numa Action, ele guarda um cursor em `ecidadania_detalhe_cursor` e recomeça ao chegar ao fim.

A quarta entidade, **`consultas_votos`**, é um **acervo histórico** separado de votos por UF, lido do CSV de ~33 MB do Arquimedes (`Proposições-com-votos.csv`) e agregado em um registro por matéria com o detalhamento `votosPorUf`. O carimbo "dados atualizados até" do CSV vira o `data_vintage` da proveniência; ele fica fora do hash da linha (`consultaVotoCore`), para que a reingestão com votos inalterados não suje o `_history`. O `STATUS ATUAL` é uniformemente "Descontinuado", portanto é acervo, não migração das consultas abertas. Servido por `senado_ecidadania_consultas_votos`, com a proveniência apontando para o CSV (`ECIDADANIA_ARQUIMEDES`). Ele fica **fora dos jobs diários** e é de uma **Action semanal de ingestão** própria (`.github/workflows/verify-consultas-votos.yml`): o Senado republica o CSV como vintage novo de tempos em tempos, então a rodada agendada reingere o vintage corrente sob as guardas de anomalia padrão (CSV vazio/truncado e o piso catastrófico continuam falhando sem gravar; o dispatch com `force` passa por cima do piso). O modo de verificação do script (`INGEST_CONSULTAS_VOTOS_VERIFY=1` / `--verify`) continua disponível como checagem de integridade sob demanda.

O job de `consultas` é a implementação de referência:

`consultas` cobre o **conjunto completo das consultas ABERTAS** — toda matéria em tramitação (~7,7 mil), não só os ~5 destaques. A listagem `pesquisamateria` traz **só matérias em tramitação**, então consultas encerradas/históricas **não** são capturadas por esta fonte (um preenchimento histórico anterior à ingestão está fora do escopo). Três decisões de desenho:

1. **Ingestão desacoplada.** O conjunto aberto é obtido por um **job TypeScript fora do Worker** (`scripts/ingest-ecidadania/`, executado por uma GitHub Action diária — `.github/workflows/ingest-ecidadania-consultas.yml`) que pagina a listagem HTML (`pesquisamateria?p=1..N`, a única fonte de cobertura completa das consultas abertas) atrás de ids + contagem de votos e **carrega o D1**; o Worker só lê. A raspagem longa e frágil fica fora do caminho da requisição e do Cron.
2. **Situação pelo `/processo`, não pelo HTML.** Uma consulta vai da apresentação ao fim da tramitação, então `status` é função da matéria: **aberta ⟺ o `codigoMateria` está no conjunto `tramitando=S` do `/processo`**, derivado de JSON robusto (nunca raspado). Toda consulta entra como `aberta` (a listagem só traz matérias em tramitação); a cada rodada **completa**, o job rederiva a situação de **todas as linhas guardadas** pela presença no `/processo` (não pela ausência na listagem, que pode ser passageira), então uma consulta cuja matéria sai de tramitação vira `encerrada`. Os conjuntos `encerrada`/`todas` crescem com o tempo; consultas encerradas **antes** da primeira ingestão não são capturadas (fora do escopo). As ferramentas de listagem/análise usam `status: aberta` por padrão.
3. **Duas cadências reconciliadas (um contrato de escrita compartilhado).** O job **reusa** `contentHash` + o construtor `ConsultaResumo` + `classifyRun` de `src/scraper/`, então suas linhas são idênticas byte a byte às do Cron. O job diário cuida da cauda longa; o **Cron de 2h** mantém frescos os ~5 destaques quentes/abertos por uma *emenda direcionada de métricas* (registrada como `ok-metrica`, sem passar pela linha de base do `classifyRun` do corpus). O frescor do corpus (`possivelDesatualizacao`) é calculado a partir da última rodada `status='ok'` e usa uma janela maior (`ECIDADANIA_CORPUS_STALE_MAX_MIN`), e um corpus de consultas velho é servido do D1 com flag, em vez de voltar aos destaques ao vivo.

Guardas de escrita na carga: uma **raspagem incompleta** (qualquer página falhou) ou um universo de situação do `/processo` incompleto grava só uma linha de rodada `erro`; mesmo uma raspagem completa é recusada por um **piso catastrófico** (`ECIDADANIA_CORPUS_MIN_PCT`, padrão 80% do último corpus bom), contra uma página degradada — dá para passar por cima com `--force` / `INGEST_FORCE=1` numa redução grande legítima. Execute diariamente via Action, ou manualmente:

```bash
CLOUDFLARE_API_TOKEN=… npm run ingest:ecidadania                 # grava scripts/ingest-ecidadania/out.sql
scripts/apply-d1.sh scripts/ingest-ecidadania/out.sql
```

## Cache

### Arquitetura de camadas

| Camada | Armazenamento | Escopo | Faixa de TTL | Finalidade |
|-------|---------|-------|-----------|---------|
| **L0** | `Map` em memória | Por isolate | 30-300s | Ultrarrápido, elimina requisições redundantes dentro de um isolate do Worker |
| **L1** | Cloudflare Cache API (`caches.default`) | Por colo (PoP) | 60-600s | Compartilhado entre requisições no mesmo edge |
| **L2** | KV (opcional) | Global | Variável | Reservado para dados raros e de baixa escrita |

### Categorias de cache

| Categoria | L0 TTL | L1 TTL | Usado para |
|----------|--------|--------|----------|
| **STATIC** | 300s | 600s | Tipos de legislação, referência estática |
| **SEMI_STATIC** | 120s | 300s | Lista de partidos, lista de UFs, detalhes de comissão |
| **DYNAMIC** | 30s | 60s | Agendas, votações recentes, listas de reuniões |
| **ON_DEMAND** | 30s | 120s | Consultas específicas de matéria/senador/votação |

### Abordagem de cache de POST

O MCP usa POST para todas as requisições `tools/call`. Cachear respostas de POST não é nativamente suportado pela Cache API, que requer requisições GET. A solução:

1. **Hash dos parâmetros** — Nome da ferramenta + parâmetros ordenados são hasheados com SHA-256
2. **Chave GET sintética** — Uma URL sintética `https://senado-br-mcp.internal/__cache/{tool}/{hash}` é construída
3. **match/put na Cache API** — A URL GET sintética é usada com `caches.default.match()` e `caches.default.put()`, permitindo operações padrão da Cache API sobre dados originados de POST

Esse cache acontece no **nível da ferramenta** (dentro do callback de cada ferramenta), não no nível do transporte MCP.

## Proveniência

**Toda ferramenta** anexa um **envelope de proveniência** para que qualquer resultado seja rastreável até sua fonte oficial — a proveniência é parte essencial da resposta, não um extra opcional (o público são jornalistas e pesquisadores em ciência política, para quem um número sem fonte é inutilizável). O envelope implementa o **contrato de proveniência** do portfólio ([`@sbissoli/mcp-provenance`](https://www.npmjs.com/package/@sbissoli/mcp-provenance)): o servidor monta e valida um modelo canônico completo por resposta e emite a projeção **`concise`** — bloco em ordem fixa, com `null` explícito quando a fonte não expõe o valor; respostas que juntam mais de uma leitura da origem listam cada parte com o seu instante de extração (`field_sources`), e o `retrieved_at` do bloco é então o mais antigo deles. O bloco fica em `structuredContent.provenance` e é espelhado como um rodapé compacto de fonte no texto (linha de fonte, linha de licença e o aviso de que a referência completa pode ser solicitada na própria conversa) — o JSON dos dados **não** é duplicado com o envelope, mantendo o custo de tokens por resposta baixo.

Campos do bloco `concise` (por resposta — uma ferramenta, uma fonte): `source`, `source_url` (URL canônica consultada), `data_vintage` (competência/vintage do dado), `retrieved_at` (ISO-8601 da extração no upstream — preservado mesmo em cache-hit, o diferenciador nível-1), `citation` (citação pronta) e `license`; e, no contrato v1.3, `revision` em toda resposta (`current` em todas as fontes do Senado — a versão vigente na extração; nas fontes administrativas e orçamentárias, a nota de que o Senado pode corrigir o dado depois) e `derived` + `derivation_note` (nota em português que diz o cálculo) sempre que o servidor calcula em vez de copiar: os modos `estatisticas` (distribuição, agregados e rankings); somas, contagens e médias por grupo (o `valorTotal` e os modos por senador/tipo/mês/fornecedor da CEAPS, os agregados da execução orçamentária, inclusive o `por-ano` padrão, o `resumo` das remunerações, o `valorTotal` das horas extras, a distribuição de `relatoria`, senadores por partido e por UF, os totais nacionais do acervo histórico do e-Cidadania); o `bruto` das remunerações (soma de sete verbas); os servidores atribuídos a uma unidade (`subordinadasA`); o placar contado dos votos nominais quando a fonte não publica o total (votação aberta no plenário, votação de comissão sem totais); os percentuais, os rankings de consenso/polarização e a data estimada de criação das ideias no e-Cidadania; o período da legislatura atual. Fica ausente quando todo número é o da fonte (listas cruas, `detalhe` da execução orçamentária, placares publicados). Os valores individuais citados seguem os do Senado. As chaves opcionais ficam ausentes, nunca vazias, quando não se aplicam; `field_sources` sai só nas respostas que fundem leituras (abaixo), e `notices` não aparece porque nenhuma fonte do Senado publica aviso junto com o dado. O modelo canônico por trás do bloco também carrega `dataset.id` e `api_version` — validados a cada build e refletidos na lista `attribution` (todas as `source_url` distintas da resposta), que acompanha o bloco no `structuredContent`.

**Granularidade por campo.** Cada item de `field_sources` diz `{ fields, source_url, dataset_id, data_vintage, retrieved_at, served_from_cache }`; `served_from_cache` é `true`/`false` nas leituras que passam pelo cache do servidor e `null` onde a noção não se aplica (o snapshot do organograma embutido, o corpus do e-Cidadania no D1). Juntam leituras: `senado_obter_materia` `secao=detalhe`, `senado_obter_senador` e o `fetch` de senador do Deep Research (biografia + mandatos), `senado_servidores` com `subordinadasA`, as estatísticas de `senado_suprimento_fundos` em atos de concessão (nomes do cadastro de supridos), `senado_ecidadania_obter_evento` (comentários do corpus), `senado_listar_senadores` com `legislatura` (lista da legislatura + `emExercicio` da `/senador/lista/atual`) e `senado_ecidadania_sugerir_tema_enquete` (corpora de consultas e de ideias). **Só vira sub-fonte a leitura que vira campo da resposta**: a que só traduz ou confere um identificador (sigla da comissão → código, a checagem do pai em `senado_contratacao_detalhe`) fica de fora — senão uma tabela de siglas em cache desde ontem faria a resposta inteira dizer "dados de ontem".

A cobertura abrange as quatro fontes upstream: **Dados Abertos Legislativo** (`legis.senado.leg.br`), **Dados Abertos Administrativo** (`adm.senado.gov.br`), **Execução Orçamentária** (feed Arquimedes/Financeiro em `senado.gov.br`) e **Portal e-Cidadania** (`www12.senado.leg.br/ecidadania`). Nas listas do e-Cidadania (lidas do D1) o `retrieved_at` é o `lastScrapedAt` do corpus — a idade real do dado —, ou o instante da raspagem quando o corpus está vazio ou desatualizado e a lista é buscada ao vivo no portal; nos detalhes (raspados ao vivo) é o instante da chamada, com a URL canônica do item. A fidelidade do `retrieved_at` vem da camada de cache (`cachedFetchWithMeta`), que persiste o timestamp junto ao valor.

## Conjunto de dados citável (participação no e-Cidadania)

Além do servidor ao vivo, este projeto publica um **conjunto de dados congelado, versionado e citável** da camada de participação do e-Cidadania (consultas públicas, ideias legislativas, eventos interativos + seus comentários, votos históricos por estado) — a camada que o pacote R `congressbr` nunca cobriu. Cada valor carrega um envelope de procedência por campo (`{ value, sourceEndpoint, sourceField, retrievedAt, license, schemaVersion }`); a licença dos dados (Dados Abertos do Senado Federal) é mantida **separada** da licença do código (MIT).

- **Como citar** — [`CITATION.cff`](CITATION.cff) (conjunto de dados; cite o DOI da versão do snapshot que você usou, e o DOI de conceito para o conjunto através das versões).
- **O que vai em cada release** — [`CHANGELOG-dataset.md`](CHANGELOG-dataset.md) (cumulativo, só acrescenta; amarra cada release ao seu `schemaVersion`).
- **Dicionário de variáveis e procedência de campo** — [`docs/dataset-dictionary.md`](docs/dataset-dictionary.md) (gerado de `src/dataset/schema.ts`, a fonte única de verdade).
- **Licença dos dados** — [`LICENSE-DATA.md`](LICENSE-DATA.md).
- **Como cortar uma release** (congelar → checksums → GitHub Release → DOI no Zenodo) — [`docs/release-runbook.md`](docs/release-runbook.md); a maquinaria está em `src/dataset/`, `scripts/build-dataset/` e `.github/workflows/release-dataset.yml`.

### Inventário — schema v2 (`schemaVersion` `2.0.0`)

Cada release entrega um recurso NDJSON por entidade (um `HarmonizedRecord` por linha: identidade + um envelope de procedência por campo), mais um manifesto `datapackage.json` e uma cópia do dicionário. Cinco recursos:

| Recurso (`*.ndjson`) | Grão | Variáveis principais | Fonte(s) |
|---|---|---|---|
| `consultas` | 1 consulta pública (matéria) | `materia`, `ementa`, `votosSim`/`votosNao`/`totalVotos`, `percentual*`, **`autoria`ⁿ**, **`relator`ⁿ**, `status`, `url`, `firstSeenAt` | listagem `pesquisamateria` + **detalhe** (`visualizacaomateria`)ⁿ + `/processo?tramitando=S` para o status |
| `ideias` | 1 ideia legislativa (~113,7 mil) | `titulo`, `apoios`, `status`, **`dataPublicacao`ⁿ** (é a *data limite dos apoios* — a única data que o portal publica; criação ≈ limite − 120 dias, ver o dicionário), **`autorUf`ⁿ**, **`descricao`ⁿ**, **`plConvertido`ⁿ**, `url`, `firstSeenAt` | listagem `pesquisaideia` + **detalhe** (`visualizacaoideia`) por um backfill retomávelⁿ |
| `eventos` | 1 evento interativo (audiência) | `titulo`, **`data`ᶜ**, **`hora`ᶜ**, `comissao`, **`comissaoNomeCompleto`ⁿ**, **`local`ⁿ**, **`descricao`ⁿ**, **`pauta`ⁿ**, **`convidados`ⁿ**, **`videoUrl`ⁿ**, **`comentarios`ᶜ**, `status`, `url`, `firstSeenAt` | listagem `principalaudiencia` + **detalhe** (`visualizacaoaudiencia`)ⁿ + **fragmento AJAX de comentários**ᶜ |
| **`eventos_comentarios`ⁿ** | 1 comentário (nível de comentário) | `eventoId`, `comentarioId`, `uf`, `texto`, `data`, `hora`, `momentoVideoUrl`, `convidadoAssociado` | fragmento AJAX `ajaxcolecaocomentarioaudiencia?audienciaId=` |
| `consultas_votos` | 1 matéria (acervo histórico) | `materia`, `ementa`, `autoria`, `votosSim`/`votosNao`/`totalVotos`, `votosPorUf`, `status`, `url`, `referencePeriod` | CSV do Arquimedes `Proposições-com-votos.csv` (reingerido semanalmente) |

**ⁿ = novo ou reaberto na v2 · ᶜ = fonte corrigida para a canônica na v2.** O que a v2 (`2.0.0`) mudou — a ingestão saiu de **só listagem** para **listagem + detalhe (+ comentários por AJAX nos eventos)**:

- **Eventos corrigidos e enriquecidos.** `data`/`hora` agora vêm da página de detalhe (a canônica — o [estudo A3](docs/estudo-a3-reconciliacao-eventos.md) achou a listagem divergente em 57% dos casos no `hora`), mais seis campos novos de detalhe (`comissaoNomeCompleto`, `local`, `descricao`, `pauta`, `convidados`, `videoUrl`). `comentarios` passou a ser a **contagem canônica do AJAX** (a contagem da listagem era `0` espúrio em 82% dos eventos, capturando só ~6,7% do engajamento).
- **Recurso novo em nível de comentário**, `eventos_comentarios` — uma linha por comentário de audiência, o sinal de participação que ninguém mais publica versionado.
- **Campos que só existem no detalhe foram reabertos** para `ideias` (`dataPublicacao`, `autorUf`, `descricao`, `plConvertido`) e `consultas` (`autoria`, `relator`) — antes sempre `null` por decisão de projeto.
- **Postura de privacidade pela origem do dado.** Conteúdo de cidadão (comentários de audiência, autores de ideia) guarda **apenas a UF — nunca o nome**, descartado já no parser; agente público (autoria/relatoria de consulta, convidados de evento) guarda o nome (público pela função). O racional campo a campo está em `docs/schema-v2-inventario.md` (alvo aprovado).

O NDJSON congelado **não** é commitado (é construído sob demanda a partir do corpus soberano no D1); uma release marcada `dataset-v*` anexa o tarball + `SHA256SUMS` + `release.json` e os arquiva no Zenodo.

### Leitura dos resultados na versão 6.6.0

Em `senado_resultado_plenario`, use o código da sessão para identificar a reunião. O número é um inteiro positivo ou nulo quando a origem não informa um ordinal válido. O Congresso pode fornecer data e hora por extenso. A leitura diária preserva o teor do resultado, inclusive espaços e quebras. Ausência de texto não prova ausência de deliberação. Omita `integra` na leitura comum e siga `argumentosProximaPagina`. Se houver indicação de abreviação, use o objeto indicado em `abreviados` e leia a íntegra a partir da primeira página.

Em `senado_reuniao_comissao`, leia `objetoDecisao` e `atoDecisao` no mesmo item. A aprovação de um relatório não autoriza anunciar a aprovação do projeto. Se a classificação for incerta, os dois campos são nulos. O texto da fonte e a relatoria continuam disponíveis separadamente.

Para contar pronunciamentos e obter dois exemplos, use `senado_discursos_plenario` com `limite=2` e `incluirIndexacao=false`. Confira a cobertura e os avisos antes de apresentar totais do período.

## Inventário de ferramentas

### Grupo H — Referência/Metadados (1 ferramenta)

| Ferramenta | Descrição |
|------|-------------|
| `senado_tabelas_referencia` | Tabelas de referência via `tabela` enum: tipos-materia, partidos, ufs, legislatura-atual, tipos-norma, tipos-uso-palavra |

### Grupo A — Senadores (5 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_listar_senadores` | Lista senadores em exercício, fora de exercício (`emExercicio: false`) ou por legislatura, com filtros `nome` (busca parcial sem acento), `uf` e `partido` |
| `senado_obter_senador` | Detalhe biográfico de um senador: bio, mandatos, partido, contato |
| `senado_votacoes_senador` | Como um senador votou em cada matéria (via v3 `/votacao`) |
| `senado_senador_historico` | Histórico funcional via `tipo` enum: licencas, comissoes, cargos, historico-academico, filiacoes, profissoes |
| `senado_senadores_afastados` | Senadores atualmente afastados (fora de exercício) |

### Grupo B — Matérias (2 ferramentas, backend v3)

| Ferramenta | Descrição |
|------|-------------|
| `senado_buscar_materias` | Busca matérias por tipo, número, ano, palavra-chave, autor, tramitação, data e tipo de deliberação (via v3 `/processo`) |
| `senado_obter_materia` | Dados de uma matéria via `secao` enum: detalhe (situação/relator), tramitacao (histórico) ou textos (documentos) |

### Grupo C — Processos (5 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_search_processos` | Busca processos legislativos, inclusive por período e tipo de deliberação |
| `senado_obter_processo` | Detalhes completos de um processo legislativo específico |
| `senado_processo_detalhe` | Aspecto de um processo via `secao` enum: emendas, relatorias ou prazos |
| `senado_autores_atuais` | Parlamentares autores de processos em tramitação, ordenados por produção |
| `senado_tabelas_processo` | 12 tabelas de referência (siglas, assuntos, classes, tipos-*) via `tabela` enum |

### Grupo D — Votações (3 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_obter_votacao` | Detalhes de uma votação com votos nominais. Aceita `codigoVotacao` (codigoSessao da sessão plenária). |
| `senado_votos_materia` | Votações de uma matéria (via v3 `/votacao?codigoMateria`), com votos nominais opcionais |
| `senado_search_votacoes` | Busca votações por período, processo, matéria ou senador. Com votos parciais, totais sem confirmação ficam nulos |

### Grupo E — Comissões (7 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_listar_comissoes` | Lista comissões (colegiados) ativas, filtráveis por tipo |
| `senado_obter_comissao` | Dados de uma comissão via `secao` enum: resumo (mesa/totais) ou membros (composição). Resolve sigla para código internamente. |
| `senado_reunioes_comissao` | Reuniões de uma comissão num período de até 30 dias (até 8 dias por leitura; o que é depois de hoje vem à parte, como agenda prevista) |
| `senado_agenda_comissoes` | Agenda de reuniões de todas as comissões numa data |
| `senado_reuniao_comissao` | Detalhe por código ou sigla e data. Só com a sigla, detalha a última realizada em 14 dias e lista as demais |
| `senado_requerimentos_cpi` | Requerimentos protocolados numa CPI em atividade, paginados (upstream costuma vir vazio mesmo para CPIs ativas; retorno vazio traz `aviso`) |
| `senado_distribuicao_materias` | Estatísticas de carga por senador numa comissão: autoria ou relatoria |

### Grupo F — Plenário (7 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_agenda_plenario` | Agenda do plenário — por dia, mês ou Congresso (escopo dia/mes/cn) |
| `senado_resultado_plenario` | Resultados do Senado ou Congresso, com paginação por tamanho. Para continuar, siga o aviso e mantenha o mesmo limite |
| `senado_orientacao_bancada` | Orientações de voto das lideranças por votação, com placar |
| `senado_vetos` | Consulta vetos por ano ou por situação, em chamadas separadas. Para apuração, informe o ano |
| `senado_resultado_veto` | Resultados nominais de votação de veto (por veto, matéria vetada ou dispositivo) |
| `senado_encontro_plenario` | Detalhe de sessão legislativa, itens de pauta, resultados ou resumo |
| `senado_tabelas_plenario` | Tipos de sessão, tipos de comparecimento, lista de legislaturas |

### Grupo G — e-Cidadania (9 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_ecidadania_listar_consultas` | Consultas públicas (conjunto completo das **abertas** — matérias em tramitação) com votação sim/não; filtro `status` (padrão `aberta`) |
| `senado_ecidadania_obter_consulta` | Detalhe de uma consulta: votos, autor, relator, comentários; matéria oficial e autores com código e papel |
| `senado_ecidadania_consultas_analise` | Classifica consultas por volume de votos, consenso ou polarização. Aceita paginação, indica a cobertura e usa status `aberta` por padrão |
| `senado_ecidadania_listar_ideias` | Ideias legislativas de cidadãos; ranking das mais apoiadas via `ordenarPor: apoios` |
| `senado_ecidadania_obter_ideia` | Detalhe de uma ideia: texto, apoios, data em que foi proposta, linha do tempo (meta, Sugestão, decisão da CDH, encerramento) e proposições em que virou, com a matéria oficial e os autores com código e papel |
| `senado_ecidadania_listar_eventos` | Eventos interativos (audiências, sabatinas, lives); ranking dos mais comentados via `ordenarPor` |
| `senado_ecidadania_obter_evento` | Detalhe de um evento: pauta, convidados, link de vídeo |
| `senado_ecidadania_sugerir_tema_enquete` | Sugere temas para enquete mensal a partir de critérios configuráveis |
| `senado_ecidadania_consultas_votos` | Acervo **histórico** de votos das consultas com quebra **por UF** (CSV Arquimedes); ranking por `total`/`sim`/`nao`, filtro `uf`/`materia` |

### Grupo I — Discursos (3 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_discursos_senador` | Pronunciamentos de um senador via `tipo` enum: discursos (próprios) ou apartes (intervenções) |
| `senado_discursos_plenario` | Todos os discursos em plenário num intervalo de datas |
| `senado_discurso_texto` | Texto integral de um pronunciamento/discurso específico |

### Grupo J — Blocos e Lideranças (4 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_listar_blocos` | Blocos parlamentares do Senado e seus partidos membros |
| `senado_obter_bloco` | Detalhes de um bloco parlamentar específico |
| `senado_liderancas` | Lideranças do Senado/Congresso (líderes, vice-líderes), filtráveis |
| `senado_mesa` | Membros da Mesa Diretora via `casa` enum: senado (Mesa do SF) ou congresso (Mesa do CN) |

### Grupo K — Orçamento (1 ferramenta)

| Ferramenta | Descrição |
|------|-------------|
| `senado_orcamento_parlamentar` | Emendas parlamentares ao orçamento via `tipo` enum: emendas (lotes por autor) ou oficios (indicação de destino — filtrável por `ano` da emenda, paginado, `incluirEmendas` opcional) |

### Grupo L — Legislação Federal (2 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_buscar_legislacao` | Busca normas jurídicas federais por tipo, número, ano ou data (ao menos um obrigatório) |
| `senado_obter_legislacao` | Detalhes de uma norma jurídica federal específica |

### Grupo M — Votação em Comissão (1 ferramenta)

| Ferramenta | Descrição |
|------|-------------|
| `senado_votacao_comissao` | Votações em comissões via `por` enum: comissao, senador ou materia; período opcional |

### Grupo N — Taquigrafia (2 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_notas_taquigraficas` | Notas taquigráficas oficiais de sessões plenárias ou reuniões de comissão — modo resumo com trechos, modo texto integral paginado em blocos, filtro por orador |
| `senado_videos_taquigrafia` | Unidades de vídeo/áudio por sessão ou reunião, com orador e links de mídia |

### Grupo O — Senadores/Administrativo (2 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_ceaps` | Despesas da cota parlamentar (CEAPS) por ano — agregadas por senador, tipo de despesa, mês ou fornecedor, ou detalhe item a item; `estatisticas=true` devolve a distribuição do conjunto (mín/máx/média/mediana/percentis) + ranking top/bottom, ou um ranking de grupos por gasto total via `agruparPor` (senador/tipo/mês/fornecedor) com `topN`; filtros por senador/mês/tipo/fornecedor |
| `senado_senadores_admin` | Dados administrativos dos senadores via `tipo` enum: auxilio-moradia, escritorios-apoio ou aposentados |

### Grupo P — Servidores / Gestão de Pessoas (4 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_servidores` | Servidores por situação (ativos/efetivos/comissionados/inativos), filtráveis por nome, unidade, cargo |
| `senado_remuneracoes_servidores` | Folha mensal — resumo por tipo de folha ou composição por pessoa com bruto calculado; `estatisticas=true` devolve estatísticas da folha inteira (mín/máx/média/mediana/percentis) + ranking top/bottom, com `campo`, `consolidarPorServidor`, `agruparPor` e `topN` |
| `senado_horas_extras` | Pagamentos de horas extras por mês, com totais; `estatisticas=true` devolve a distribuição do conjunto (mín/máx/média/mediana/percentis) + ranking top/bottom, ou um ranking por servidor via `agruparPor` (nome/competência), com `topN` |
| `senado_pessoal_tabelas` | Tabelas de pessoal via `tabela` enum: quantitativos (pessoal, cargos-funcoes, previsao-aposentadoria, senadores) e listas (estagiarios, pensionistas, lotacoes, cargos) |

### Grupo Q — Contratações (6 ferramentas)

| Ferramenta | Descrição |
|------|-------------|
| `senado_contratos` | Contratos filtrados no Worker sobre a base completa (sem acento): fornecedor, CNPJ, ano, número, objeto, mão de obra |
| `senado_contratacao_detalhe` | Itens, pagamentos, garantias, aditivos ou ativações de um contrato/ata/empenho |
| `senado_licitacoes` | Licitações por número ou texto do objeto |
| `senado_terceirizados` | Colaboradores terceirizados por nome, empresa ou unidade |
| `senado_empresas_contratadas` | Empresas que contratam com o Senado (exige filtro por nome/CNPJ) |
| `senado_contratacoes_lista` | Atas de registro de preço, notas de empenho, menores aprendizes |

### Grupo R — Suprimento de Fundos (1 ferramenta)

| Ferramenta | Descrição |
|------|-------------|
| `senado_suprimento_fundos` | Adiantamentos de suprimento de fundos por ano: beneficiários, atos de concessão, empenhos, movimentações, transações de cartão; `estatisticas=true` (tipo transacoes/empenhos/atos-concessao) devolve a distribuição do conjunto (mín/máx/média/mediana/percentis) + ranking top/bottom, ou um ranking por soma do valor via `agruparPor` (ex.: fornecedor), com `campo` contextual e `topN` |

### Grupo S — Orçamento do Senado (1 ferramenta)

| Ferramenta | Descrição |
|------|-------------|
| `senado_execucao_orcamentaria` | Execução orçamentária desde 2013 (dotação, empenhado/liquidado/pago) e receitas próprias desde 2012 (previsto vs. arrecadado) — agregadas por ano, ação, grupo de despesa, fonte ou origem de receita; `estatisticas=true` devolve a distribuição do conjunto (min/máx/média/mediana/percentis) + ranking top/bottom, ou um ranking de grupos por soma do `campo` via `agruparPor`, com `campo` (padrão pago / arrecadada) e `topN` |

### Grupo T — Estrutura Organizacional (1 ferramenta)

Lê um retrato embutido da árvore organizacional do Senado (varrida do portal institucional até o nível de serviço por `npm run ingest:estrutura`), porque a API de dados abertos só publica unidades até Secretaria e nunca liga uma unidade-folha ao pai dela. Unidades que o portal lista apenas por nome, sem página própria (os núcleos da CONLEG/CONORF), são capturadas como nós sintéticos a partir da listagem indentada da página. Órgãos do Congresso onde o cadastro de servidores registra lotações (CMO, CPCMS, CMMC) vêm de um complemento curado (`src/estrutura/complemento-cn.ts`, fonte pública: congressonacional.leg.br) sob uma raiz **Congresso Nacional** (`CN`) separada — nunca sob a árvore do Senado, de modo que `subordinadasA: "DGER"` os exclui e `subordinadasA: "CN"` os conta. Servidores registrados sob as pseudo-unidades situacionais "Servidores Afastados/em Trânsito - SF" são reportados à parte, como `afastadosOuEmTransito`, por `senado_servidores`.

| Ferramenta | Descrição |
|------|-------------|
| `senado_estrutura_organizacional` | Organograma resolvido para uma `unidade` (sigla como `DGER` ou nome): devolve o `caminho` (ancestrais) e todas as unidades subordinadas (`subordinadas[]` — secretarias, coordenações, serviços, núcleos — com `nivel`). Faz par com o filtro `subordinadasA` de `senado_servidores`, que conta/lista todos os servidores sob uma diretoria inteira (o servidor fica num serviço-folha, então filtrar `lotacao` pela sigla do pai devolve 0). |

### Grupo U — Deep Research (2 ferramentas)

O [contrato Deep Research da OpenAI](#chatgpt-deep-research): as únicas duas ferramentas sem o prefixo `senado_`, porque os nomes são fixados pelo contrato. Registradas pelo mesmo shim das outras (annotations somente-leitura, o envelope de saída comum — dados abertos com `provenance` + `attribution` obrigatórios —, telemetria por ferramenta) e servidas só em `/mcp` — o perfil curado do app do ChatGPT não as inclui. O índice (senadores em exercício + comissões ativas, ~300 documentos) é construído no primeiro uso a partir dos mesmos dois endpoints de lista que as ferramentas `senado_listar_*` leem, e mantido por 24 h.

| Ferramenta | Descrição |
|------|-------------|
| `search` | Ranqueia a consulta (linguagem natural ou palavras-chave, pt/en, sem distinguir acentos) contra senadores em exercício e comissões ativas; devolve até 10 `{ id, title, url }` — `sen:<código>` com a URL do perfil público, `com:<código>` com a página pública da comissão. Proveniência das duas listas em `structuredContent`/`_meta`. |
| `fetch` | Devolve o documento de um id vindo de `search` como `{ id, title, text, url, metadata }`: a biografia e os mandatos do senador (a mesma leitura de `senado_obter_senador`) ou o resumo e a mesa da comissão (a mesma leitura de `senado_obter_comissao`), em Markdown, com a proveniência dessa leitura. Id desconhecido → erro. |

**Total: 69 ferramentas**

### Prompts (4)

Templates de workflow reutilizáveis em pt-BR (capacidade MCP `prompts`), definidos em `src/prompts.ts`:

| Prompt | Args | O que orienta |
| --- | --- | --- |
| `senado_gastos_senador` | `senador`, `ano` | Resolve o senador e agrega/detalha despesas CEAPS. |
| `senado_tramitacao_materia` | `sigla`, `numero`, `ano` | Obtém situação atual + histórico de tramitação da matéria. |
| `senado_votos_senador` | `senador`, `periodo?` | Lista os votos nominais do senador no período. |
| `senado_panorama_ecidadania` | — | Consolida consultas (consenso/polarização), ideias e eventos populares. |

### Recursos (5)

Documentos/tabelas de contexto estáticos (capacidade MCP `resources`), definidos em `src/resources.ts`:

| URI | Tipo | Conteúdo |
| --- | --- | --- |
| `senado://guia` | markdown | Visão geral e qual ferramenta usar por objetivo. |
| `senado://catalogo` | markdown | As 69 ferramentas agrupadas por domínio. |
| `senado://glossario` | markdown | Siglas e termos do Senado (PEC, CEAPS, CCJ, RCN…). |
| `senado://tabelas/tipos-materia` | json | Tipos de proposição (sigla/nome/descrição). |
| `senado://tabelas/ufs` | json | As 27 unidades federativas. |

## Estrutura do projeto

```
src/
├── index.ts              # Entrypoint do Worker (handler de fetch + handler scheduled/Cron)
├── server.ts             # Fábrica do McpServer (cria instância por requisição)
├── auth.ts               # Auth Bearer token opcional (comparação em tempo constante)
├── metrics.ts            # Contadores em memória servidos em /metrics
├── types.ts              # Env, categorias de cache, constantes de salvaguarda
├── cache/
│   ├── l0-memory.ts      # Cache Map em memória com TTL + evicção LRU
│   ├── l1-cache-api.ts   # Wrapper da Cloudflare Cache API (chaves GET sintéticas)
│   └── manager.ts        # Orquestrador de cache (L0 → L1 → upstream)
├── throttle/
│   ├── token-bucket.ts   # Rate limiter token bucket (global + por cliente)
│   └── upstream.ts       # Fetch upstream com limite de concorrência, retry, timeout
├── scraper/
│   ├── ecidadania.ts     # Scraper isolado do e-Cidadania (listas REST + detalhe HTML por regex; buildConsultaResumo)
│   ├── pipeline.ts       # Cron de 2h: splice de métrica direcionado (consultas/eventos/ideias); corpora são dos jobs diários
│   ├── anomaly.ts        # Classificação de execução (execução anômala nunca sobrescreve current)
│   └── store.ts          # Leituras D1 (resolveList + staleness por entidade, lastGoodRunAt) + write-through de detalhe
├── instrument.ts         # Telemetria de chamadas por ferramenta (memória + Analytics Engine)
├── utils/
│   ├── logger.ts         # Logging estruturado em JSON
│   └── validation.ts     # helpers toolResult, toolError, errorFrom, buildParams, ensureArray
└── tools/
    ├── referencia.ts        # Grupo H — 1 ferramenta de referência/metadados
    ├── senadores.ts         # Grupo A — 5 ferramentas de senadores
    ├── materias.ts          # Grupo B — 2 ferramentas de matérias (backend v3)
    ├── processos.ts         # Grupo C — 5 ferramentas de processos
    ├── votacoes.ts          # Grupo D — 3 ferramentas de votações
    ├── comissoes.ts         # Grupo E — 7 ferramentas de comissões
    ├── plenario.ts          # Grupo F — 7 ferramentas de plenário
    ├── ecidadania.ts        # Grupo G — 9 ferramentas do e-Cidadania (leem do D1; veja scraper/)
    ├── discursos.ts         # Grupo I — 3 ferramentas de discursos
    ├── composicao.ts        # Grupo J — 4 ferramentas de blocos/lideranças
    ├── orcamento.ts         # Grupo K — 1 ferramenta de orçamento
    ├── legislacao.ts        # Grupo L — 2 ferramentas de legislação federal
    ├── votacao-comissao.ts  # Grupo M — 1 ferramenta de votação em comissão
    ├── taquigrafia.ts       # Grupo N — 2 ferramentas de notas taquigráficas
    ├── senadores-admin.ts   # Grupo O — 2 ferramentas administrativas de senadores (CEAPS, moradia)
    ├── servidores.ts        # Grupo P — 4 ferramentas de pessoal
    ├── contratacoes.ts      # Grupo Q — 6 ferramentas de contratações
    ├── supridos.ts          # Grupo R — 1 ferramenta de suprimento de fundos
    └── orcamento-senado.ts  # Grupo S — 1 ferramenta de execução orçamentária
scripts/
└── ingest-ecidadania/    # Ingestão diária do corpus completo (consultas, eventos, ideias), fora do Worker (via `npm run ingest:ecidadania`)
    ├── index.ts          # Orquestrador: crawl → status (/processo) → normaliza → guards → out.sql
    ├── listing.ts        # Parser puro da listagem (parseConsultaListingPage, findLastPage)
    ├── status.ts         # conjunto tramitando=S de /processo → aberta/encerrada (deriveStatus)
    ├── restatus.ts       # Correção de linger: re-status das linhas armazenadas por presença em /processo (fecha zumbis)
    ├── http.ts           # Fetch educado (retry/backoff) para o crawl não supervisionado
    ├── d1.ts             # Pré-leituras do D1 (meta existente, payloads, últimas boas linhas) via wrangler
    └── sql.ts            # Geração do out.sql (espelha SQL.upsert/SQL.history; reusa SyncRecord)
.github/workflows/        # publish-mcp.yml (registry) + ingest-ecidadania-*.yml (cargas diárias do corpus no D1), verify-consultas-votos.yml
migrations/               # Schema D1 (0001 tabelas, 0002 índices) para o pipeline do e-Cidadania
tests/                    # Testes unitários Vitest espelhando src/ (parsers, cache, throttle, auth, scraper,
                          # pipeline/anomaly/store, listing/sql/highlights, além de testes de contrato do e-Cidadania)
```

## Variáveis de ambiente

| Variável | Obrigatória | Padrão | Descrição |
|----------|----------|---------|-------------|
| `SENADO_BASE_URL` | Não | `https://legis.senado.leg.br/dadosabertos` | URL base da API legislativa |
| `SENADO_ADM_BASE_URL` | Não | `https://adm.senado.gov.br/adm-dadosabertos` | URL base da API administrativa |
| `ALLOWED_ORIGIN` | Não | `*` | Origem permitida no CORS |
| `API_KEY` | Não (secret) | — | Quando definido, exige `Authorization: Bearer <key>` em todas as requisições exceto `/health`, `/metrics` e preflight CORS |
| `CACHE_KV` | Sim (binding) | — | Namespace KV para o cache L2 |
| `ECIDADANIA_DB` | Sim (binding) | — | Banco D1 para o pipeline do e-Cidadania (persistência de listas + histórico) |
| `ECIDADANIA_CORPUS_STALE_MAX_MIN` | Não | `14400` | Janela de desatualização (minutos, ~10d) para os corpora completos fora do Worker (todas as entidades do e-Cidadania) — servido com flag, nunca colapsado para destaques |
| `ECIDADANIA_CORPUS_MIN_PCT` | Não | `80` | Piso catastrófico para os jobs de corpus fora do Worker: um crawl/parse completo abaixo desse % do último bom corpus é rejeitado |
| `CLOUDFLARE_API_TOKEN` | Não (secret) | — | Secret do GitHub Actions (escopo de edição D1) para os jobs de ingestão do corpus e de checagem de integridade; não usado pelo Worker |
| `CLOUDFLARE_ACCOUNT_ID` | Não (var do Actions) | — | Variável de repositório do GitHub Actions para o wrangler pular o auto-discovery de conta via `/memberships` (um token com escopo só de D1 não consegue lê-lo); obrigatória junto com `CLOUDFLARE_API_TOKEN` no job de ingestão |
| `SENADO_ANALYTICS` | Não (binding) | — | Dataset do Analytics Engine para telemetria de chamadas por ferramenta |

## Conectando clientes MCP

Este é um servidor **remoto** (Streamable HTTP, sem instalação, acesso aberto) — aponte qualquer cliente MCP para
`https://mcp.senado.leg.br/transparencia`. Além das 69 ferramentas, ele expõe **prompts** (workflows prontos em pt-BR:
`senado_gastos_senador`, `senado_tramitacao_materia`, `senado_votos_senador`,
`senado_panorama_ecidadania`) e **recursos** (`senado://guia`, `senado://catalogo`,
`senado://glossario`, `senado://tabelas/tipos-materia`, `senado://tabelas/ufs`).

### Claude Desktop / Claude Code

Adicione à sua configuração MCP:

```json
{
  "mcpServers": {
    "senado-br": {
      "url": "https://mcp.senado.leg.br/transparencia"
    }
  }
}
```

Para clientes baseados em comando (ou qualquer cliente sem suporte remoto nativo), use a ponte `mcp-remote`:

```json
{
  "mcpServers": {
    "senado-br": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.senado.leg.br/transparencia"]
    }
  }
}
```

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector https://mcp.senado.leg.br/transparencia
```

## Licença

MIT

## Créditos

Ícone: *"Amanhecer no Congresso Nacional"* — fotografia do Congresso Nacional
brasileiro, usada sob licença Creative Commons. (Se você é o autor, abra uma
issue para adicionarmos a atribuição completa / o link da licença.)
