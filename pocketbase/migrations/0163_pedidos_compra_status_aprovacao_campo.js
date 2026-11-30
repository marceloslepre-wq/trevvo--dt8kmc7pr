/// <reference path="../types.d.ts" />

// Garante 'Aguardando aprovação' e 'Aprovado' no select 'status' de pedidos_compra.
// Lição das migrations 0147-0151 (vendas): alterar campo.values não persiste no schema ao vivo.
// Aqui o campo é substituído por um SelectField NOVO com o MESMO id do campo atual
// (fields.add com id existente substitui no lugar, sem apagar a coluna nem os dados).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pedidos_compra')
    const atual = col.fields.getByName('status')
    if (!atual) return
    // Sem o id do campo atual, recriar apagaria a coluna e os status gravados: aborta.
    if (!atual.id) throw new Error('0163: id do campo status não encontrado; nada alterado.')

    const lista = [
      'Rascunho',
      'Aguardando aprovação',
      'Aprovado',
      'Enviado',
      'Parcialmente recebido',
      'Recebido',
      'Cancelado',
    ]
    try {
      const existentes = atual.values || []
      for (let i = 0; i < existentes.length; i++) {
        const v = String(existentes[i])
        if (lista.indexOf(v) < 0) lista.push(v)
      }
    } catch (_) {}

    col.fields.add(
      new SelectField({
        id: atual.id,
        name: 'status',
        required: true,
        maxSelect: 1,
        values: lista,
      }),
    )
    app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
