/// <reference path="../types.d.ts" />

// Estoque > Balanço (contagem com a loja aberta)
//
// - inventarios.modo: 'Balanço' marca os balanços novos (os inventários antigos ficam vazios
//   e continuam na tela Inventários / Bloco H).
// - inventarios.aplicado_em: quando o ajuste do balanço foi lançado no Kardex.
// - inventarios_itens.saldo_na_contagem: estoque do sistema no momento da PRIMEIRA leitura do
//   produto. O ajuste é (contado - saldo_na_contagem), lançado na hora de aplicar. Assim as
//   vendas, entradas e transferências feitas durante a contagem não distorcem o resultado.
// - inventarios_itens.primeira_leitura_em / ultima_leitura_em / qtd_leituras: trilha da contagem.
// - inventarios_itens.nao_contado: linha criada só para zerar um produto que não foi contado
//   (balanço geral).
// - inventarios_leituras: cada leitura (digitada, câmera ou arquivo) com hora, usuário e origem.
//   Gravada e lida só pelo hook estoque_balanco.js (regras nulas = só o servidor).
migrate(
  (app) => {
    const inv = app.findCollectionByNameOrId("inventarios");
    let mudouInv = false;
    if (!inv.fields.getByName("modo")) {
      inv.fields.add(new TextField({ name: "modo", required: false }));
      mudouInv = true;
    }
    if (!inv.fields.getByName("aplicado_em")) {
      inv.fields.add(new TextField({ name: "aplicado_em", required: false }));
      mudouInv = true;
    }
    if (mudouInv) app.save(inv);

    const itens = app.findCollectionByNameOrId("inventarios_itens");
    let mudouItens = false;
    if (!itens.fields.getByName("saldo_na_contagem")) {
      itens.fields.add(
        new NumberField({ name: "saldo_na_contagem", required: false }),
      );
      mudouItens = true;
    }
    if (!itens.fields.getByName("primeira_leitura_em")) {
      itens.fields.add(
        new TextField({ name: "primeira_leitura_em", required: false }),
      );
      mudouItens = true;
    }
    if (!itens.fields.getByName("ultima_leitura_em")) {
      itens.fields.add(
        new TextField({ name: "ultima_leitura_em", required: false }),
      );
      mudouItens = true;
    }
    if (!itens.fields.getByName("qtd_leituras")) {
      itens.fields.add(
        new NumberField({ name: "qtd_leituras", required: false }),
      );
      mudouItens = true;
    }
    if (!itens.fields.getByName("nao_contado")) {
      itens.fields.add(new BoolField({ name: "nao_contado", required: false }));
      mudouItens = true;
    }
    if (mudouItens) app.save(itens);

    if (!app.hasTable("inventarios_leituras")) {
      const usuariosColId = app.findCollectionByNameOrId("usuarios").id;
      const produtosColId = app.findCollectionByNameOrId("produtos").id;
      const col = new Collection({
        name: "inventarios_leituras",
        type: "base",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: "inventario_id",
            type: "relation",
            required: true,
            collectionId: inv.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: "item_id",
            type: "relation",
            required: false,
            collectionId: itens.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: "produto_id",
            type: "relation",
            required: true,
            collectionId: produtosColId,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: "quantidade", type: "number", required: false },
          { name: "origem", type: "text", required: false },
          { name: "codigo_lido", type: "text", required: false },
          {
            name: "usuario_id",
            type: "relation",
            required: false,
            collectionId: usuariosColId,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: "usuario_nome", type: "text", required: false },
          { name: "desfeita", type: "bool", required: false },
          {
            name: "created",
            type: "autodate",
            onCreate: true,
            onUpdate: false,
          },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: [
          "CREATE INDEX idx_inv_leituras_inventario ON inventarios_leituras (inventario_id)",
          "CREATE INDEX idx_inv_leituras_item ON inventarios_leituras (item_id)",
        ],
      });
      app.save(col);
    }

    try {
      app
        .db()
        .newQuery(
          "CREATE INDEX IF NOT EXISTS idx_inv_itens_inv_prod ON inventarios_itens (inventario_id, produto_id)",
        )
        .execute();
    } catch (_) {}
  },
  (app) => {
    // sem rollback
  },
);
