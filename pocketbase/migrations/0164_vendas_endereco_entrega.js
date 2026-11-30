/// <reference path="../types.d.ts" />

// Endereço de entrega gravado no próprio pedido/venda (snapshot). Preenchido pela importação
// de pedidos da Tray; a NF-e usa este endereço (não contribuinte) em vez do cadastro do cliente.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    const campos = [
      'entrega_cep',
      'entrega_logradouro',
      'entrega_numero',
      'entrega_complemento',
      'entrega_bairro',
      'entrega_municipio',
      'entrega_uf',
      'entrega_codigo_municipio_ibge',
    ]
    let mudou = false
    for (let i = 0; i < campos.length; i++) {
      if (!col.fields.getByName(campos[i])) {
        col.fields.add(new TextField({ name: campos[i], required: false, max: 200 }))
        mudou = true
      }
    }
    if (mudou) app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
