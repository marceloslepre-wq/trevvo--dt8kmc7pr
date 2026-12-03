/// <reference path="../types.d.ts" />

// [recarga v0.0.744 — empacotamento da migration 0171]
// Preço de atacado: quando a quantidade do item na venda chega à quantidade mínima, o PDV,
// o pedido e o Trevvo Móvel usam preco_atacado (se for menor que o preço da loja).
// Vazio/0 em qualquer um dos dois = produto sem preço de atacado. Não altera nenhum dado.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('produtos')
    let mudou = false
    const numeros = ['preco_atacado', 'qtd_minima_atacado']
    for (let i = 0; i < numeros.length; i++) {
      if (!col.fields.getByName(numeros[i])) {
        col.fields.add(new NumberField({ name: numeros[i], required: false, min: 0 }))
        mudou = true
      }
    }
    if (mudou) app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
