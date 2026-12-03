/// <reference path="../types.d.ts" />
// [recarga v0.0.767] conferência v0.0.767 — lógica preservada

// Pedido de compra na unidade do fornecedor: o item guarda a unidade em que foi comprado
// (ex.: FD) e o fator (ex.: 3 = 1 FD tem 3 unidades de estoque). quantidade e custo_unitario
// continuam na unidade de ESTOQUE (recebimento, impacto financeiro e relatórios não mudam);
// a tela e a impressão mostram quantidade / fator e custo x fator. Vazio/0 = sem conversão.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pedidos_compra_itens')
    let mudou = false
    if (!col.fields.getByName('unidade_compra')) {
      col.fields.add(new TextField({ name: 'unidade_compra', required: false, max: 10 }))
      mudou = true
    }
    if (!col.fields.getByName('fator_compra')) {
      col.fields.add(new NumberField({ name: 'fator_compra', required: false, min: 0 }))
      mudou = true
    }
    if (mudou) app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
