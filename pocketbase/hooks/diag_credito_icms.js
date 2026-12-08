/// <reference path="../pb_data/types.d.ts" />
// DIAGNÓSTICO PONTUAL CONCLUÍDO (rodada do PR 189, 08/12/2026): hook carregou
// após marca de recarga (padrão v0.0.641) — POST
// /backend/v1/notas-entrada/corrigir-credito-icms consta no backend. Rota
// /backend/v1/diag-credito-icms NUNCA registrou rota (só cron de teste, já
// esvaziado). A esteira do Skip exige o arquivo presente para desinstalar o
// hook; mantenha-o vazio.
