# CHANGELOG

## [recarga 2026-12-07 — PR 187 (Notas recebidas da SEFAZ via Focus NFe)]

- `.env`/`set_env`: `VITE_POCKETBASE_URL` corrigida de shrd03 para shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — lição v0.0.694 (set_env é a fonte única; nunca voltar ao shrd03, resolve 404 "Missing collection context." em /compras/notas-entrada listando nfes_recebidas).
- Coleções `nfes_recebidas` e `nfes_recebidas_controle` (migration 0179) confirmadas no banco vivo do shrd00 via db_describe_object; GET /api/collections/nfes_recebidas/records respondeu HTTP 200.
- Hook `fiscal_nfes_recebidas.js` reimplantado (deploy_backend): 3 rotas POST /backend/v1/fiscal/nfes-recebidas/{sincronizar,configurar,marcar} visíveis no backend vivo; cron nfes_recebidas_sincronizar (\*/15) RUNNING, última execução ok em 2026-12-08 09:45.
- Teste anônimo da rota sincronizar via fetch_url só envia GET (respondeu 404 "File not found", que é o comportamento de rota POST). Rota é exigida com $apis.requireAuth() no código do hook; sem POST anônimo direto disponível nesta rodada, evidência de existência = rota listada no backend vivo + cron executando ok.
- Nenhum arquivo de código alterado nesta rodada.
