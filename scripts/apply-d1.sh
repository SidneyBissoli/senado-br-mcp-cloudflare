#!/usr/bin/env bash
#
# Aplica um ou mais arquivos .sql no D1, com retry.
#
# DESDE 30/11/2026 delega a scripts/aplicar-d1.ts, que aplica pela API de CONSULTA (/query), em
# pedidos de ~1 MB, e nao mais pelo import do `wrangler d1 execute --file`: o import deixa o banco
# indisponivel para as leituras do Worker durante cada arquivo (as listas do e-Cidadania caiam para a
# amostra ao vivo). Detalhes e medicoes no cabecalho de aplicar-d1.ts. O historico abaixo segue valido
# para as retentativas.
#
# POR QUE EXISTE, medido em 21/09/2026. A ingestao semanal de consultas_votos falhou com
#
#   ✘ [ERROR] D1 DB storage operation exceeded timeout which caused object to be reset.
#
# no PRIMEIRO lote, e a rodada inteira se perdeu — proxima tentativa so na semana seguinte.
# Nao era tamanho: o corpus tinha crescido 0,08% em relacao a semana anterior (15.260 materias
# contra 15.248; 150.822 linhas materia×UF contra 150.703), e o MESMO lote 001 havia sido
# aplicado em 9 segundos sete dias antes. Estourou em 42 s desta vez. Isso e blip do D1, e a
# cura de blip e repetir.
#
# Repetir e seguro POR DESENHO: cada pedido a /query e uma transacao (medido: erro no fim desfaz o
# pedido inteiro), e os arquivos emitidos aqui sao upserts idempotentes, com a linha de run / cursor /
# controle por ultimo — reaplicar um pedido que talvez tenha passado nao faz estrago.
#
# Os sete pontos de escrita no D1 (dois workflows, quatro entidades + consultas_votos) passaram
# a chamar este script em vez de invocar o wrangler cru, para a resiliencia nao depender de quem
# lembrou de copiar o laco.
#
# Env:
#   D1_DATABASE        nome do banco (default: senado-ecidadania)
#   D1_APPLY_ATTEMPTS  tentativas por arquivo (default: 4)
#   D1_APPLY_DELAY_S   base da espera linear entre tentativas (default: 15 -> 15s, 30s, 45s)

set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "uso: apply-d1.sh <arquivo.sql> [arquivo.sql ...]" >&2
  exit 2
fi

exec npx --no-install tsx "$(dirname "$0")/aplicar-d1.ts" "$@"
