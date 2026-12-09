# Arquivo do e-Cidadania guardado pelo MCP do Senado: como copiar e ler

Este balde (`ecidadania-arquivos`, Cloudflare R2) guarda o que o MCP do Senado
(`senado-br-mcp-cloudflare`) coletou do portal e-Cidadania. A pasta `exportacoes/@@DATA@@/`
traz, além deste guia, uma cópia do banco que acompanha o arquivo.

O balde tem uma trava permanente: nenhum objeto pode ser apagado nem sobrescrito. Copiar de novo
mais tarde só traz o que é novo; o que já foi copiado nunca muda.

## 1. O que há aqui

São duas coisas distintas, que cobrem períodos diferentes:

| O quê | Onde | Desde quando |
|---|---|---|
| **HTML bruto**: cada página, exatamente como o portal a serviu | balde: `paginas/`, `referencias/`, `manifestos/` | ideias desde **30/10/2026**; consultas, eventos e votos desde **20/11/2026**; autoria das matérias desde **25/11/2026** |
| **Histórico de versões dos dados extraídos**: uma linha por mudança de cada ideia, consulta, evento ou votação | banco: tabela `ecidadania_history` | **14/06/2026** (votos das consultas desde 29/06/2026) |

Não há HTML anterior a 30/10/2026: até lá, o coletor guardava só os dados extraídos, que estão no
histórico de versões. A versão 1.0.0 no Zenodo (DOI 10.5281/zenodo.21183940) é só uma foto do estado
em 03/07/2026, sem a série de versões; este pacote a substitui.

**Dado pessoal.** O material contém dado pessoal publicado pelo portal: nome e UF de autores de
ideias, comentários de participantes em audiências, entre outros. Trate a cópia segundo a LGPD.

## 2. Como copiar tudo

O acesso é por uma chave do R2 só de leitura, restrita a este balde, que a pessoa responsável
entrega em separado. Com o [rclone](https://rclone.org):

```
rclone config create senado-r2 s3 provider=Cloudflare \
  access_key_id=<ID DA CHAVE> secret_access_key=<SEGREDO> \
  endpoint=https://@@CONTA@@.r2.cloudflarestorage.com acl=private
rclone copy senado-r2:ecidadania-arquivos ./ecidadania-arquivos --transfers 32 --progress
```

Qualquer cliente S3 serve (aws cli, s3cmd, boto3), com a região `auto` e o mesmo endereço.

## 3. O banco exportado

`exportacoes/@@DATA@@/ecidadania-d1.sqlite.zst` é o banco Cloudflare D1 do MCP (`senado-ecidadania`),
copiado tabela por tabela, com os mesmos esquemas. Abra assim:

```
zstd -d ecidadania-d1.sqlite.zst        # gera ecidadania-d1.sqlite
sqlite3 ecidadania-d1.sqlite
```

A leitura foi feita com o banco em uso, entre @@INICIO@@ e @@FIM@@ (UTC). Linhas gravadas nesse
intervalo podem ter ficado de fora; a tabela `_exportacao` registra o momento e a contagem de cada
tabela. O sha256 do arquivo está em `SHA256SUMS`.

As tabelas principais:

- `ecidadania_history`: o histórico. Cada linha é uma versão de uma entidade (`entidade`, `entity_id`),
  no instante da coleta (`scraped_at`), com os campos extraídos em JSON (`payload_json`). Uma linha
  nova só entra quando o conteúdo muda (`content_hash`).
- `ecidadania_current`: a versão mais recente de cada entidade. `ecidadania_detalhe` traz os campos
  das páginas de detalhe, e `ecidadania_comentarios` os comentários das audiências.
- `ecidadania_arquivo_indice`: **uma linha por leitura** do portal, com a URL, o instante, o status
  HTTP e o `sha256` da página. É por aqui que se acha o HTML de uma ideia numa data.
- `ecidadania_arquivo_pagina`: como cada página está guardada no balde (`formato`) e qual
  referência abre cada uma (`referencia`).
- `c3_*`: tabelas derivadas que o MCP usa para responder; dá para reconstruí-las a partir das
  anteriores.

@@CONTAGENS@@

## 4. Como abrir uma página do HTML bruto

A chave de cada página é o **sha256 dos bytes originais**, ou seja, o nome já serve de prova de
integridade. Para achar uma página:

```sql
SELECT instante, status_http, sha256 FROM ecidadania_arquivo_indice
WHERE entidade = 'ideias' AND entity_id = '123456' ORDER BY instante;
```

Com o `sha256`, a página está em um destes três formatos:

1. `paginas/ab/cd/<sha256>.html.gz`: páginas gravadas até 15/11/2026, em gzip comum.
2. `paginas/ab/cd/<sha256>.zst` **com referência** (a maioria): zstd que usa como dicionário uma
   página de referência do mesmo tipo e da mesma versão do portal. Isso reduz cada página de ~49 KB
   para ~0,6 KB. A referência está em `referencias/<sha256-da-referencia>.html.gz`, em gzip comum,
   e o `sha256` dela está na coluna `referencia` de `ecidadania_arquivo_pagina`.
3. `paginas/ab/cd/<sha256>.zst` **sem referência**: páginas maiores que 4 MB (o CSV dos votos).

Onde `ab` e `cd` são os quatro primeiros caracteres do sha256. Na linha de comando:

```
gzip -dc referencias/<REF>.html.gz > ref.html
zstd -d -D ref.html paginas/ab/cd/<SHA>.zst -o pagina.html
sha256sum pagina.html                    # tem de dar <SHA>
```

O script `abrir-pagina.sh`, nesta pasta, faz os três casos e confere o sha256:

```
bash abrir-pagina.sh ./ecidadania-arquivos <SHA> [<REF>] [saida.html]
```

Esse caminho foi testado em 08/12/2026 com o `zstd` 1.5.7 da linha de comando, sem Node.js: uma
página de cada uma das 56 referências e três páginas sem referência abriram com o sha256 exato.
Sem a referência, as páginas do formato 2 não abrem.

## 5. Manifestos

`manifestos/<job>/<rodada>/parte-NNN.jsonl.gz` repete, em JSON Lines, as linhas do índice de cada
rodada de coleta (`url`, `entidade`, `entityId`, `instante`, `statusHttp`, `sha256`, `bytes`,
`leitor`, `rodada`, `nova`, `formato`, `referencia`). Servem para o balde se explicar sem o banco.
