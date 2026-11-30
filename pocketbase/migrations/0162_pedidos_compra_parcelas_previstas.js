/// <reference path="../types.d.ts" />

// Duplicatas previstas do pedido de compra (simulação de contas a pagar antes de comprar).
// Formato: [{ numero, data_vencimento: 'YYYY-MM-DD', valor }]. Vazio = gerar pela condição
// de pagamento a partir da previsão de entrega (ou emissão).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pedidos_compra')
    if (!col.fields.getByName('parcelas_previstas')) {
      col.fields.add(new JSONField({ name: 'parcelas_previstas', required: false, maxSize: 20000 }))
    }
    if (!col.fields.getByName('parcelas_editadas')) {
      col.fields.add(new BoolField({ name: 'parcelas_editadas', required: false }))
    }
    app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
