#!/usr/bin/env bash
# Abre uma página do arquivo bruto do e-Cidadania a partir da cópia local do balde.
# Uso: abrir-pagina.sh <pasta-da-copia-do-balde> <sha256-da-pagina> [sha256-da-referencia] [saida.html]
#   A referência está na coluna `referencia` da tabela ecidadania_arquivo_pagina (banco exportado) e
#   no manifesto da rodada. Sem ela, o script prova cada referência da cópia até achar a certa.
# Precisa só de: bash, gzip, zstd (>= 1.4) e sha256sum. Só devolve sucesso quando o sha256 dos bytes
# abertos é o do nome, ou seja, quando são exatamente os bytes que o portal serviu.
set -euo pipefail
B="$1"; SHA="$2"; REF="${3:-}"; OUT="${4:-$SHA.html}"
P="$B/paginas/${SHA:0:2}/${SHA:2:2}/$SHA"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
confere() { [ "$(sha256sum < "$TMP/out" | cut -c1-64)" = "$SHA" ]; }

if [ -f "$P.html.gz" ]; then                     # formato até 15/11/2026: gzip simples
  gzip -dc "$P.html.gz" > "$TMP/out"
elif [ -f "$P.zst" ]; then
  if ! { zstd -q -dc "$P.zst" > "$TMP/out" 2>/dev/null && confere; }; then   # zstd sem referência
    if [ -n "$REF" ]; then candidatas="$B/referencias/$REF.html.gz"; else candidatas="$B/referencias/*.html.gz"; fi
    achou=0
    for R in $candidatas; do
      gzip -dc "$R" > "$TMP/ref"
      if zstd -q -dc -D "$TMP/ref" "$P.zst" > "$TMP/out" 2>/dev/null && confere; then achou=1; break; fi
    done
    [ $achou = 1 ] || { echo "nenhuma referência abre $SHA" >&2; exit 1; }
  fi
else
  echo "página $SHA não está na cópia" >&2; exit 1
fi
confere || { echo "ATENÇÃO: sha256 não confere para $SHA" >&2; exit 2; }
mv "$TMP/out" "$OUT"
echo "ok: $OUT"
