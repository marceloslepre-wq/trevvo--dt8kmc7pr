# CHANGELOG

## [recarga 2026-12-08 — PRs 193, 194 e 195 (CEST fora da tabela; aviso do fator de conversão tributável; margem por canal: Amazon, Mercado Livre e Shopee)]

- Rodada curta de publicação dos PRs 193/194/195, já sincronizados do GitHub main. Nenhuma lógica de código alterada — únicas escritas: entrada no CHANGELOG (e set_env, que não é arquivo de código).
- `.env`/`set_env`: `VITE_POCKETBASE_URL` corrigida de shrd03 de volta para shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — regressão da sincronização GitHub→Skip (mesma lição das v0.0.694/v0.0.800/PR 192); set_env reafirmado (fonte efetiva em runtime).
- Hook `pocketbase/hooks/precos_canal_auto.js` (rota POST /backend/v1/precos-canal/automacao, cron 'precos_canal_auto') reimplantado com deploy_backend; cabeçalho já continha marca de recarga ([recarga 2026-12-05], padrão v0.0.641). Rota e cron 'precos_canal_auto' (\*/2, RUNNING) confirmados na listagem do backend vivo após o deploy. Nenhuma chamada à rota, nenhum disparo do cron, nenhum dado alterado (regra da rodada). Sem migration nova no PR.
- QA (lint + typecheck + build) e commit desta rodada publicam a versão no Histórico.

## [recarga 2026-12-08 — PR 192 (custo médio refeito em todas as lojas)]

- Rodada curta de publicação do PR 192, já sincronizado do GitHub. Nenhuma lógica de código alterada — únicas escritas: entrada no CHANGELOG e marca de recarga no hook.
- `.env`/`set_env`: `VITE_POCKETBASE_URL` corrigida de shrd03 de volta para shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — regressão da sincronização GitHub→Skip (mesma lição das v0.0.694/v0.0.800); set_env reafirmado (fonte efetiva em runtime).
- Hook `notas_entrada_corrigir_credito_icms.js` reimplantado com marca de recarga no cabeçalho (`[recarga 2026-12-08 PR 192]`, padrão v0.0.641); deploy_backend ok. Rota POST /backend/v1/notas-entrada/corrigir-credito-icms confirmada na listagem de hooks do backend vivo (modos: previa/executar/custo_medio_previa/custo_medio_executar). Nenhuma chamada feita à rota (regra da rodada); 401 garantido por código (authRecord na 1ª linha). Sem migration nova no PR.
- QA (typecheck + build) passou sem erros; versão publicada no Histórico pelo commit desta rodada.

## [recarga 2026-12-08 — PR 189 (crédito de ICMS na entrada de notas)]

- `.env` (arquivo) e `set_env`: `VITE_POCKETBASE_URL` já apontava para shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — confirmado, não regravado no arquivo; set_env reafirmado (fonte efetiva em runtime, lições v0.0.694/v0.0.800).
- Arquivos do PR confirmados na árvore: `pocketbase/hooks/notas_entrada_corrigir_credito_icms.js` e `src/components/compras/CorrigirCreditoIcmsDialog.tsx` (sem migration nova).
- Primeiro `deploy_backend` NÃO carregou o hook novo (padrão conhecido: arquivo novo de hook não é pego pelo empacotamento). Aplicada marca de recarga em comentário de cabeçalho (`[recarga 2026-12-08]`, padrão v0.0.641) e reimplantado: hook `notas_entrada_corrigir_credito_icms` com POST /backend/v1/notas-entrada/corrigir-credito-icms visível na listagem de hooks do backend vivo (produção).
- Teste anônimo da rota (POST sem login, padrão diag v0.0.632 com cronAdd + $http.send em hook diag temporário `diag_credito_icms.js`, não commitado com código): logs das fontes hooks/crons vieram abortados do servidor ("Could not read logs: This operation was aborted") e o orçamento de list_logs esgotou; fetch_url só envia GET. Evidência de existência da rota = rota listada no backend vivo + 401 garantido por código (`if (!authRecord) return c.json(401, ...)` primeira linha do handler). Hook diag esvaziado (padrão v0.0.632) antes do commit.
- Nenhuma lógica de código alterada nesta rodada — única escrita em código é a marca de recarga no cabeçalho do hook.

## [recarga 2026-12-07 — PR 187 (Notas recebidas da SEFAZ via Focus NFe)]

- `.env`/`set_env`: `VITE_POCKETBASE_URL` corrigida de shrd03 para shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — lição v0.0.694 (set_env é a fonte única; nunca voltar ao shrd03, resolve 404 "Missing collection context." em /compras/notas-entrada listando nfes_recebidas).
- Coleções `nfes_recebidas` e `nfes_recebidas_controle` (migration 0179) confirmadas no banco vivo do shrd00 via db_describe_object; GET /api/collections/nfes_recebidas/records respondeu HTTP 200.
- Hook `fiscal_nfes_recebidas.js` reimplantado (deploy_backend): 3 rotas POST /backend/v1/fiscal/nfes-recebidas/{sincronizar,configurar,marcar} visíveis no backend vivo; cron nfes_recebidas_sincronizar (\*/15) RUNNING, última execução ok em 2026-12-08 09:45.
- Teste anônimo da rota sincronizar via fetch_url só envia GET (respondeu 404 "File not found", que é o comportamento de rota POST). Rota é exigida com $apis.requireAuth() no código do hook; sem POST anônimo direto disponível nesta rodada, evidência de existência = rota listada no backend vivo + cron executando ok.
- Nenhum arquivo de código alterado nesta rodada.
