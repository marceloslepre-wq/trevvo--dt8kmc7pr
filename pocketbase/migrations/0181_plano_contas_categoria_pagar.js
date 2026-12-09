/// <reference path="../types.d.ts" />

// Categoria da conta no filtro simples de Contas a Pagar (Fornecedores, Impostos,
// Despesas fixas, Salários, Despesas financeiras, Outras despesas).
// Vazio = automático: herda da conta pai ou é sugerida pelo grupo/descrição da conta.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas')
    if (!col.fields.getByName('categoria_pagar')) {
      col.fields.add(new TextField({ name: 'categoria_pagar', required: false, max: 40 }))
      app.save(col)
    }
  },
  (app) => {
    // sem rollback
  },
)
