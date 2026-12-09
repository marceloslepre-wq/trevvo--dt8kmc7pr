# CHANGELOG

## [recarga 2026-12-09 — rodada de conferência Tray: importação de pedidos (hook + serviço + componente)]

- Rodada de conferência dos arquivos `pocketbase/hooks/tray_pedidos_importar.js`, `src/services/tray.ts` e `src/components/tray/ImportarPedidosTray.tsx`. Nenhuma lógica de código alterada — únicas escritas: entrada no CHANGELOG (esta) e set_env (não é arquivo de código).
- Leitura integral na árvore: tray_pedidos_importar.js (1476 linhas), tray.ts (529 linhas), ImportarPedidosTray.tsx (525 linhas) — todos íntegros, sem sinais de quebra ou corrupção.
- Comparação byte-a-byte com o GitHub main NÃO executável (repo privado; raw devolve 404) — ressalva registrada conforme padrão das rodadas anteriores (v0.0.722 e seguintes). Verificação feita por leitura integral + casamento front↔back + backend vivo + QA. Nenhum arquivo precisou ser trazido do GitHub.
- Coerência front↔back conferida: o serviço `importarPedidosTray` (tray.ts) faz POST `/backend/v1/tray/pedidos/importar` com `{ empresa_id, pagina, data_inicio, execucao_id, pedido_ids?, ignorar_ids?, reimportar_cancelados?, confirmar: true }` — exatamente o corpo que o hook espera (tray_pedidos_importar.js, lerCorpo + validações). O modo conferência (`conferir_venda_ids`, usado por `pedidosQueNaoPodemFaturar`) também casa com o hook (`modoConferir`), inclusive sem exigir admin/confirmar/execucao_id. O componente ImportarPedidosTray.tsx consome apenas `importarPedidosTray`, `previaDesfazerPedidosTray`, `desfazerPedidosTray` e `mensagemErroTray` de tray.ts, e o laço de paginação respeita `pagina_concluida`/`proxima_pagina` devolvidos pelo hook. Campos das interfaces (`LoteImportacaoTray`, `PedidoImportadoTray`, `PedidoIgnoradoTray`) batem 1:1 com a resposta `c.json(200, ...)` do hook.
- Coleções usadas pelo hook confirmadas no schema vivo (src/lib/pocketbase/schema.json): empresas, perfis_acesso, usuarios, usuarios_empresas, unidades_medida, clientes, vendas, vendas_itens, master_impersonacoes, tray_contas, produtos_precos_empresa, produtos_vinculos_anuncios, municipios_ibge.
- `.env`/`set_env`: `VITE_POCKETBASE_URL` reafirmada em shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — regressão shrd03 é padrão da sincronização GitHub→Skip (lições v0.0.694/v0.0.800); set_env é a fonte viva, escrita direta em .env é bloqueada.
- deploy_backend reimplanta o hook; rota POST /backend/v1/tray/pedidos/importar confirmada no backend vivo (list_backend_functions, hook tray_pedidos_importar) e logs (min_level=error) sem erro de inicialização novo. Nenhuma rota chamada, nenhum dado alterado, nenhuma migration rodada (regra da rodada; cadeia viva até 0180).
- Hook já continha marcas de recarga no cabeçalho (linha 5: `[recarga v0.0.749]`, `[recarga v0.0.702]`, `[recarga: 2026-12-01 rodada 0167-vendas-separacao]`) — NÃO reescrito, conforme regra da rodada.

## [recarga 2026-12-08 — rodada de conferência/integração Tray + Mercado Livre (8 arquivos)]

- Rodada de conferência/integração dos arquivos `pocketbase/hooks/tray_pedidos_importar.js`, `pocketbase/hooks/tray_automacao.js`, `pocketbase/hooks/mercadolivre_pedidos_situacao.js`, `src/services/tray.ts`, `src/services/devolucoes.ts`, `src/services/vendas.ts`, `src/components/tray/FaturarPedidosTray.tsx` e `src/components/tray/NotasFiscaisTray.tsx`. Nenhuma lógica de código alterada — únicas escritas: entrada no CHANGELOG (esta) e marca de recarga no hook do Mercado Livre.
- Leitura integral na árvore: tray_pedidos_importar.js (1440 linhas), tray_automacao.js (893 linhas), mercadolivre_pedidos_situacao.js (622 linhas), tray.ts (525 linhas), devolucoes.ts (593 linhas), vendas.ts (1056 linhas), FaturarPedidosTray.tsx (871 linhas), NotasFiscaisTray.tsx (843 linhas) — todos íntegros, sem sinais de quebra ou corrupção.
- Comparação byte-a-byte com o GitHub main NÃO executável (repo privado; raw devolve 404) — ressalva registrada conforme padrão das rodadas anteriores (v0.0.722). Verificação feita por leitura integral + consistência front↔back (payloads/rotas/coleções coerentes entre os 8 arquivos). Nenhum arquivo precisou ser trazido do GitHub.
- Marca de recarga aplicada somente em `mercadolivre_pedidos_situacao.js` (`[recarga 2026-12-08]`, linha 5 — padrão v0.0.641, hook sem marca não carrega no empacotamento); `tray_pedidos_importar.js` e `tray_automacao.js` já tinham suas marcas no cabeçalho e NÃO foram reescritos.
- `.env`/`set_env`: `VITE_POCKETBASE_URL` reafirmada em shrd00 (https://erp-de-gestao-comercial-24560.shrd00.internal.goskip.dev) — regressão shrd03 é padrão da sincronização GitHub→Skip (lições v0.0.694/v0.0.800); set_env é a fonte viva, escrita direta em .env é bloqueada.
- Deploy_backend reimplanta os 3 hooks; rotas conferidas no backend vivo (list_backend_functions) e logs checados para erro de inicialização novo. Nenhuma rota chamada, nenhum dado alterado, nenhuma migration rodada (regra da rodada).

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
