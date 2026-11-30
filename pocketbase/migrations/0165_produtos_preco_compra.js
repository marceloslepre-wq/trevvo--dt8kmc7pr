/// <reference path="../types.d.ts" />

// Preço de compra da última nota (valor da nota por unidade de estoque, antes dos créditos
// de ICMS/IPI/PIS/COFINS), créditos por unidade, data e nota. Gravados pelo lançamento da
// nota de entrada; só informativo (o custo continua sendo preco_custo, líquido dos créditos).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('produtos')
    let mudou = false
    const numeros = ['preco_compra', 'creditos_compra_unitario']
    for (let i = 0; i < numeros.length; i++) {
      if (!col.fields.getByName(numeros[i])) {
        col.fields.add(new NumberField({ name: numeros[i], required: false }))
        mudou = true
      }
    }
    const textos = ['data_ultima_compra', 'nota_ultima_compra']
    for (let j = 0; j < textos.length; j++) {
      if (!col.fields.getByName(textos[j])) {
        col.fields.add(new TextField({ name: textos[j], required: false, max: 200 }))
        mudou = true
      }
    }
    if (mudou) app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
