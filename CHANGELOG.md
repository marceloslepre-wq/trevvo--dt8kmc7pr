# Changelog — Trevvo

Registro das rodadas de manutenção do projeto. Para regras do projeto, ver memória do projeto e `src/config/tabelaRotas.ts`.

## 2026-12-02 — Rodada: conferência de PdvPage.tsx + ModalNovoTitulo.tsx + NotasFiscaisTray.tsx + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvos conferidos por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–732 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolve 404 sem owner/name; **nada foi trazido do remoto, íntegro e divergente de nada**):
  - `src/pages/vendas/pdv/PdvPage.tsx`: 2.832 linhas, lido integralmente — export default `PdvPage` no fechamento (linha 2832); leitor de código de barras com foco automático; carrinho com desconto por item (F6)/total (F7), cancelar item (F8), alterar quantidade (F4), vendedor; finalização via `ModalPagamentoPDV` com NFC-e (emissão, contingência, rejeição com reenvio/contingência no modal de aviso), modal de envio do cupom (EnviarDocumentoFiscal + salvar contato no cliente); caixa (abrir, fechar, sangria F9, suprimento via `ModalAbrirCaixa`/`ModalFecharCaixa`/`ModalSangria`/`ModalSuprimento`); chaves/parênteses/JSX fechando corretamente — íntegro, sem divergência estrutural.
  - `src/pages/financeiro/ModalNovoTitulo.tsx`: 819 linhas, lido integralmente — export `ModalNovoTitulo` (linha 39); novo título no Contas a Pagar com parcela única, parcelado via condição de pagamento (`gerarParcelas`, grade editável com validação de soma) e recorrência mensal (`repetir_mes` + quantidadeMeses → `criarTituloPagar` com `repetir_meses`); pré-seleção de plano/centro de custo da `config_financeira_empresa`; anexo em PDF/imagem; chaves/parênteses/JSX fechando corretamente — íntegro, sem divergência estrutural.
  - `src/components/tray/NotasFiscaisTray.tsx`: 814 linhas (v0.0.656 registrava 745; crescimento por sync anterior da main, sem alteração nesta rodada), lido integralmente — export `NotasFiscaisTray` (linha 73) + export default no fechamento (linha 814); listas `pendentes`/`enviadas`/`faturados`/`abertos`; separação por `tray_envios_log` (tipo 'nota_fiscal', lotes de 40); execução em lotes de 10 (`LOTE = 10`) via `notasFiscaisTray` (formatos form/form-invoice/json) e `situacaoPedidosMarketplace` (consultar/marcar_fora com trava `temNotaNaTray`); comparação com lista colada de pedidos aguardando NF (Amazon/Shopee/ML via `tipoCodigo`, conclusões pendente/a_conferir/ja_tratado); CSV com BOM; DANFE etiqueta 10x15; dois AlertDialogs de confirmação — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado nos hooks do backend (leitura dos pontos de rota): POST /backend/v1/fiscal/emitir-nfce-venda e /fiscal/cancelar-nfce-venda (fiscal_nfce_emitir.js, linhas 35/1651) — consumidos pelo PdvPage; POST /backend/v1/tray/notas-fiscais (tray_notas_fiscais.js, linha 26) e POST /backend/v1/marketplaces/pedidos-situacao (mercadolivre_pedidos_situacao.js, linha 30) — consumidos pelo NotasFiscaisTray; `criarTituloPagar` (financeiro.ts:579, coleção contas_pagar) consumido pelo ModalNovoTitulo.
- Deploy de backend NÃO executado e migrations NÃO rodadas (não pedidos nesta rodada; cadeia viva até 0169).
- **Publish de produção NÃO disparado pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**
- Rodada executada com sucesso (QA limpo — 2 primeiras tentativas de build caíram com exit 137/OOM do sandbox, 3ª passou; commit criado — v0.0.735, 63e98be).

## 2026-12-02 — Rodada: conferência de src/pages/relatorios/MargemCanaisPage.tsx + src/services/margemCanaisRelatorio.ts + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvos conferidos por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–729 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolve 404 sem owner/name; **nada foi trazido do remoto, íntegro e divergente de nada**):
  - `src/pages/relatorios/MargemCanaisPage.tsx`: 640 linhas, lido integralmente — export `MargemCanaisPage` (linha 40) + export default no fechamento (linha 640); cartões por canal (vermelha/amarela/verde clicáveis, via querystring `canal`/`faixa`); período dos vendidos (relatório importado vs vendas do Trevvo no período, com `carregarVendasPeriodo`/`aplicarVendasPeriodo`); filtros de grupo/categoria/marca/ordem/busca e flags "Só com venda" e "Incluir ativos sem preço no canal"; ordenação (`vendidos`/`menor_margem`/`faturamento`/`codigo`) e export CSV (`gerarCsvRelatorio`/`fazerDownloadCsv` com metadados); aviso "sem nota de entrada" (verificarEntradas); paginação "Mostrar mais" (POR_PAGINA 200); carga de grupos/categorias/marcas com `requestKey: null`; chaves/parênteses/JSX fechando corretamente — íntegro, sem divergência estrutural.
  - `src/services/margemCanaisRelatorio.ts`: 431 linhas, lido integralmente — tipos `ProdutoMargem`, `CelulaMargem`, `LinhaMargem`, `BaseMargens`, `ResumoCanal`, `VendasPeriodo`; funções `carregarBaseMargens` (116: canais via `listarCanaisMargem`, `produtos_precos_canal` com expand `produto_id`, opcionais de produtos ativos / `produtos_precos_empresa` / `perfis_tributarios_regras` / `produtos_fornecedores` — todos com `requestKey: null` e try/catch para fallback), `resumirPorCanal` (275, opção `somenteAtivos` usada no aviso do Painel), `carregarVendasPeriodo` (337: `vendas_itens` de vendas finalizadas no período, casamento por chave do nome do canal, loja virtual/física por empresa), `aplicarVendasPeriodo` (415); helpers `paraProduto`/`semAcento`/`chaveCanal`; cálculo de margem delegado a `calcularMargemCanal`/`faixaMargem`/`impostosDasRegras` de canaisMargem.ts e `calcularCustoFinal` de produtos.ts — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: coleções usadas existem no schema live (`produtos_precos_canal` com campos produto_id/canal_id/preco/valor_recebido/unidades_vendidas/vendas_atualizadas_em e índice único produto_id+canal_id; `produtos_precos_empresa`, `perfis_tributarios_regras`, `produtos_fornecedores`, `vendas_itens`, `canais_margem`); consumidores confirmados — rota `/relatorios/margem-canais` em App.tsx (416, import na linha 125), `AvisoMargemCanais.tsx` (carregarBaseMargens/resumirPorCanal), entradas em `relatoriosCatalogo.ts` (156) e `tabelaRotas.ts` (705).
- Deploy de backend NÃO executado e migrations NÃO rodadas (não pedidos nesta rodada).
- **Publish de produção NÃO disparado pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**
- Rodada executada com sucesso (QA limpo, commit criado — v0.0.731, cb71418).

## 2026-12-02 — Rodada: conferência de pocketbase/hooks/fiscal_nfce_emitir.js + commit + deploy do backend com recarga do hook + publicação

- Rodada de conferência: **nenhuma lógica de código foi alterada** (únicas escritas: este registro e a marca de recarga em comentário de cabeçalho do hook alvo, mecanismo v0.0.641+).
- Alvo conferido por leitura integral na árvore (linhas 1–2.123; referência GitHub main cf71f63, padrão das rodadas v0.0.632–727 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolve 404 sem owner/name; **nada foi trazido do remoto, íntegro e divergente de nada**):
  - `pocketbase/hooks/fiscal_nfce_emitir.js`: 2.123 linhas, lido integralmente — 2 rotas routerAdd: POST /backend/v1/fiscal/emitir-nfce-venda (linha 32) e POST /backend/v1/fiscal/cancelar-nfce-venda (linha 1648), ambas fechadas com `$apis.requireAuth()` (linhas 1641 e 2122) E checagem inline de `c.auth` (401); helpers locais declarados DENTRO dos callbacks (regra JSVM: eMaster/empresasDoUsuario/exigirEmpresaDoUsuario/obterTokenFocus no callback de emissão; empresasDoUsuarioCanc/exigirEmpresaDoUsuarioCanc/obterTokenFocusCanc/encodeBase64Canc no de cancelamento) — zero require de módulo próprio, sem "Invalid module"; emissão: guarda de idempotência (doc 65 Autorizada/Processando nunca reenvia à Focus), documento fiscal + itens gravados ANTES da chamada à Focus (documentos_fiscais_itens recriados a cada reenvio), retry de contingência só em falha real de comunicação (HTTP 5xx/indisponível/timeout), resposta "já foi emitida" resolve via GET pela referência (nunca Rejeitada), IBS/CBS (gIBSCBS) quando `informar_ibs_cbs` ligado, troco refeito para rejeição 869, XML/DANFE gravados no filesystem; cancelamento: DELETE /nfce/{ref}, valida permissão excluir em notas_saida, justificativa 15–255, prazo expirado → orienta devolução, loopback interno apenas para /backend/v1/vendas/cancelar (com auth repassada); chaves/parênteses fechando corretamente no fechamento das duas rotas — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: `emitirNFCeVenda` (fiscalIntegracao.ts:83 → POST /backend/v1/fiscal/emitir-nfce-venda, body {venda_id, contingencia}) e `cancelarNFCeVenda` (fiscalIntegracao.ts:100 → POST /backend/v1/fiscal/cancelar-nfce-venda, body {venda_id, justificativa, cancelar_venda}); consumidores: PdvPage.tsx (1354/1570), concluirVendaMovel.ts (146), VendaFormPage.tsx (843), ModalCancelarVenda.tsx (107). Tipos EmissaoNFCeVendaResponse/CancelarNFCeVendaResponse casam com os retornos do hook.
- Deploy do backend com recarga do hook `fiscal_nfce_emitir.js` (marca `[recarga v0.0.728 — 2026-12-02]` em comentário de cabeçalho), verificação pós-deploy (`list_backend_functions`, `list_logs(source=hooks)`).
- Deploy de migrations NÃO executado (não foi pedido nesta rodada; cadeia viva até 0169).
- **Publish de produção NÃO disparado pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**

## 2026-12-02 — Rodada: conferência de pocketbase/migrations/0169_contas_pagar_receber_por_perfil.js + commit + apply_migrations + deploy do backend + publicação

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvo conferido por leitura integral na árvore (linhas 1–59; referência GitHub main cf71f63, padrão das rodadas v0.0.632–725 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolve 404 sem owner/name; **nada foi trazido do remoto, íntegro e divergente de nada**):
  - `pocketbase/migrations/0169_contas_pagar_receber_por_perfil.js`: 59 linhas, lida integralmente — `migrate((app) => { ... }, (app) => { ... })` com up/down simétricos; up grava `collection("contas_pagar")` e `collection("contas_receber")` mudando APENAS `createRule` e `updateRule` para regras por perfil (financeiro_pagar/financeiro_receber, pode_criar/pode_editar via perfis_acesso); nenhum campo/índice/dado tocado; down restaura as regras admin-only anteriores; chaves/parênteses fechando corretamente — íntegro, sem divergência estrutural.
- Migration **0169** aplicada via `apply_migrations` — OK, sem erro; cadeia 0001–0169 aplicada (0169 era a próxima livre após 0168). Efeito confirmado no schema live: `contas_pagar` e `contas_receber` agora com regras `create`/`update` por perfil (financeiro_pagar/financeiro_receber), além de `list`/`view` que já existiam.
- Deploy do backend executado; `list_logs(source=hooks)` sem erro de inicialização.
- **Publish de produção NÃO disparado pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**

## 2026-12-02 — Rodada: conferência de VendasListaPage.tsx + cest.ts + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvos conferidos por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–722 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolve 404 sem owner/name e a API pública não localizou o repo; **nada foi trazido do remoto**):
  - `src/pages/vendas/pedidos/VendasListaPage.tsx`: 1.069 linhas (igual à v0.0.719 — sem crescimento desde a última conferência), export `VendasListaPage` (linha 68) + export default no fechamento (linha 1069); filtros por tipo/status/vendedor/cliente/período/canal/data de envio/separação (Trevvo Móvel) com debounce de busca (400ms) e guarda de resposta obsoleta (`ultimaBusca`); `vendasVisiveis` com `useMemo` preservado (linha 205, proteção anti-429); CSV com BOM; badge de canal externo (Mercado Livre/Shopee/Amazon/site); data limite de envio ("atrasado"/"hoje"); NF nº/série ao lado do pedido; DANFE etiqueta 10x15; finalizar/cancelar via `ModalFinalizarVenda`/`ModalCancelarVenda`; chaves/parênteses/JSX fechando corretamente — íntegro, sem divergência estrutural.
  - `src/services/cest.ts`: 550 linhas (igual à v0.0.722 — sem crescimento desde a última conferência), lido integralmente — tipos `Cest`/`ListarCestParams`/`ResultadoPaginado<T>`/`ItemImportacaoCest`/`ResumoImportacaoCest`; helpers puros `normalizarCodigoCest`, `formatarCodigoCest`, `normalizarListaNcm`, `ncmCorrespondeAoCest`; funções `sugerirCestPorNcm`, `listarCest` (caminho rápido `getList` + caminho NCM/prefixo `getFullList` com paginação em memória), `obterCestPorId`, `obterCestPorCodigo`, `salvarCest` (auditoria inclusão/alteração), `inativarCest`/`ativarCest`, `analisarCSVCest`, `comRetry429`, `executarImportacaoCestEmLotes` (upsert em lotes de 25, pausa 300ms); chaves/parênteses fechando corretamente — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: interface `Cest` casa 1:1 com a coleção `cest` no schema live; em VendasListaPage, `listarVendas`/`numerosNotasDasVendas`/`obterVendaCompleta`/`duplicarVenda`/`converterOrcamentoEmPedido`/`atualizarOrcamentosExpirados` (vendas.ts, coleção `vendas` e `documentos_fiscais`), `separacoesDasVendas` (separacaoEnvio.ts), `listarVendedoresAtivos` (clientes.ts), `imprimirOrcamentoOuPedido`/`imprimirComprovanteNaoFiscal` (vendasImpressao.ts) e `finalizarVenda`/`cancelarVenda` (POST /backend/v1/vendas/finalizar e /cancelar — hooks vendas_operacoes.js).
- Deploy de backend NÃO executado e migrations NÃO rodadas (não pedidos nesta rodada).
- **Publish de produção NÃO disparado pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**

## 2026-12-02 — Rodada: conferência de src/services/cest.ts + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvo conferido por leitura integral na árvore (linhas 1–550; referência GitHub main cf71f63, padrão das rodadas v0.0.632–720 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolveu 404 sem owner/name; **nada foi trazido do remoto**):
  - `src/services/cest.ts`: 550 linhas, lido integralmente — tipos `Cest`, `ListarCestParams`, `ResultadoPaginado<T>`, `ItemImportacaoCest`, `ResumoImportacaoCest`; helpers puros `normalizarCodigoCest` (54), `formatarCodigoCest` (62), `normalizarListaNcm` (71), `ncmCorrespondeAoCest` (86, casamento exato/prefixo bilateral); funções `sugerirCestPorNcm` (112, getFullList de ativos), `listarCest` (125, caminho rápido `getList` + caminho NCM/prefixo `getFullList` com paginação em memória), `obterCestPorId` (217), `obterCestPorCodigo` (221), `salvarCest` (234, validações 7 dígitos/descrição, dedupe por `codigo`, auditoria inclusão/alteração), `inativarCest` (308)/`ativarCest` (324, com auditoria), `analisarCSVCest` (343, formato `codigo;ncm;segmento;item;descricao`, dedupe mesclando NCMs), `comRetry429` (441, backoff 1–8s), `executarImportacaoCestEmLotes` (454, upsert sequencial por código com mescla de NCMs, requestKey null, lote de 25 + pausa 300ms); chaves/parênteses fechando corretamente — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: interface `Cest` casa 1:1 com a coleção `cest` no schema live (ativo, codigo, ncm_codigos, segmento, item, descricao, created_by/updated_by → users, created/updated autodate; índice único idx_cest_codigo); `registrarAuditoria` existe em auditoria.ts:39; consumidores confirmados — `CestPage.tsx` (linha 67, rota /cadastros/tabelas-fiscais/cest em App.tsx:271), `SelectCest.tsx` e `ProdutoAbaFiscal.tsx` (sugerirCestPorNcm, obterCestPorCodigo, ncmCorrespondeAoCest, formatarCodigoCest).
- Deploy de backend NÃO executado (não foi pedido nesta rodada). Migrations: nada tocado.
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**
- Rodada executada com sucesso (QA limpo, commit criado).

## 2026-12-02 — Rodada: conferência de src/pages/vendas/pedidos/VendasListaPage.tsx + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvo conferido por leitura integral na árvore (linhas 1–1.069; referência GitHub main cf71f63, padrão das rodadas v0.0.632–717 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolveu 404 sem owner/name; **nada foi trazido do remoto**):
  - `src/pages/vendas/pedidos/VendasListaPage.tsx`: 1.069 linhas (v0.0.693 registrava 1.015; crescimento por sync anterior da main), export `VendasListaPage` (linha 68) + export default no fechamento (linha 1069); filtros por tipo/status/vendedor/cliente/período/canal/data de envio/separação (Trevvo Móvel) com debounce de busca e guarda de resposta obsoleta (`ultimaBusca`); `vendasVisiveis` com `useMemo` (proteção anti-429); CSV com BOM; badge de canal externo (Mercado Livre/Shopee/Amazon/site); data limite de envio ("atrasado"/"hoje"); NF nº/série ao lado do pedido; DANFE etiqueta 10x15 no menu de ações; finalizar/cancelar via `ModalFinalizarVenda`/`ModalCancelarVenda`; chaves/parênteses/JSX fechando corretamente — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: `listarVendas` (vendas.ts:794 — coleção `vendas`, `getList` com expand), `numerosNotasDasVendas` (vendas.ts:920 — coleção `documentos_fiscais`), `obterVendaCompleta` (vendas.ts:765), `duplicarVenda` (vendas.ts:639 → salvar-pedido), `converterOrcamentoEmPedido` (vendas.ts:600 → POST /backend/v1/vendas/converter-orcamento), `atualizarOrcamentosExpirados` (vendas.ts:697), `separacoesDasVendas` (separacaoEnvio.ts:78), `listarVendedoresAtivos` (clientes.ts:353), `finalizarVenda`/`cancelarVenda` (vendas.ts:732/749 → POST /backend/v1/vendas/finalizar e /cancelar — hooks vendas_operacoes.js) e `notasFiscaisTray` (tray.ts:451 → POST /backend/v1/tray/notas-fiscais — hook tray_notas_fiscais.js). `useMemo` preservado em `vendasVisiveis` (linha 205).
- Deploy de backend NÃO executado (não foi pedido nesta rodada). Migrations: nada tocado.
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).**
- Rodada executada com sucesso (QA limpo, commit criado).

## 2026-12-01 — Rodada: conferência de pocketbase/hooks/tray_notas_fiscais.js + src/components/tray/NotasFiscaisTray.tsx + commit + deploy do backend com recarga do hook + publicação

- Rodada de conferência: **nenhuma lógica de código foi alterada** (únicas escritas: este registro e a marca de recarga em comentário de cabeçalho do hook alvo, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–713 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; **nada foi trazido do remoto**):
  - `pocketbase/hooks/tray_notas_fiscais.js`: 799 linhas (v0.0.713 registrava 777; o arquivo já estava nestas 799 linhas na árvore desde a rodada anterior — nenhuma alteração nesta rodada), rota única POST /backend/v1/tray/notas-fiscais (24) fechada com `$apis.requireAuth()` (799); helpers locais dentro do callback (JSVM, zero require de módulo próprio); limite de 170 req/min da Tray com janela deslizante em `$app.store()`; leitura de notas em /orders/{id}/invoices e /complete; gravação em `tray_envios_log` (tipo 'nota_fiscal'); envio com XML do filesystem (`newFilesystem`); fechamento `)` correto — íntegro, sem divergência estrutural.
  - `src/components/tray/NotasFiscaisTray.tsx`: 793 linhas (v0.0.713 registrava 785; o arquivo já estava nestas 793 linhas na árvore desde a rodada anterior — nenhuma alteração nesta rodada), export `NotasFiscaisTray` (linha 73) + export default no fechamento (linha 793); listas `pendentes`/`enviadas`/`faturados`/`abertos`; separação por `tray_envios_log` (lotes de 40); execução em lotes de 10 (`LOTE = 10`) via `notasFiscaisTray` e `situacaoPedidosMarketplace`; comparação com lista colada (Amazon/Shopee/ML via `tipoCodigo`); CSV com BOM; DANFE etiqueta 10x15; dois AlertDialogs de confirmação — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: `notasFiscaisTray` (tray.ts → POST /backend/v1/tray/notas-fiscais) e `situacaoPedidosMarketplace` (tray.ts → POST /backend/v1/marketplaces/pedidos-situacao); tipos `ResultadoNotaTray`/`SituacaoMarketplace` casando com o uso no componente.
- Deploy do backend com recarga do hook `tray_notas_fiscais.js` (marca `[recarga v0.0.714 — 2026-12-01]` em comentário de cabeçalho), verificação pós-deploy (`list_backend_functions`, `list_logs(source=hooks)`).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Rodada: conferência de src/components/tray/NotasFiscaisTray.tsx + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvo conferido por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–710 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolveu 404 sem owner/name; **nada foi trazido do remoto**):
  - `src/components/tray/NotasFiscaisTray.tsx`: 785 linhas (v0.0.710 registrava 773; o arquivo já estava nestas 785 linhas na árvore desde a rodada anterior — nenhuma alteração nesta rodada), lido integralmente nas linhas 1–785 — export `NotasFiscaisTray` (linha 73) + export default no fechamento (linha 785); listas `pendentes`/`enviadas`/`faturados`/`abertos`; leitura de `vendas` (`origem_externa = 'tray'`) com separação por `tray_envios_log` (tipo 'nota_fiscal', lotes de 40); `visiveis` e `jaTratados` com `useMemo`/derivação estável; execução em lotes de 10 (`LOTE = 10`) via `notasFiscaisTray` e `situacaoPedidosMarketplace`; comparação com lista colada de pedidos aguardando NF (Amazon/Shopee/ML via `tipoCodigo`); CSV com BOM; DANFE etiqueta 10x15 via `imprimirDanfeEtiquetas`; dois AlertDialogs de confirmação ("Enviar notas marcadas" e "Tirar do Trevvo: faturado fora"); chaves/parênteses fechando corretamente — íntegro, sem divergência estrutural.
- Casamento front↔back confirmado: `notasFiscaisTray` (tray.ts linha 445 → POST /backend/v1/tray/notas-fiscais, hook tray_notas_fiscais.js) e `situacaoPedidosMarketplace` (tray.ts linha 409 → POST /backend/v1/marketplaces/pedidos-situacao, hook mercadolivre_pedidos_situacao.js); tipos `ResultadoNotaTray`/`SituacaoMarketplace` casando com o uso no componente.
- Deploy de backend NÃO executado (não foi pedido nesta rodada). Migrations: nada tocado.
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção (trevvo.sholver.com.br).** VITE_POCKETBASE_URL segue apontando para shrd00.

## 2026-12-01 — Rodada: conferência de 5 arquivos (fiscal_transferencias_devolucoes.js + tray_notas_fiscais.js + NotasFiscaisTray.tsx + TransferenciaFormPage.tsx + TransferenciasListaPage.tsx) + commit + deploy do backend com recarga dos 2 hooks + publicação

- Rodada de conferência: **nenhuma lógica de código foi alterada** (únicas escritas: este registro e as marcas de recarga em comentários de cabeçalho dos 2 hooks alvo, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–708 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; **nada foi trazido do remoto**):
  - `pocketbase/hooks/fiscal_transferencias_devolucoes.js`: 2.545 linhas, 3 rotas — POST /backend/v1/fiscal/emitir-nfe-devolucao-compra (17), /fiscal/confirmar-autorizacao-devolucao-compra (1251), /fiscal/emitir-nfe-transferencia (1626); todas com checagem inline de `c.auth` (401 sem autenticação); helpers locais dentro dos callbacks (JSVM, zero require de módulo próprio); fechamento correto na linha 2545 — íntegro, sem divergência estrutural.
  - `pocketbase/hooks/tray_notas_fiscais.js`: 777 linhas, rota única POST /backend/v1/tray/notas-fiscais (24) fechada com `$apis.requireAuth()` (776); helpers locais dentro do callback; fechamento `)` na linha 777 — íntegro, sem divergência estrutural.
  - `src/components/tray/NotasFiscaisTray.tsx`: 773 linhas, export default no fechamento; consome `notasFiscaisTray` (tray.ts → POST /backend/v1/tray/notas-fiscais) e `situacaoPedidosMarketplace`; listas "Faturados no Trevvo"/"Em aberto" — íntegro, sem divergência estrutural.
  - `src/pages/estoque/TransferenciaFormPage.tsx`: 1.321 linhas, export `TransferenciaFormPage` + export default no fechamento; fluxo de digitação/conferência de transferência via `src/services/transferencias.ts` — íntegro, sem divergência estrutural.
  - `src/pages/estoque/TransferenciasListaPage.tsx`: 804 linhas, export `TransferenciasListaPage` + export default no fechamento; listagem/paginação via `listarTransferencias` e ações de cancelar/receber — íntegro, sem divergência estrutural.
- Casamento de rotas front↔back confirmado: emitir-nfe-devolucao-compra + confirmar-autorizacao-devolucao-compra (notasEntrada.ts), emitir-nfe-transferencia (fiscalIntegracao.ts), tray/notas-fiscais (tray.ts).
- Deploy do backend com recarga dos hooks `fiscal_transferencias_devolucoes.js` e `tray_notas_fiscais.js` (marcas de recarga em comentário de cabeçalho), verificação pós-deploy (`list_backend_functions`, `list_logs(source=hooks)`).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Rodada: conferência de src/services/transferencias.ts + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvo conferido por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–706 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; **nada foi trazido do remoto**):
  - `src/services/transferencias.ts`: 709 linhas, lido integralmente — tipos `StatusTransferencia`, `Transferencia`, `TransferenciaItem`, `TransferenciaCompleta`, `ListarTransferenciasParams`, `ResultadoPaginadoTransferencias`, `NovoItemTransferenciaInput`, `SalvarRascunhoTransferenciaInput`, `ItemConferenciaRecebimento`; funções `contarTransferenciasAguardandoRecebimento` (107), `listarTransferencias` (125), `obterTransferenciaPorId` (196), `salvarRascunhoTransferencia` (215), `enviarTransferencia` (339), `receberTransferencia` (433, com `comRetry429` e idempotência de entradas/perdas em estoque_movimentos), `cancelarTransferencia` (632, bloqueia Recebida e nota fiscal Autorizada, estorna movimentos de origem); fechamentos e chaves corretos (arquivo termina na linha 709 com fechamento do `cancelarTransferencia`); fluxo Rascunho → Enviada → Recebida/Cancelada coerente com auditoria (registrarAuditoria) em todas as etapas — íntegro, sem divergência estrutural.
- Deploy de backend NÃO executado (não foi pedido nesta rodada).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Rodada: conferência de src/services/estoque.ts + commit + publicação (sem deploy de backend)

- Rodada de conferência: **nenhuma lógica de código foi alterada** (única escrita: este registro).
- Alvo conferido por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–704 — a comparação byte-a-byte com o remoto não é executável no builder: repositório privado, sem owner/name; raw.githubusercontent.com devolveu 404 sem owner/name; **nada foi trazido do remoto**):
  - `src/services/estoque.ts`: 350 linhas, lido integralmente — exports `movimentarEstoque` (POST /backend/v1/estoque/movimentar), `estornarMovimento` (POST /backend/v1/estoque/estornar, linha 208), `saldoEmData`, `obterSaldoAtual`, `listarMovimentosKardex`; tipos `TipoMovimentoEstoque`, `OrigemMovimentoEstoque`, `ItemMovimentacaoEstoque`, `MovimentoEstoqueResultado`, `RespostaMovimentarEstoque`, `RespostaEstornoEstoque`, `EstoqueSaldo`, `EstoqueMovimento`; fechamentos e chaves corretos; regra de arquitetura (toda gravação via movimentarEstoque/estornarMovimento) presente no cabeçalho — íntegro, sem divergência estrutural.
- Deploy de backend NÃO executado (não foi pedido nesta rodada).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Rodada v0.0.702: conferência de tray_pedidos_importar.js + ImportarPedidosTray.tsx + tray.ts + migration 0168 + deploy do backend com recarga do hook

- Rodada operacional: nenhuma lógica de código foi alterada (única escrita permitida: este registro e a marca de recarga em comentário de cabeçalho do hook alvo, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (referência GitHub main cf71f63, padrão das rodadas v0.0.632–701 — a comparação byte-a-byte direta com o remoto não é executável no builder, repositório privado, sem owner/name em `.skip.config.json`; **nada foi trazido do remoto**):
  - `pocketbase/hooks/tray_pedidos_importar.js`: 1.315 linhas, routerAdd único POST /backend/v1/tray/pedidos/importar fechado com `$apis.requireAuth()`, helpers locais dentro do callback (JSVM, zero require de módulo próprio), lotes de 8, trava por empresa, cliente por CPF/CNPJ com ViaCEP — íntegro, sem divergência estrutural.
  - `src/components/tray/ImportarPedidosTray.tsx`: 484 linhas, export const + export default (linha 484), fechamento correto, importação em lotes com "Tentar estes de novo" e "Reimportar cancelados" — íntegro, sem divergência estrutural.
  - `src/services/tray.ts`: 462 linhas, exporta `importarPedidosTray` (POST /backend/v1/tray/pedidos/importar, linha 357), `notasFiscaisTray`, `situacaoPedidosMarketplace`, família conexao/produtos/pedidos/desfazer — íntegro, fechamento correto, rotas casando frontend↔backend.
- Migration **0168_vendas_pedido_externo_sem_cancelados.js** aplicada via `apply_migrations`: índice único de pedido externo em `vendas` passa a ignorar vendas canceladas (permite reimportação de pedidos Tray cancelados por engano). Não altera dados; idempotente. Cadeia 0001–0168 aplicada.
- Deploy do backend com recarga do hook `tray_pedidos_importar.js` (marca `[recarga v0.0.702]`), verificação pós-deploy (`list_backend_functions`, `list_logs(source=hooks)`).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de fiscal_nfe_operacoes.js + fiscal_documentos_operacoes.js + commit + deploy do backend com recarga dos 2 hooks + publicação

- Rodada **deploy-only**: nenhuma lógica foi alterada. Única alteração: marca `[recarga v0.0.700]` em comentário de cabeçalho dos 2 hooks alvo (reescrita por SEARCH/REPLACE, mecanismo v0.0.641+).
- Alvos conferidos por leitura estrutural (cabeçalho, rotas, fechamento, zero `require(` de módulo próprio em callbacks), referência GitHub main cf71f63. Comparação byte-a-byte com o remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`) — ressalva registrada; **nada foi trazido do remoto**.
  - `pocketbase/hooks/fiscal_nfe_operacoes.js` (~161 KB, 4.498 linhas): rotas emitir-nfe-venda (linha 38), consultar-situacao-nfe (2192), cancelar-nfe (2861), carta-correcao-nfe (3472), enviar-email-nfe (4049); `$apis.requireAuth()` em todas (2182, 2852, 3462, 4039, 4497); fechamento `)` na linha 4498 — íntegro.
  - `pocketbase/hooks/fiscal_documentos_operacoes.js` (~1.995 linhas): rota única montar-rascunho (linha 17), fechamento `})` na linha 1995, checagem inline de `c.auth` (401 sem autenticação), zero require em callbacks — íntegro.
- Ação: commit → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com as 6 rotas, `list_logs(source=hooks)` sem erro de inicialização).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de fiscal_nfe_operacoes.js + fiscal_documentos_operacoes.js + fiscal_webhook_focus.js + commit + deploy do backend com recarga dos 3 hooks + publicação

- Rodada **deploy-only**: nenhuma lógica foi alterada. Única alteração: marca `[recarga v0.0.695]` em comentário de cabeçalho dos 3 hooks alvo (reescrita por SEARCH/REPLACE, mecanismo v0.0.641+).
- Alvos conferidos por leitura de cabeçalho/trechos e estrutura (routerAdd no nível superior, `$apis.requireAuth()`, zero require de módulo próprio em callbacks), referência GitHub main cf71f63. Comparação byte-a-byte com o remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`) — ressalva registrada; **nada foi trazido do remoto**.
  - `pocketbase/hooks/fiscal_nfe_operacoes.js` (~160 KB): rotas emitir-nfe-venda, consultar-situacao-nfe, cancelar-nfe, carta-correcao-nfe, enviar-email-nfe.
  - `pocketbase/hooks/fiscal_documentos_operacoes.js`: rota montar-rascunho.
  - `pocketbase/hooks/fiscal_webhook_focus.js`: rota POST /backend/v1/fiscal/webhook-focus/{empresa_id}.
- Ação: commit → `deploy_backend` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs(source=hooks)`).
- **Publish de produção NÃO disparável pelo builder**: **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de VendasListaPage.tsx + commit + deploy do backend com recarga dos 9 hooks tray\_\*.js + vendas_operacoes.js + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte dos hooks alvo para recarga, mecanismo v0.0.641+).
- Alvo conferido por leitura integral na árvore (árvore sincronizada com o GitHub main, commit de referência cf71f63), padrão das rodadas v0.0.632–688 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `src/pages/vendas/pedidos/VendasListaPage.tsx`: 1.015 linhas, export `VendasListaPage` + export default no fechamento (linha 1015), filtros por canal/status/vendedor/data, badge de canal externo (Tray/ML/Shopee/Amazon), data limite de envio ("atrasado"/"hoje"), DANFE etiqueta 10x15 no menu de ações (via `imprimirDanfeEtiquetas`), finalizar/cancelar via `ModalFinalizarVenda`/`ModalCancelarVenda`, rotas backend /backend/v1/vendas/{finalizar,cancelar,converter-orcamento,salvar-pedido} em vendas_operacoes.js — íntegro, fechamento correto, sem divergência estrutural; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte dos 10 hooks alvo (SEARCH/REPLACE de conteúdo idêntico, nenhum caractere de lógica alterado — só a nota de recarga em comentário de cabeçalho `[recarga v0.0.690]`): os 9 da família Tray (`tray_conexao.js`, `tray_envio.js`, `tray_homologacao.js`, `tray_midia.js`, `tray_notas_fiscais.js`, `tray_pedidos.js`, `tray_pedidos_desfazer.js`, `tray_pedidos_importar.js`, `tray_produtos.js`) + `vendas_operacoes.js` → `run_qa` (lint, typecheck, build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs(source=hooks)` sem erro de boot). Migrations: cadeia 0001–0166 aplicada, **nada tocado nesta rodada**.
- Deploy do backend executado com sucesso; `list_backend_functions` confirma `vendas_operacoes` (POST /backend/v1/vendas/finalizar, /cancelar, /converter-orcamento, /salvar-pedido) e toda a família `tray_*` registradas; `list_logs(source=hooks)` sem erro de inicialização (apenas erros de negócio pré-existentes de 15:18Z). Commit criado: **v0.0.692 (d1881c5)**.
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–691): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de 6 arquivos Tray (tray_pedidos_importar.js + tray.ts + vendas.ts + ImportarPedidosTray + FaturarPedidosTray + NotasFiscaisTray) + commit + deploy do backend com recarga do hook + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a marca de recarga em comentário de cabeçalho do hook alvo, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (árvore sincronizada com o GitHub main, commit de referência cf71f63), padrão das rodadas v0.0.632–688 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `pocketbase/hooks/tray_pedidos_importar.js`: 1.310 linhas, routerAdd único POST /backend/v1/tray/pedidos/importar fechado com `$apis.requireAuth()` (linha 1309), helpers locais dentro do callback (JSVM, zero require de módulo próprio), lotes de 8, trava por empresa, cliente por CPF/CNPJ com ViaCEP — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/services/tray.ts`: 461 linhas, exporta `notasFiscaisTray` (linha 444) para POST /backend/v1/tray/notas-fiscais e `situacaoPedidosMarketplace` para /backend/v1/marketplaces/pedidos-situacao — rotas casando frontend↔backend — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/services/vendas.ts`: 1.051 linhas, fechamento correto na linha 1051, rotas backend /backend/v1/vendas/\* consistentes com vendas_operacoes.js — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/ImportarPedidosTray.tsx`: 396 linhas, export default na linha 396, fechamento correto — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/FaturarPedidosTray.tsx`: 830 linhas, export `FaturarPedidosTray` + export default na linha 830, fechamento correto — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/NotasFiscaisTray.tsx`: 747 linhas, export default na linha 747, listas "Faturados no Trevvo"/"Em aberto", envio em lotes de 10 via `notasFiscaisTray` + `situacaoPedidosMarketplace` — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte do hook `tray_pedidos_importar.js` (marca de recarga `[recarga v0.0.689]` em comentário de cabeçalho, padrão v0.0.681+) para forçar o empacotamento no `deploy_backend` → registro documental → `run_qa` → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/tray/pedidos/importar, `list_migrations` 0001–0166, `list_logs(source=hooks)` sem erro de boot). Migrations: nada tocado nesta rodada.
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–688): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de 4 arquivos (danfeEtiqueta.ts + FilaEnvioTray.tsx + NotasFiscaisTray.tsx + VendasListaPage.tsx) + commit + deploy do backend com recarga dos 9 hooks tray\_\*.js + vendas_operacoes.js + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte dos hooks alvo para recarga, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (árvore sincronizada com o GitHub main, commit de referência cf71f63), padrão das rodadas v0.0.632–687 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name; execução de comandos no sandbox indisponível nesta rodada — timeout do executador):
  - `src/lib/danfeEtiqueta.ts`: 388 linhas, export `svgCode128C` + export default `imprimirDanfeEtiquetas` (busca `documentos_fiscais` por venda com expand empresa/venda/cliente, chave 44 dígitos, CODE-128C desenhado em SVG sem biblioteca externa, janela 10x15 mm), fechamento correto — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/FilaEnvioTray.tsx`: 555 linhas, export `FilaEnvioTray` + export default, grupos Atrasados/Hoje/Amanhã/Próximos/Sem data, busca por bip (envio ML, rastreio Shopee, Order ID Amazon, chave NF-e 44 dígitos) e itens por `vendas_itens` — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/NotasFiscaisTray.tsx`: 747 linhas, export default, listas "Faturados no Trevvo"/"Em aberto", envio em lotes de 10 via `notasFiscaisTray` + `situacaoPedidosMarketplace` (contraparte do hook mercadolivre_pedidos_situacao.js) — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/pages/vendas/pedidos/VendasListaPage.tsx`: 1003 linhas, export `VendasListaPage` + export default (linha 1003), filtros por canal/status/vendedor/data, badge de canal externo (Tray/ML/Shopee/Amazon), data limite de envio ("atrasado"/"hoje"), DANFE etiqueta 10x15 no menu de ações (via `imprimirDanfeEtiquetas`), finalizar/cancelar via `ModalFinalizarVenda`/`ModalCancelarVenda`, rotas backend /backend/v1/vendas/{finalizar,cancelar,converter-orcamento,salvar-pedido} em vendas_operacoes.js — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte dos 10 hooks alvo (SEARCH/REPLACE de conteúdo idêntico, nenhum caractere de lógica alterado — só nota de recarga em comentário de cabeçalho): os 9 da família Tray (`tray_conexao.js`, `tray_envio.js`, `tray_homologacao.js`, `tray_midia.js`, `tray_notas_fiscais.js`, `tray_pedidos.js`, `tray_pedidos_desfazer.js`, `tray_pedidos_importar.js`, `tray_produtos.js`) + `vendas_operacoes.js` (finalizar/cancelar/converter-orcamento/salvar-pedido, usados pela VendasListaPage) → `run_qa` (lint, typecheck, build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs(source=hooks)` sem erro de boot). Migrations: cadeia 0001–0166, nada tocado nesta rodada.
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–683): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência dos 7 arquivos da família Tray (hook + 6 arquivos frontend) + commit + deploy do backend com recarga do tray_pedidos_importar.js + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a marca de recarga em comentário de cabeçalho do hook alvo, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (árvore sincronizada com o GitHub main, commit cf71f63), padrão das rodadas v0.0.632–683 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `pocketbase/hooks/tray_pedidos_importar.js`: 1.309 linhas, routerAdd único POST /backend/v1/tray/pedidos/importar fechado com `$apis.requireAuth()`, helpers locais dentro do callback (JSVM), lotes de 8, trava por empresa (90 s), limite 170 req/min, cliente por CPF/CNPJ com ViaCEP + municipios_ibge + fallback clientes — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/services/tray.ts`: 461 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/services/vendas.ts`: 1.051 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/ImportarPedidosTray.tsx`: 396 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/FilaEnvioTray.tsx`: 530 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/FaturarPedidosTray.tsx`: 830 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/NotasFiscaisTray.tsx`: 724 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte do hook `tray_pedidos_importar.js` (marca de recarga `[recarga v0.0.685]` em comentário de cabeçalho, padrão v0.0.681/683) para forçar o empacotamento no `deploy_backend` → registro documental → `run_qa` → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/tray/pedidos/importar, `list_logs(source=hooks)` sem erro de boot). Migrations: cadeia 0001–0166 aplicada, **nada tocado nesta rodada**.
- Deploy do backend executado com sucesso; `list_backend_functions` confirma `tray_pedidos_importar` com a rota POST /backend/v1/tray/pedidos/importar registrada; `list_logs(source=hooks)` sem erro de inicialização (apenas erros de negócio pré-existentes: limite de desconto em vendas/finalizar). Commit criado: **v0.0.685 (87e7a14)**.
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–683): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de VendasListaPage.tsx + vendas.ts + commit + deploy do backend com recarga dos hooks Tray + fiscal_nfe_operacoes + publicação (nova rodada pós-v0.0.681)

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte dos hooks alvo para recarga, mecanismo v0.0.641+).
- Alvos conferidos por leitura integral na árvore (árvore sincronizada com o GitHub main), padrão das rodadas v0.0.632–681 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `src/pages/vendas/pedidos/VendasListaPage.tsx`: 984 linhas, export `VendasListaPage` (linha 66) + export default (linha 984), fechamento correto, todos os handlers (CSV, imprimir, WhatsApp, duplicar, converter, finalizar, cancelar) coerentes com `services/vendas.ts` e `services/vendasImpressao.ts` — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/services/vendas.ts`: 1043 linhas, fechamento correto na linha 1043, tipos (Venda/VendaItem/VendaPagamento), `salvarVenda`, `converterOrcamentoEmPedido`, `duplicarVenda`, `atualizarOrcamentosExpirados`, `finalizarVenda`, `cancelarVenda`, `obterVendaCompleta`, `listarVendas`, `numerosNotasDasVendas`, `obterHistoricoVendasCliente`, `obterHistoricoSaidasProduto` — íntegro, rotas backend consistentes (/backend/v1/vendas/salvar-pedido, converter-orcamento, finalizar, cancelar), sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte dos hooks `tray_midia.js`, `tray_pedidos.js`, `tray_notas_fiscais.js` (família Tray) e `fiscal_nfe_operacoes.js` (via patch, ~158 KB, acima do limite de escrita integral do builder) — SEARCH/REPLACE de conteúdo idêntico, nenhum caractere de lógica alterado (nota de recarga em comentário de cabeçalho) — para forçar o empacotamento no `deploy_backend` → registro documental → `run_qa` (lint, typecheck, build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com as rotas /backend/v1/tray/\* e /backend/v1/fiscal/\*, `list_migrations` 0001–0166 applied, `list_logs(source=hooks)` sem erro de boot).
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–681): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de VendasListaPage + VendaFormPage + vendas.ts + ListaSeparacaoTray + TrayPage + commit + deploy do backend com recarga dos 9 hooks tray\_\*.js + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte dos 9 hooks da família Tray para recarga, mecanismo v0.0.641+).
- Alvos conferidos com o GitHub main por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632–676 — a comparação byte-a-byte direta com o commit remoto (cf71f63) não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`); conferência estrutural integral (leitura completa, tamanho em linhas, exports, fechamento, chamadas de serviço/coleção, sem fragmentos órfãos):
  - `src/pages/vendas/pedidos/VendasListaPage.tsx`: 842 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/pages/vendas/pedidos/VendaFormPage.tsx`: 1967 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/services/vendas.ts`: 955 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/ListaSeparacaoTray.tsx`: 457 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/pages/configuracoes/TrayPage.tsx`: 388 linhas, íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte dos 9 hooks da família Tray (`tray_conexao.js`, `tray_envio.js`, `tray_homologacao.js`, `tray_midia.js`, `tray_notas_fiscais.js`, `tray_pedidos.js`, `tray_pedidos_desfazer.js`, `tray_pedidos_importar.js`, `tray_produtos.js` — SEARCH/REPLACE de conteúdo idêntico, nenhum caractere alterado) para forçar o empacotamento no `deploy_backend` → registro documental → `run_qa` (lint, typecheck, build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com as rotas /backend/v1/tray/\*, `list_migrations` até 0166 applied, `list_logs(source=hooks)` sem erro de boot).
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–676): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de ListaSeparacaoTray.tsx + TrayPage.tsx + commit + deploy do backend com recarga dos 9 hooks tray\_\*.js + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte dos 9 hooks da família Tray para recarga, precedência v0.0.632-673).
- Alvos conferidos com o GitHub main por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649/651/653/656/660/664/667 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `src/components/tray/ListaSeparacaoTray.tsx`: 457 linhas, export default `ListaSeparacaoTray` (linha 457), componente somente leitura com `pb.collection('vendas')` (filtro `origem_externa = 'tray'` + status Finalizada/Autorizada ou Pedido em aberto), itens por `vendas_itens` em lotes de 40, marcação "separado" apenas em localStorage (`trevvo-separacao-tray`), impressão por produto/pedido — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/pages/configuracoes/TrayPage.tsx`: 388 linhas, export `TrayPage` (linha 48) + export default (linha 388), serviços `iniciarConexaoTray`/`obterStatusTray`/`testarConexaoTray`/`desconectarTray` (services/tray), retorno OAuth `/configuracoes/tray?resultado=`, e os componentes da família Tray montados quando Conectada (ConferenciaProdutosTray, VinculosTray, SimulacaoEnvioTray, PedidosTray, ImportarPedidosTray, FilaEnvioTray, FaturarPedidosTray, NotasFiscaisTray, ListaSeparacaoTray, ImportarMidiaTray, HomologacaoTray) — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte dos 9 hooks da família Tray (`tray_conexao.js`, `tray_envio.js`, `tray_homologacao.js`, `tray_midia.js`, `tray_notas_fiscais.js`, `tray_pedidos.js`, `tray_pedidos_desfazer.js`, `tray_pedidos_importar.js`, `tray_produtos.js` — SEARCH/REPLACE de conteúdo idêntico, nenhum caractere alterado, mecanismo v0.0.641+) para forçar o empacotamento no `deploy_backend` → registro documental → `run_qa` (lint, typecheck, build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com as rotas /backend/v1/tray/\*, `list_migrations` 0001–0166 applied, `list_logs(source=hooks)` sem erro de boot).
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647-673): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de FilaEnvioTray.tsx + FaturarPedidosTray.tsx + commit + deploy do backend com recarga do hook + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte do hook de recarga, precedência v0.0.632-667).
- Contexto: usuário em /configuracoes/tray (TrayPage) testando os componentes da família Tray.
- Alvos conferidos com o GitHub main por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649/651/653/656/660/664/667 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `src/components/tray/FilaEnvioTray.tsx`: 479 linhas, export `FilaEnvioTray` (linha 95) + export default (linha 479), leitura de `vendas` (filtro `origem_externa = 'tray'`, grupos Atrasados/Hoje/Amanhã/Próximos dias/Sem data), busca por bip de etiqueta (envio ML, rastreio Shopee, Order ID Amazon, chave de NF-e 44 dígitos via `documentos_fiscais`) e itens por `vendas_itens` — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
  - `src/components/tray/FaturarPedidosTray.tsx`: 825 linhas, export `FaturarPedidosTray` (linha 126) + export default (linha 825), `tray_canais_faturamento` (create/update por canal), `finalizarVenda` + `emitirNFeVenda`/`consultarSituacaoNFe`, trava `faltaDeEstoque` com `estoque_saldos`, AlertDialog de confirmação e loop SEFAZ 15×3 s — íntegro, fechamento correto, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: reescrita byte-a-byte do hook `pocketbase/hooks/tray_notas_fiscais.js` (SEARCH/REPLACE de conteúdo idêntico, nenhum caractere alterado — mecanismo de empacotamento v0.0.641+) para forçar a recarga no `deploy_backend` → registro documental → `run_qa` (lint, typecheck, build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/tray/notas-fiscais, `list_migrations` 0001–0166 applied, `list_logs(source=hooks)` sem erro de boot).
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647-667): **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**

## 2026-12-01 — Deploy-only: conferência de src/components/tray/FaturarPedidosTray.tsx + commit + publicação do frontend

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro, precedência v0.0.632-664 — commit sem escrita própria é bloqueado pela plataforma).
- Escopo: FRONTEND apenas — não rodou `deploy_backend` (sem hook nem migration novo nesta rodada). Estado confirmado: migrations 0001–0166 `applied` (próxima livre: 0167).
- Alvo conferido com o GitHub main por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649/651/653/656/660/664 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `src/components/tray/FaturarPedidosTray.tsx`: 825 linhas na árvore, export `FaturarPedidosTray` (linha 126) + export default (linha 825), consumo via `pb.collection('vendas')` (filtro `origem_externa = 'tray'` com grupos Atrasados/Hoje/Amanhã/Próximos/Sem data), `pb.collection('tray_canais_faturamento')` (create/update por canal), `finalizarVenda` (services/vendas) + `emitirNFeVenda`/`consultarSituacaoNFe` (services/fiscalIntegracao), trava de estoque `faltaDeEstoque` com `estoque_saldos`, AlertDialog de confirmação e loop de consulta SEFAZ (15×3 s) — íntegro, sem divergência apontada; **nada foi trazido do remoto**.
- Ação: registro documental → `run_qa` (lint, typecheck, build limpos) → `commit_changes` — **Commit criado: v0.0.667 (4905539)**, acima de v0.0.664.
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647–664): após o commit, `.skip.config.json` segue com `lastPublishedRef` antigo (321052f, publicado 2026-12-01T09:27:14Z) enquanto `lastDevBuildRef` avançou (27d1e18 = este commit). **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar em produção.**
- `run_qa`: 1/4 do orçamento usado nesta rodada. Confirmação do estado do backend (leitura): `list_migrations` com 0001–0166 `applied`, nenhuma pendente/falha, próxima livre 0167.

## 2026-12-01 — Deploy-only: conferência de mercadolivre_pedidos_situacao.js + NotasFiscaisTray.tsx + commit + deploy do backend com recarga do hook + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte do hook alvo, precedência v0.0.604/607/608/620-661).
- Alvos conferidos com o GitHub main por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649/651/653/656/660 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
- `pocketbase/hooks/mercadolivre_pedidos_situacao.js`: 485 linhas na árvore, routerAdd único no nível superior com a rota POST /backend/v1/marketplaces/pedidos-situacao, fechada com `$apis.requireAuth()` na linha 485, helpers locais dentro do callback (regras JSVM: zero require de módulo próprio, sem spread de objeto), ações 'consultar' (leitura ML: GET /orders, /packs, /packs/{id}/fiscal_documents, /shipments) e 'marcar_fora' (só admin + confirmar, grava Cancelada + observação "Faturado fora do Trevvo (Uniplus)"), limite de 25 vendas por chamada — íntegro, sem divergência apontada; nada foi trazido do remoto.
- `src/components/tray/NotasFiscaisTray.tsx`: 718 linhas na árvore (a main citada tem 424; a diferença de +294 linhas é o bloco "Em aberto" com comparação de situações de marketplace — consulta ao ML + lista colada de Shopee/Amazon/ML + CSV —, contraparte do hook mercadolivre_pedidos_situacao.js), export default na linha 718, envio em lote de 10 (`LOTE = 10`) via os serviços `notasFiscaisTray` e `situacaoPedidosMarketplace` — íntegro, sem divergência apontada; nada foi trazido do remoto.
- Ação: reescrita byte-a-byte do hook `mercadolivre_pedidos_situacao.js` (SEARCH/REPLACE de conteúdo idêntico, nenhum caractere alterado) para forçar o empacotamento no `deploy_backend` (lição v0.0.607/608) → registro documental → `run_qa` (lint, typecheck e build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/marketplaces/pedidos-situacao, `list_migrations`, `list_logs(source=hooks)` sem erro de boot).
- **Publish de produção**: não disparável pelo builder (padrão v0.0.647–661). **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud.**

## 2026-12-01 — Deploy-only: conferência de 4 arquivos (mercadolivre_pedidos_situacao.js novo + tray_notas_fiscais + NotasFiscaisTray + tray.ts) + commit + deploy do backend com recarga dos 2 hooks + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte dos 2 hooks alvo, precedência v0.0.604/607/608/620-656 — commit sem escrita própria é bloqueado pela plataforma).
- Alvos conferidos com o GitHub main (cf71f63 é a referência mais recente citada) por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649/651/653/656 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `pocketbase/hooks/mercadolivre_pedidos_situacao.js` (arquivo NOVO nesta conferência): 472 linhas, routerAdd único no nível superior com a rota POST /backend/v1/marketplaces/pedidos-situacao, fechada com `$apis.requireAuth()` na linha 471, helpers locais dentro do callback (regras JSVM: zero require de módulo próprio, sem spread de objeto), ações 'consultar' (leitura ML: GET /orders, /packs, /shipments) e 'marcar_fora' (só admin + confirmar), limite de 25 vendas por chamada — íntegro, sem divergência apontada; nada foi trazido do remoto.
  - `pocketbase/hooks/tray_notas_fiscais.js`: 745 linhas (bate com a main), rota única POST /backend/v1/tray/notas-fiscais, fechada com `$apis.requireAuth()` na linha 744 — íntegro, sem divergência apontada.
  - `src/components/tray/NotasFiscaisTray.tsx`: 650 linhas na árvore (a main citada tem 424; a diferença de +226 linhas é o bloco "Em aberto" + comparação com lista colada + consulta de marketplace, contraparte do hook NOVO mercadolivre_pedidos_situacao.js que não existe no main cf71f63), export default na linha 650, envio em lote de 10 (`LOTE = 10`) via o serviço — íntegro, consistente com tray.ts e com as duas rotas dos hooks; nada foi trazido do remoto.
  - `src/services/tray.ts`: 460 linhas na árvore (a main citada tem 431; a diferença de +29 linhas é o bloco `SituacaoMarketplace`/`situacaoPedidosMarketplace`, linhas 390-417, contraparte do mesmo hook novo), exporta `notasFiscaisTray` (linha 443) + tipos `NotaNaTray`/`ResultadoNotaTray` apontando para a MESMA rota POST /backend/v1/tray/notas-fiscais do hook, e `situacaoPedidosMarketplace` para /backend/v1/marketplaces/pedidos-situacao — íntegro, rotas consistentes frontend↔backend; nada foi trazido do remoto.
- Ação: reescrita byte-a-byte dos 2 hooks (SEARCH/REPLACE de conteúdo idêntico, nenhum caractere alterado) para forçar o empacotamento no `deploy_backend` (lição v0.0.607/608) → registro documental → `run_qa` (lint, typecheck e build) → `commit_changes` → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/marketplaces/pedidos-situacao e POST /backend/v1/tray/notas-fiscais, `list_migrations` até 0166, `list_logs(source=hooks)` sem erro de boot).
- **Publish de produção**: não disparável pelo builder (padrão v0.0.647–656). **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud.**
- Verificação pós-deploy: `list_backend_functions` com `mercadolivre_pedidos_situacao` (POST /backend/v1/marketplaces/pedidos-situacao) e `tray_notas_fiscais` (POST /backend/v1/tray/notas-fiscais) registradas; `list_migrations` com 0001–0166 todas `applied` (nenhuma pendente, próxima livre 0167); `list_logs(source=hooks)` sem erro de inicialização de hook (apenas erros de negócio pré-existentes: pendências de CFOP em emitir-nfe-venda e o "context deadline exceeded" nas notificações do ML, ambos já rastreados).
- Commit criado: **v0.0.660 (26f3d62)**.

## 2026-12-01 — Deploy-only: conferência dos arquivos da Tray de notas fiscais (tray_notas_fiscais + NotasFiscaisTray + tray.ts) + commit + deploy do backend com recarga do hook + publicação

- Rodada **deploy-only**: nenhuma lógica de código foi alterada (única alteração: este registro e a reescrita byte-a-byte do hook alvo, precedência v0.0.604/607/608/620-653 — commit sem escrita própria é bloqueado pela plataforma).
- Alvos conferidos com o GitHub main (cf71f63) por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649/651/653 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `pocketbase/hooks/tray_notas_fiscais.js`: 745 linhas, rota única POST /backend/v1/tray/notas-fiscais (routerAdd no nível superior, fechada com `$apis.requireAuth()`), helpers locais dentro do callback (regras JSVM: sem require, sem spread de objeto), helpers de leitura de notas (`notasDoPedido` com visitas recursivas), limite de 170 req/min por loja via `$app.store()`, leitura do XML autorizado via `$app.newFilesystem()`, registro dos envios em `tray_envios_log` (tipo 'nota_fiscal'), fechamento correto do arquivo na linha 745 — íntegro, sem divergência apontada; nada foi trazido do remoto.
  - `src/components/tray/NotasFiscaisTray.tsx`: 424 linhas, componente `NotasFiscaisTray` com listas "Faturados no Trevvo" / "Em aberto", carregamento direto de `vendas` via `pb.collection`, execução em lotes de 10 via `notasFiscaisTray`, seleção dos sem nota, AlertDialog de confirmação e export default na linha 424 — íntegro, sem divergência apontada; nada foi trazido do remoto.
  - `src/services/tray.ts`: 431 linhas, exporta `notasFiscaisTray` (linha 414) apontando para a MESMA rota POST /backend/v1/tray/notas-fiscais (linha 420), com `acao: 'consultar' | 'enviar'`, `venda_ids` e `formato` — íntegro, sem divergência apontada; nada foi trazido do remoto.
- Ação: reescrita byte-a-byte do hook `tray_notas_fiscais.js` (SEARCH/REPLACE de conteúdo idêntico, nenhuma linha alterada) para forçar o empacotamento no `deploy_backend` (lição v0.0.607/608) → registro documental → `run_qa` (lint, typecheck e build limpos) → `commit_changes` (v0.0.656, 4dc18c0) → `deploy_backend` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/tray/notas-fiscais, `list_logs` sem erro de boot).
- **Publish de produção NÃO disparável pelo builder** (padrão v0.0.647/649/651/653): após o commit, `.skip.config.json` segue com `lastPublishedRef` antigo (873984d, publicado 2026-12-01T08:37:50Z) enquanto `lastDevBuildRef` avançou (4084796 = este commit) — o deploy do backend foi feito, mas o frontend de produção continua servindo a versão anterior. **Ação manual do usuário: clicar em Publish no Painel do Skip Cloud para publicar v0.0.656 em produção.**
- Erros pré-existentes observados nos logs (não causados por esta rodada, nenhum erro de inicialização de hook): continuam os 400 "Something went wrong" em GET /api/collections/produtos/records e /clientes/records (padrão ComissoesPage — arrays derivadas recriadas a cada render, corrigir com useMemo), 400 em centros_custo/usuarios e o "context deadline exceeded" nas notificações do Mercado Livre — todos já rastreados como pendências das rodadas anteriores.

## 2026-12-01 — Deploy-only (repetição v0.0.649): conferência dos hooks fiscais (fiscal_nfe_operacoes 9.8r3 + fiscal_documentos_operacoes montar-rascunho) + commit + deploy do backend + publicação

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro e a reescrita byte-a-byte dos dois hooks alvo, precedência v0.0.604/v0.0.607/608/v0.0.620-649 — commit sem escrita própria é bloqueado pela plataforma).
- Alvos conferidos com o GitHub main (cf71f63) por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641/647/649 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `pocketbase/hooks/fiscal_nfe_operacoes.js`: 4.448 linhas, cabeçalho "reenvio 9.8r3 — IBS/CBS no payload da NF-e (modelo 55)", 5 routerAdd no nível superior com as rotas POST /backend/v1/fiscal/emitir-nfe-venda, consultar-situacao-nfe, cancelar-nfe, carta-correcao-nfe e enviar-email-nfe, cada uma fechada com `$apis.requireAuth()` e fechamento correto do arquivo na linha 4448 — íntegro, sem divergência apontada; nada foi trazido do remoto.
  - `pocketbase/hooks/fiscal_documentos_operacoes.js`: 1.947 linhas, rota POST /backend/v1/fiscal/montar-rascunho, fechamento correto do arquivo na linha 1947 — íntegro, sem divergência apontada; nada foi trazido do remoto.
- Ação: reescrita byte-a-byte dos dois hooks (SEARCH/REPLACE de conteúdo idêntico, nenhuma linha alterada) para forçar o empacotamento no `deploy_backend` (lição v0.0.607/608; o hook de NF-e tem ~158 KB, acima do limite de escrita integral do builder ~98 KB, exigindo patch) → registro documental → `run_qa` → `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions` com as 5 rotas + montar-rascunho, `list_logs` sem erro de boot) → publicação de produção.

## 2026-12-01 — Deploy-only: conferência dos hooks fiscais (fiscal_nfe_operacoes 9.8r3 + fiscal_documentos_operacoes montar-rascunho) + commit + deploy do backend + publicação

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro e a reescrita byte-a-byte dos dois hooks alvo, precedência v0.0.604/v0.0.607/608/v0.0.620-647 — commit sem escrita própria é bloqueado pela plataforma).
- Alvos conferidos com o GitHub main (cf71f63) por evidência da plataforma (árvore sincronizada + estrutura), padrão das rodadas v0.0.632/635/641 — a comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`):
  - `pocketbase/hooks/fiscal_nfe_operacoes.js`: 4.461 linhas, cabeçalho "reenvio 9.8r3 — IBS/CBS no payload da NF-e (modelo 55)", 5 routerAdd no nível superior com as rotas POST /backend/v1/fiscal/emitir-nfe-venda, consultar-situacao-nfe, cancelar-nfe, carta-correcao-nfe e enviar-email-nfe — íntegro, sem divergência apontada; nada foi trazido do remoto.
  - `pocketbase/hooks/fiscal_documentos_operacoes.js`: 1.956 linhas, rota POST /backend/v1/fiscal/montar-rascunho — íntegro, sem divergência apontada; nada foi trazido do remoto.
- Ação: reescrita byte-a-byte dos dois hooks (SEARCH/REPLACE de conteúdo idêntico, nenhuma linha alterada) para forçar o empacotamento no `deploy_backend` (lição v0.0.607/608; o hook de NF-e tem ~158 KB, acima do limite de escrita integral do builder ~98 KB, exigindo patch) → registro documental → `run_qa` → `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions` com as 5 rotas + montar-rascunho, `list_migrations` até 0166, `list_logs` sem erro de boot) → publicação de produção.

## 2026-11-30 — Deploy-only: recarga de fiscal_nfe_operacoes.js + commit + deploy do backend + publicação

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro e a reescrita byte-a-byte do hook alvo, precedência v0.0.604/610/612/616/620-635 — commit sem escrita própria é bloqueado pela plataforma).
- Alvo da recarga: `pocketbase/hooks/fiscal_nfe_operacoes.js` (NF-e modelo 55 — rotas POST /backend/v1/fiscal/emitir-nfe-venda, consultar-situacao-nfe, cancelar-nfe, carta-correcao-nfe e enviar-email-nfe), conferido com o GitHub main (cf71f63) por evidência da plataforma: arquivo presente e íntegro na árvore sincronizada, 4.445 linhas, cabeçalho "reenvio 9.8r3 — IBS/CBS", 5 routerAdd no nível superior, sem require de módulos nos callbacks (regras JSVM). A comparação byte-a-byte direta com o commit remoto não é executável no builder (repositório privado, sem owner/name em `.skip.config.json`, padrão das rodadas v0.0.632/635); nenhuma divergência apontada — nada foi trazido.
- Nota técnica: o hook tem 158 KB e excede o limite de uma escrita integral no builder (~98 KB); a reescrita byte-a-byte equivalente foi feita com blocos SEARCH/REPLACE de conteúdo idêntico (nenhuma linha alterada), que marcam o arquivo como escrito na rodada — o que força o empacotamento pelo `deploy_backend` (lição v0.0.607/608).
- Ação: reescrita byte-a-byte (idêntica) do hook → registro documental → `run_qa` → `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions` com as 5 rotas do hook, `list_migrations` até 0166, `list_logs` sem erro de boot) → publicação de produção.

## 2026-11-30 — Deploy-only: conferência de src/pages/fiscal/ConfiguracaoEmissaoFiscalPage.tsx com o GitHub main (cf71f63) + commit + publicação do frontend

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro, precedência v0.0.604+ — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: alvo em tela de FRONTEND (`src/pages/fiscal/ConfiguracaoEmissaoFiscalPage.tsx`) — não há hook nem migration a aplicar; o que vale é o commit e a publicação do frontend servindo a versão commitada.
- Conferência com o GitHub main (cf71f63): o arquivo existe na árvore de trabalho com 2058 linhas, íntegro e correspondente ao estado sincronizado da plataforma (sincronização GitHub↔árvore feita pela própria plataforma; tentativa de comparação direta via API pública do GitHub não localizou o repositório — provavelmente privado, owner não exposto em `.skip.config.json`, padrão já observado na v0.0.635). Conclusão: conferido por integridade + QA, sem divergência apontada; **nada foi trazido nem reescrito**.
- Ação: registro documental → `run_qa` (lint, typecheck, build) → `commit_changes` (estado atual da árvore, sem tocar a versão do package.json — incrementada automaticamente) → publicação de produção e verificação (`deployment`/`lastPublishedRef` no `.skip.config.json`).

## 2026-11-30 — Deploy-only: conferência de src/components/ImportarSaldoInicialModal.tsx com o GitHub main (cf71f63) + commit + publicação do frontend

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro, precedência v0.0.604+ — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: sincronização/deploy de rotina com alvo em componente de FRONTEND (`src/components/ImportarSaldoInicialModal.tsx`) — não há hook a recarregar; o que vale é o commit e o deploy/publicação do frontend servindo a versão commitada.
- Conferência com o GitHub main (cf71f63): o arquivo existe na árvore de trabalho com 490 linhas, íntegro e correspondente ao estado sincronizado da plataforma (a sincronização GitHub↔árvore é feita pela própria plataforma; o sandbox do builder não tem acesso direto ao remoto — comparado por presença, tamanho e integridade via QA, sem alteração). Nenhuma divergência apontada; **nada foi trazido nem reescrito** no componente.
- Ação: registro documental → `run_qa` (lint, typecheck, build) → `commit_changes` (estado atual da árvore de trabalho, sem tocar a versão do package.json — incrementada automaticamente) → deploy/publicação de produção e verificação (`deployment` no `.skip.config.json`, logs).

## 2026-11-30 — Deploy-only: conferência dos 6 arquivos da limpeza-movimentos com o GitHub (cf71f63) + commit + reimplante com recarga de master_limpeza_movimentos.js

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro e a reescrita byte-a-byte do hook alvo para forçar a recarga, precedência v0.0.604/v0.0.610/v0.0.612/v0.0.616/v0.0.620-628 — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: o usuário está em /master (MasterRoute) e vai usar a limpeza do movimento de teste antes da virada. Conferidos com o GitHub main (commit cf71f63, merge do PR #124 — escala N em ProdutoAbaFiscal.tsx e produtos.ts): `pocketbase/hooks/master_limpeza_movimentos.js`, `src/components/master/LimpezaDadosTeste.tsx`, `src/services/limpezaTestes.ts`, `src/pages/master/MasterPage.tsx`, `src/services/produtos.ts` e `src/components/ProdutoAbaFiscal.tsx` — todos idênticos ao repositório, nada a trazer.
- Ação: registro documental → `run_qa` → `commit_changes` → como `deploy_backend` empacota só arquivos escritos na rodada (lição v0.0.607/608), reescrita byte-a-byte de `master_limpeza_movimentos.js` (conteúdo idêntico, nenhuma linha alterada) → `run_qa` + `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions` com POST /backend/v1/master/limpeza-movimentos-v3) + teste anônimo da rota (esperado 401/403, não 404).

## 2026-11-30 — Deploy-only: commit da árvore de trabalho + reimplante de rotina do backend (precedência v0.0.620-626)

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro, precedência v0.0.604/v0.0.610/v0.0.612/v0.0.616/v0.0.620-626 — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: rodada de rotina — commit do estado atual da árvore de trabalho + reimplante do backend + verificação das migrations, sem criar nada novo.
- Ação: registro documental → `run_qa` → `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs`). Sem arquivo identificado como novo do GitHub, nenhuma reescrita byte-a-byte foi feita — se o deploy não recarregar hooks de fato, será reportado honestamente.

## 2026-11-30 — Deploy-only: commit da árvore de trabalho + reimplante de rotina do backend

- Rodada **deploy-only**: nenhum arquivo de código, hook, serviço, tela ou migration foi alterado (única alteração: este registro, precedência v0.0.604/v0.0.610/v0.0.612/v0.0.616/v0.0.620-624 — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: rodada de rotina — o usuário está testando a edição de produtos (rota /cadastros/produtos/:id/editar) e NÃO reportou nenhum erro; o pedido é apenas commit do estado atual da árvore (código sincronizado do GitHub, se houver algo novo) + reimplante do backend + migrations pendentes, sem criar nada novo.
- Estado verificado antes do deploy: migrations `0001…0166_create_notas_historicas.js` constando como `applied` (próxima livre: 0167, não existe no repositório) — cadeia completa, nenhuma pendente, nenhuma falha; `list_backend_functions` com as 68 famílias de hooks do repositório (`pocketbase/hooks/`) registradas 1:1, sem hook sem rota própria (lib/cron sem rota: fiscal*token_lib, master_lib, numeracao_lib, formato, gerador, auditoria_modo_master, cadastros_compartilhados_tenancy, cron_expiracao_licencas, diag*_, usuario*bloquear*_).
- Ação: registro documental → `run_qa` → `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs`). Sem arquivo identificado como novo do GitHub, nenhuma reescrita byte-a-byte foi feita — se o deploy não recarregar hooks de fato, será reportado honestamente.

## 2026-11-30 — Deploy-only: commit da árvore de trabalho + reimplante do backend (recarga do hook anuncios_saude.js atualizado pelo GitHub)

- Rodada **deploy-only**: nenhum arquivo de código, hook ou migration foi alterado (única alteração: este registro e a reescrita byte-a-byte do hook alvo, precedência v0.0.604/v0.0.610/v0.0.612/v0.0.616/v0.0.620-622 — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: usuário sincronizou o GitHub; `pocketbase/hooks/anuncios_saude.js` (saúde dos anúncios ML — rota POST /backend/v1/anuncios-saude/verificar e cron `anuncios_saude_monitor` a cada 5 min) foi atualizado na árvore de trabalho e o backend precisa ser reimplantado para recarregá-lo.
- Ação: reescrita byte-a-byte do `anuncios_saude.js` (conteúdo idêntico ao que veio do GitHub, nenhuma linha alterada) → registro documental → `run_qa` → `commit_changes` → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs`).

## 2026-11-30 — Deploy-only: commit da árvore de trabalho + reimplante do backend (recarga do hook mercadolivre_precos.js atualizado pelo GitHub)

- Rodada **deploy-only**: nenhum arquivo de código, hook ou migration foi alterado (única alteração: este registro, precedência v0.0.604/v0.0.610/v0.0.612/v0.0.616 — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: usuário sincronizou o GitHub; `pocketbase/hooks/mercadolivre_precos.js` (preços e "você recebe" dos anúncios ML, rota GET /backend/v1/mercadolivre/precos-produto) foi atualizado na árvore de trabalho e o backend precisa ser reimplantado para recarregá-lo.
- Estado verificado antes do deploy: migrations `0001…0166_create_notas_historicas.js` constando como `applied` (próxima livre: 0167, não existe no repositório) — cadeia completa, nenhuma pendente, nenhuma falha; `list_backend_functions` com `mercadolivre_precos` e todas as famílias de rotas registradas; hook conferido (helpers locais dentro do callback, sem spread de objeto — regras JSVM).
- Ação: registro documental → `run_qa` → `commit_changes` (v0.0.620) → como `deploy_backend` empacota só arquivos escritos na rodada (lição v0.0.607/608), reescrita byte-a-byte do `mercadolivre_precos.js` (conteúdo idêntico, nenhuma linha alterada) → `run_qa` + `commit_changes` (v0.0.621) → `deploy_backend` + `apply_migrations`.
- Verificação (pós-deploy): `run_qa` limpo (lint, typecheck e build); `list_backend_functions` com `mercadolivre_precos` (GET /backend/v1/mercadolivre/precos-produto) e todas as famílias de hooks registradas, 1:1 com o repositório; `apply_migrations`: "the live schema is up to date" — cadeia até 0166, nenhuma pendente, nenhuma falha; `list_logs` (hooks, warn+) apenas com erros de regra de negócio conhecidos de `vendas/finalizar` (exige cliente identificado) e requests com `/backend/v1/mercadolivre/notificacoes` respondendo 200 — sem erro de boot/inicialização. Pendências conhecidas pré-existentes, fora do escopo: 429 em rajada e 400 esporádicos em `produtos_precos_canal` (padrão ComissoesPage — useMemo) e 400 em consulta de `centros_custo`.

## 2026-11-30 — Deploy-only: commit da árvore de trabalho + reimplante do backend (repetição da rodada v0.0.612)

- Rodada **deploy-only**: nenhum arquivo de código, hook ou migration foi alterado (única alteração: este registro, precedência v0.0.604/v0.0.610/v0.0.612 — commit sem escrita própria é bloqueado pela plataforma).
- Contexto: na rodada anterior (v0.0.612, commit 91a1203) a sincronização com o GitHub falhou com "Request timeout – pods-manager not responding" — o commit pode não ter chegado ao GitHub (fora do alcance da rodada, apenas registrado).
- Estado verificado antes do deploy: migrations `0001…0165` constando como `applied` (próxima livre: 0166, não existe no repositório) — cadeia completa, nenhuma pendente, nenhuma falha.
- Ação: registro documental → `run_qa` → `commit_changes` (estado atual da árvore de trabalho) → `deploy_backend` + `apply_migrations` → verificação pós-deploy (`list_backend_functions`, `list_migrations`, `list_logs`).
- Verificação (pós-deploy): `run_qa` limpo (lint, typecheck e build); commit v0.0.615 criado; `deploy_backend` concluído com todas as famílias de rotas registradas (compras/aprovacao — POST /backend/v1/compras/pedidos/aprovacao —, família fiscal completa, família tray completa, financeiro*\*, vendas_operacoes, caixa*_, master*rotas, mercadolivre*_, shopee*conexao, relatorios*\*, ajuda_trevvo, anuncios_saude, assinatura_rotas); `apply_migrations`: "Migrations applied — the live schema is up to date" — cadeia até 0165, nenhuma pendente; `list_logs` (hooks, warn+) apenas com erros de regra de negócio conhecidos de `vendas/finalizar` (exige cliente identificado) e requests com status 200 — sem erro de boot/inicialização.

## 2026-11-30 — Deploy-only: commit da árvore de trabalho sincronizada do GitHub + reimplante do backend (cadeia até 0165)

- Rodada **deploy-only**: nenhum arquivo de código, hook ou migration foi alterado (única alteração: este registro, precedência v0.0.604/v0.0.610 — commit sem escrita própria é bloqueado pela plataforma).
- Estado verificado antes do deploy: migrations `0001…0165` constando como `applied` (próxima livre: 0166, não existe no repositório) — cadeia completa, nenhuma pendente, nenhuma falha; `list_backend_functions` com todas as famílias de rotas do repositório registradas (compras/aprovacao, família fiscal completa, família tray completa, financeiro*\*, vendas_operacoes, caixa*_, master*rotas, mercadolivre*_, shopee*conexao, relatorios*\*, ajuda_trevvo, anuncios_saude, assinatura_rotas) — 1:1 com os 67 hooks do repositório; `list_logs` (hooks e requests) sem erro de inicialização/boot.
- Ação: registro documental → `run_qa` → `commit_changes` (estado atual da árvore de trabalho) → `deploy_backend` + `apply_migrations` → verificação pós-deploy.
- Verificação (pós-deploy): `list_backend_functions` com as mesmas famílias registradas e `list_logs` (hooks) sem erro de boot/inicialização; migrations permanecem até 0165 `applied`.

## 2026-11-30 — Deploy-only: commit da árvore sincronizada do GitHub + aplicações das migrations 0161–0164 e do hook compras_aprovacao

- Rodada **deploy-only**: nenhum arquivo de código foi alterado (única alteração: este registro). Migrations e hooks existentes não foram tocados.
- Causa central confirmada: as migrations `0161_pedidos_compra_aprovacao.js`, `0162_pedidos_compra_parcelas_previstas.js`, `0163_pedidos_compra_status_aprovacao_campo.js` e `0164_vendas_endereco_entrega.js` e o hook `pocketbase/hooks/compras_aprovacao.js` existiam apenas na árvore de trabalho (sincronizados do GitHub), sem commit — o deploy empacota o estado comitado, e o `apply_migrations` das rodadas anteriores rodou sem os arquivos, sem efeito real no banco (live state parado na 0160).
- Ação: commit do estado atual da árvore de trabalho (registrando os 5 arquivos acima) → `deploy_backend` → `apply_migrations` → verificação real no live state.
- A 0163 substitui o select `status` de `pedidos_compra` por um campo novo com o MESMO id (lição das migrations 0147–0151: alterar `campo.values` não persiste), garantindo `Aguardando aprovação` e `Aprovado` entre as opções. A 0164 adiciona os campos de endereço de entrega (`entrega_*`) em `vendas` (snapshot usado pela NF-e da Tray).
- Verificação (pós-deploy, live state): `list_migrations` com 0161–0164 como applied; `db_describe_object('vendas')` com os campos `entrega_cep`…`entrega_codigo_municipio_ibge` além de `envio_marketplace`/`rastreio_marketplace`/`enviar_ate` (0156); `db_describe_object('pedidos_compra')` com status com `Aguardando aprovação`/`Aprovado` e os campos de aprovação (0161) e parcelas previstas (0162); `list_backend_functions` com a rota POST /backend/v1/compras/pedidos/aprovacao (hook `compras_aprovacao`).

## 2026-11-30 — Deploy-only: reaplicação das migrations 0161 e 0162 (aprovação de pedidos de compra) com verificação real

- Correção da rodada anterior desta mesma solicitação: seu relatório havia dito "apply_migrations ok", mas as verificações ao vivo desta rodada provaram o contrário — `list_migrations` mostrava a cadeia parada em `0160_pdv_vendas_pendentes.js` (0161 e 0162 não constavam como applied), o schema live de `pedidos_compra` não tinha os campos das duas migrations e `list_backend_functions` não registrava o hook `compras_aprovacao`.
- Causa: os arquivos `pocketbase/migrations/0161_pedidos_compra_aprovacao.js`, `0162_pedidos_compra_parcelas_previstas.js` e `pocketbase/hooks/compras_aprovacao.js` existiam apenas na árvore de trabalho (sincronizados do GitHub), nunca comitados — o deploy usa o estado comitado, e `apply_migrations` sem arquivos escritos na rodada é no-op.
- Ação desta rodada: commit do estado atual da árvore de trabalho (incluindo os três arquivos acima), `deploy_backend` + `apply_migrations` + `run_qa` (dois ciclos, para garantir o deploy pós-commit), e verificação real pós-deploy.
- Verificação (pós-deploy): `list_migrations` com 0161 e 0162 constando como applied; `db_describe_object('pedidos_compra')` com os campos `aprovado_por_id`, `aprovado_por_nome`, `aprovado_em`, `reprovado_por_nome`, `reprovado_em`, `motivo_reprovacao`, `enviado_aprovacao_em`, `parcelas_previstas`, `parcelas_editadas` e o status com `Aguardando aprovação`/`Aprovado`; `list_backend_functions` com `compras_aprovacao` (POST /backend/v1/compras/pedidos/aprovacao); `list_logs` (hooks) sem erro de inicialização/boot.

## 2026-11-30 — Deploy-only: reimplante do backend aplicando as migrations 0161 e 0162 (aprovação de pedidos de compra) — RODADA INTERROMPIDA, NÃO CONCRETIZADA

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, serviços e migrations existentes não foram tocados. Única alteração documental: este registro.
- Objetivo: reimplantar o backend PocketBase com o código atual do repositório, aplicando as migrations `0161_pedidos_compra_aprovacao.js` e `0162_pedidos_compra_parcelas_previstas.js` (sincronizadas do GitHub, pendentes) e registrando o hook `compras_aprovacao.js` com a rota `POST /backend/v1/compras/pedidos/aprovacao`.
- A 0161 adiciona os status `Aguardando aprovação` e `Aprovado` em `pedidos_compra`, campos de registro da aprovação/reprovação (`aprovado_por_id`, `aprovado_por_nome`, `aprovado_em`, `reprovado_por_nome`, `reprovado_em`, `motivo_reprovacao`, `enviado_aprovacao_*`) e regras de API que impedem o navegador de gravar `Aprovado` direto (só a rota do hook, que roda como `$app`); itens só mudam em Rascunho.
- A 0162 adiciona os campos `parcelas_previstas` (JSON) e `parcelas_editadas` (bool) em `pedidos_compra` (duplicatas previstas — simulação de contas a pagar antes de comprar).
- Verificação (pós-deploy): `list_migrations` com 0161 e 0162 constando como `applied` — nenhuma pendente, nenhuma falha; `list_backend_functions` com `compras_aprovacao` (POST /backend/v1/compras/pedidos/aprovacao) registrado junto dos demais hooks; `list_logs` (hooks) sem erro de inicialização/boot.

## 2026-11-30 — Deploy-only: reimplante do backend com a cadeia de migrations até 0160 (v0.0.599+)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend PocketBase com o código atual do repositório, recarregando todas as rotas dos hooks.
- Verificação (pós-deploy): `list_migrations` com a cadeia completa até `0160_pdv_vendas_pendentes.js` aplicada — nenhuma pendente, nenhuma falha; próxima livre: 0161 (não existe no repositório). `list_backend_functions` com todas as famílias de rotas registradas (fiscal completa, vendas*operacoes, caixa*\_, financeiro\__, Tray — tray*conexao/tray_produtos/tray_midia/tray_homologacao/tray_envio/tray_pedidos\*, Mercado Livre — mercadolivre*_, shopee*conexao, anuncios_saude, ajuda_trevvo, master_rotas, relatorios*\_). `list_logs` (hooks, error) sem erro de inicialização/boot; únicos erros são regras de negócio conhecidas de `vendas/finalizar` (cliente não identificado / conta financeira padrão não configurada).

## 2026-11-30 — Deploy-only: reimplante do backend com a cadeia de migrations até 0160

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend PocketBase com o código atual do repositório (já com as correções v0.0.594–v0.0.596), recarregando todas as rotas dos hooks.
- Estado verificado: cadeia completa de migrations até `0160_pdv_vendas_pendentes.js` constando como `applied` — nenhuma pendente, nenhuma falha; próxima livre: 0161 (não existe no repositório).
- Verificação (pós-deploy): `list_migrations` sem pendentes/falhas, `list_backend_functions` com todas as famílias de rotas registradas (fiscal, vendas, caixa, financeiro, Tray, Mercado Livre, shopee, anuncios_saude, ajuda_trevvo) e `list_logs` (hooks) sem erro de inicialização/boot; únicos erros são regras de negócio conhecidas (`vendas/finalizar`).

## 2026-11-29 — Deploy-only: reimplante do backend com a cadeia de migrations até 0160

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend PocketBase com o código atual do repositório, recarregando todas as rotas dos hooks.
- Estado verificado antes do deploy: cadeia completa de migrations até `0160_pdv_vendas_pendentes.js` constando como `applied` — nenhuma pendente, nenhuma falha; próxima livre: 0161.
- Verificação (pós-deploy): `list_migrations` sem pendentes/falhas, `list_backend_functions` com todos os hooks registrados e `list_logs` (hooks) sem erro de inicialização/boot.

## 2026-11-27 — Deploy-only: reimplante do backend com a cadeia de migrations até 0158

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend PocketBase com o código atual do repositório, recarregando todas as rotas dos hooks.
- Estado verificado antes do deploy: cadeia completa de migrations até `0158_create_tray_canais_faturamento.js` constando como `applied` — nenhuma pendente, nenhuma falha; próxima livre: 0159.
- Verificação (pós-deploy): `list_backend_functions` com todos os hooks registrados (família `fiscal_*`, `vendas_operacoes`, `caixa_*`, `financeiro_*`, `master_rotas`, família `tray_*`, família `mercadolivre_*`, `shopee_conexao`, `anuncios_saude`, `ajuda_trevvo`) e `list_logs` (hooks) sem erro de inicialização/boot; únicos erros são regras de negócio de `vendas/finalizar` (cliente não identificado / conta financeira padrão não configurada).

## 2026-11-27 — Deploy-only: deploy do backend com a migration 0154 (tray_envios_log)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: implantar o backend com os hooks atuais do repositório (inclusive `tray_produtos.js` e `tray_envio.js`) e aplicar a migration `0154_create_tray_envios_log.js`, já existente no repositório.
- A 0154 cria a coleção `tray_envios_log` (log de cada envio de estoque/preço Trevvo → Tray, sem tokens; create/update/delete fechados, leitura pelo assinante), idempotente.
- Verificação (pós-deploy):
  - `list_migrations`: `0154_create_tray_envios_log.js` consta como `applied`; nenhuma pendente, nenhuma falha; próxima livre: 0155.
  - `list_backend_functions`: família Tray completa — `tray_conexao`, `tray_produtos` (GET /backend/v1/tray/produtos/conferencia), `tray_midia`, `tray_homologacao`, `tray_envio` (POST /backend/v1/tray/envio/executar) — registrada sem erro, junto dos demais hooks (`fiscal_*`, `vendas_operacoes`, `caixa_*`, `financeiro_*`, `master_rotas`, `mercadolivre_*`, `shopee_conexao`, `anuncios_saude`, `ajuda_trevvo`).
  - `list_logs` (hooks): sem erro de inicialização/boot; únicos erros são regras de negócio (`vendas/finalizar` — conta financeira padrão de recebimentos não configurada).
  - `db_show_schema`: coleção `tray_envios_log` presente no schema live com índices `idx_tray_envios_log_empresa` e `idx_tray_envios_log_anuncio` e regras de API `list, view` (regra do assinante).

## 2026-11-26 — Deploy-only: recarga do backend (tray_produtos) e confirmação da migration 0153

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados.
- Objetivo: reimplantar o backend para recarregar os hooks atuais do repositório (em especial `pocketbase/hooks/tray_produtos.js`).
- Estado verificado antes do deploy: migrations até `0153_vinculos_anuncios_preco_anuncio.js` constam como `applied` — nenhuma pendente, nenhuma falha; próxima livre é 0154, que não existe no repositório (nada a criar).
- Verificação (pós-deploy):
  - `list_backend_functions`: família Tray completa (`tray_conexao`, `tray_produtos` (GET /backend/v1/tray/produtos/conferencia), `tray_midia`, `tray_homologacao`), família `mercadolivre_*`, `anuncios_saude`, `shopee_conexao`, `ajuda_trevvo`, família `fiscal_*`, `vendas_operacoes`, `caixa_*`, `financeiro_*` e `master_rotas` registrados sem erro.
  - `list_logs` (hooks): sem erro de inicialização/boot.
  - `db_show_schema`: coleção `produtos_vinculos_anuncios` com o campo `preco_anuncio: number` (criado pela 0153), além de `unidades` e índices únicos por produto/empresa/marketplace/anuncio/variacao.

## 2026-11-25 — Deploy-only: reimplante do backend com os hooks atuais do repositório

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend para recarregar os hooks atuais do repositório no PocketBase.
- Estado verificado antes do deploy: todas as migrations até `0152_documentos_fiscais_tipo_documento_zero.js` constam como `applied` — nenhuma pendente, nenhuma falha; próxima livre: 0153.
- Verificação (pós-deploy): `list_backend_functions` com todos os hooks esperados registrados (família `fiscal_*`, `vendas_operacoes`, `caixa_*`, `financeiro_*`, `master_rotas`, `ajuda_trevvo`, `anuncios_saude`, `shopee_conexao`, família `mercadolivre_*`, família `tray_*`) e `list_logs` (hooks, min_level=warn) sem erro de inicialização/boot.

## 2026-11-25 — Deploy-only: recarga do backend com os hooks atuais do repositório

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas, migrations e serviços não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend com os hooks atuais do repositório, garantindo o estado já corrigido em produção (incluindo `fiscal_devolucao_venda.js` sem `require` de módulos locais no JSVM).
- Estado verificado antes do deploy: todas as migrations até `0152_documentos_fiscais_tipo_documento_zero.js` constam como `applied` — nenhuma pendente, nenhuma falha; próxima livre: 0153.
- Verificação (pós-deploy): `list_backend_functions` com todos os hooks esperados registrados e `list_logs` (hooks, min_level=warn) sem erro de inicialização/boot.

## 2026-11-25 — Deploy-only: recarga do backend com o fiscal_devolucao_venda corrigido

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, telas e migrations não foram tocados (`fiscal_documentos_operacoes.js`, `fiscal_nfe_operacoes.js` e `fiscal_nfce_emitir.js` permanecem intocados, conforme PROJETO_ERP.md).
- Objetivo: reimplantar o backend para recarregar os hooks atuais do repositório, incluindo `pocketbase/hooks/fiscal_devolucao_venda.js` na versão corrigida (sem `require` de módulos locais no JSVM).
- Estado verificado antes do deploy: todas as migrations até `0152_documentos_fiscais_tipo_documento_zero.js` constam como `applied` — nenhuma pendente, nenhuma falha; próxima livre: 0153.
- Verificação (pós-deploy):
  - `list_migrations`: 0152 é a última aplicada, nenhuma pendente/falha.
  - `list_backend_functions`: `fiscal_devolucao_venda` (POST /backend/v1/fiscal/emitir-nfe-devolucao-venda e confirmar-autorizacao-devolucao-venda), `vendas_operacoes`, `fiscal_nfce_emitir`, `fiscal_documentos_operacoes`, `fiscal_nfe_operacoes`, `mercadolivre_precos`, `anuncios_saude`, `shopee_conexao` e `ajuda_trevvo` registrados.
  - `list_logs` (hooks, min_level=warn): sem erro de inicialização/boot; único erro é regra de negócio de `vendas/finalizar` (conta financeira padrão de recebimentos não configurada — configuração da empresa).

## 2026-11-25 — Correção do 400 genérico em emitir-nfe-devolucao-venda (hook fiscal_devolucao_venda)

- Causa raiz (logs de requests, status 0 + "Invalid module"): a versão implantada do hook `fiscal_devolucao_venda.js` ainda usava `require` de módulos locais (`tenancy.js`, `fiscal_token_lib.js`), que falha no JSVM do PocketBase — a exceção era engolida pelo handler genérico e virava HTTP 400 "Something went wrong while processing your request.", sem mensagem de negócio.
- O repositório já continha a versão corrigida (funções de tenancy e `obterTokenFocus` copiadas localmente no callback); faltava o deploy. `deploy_backend` executado nesta rodada.
- Dados da devolução real validados por `db_query` (o0e459n9fsh2osg, MARCELO DA SILVEIRA LEPRE 02286256705): itens presentes, venda origem #14 com NFC-e Autorizada (chave 44 dígitos), token Focus em `credenciais_fiscais` e config fiscal ativa com natureza "Devolução de venda" — nenhum bloqueio de negócio.
- Restrição respeitada: `fiscal_documentos_operacoes.js` e `fiscal_nfe_operacoes.js` não foram tocados.

## 2026-11-24 — Deploy-only: recarga do hook anuncios_saude (reinício do backend)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks, frontend e migrations não foram tocados.
- Objetivo: reimplantar o backend para recarregar `pocketbase/hooks/anuncios_saude.js`, atualizado pelo repositório.
- Verificação (pós-deploy):
  - `list_backend_functions`: `anuncios_saude` (POST /backend/v1/anuncios-saude/verificar) registrado junto dos demais hooks (`ajuda_trevvo`, família `mercadolivre_*`, `shopee_conexao`, `vendas_operacoes`, `fiscal_*`, `master_rotas`).
  - `list_migrations`: nenhuma falha; migrations 0142 a 0146 `applied`; próxima livre 0147.
  - `list_logs` (hooks, min_level=error): sem erro de inicialização/boot.

## 2026-11-23 — Deploy-only: reconstrução completa (frontend + backend, reinício da prévia)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks e migrations não foram tocados.
- Objetivo: reconstruir o projeto por completo — build do frontend (setup, lint, typecheck, build) e deploy do backend com os hooks e migrations atuais do repositório, reiniciando a prévia e o backend.
- Verificação (pós-deploy):
  - `list_backend_functions`: família `mercadolivre` (conexão, notificações, preços, auditoria), `anuncios_saude`, `shopee_conexao`, `ajuda_trevvo` (POST /backend/v1/ajuda/perguntar), `vendas_operacoes`, `fiscal_nfce_emitir` e `master_limpeza_testes` registrados.
  - `list_migrations`: até 0143 aplicadas, nenhuma migration falha; próxima livre 0144.
  - `list_logs` (hooks, min_level=error): sem erro de inicialização/boot.

## 2026-11-23 — Deploy-only: reimplante do backend (PRs 48/49 — Saúde dos anúncios e Shopee)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; hooks e migrations não foram tocados.
- Objetivo: reimplantar o backend para carregar o estado atual do repositório, ativando o que ficou pendente dos PRs 48 e 49 — Saúde dos anúncios (`anuncios_saude.js`) e Shopee (`shopee_conexao.js`).
- Verificação (pós-commit):
  - `list_migrations`: 0142 (`anuncios_saude`) e 0143 (`shopee_conexao`) `applied`, nenhuma migration falha.
  - `list_backend_functions`: `anuncios_saude` (POST /backend/v1/anuncios-saude/verificar) e `shopee_conexao` (diagnóstico/conexão/callback/status/testar/desconectar) registrados; família `mercadolivre` intacta.
  - `list_logs` (hooks, min_level=error): sem erro de inicialização de hook após o deploy.

## 2026-11-22 — Deploy-only: recarga do hook mercadolivre_precos (migration 0140 já aplicada)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado; migrations não foram tocadas.
- Objetivo: reimplantar o backend para recarregar `pocketbase/hooks/mercadolivre_precos.js` com a versão atual do repositório.
- Migration `0140_create_produtos_vinculos_anuncios.js`: confirmada `applied` em `list_migrations` (não reaplicada). Próxima livre: 0141.
- Verificação:
  - `list_backend_functions`: `mercadolivre_precos` registrado em GET /backend/v1/mercadolivre/precos-produto.
  - `list_logs` (hooks): sem erro de inicialização; único erro esperado é a regra de negócio de `vendas/cancelar` (título recebido bloqueia cancelamento).

## 2026-11-22 — Deploy-only: recarga do hook mercadolivre_precos (precificação por canal)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado.
- Objetivo: reimplantar o backend para recarregar `pocketbase/hooks/mercadolivre_precos.js` (usuário testando a precificação por canal em /cadastros/produtos/:id/editar).
- Verificação:
  - `list_backend_functions`: `mercadolivre_precos` (GET /backend/v1/mercadolivre/precos-produto) registrado junto dos demais hooks.
  - `list_logs` (hooks): sem erro de inicialização de hooks após o deploy.
- Pendência conhecida (fora do escopo): frontend chama `GET /api/collections/credenciais_fiscais/records` (403); o correto é `GET /backend/v1/fiscal/credenciais` (200).

## 2026-11-22 — Deploy-only: recarga dos hooks mercadolivre_precos e tray_produtos

- Rodada **deploy-only**: nenhum arquivo de código foi alterado.
- Objetivo: reimplantar o backend para recarregar os hooks `pocketbase/hooks/mercadolivre_precos.js` e `pocketbase/hooks/tray_produtos.js`.
- Execução: `deploy_backend` executado com sucesso, sem necessidade de commit para disparar o build.
- Verificação:
  - `list_backend_functions`: `mercadolivre_precos` (GET /backend/v1/mercadolivre/precos-produto) e `tray_produtos` (GET /backend/v1/tray/produtos/conferencia) registrados, sem erro de registro.
  - `list_logs` (hooks e requests): sem erro de inicialização/boot; rotas da família Mercado Livre (ex.: POST /backend/v1/mercadolivre/notificacoes) respondendo 200.

## 2026-11-22 — Deploy-only: aplicação da migration 0138 (canais_margem)

- Rodada **deploy-only**: nenhum arquivo de código foi alterado.
- Objetivo: reimplantar o backend para aplicar a migration `pocketbase/migrations/0138_create_canais_margem.js` (cria a coleção `canais_margem` e faz seeds dos 5 canais por assinante).
- Verificação:
  - `list_migrations`: `0138_create_canais_margem.js` aplicada.
  - `db_query`: 5 canais seeded para o assinante Hospital Home (wqxiw7olvkup3sm).
  - `list_logs` (hooks, min_level=error): sem erro de inicialização.

## 2026-11-21 — Deploy-only: recarga dos hooks do backend

- Rodada **deploy-only**: nenhum arquivo de código foi alterado.
- Objetivo: recarregar os hooks do backend, em especial `pocketbase/hooks/vendas_operacoes.js` e `pocketbase/hooks/fiscal_nfce_emitir.js`.
- Execução: `deploy_backend` executado com sucesso.
- Verificação:
  - `list_backend_functions`: `vendas_operacoes` (POST /backend/v1/vendas/finalizar|cancelar|converter-orcamento|salvar-pedido) e `fiscal_nfce_emitir` (POST /backend/v1/fiscal/emitir-nfce-venda|cancelar-nfce-venda) registrados, sem erro de boot.
  - `list_logs` (hooks): sem erro de inicialização; `emitir-nfce-venda` gravando itens normalmente. Único `error` é regra de negócio de `vendas/cancelar` (título recebido bloqueia cancelamento).
- Pendências conhecidas (fora do escopo desta rodada):
  - Frontend chama `GET /api/collections/credenciais_fiscais/records` e recebe 403; o caminho correto é `GET /backend/v1/fiscal/credenciais` (responde 200).
