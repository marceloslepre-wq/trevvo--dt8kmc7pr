// @ts-check
/// <reference path="../types.d.ts" />
// [recarga 2026-12-12 — Estoque > Balanço: leituras com saldo no momento da 1ª leitura]

/**
 * Estoque > Balanço (contagem com a loja e os marketplaces vendendo)
 *
 * Rota única: POST /backend/v1/estoque/balanco   body: { acao, ... }
 *
 * Regra central: quando um produto é lido pela PRIMEIRA vez no balanço, o servidor guarda o
 * estoque do sistema naquele instante (inventarios_itens.saldo_na_contagem). O ajuste do item é
 * (contado - saldo_na_contagem) e é lançado na hora de aplicar, como diferença. Tudo o que
 * movimentar o produto depois da contagem (vendas, notas, transferências) continua valendo.
 *
 * Ações:
 *  - 'ler'        { inventario_id, codigo | produto_id, quantidade?, origem? }
 *                 Soma a quantidade ao item (negativa corrige). Aceita EAN com ou sem o zero
 *                 à esquerda (12x13 e 13x14), código interno e referência.
 *  - 'ler-lote'   { inventario_id, linhas: [{ codigo, quantidade }], origem? } (até 1000 linhas)
 *  - 'desfazer'   { leitura_id }
 *  - 'leituras'   { inventario_id, limite? }
 *  - 'incluir-nao-contados' { inventario_id }  (só balanço Geral: cria as linhas a zerar)
 *  - 'conferencia' { inventario_id }  itens + estoque atual + ajuste + se já foi aplicado
 *  - 'concluir'   { inventario_id }   confere que todos os ajustes estão no Kardex e finaliza
 *
 * O lançamento no Kardex é feito pelo navegador via POST /backend/v1/estoque/movimentar
 * (origens INVENTARIO_ENTRADA / INVENTARIO_SAIDA, documento_id = id do balanço), em lotes.
 * A conferência marca o que já está no Kardex, então repetir "Aplicar" nunca duplica ajuste.
 *
 * Regras do JSVM: sem require, sem spread, helpers definidos DENTRO do callback.
 */

routerAdd("POST", "/backend/v1/estoque/balanco", (c) => {
  const authRecord = c.auth || c.get("authRecord");
  if (!authRecord) {
    return c.json(401, { sucesso: false, message: "Autenticação necessária." });
  }

  const body = c.requestInfo().body || {};
  const acao = String(body.acao || "").trim();

  function esc(v) {
    return String(v === undefined || v === null ? "" : v).replace(
      /['"\\]/g,
      "",
    );
  }

  function num(v) {
    const n = Number(v);
    return isFinite(n) ? n : 0;
  }

  function arred(v, casas) {
    const f = Math.pow(10, casas);
    return Math.round(num(v) * f) / f;
  }

  function eMaster(auth) {
    try {
      const u = $app.findRecordById("_pb_users_auth_", auth.id);
      return !!(u && u.getString("tipo") === "master");
    } catch (_) {
      return false;
    }
  }

  function assinanteImpersonado(userId) {
    try {
      if (!$app.hasTable("master_impersonacoes")) return "";
      const recs = $app.findRecordsByFilter(
        "master_impersonacoes",
        "user_id = '" + esc(userId) + "'",
        "-created",
        1,
        0,
      );
      if (recs && recs.length > 0)
        return recs[0].getString("assinante_id") || "";
    } catch (_) {}
    return "";
  }

  // Usuário ERP, assinante e permissões do módulo estoque
  function contexto(auth) {
    let usuario = null;
    try {
      const r = $app.findRecordsByFilter(
        "usuarios",
        "auth_user_id = '" + esc(auth.id) + "' || id = '" + esc(auth.id) + "'",
        "-created",
        1,
        0,
      );
      if (r && r.length > 0) usuario = r[0];
    } catch (_) {}
    if (!usuario && auth.getString && auth.getString("email")) {
      try {
        const r = $app.findRecordsByFilter(
          "usuarios",
          "email = '" + esc(auth.getString("email")) + "'",
          "-created",
          1,
          0,
        );
        if (r && r.length > 0) usuario = r[0];
      } catch (_) {}
    }
    if (!usuario) throw new ForbiddenError("Usuário do ERP não encontrado.");

    const master = eMaster(auth);
    let assinanteId = usuario.getString("assinante_id");
    if (master) {
      const imp = assinanteImpersonado(auth.id);
      if (imp) assinanteId = imp;
    }
    if (!assinanteId) throw new ForbiddenError("Usuário sem assinante.");

    let admin = master;
    const perm = { ver: false, criar: false, editar: false, excluir: false };
    const perfilId = usuario.getString("perfil_id");
    if (perfilId) {
      try {
        const perfil = $app.findRecordById("perfis_acesso", perfilId);
        if (
          perfil &&
          perfil.getBool("ativo") &&
          perfil.getBool("administrador")
        )
          admin = true;
        if (!admin) {
          const ps = $app.findRecordsByFilter(
            "permissoes",
            "perfil_id = '" + esc(perfilId) + "' && modulo = 'estoque'",
            "",
            1,
            0,
          );
          if (ps && ps.length > 0) {
            perm.ver = ps[0].getBool("pode_ver");
            perm.criar = ps[0].getBool("pode_criar");
            perm.editar = ps[0].getBool("pode_editar");
            perm.excluir = ps[0].getBool("pode_excluir");
          }
        }
      } catch (_) {}
    }
    if (admin) {
      perm.ver = true;
      perm.criar = true;
      perm.editar = true;
      perm.excluir = true;
    }
    return {
      usuario: usuario,
      assinanteId: assinanteId,
      admin: admin,
      perm: perm,
    };
  }

  function exigirEmpresa(ctx, empresaId) {
    let emp = null;
    try {
      emp = $app.findRecordById("empresas", empresaId);
    } catch (_) {}
    if (!emp || emp.getString("assinante_id") !== ctx.assinanteId) {
      throw new ForbiddenError("Empresa não pertence ao seu cadastro.");
    }
    if (ctx.admin) return emp;
    if (ctx.usuario.getString("empresa_padrao_id") === empresaId) return emp;
    try {
      const v = $app.findRecordsByFilter(
        "usuarios_empresas",
        "usuario_id = '" +
          esc(ctx.usuario.id) +
          "' && empresa_id = '" +
          esc(empresaId) +
          "' && ativo = true",
        "",
        1,
        0,
      );
      if (v && v.length > 0) return emp;
    } catch (_) {}
    throw new ForbiddenError("Você não tem acesso a esta empresa.");
  }

  function carregarBalanco(ctx, inventarioId) {
    if (!inventarioId) throw new BadRequestError("Informe o balanço.");
    let inv = null;
    try {
      inv = $app.findRecordById("inventarios", inventarioId);
    } catch (_) {}
    if (!inv) throw new NotFoundError("Balanço não encontrado.");
    if (inv.getString("modo") !== "Balanço") {
      throw new BadRequestError("Este registro não é um balanço.");
    }
    const emp = exigirEmpresa(ctx, inv.getString("empresa_id"));
    return { inv: inv, emp: emp };
  }

  function exigirAberto(inv) {
    const st = inv.getString("status");
    if (st === "Finalizado" || st === "Cancelado") {
      throw new BadRequestError(
        "Este balanço já está " + st.toLowerCase() + ".",
      );
    }
  }

  function variantesGtin(codigo) {
    const cod = String(codigo || "")
      .trim()
      .toUpperCase();
    if (!/^\d+$/.test(cod)) return cod ? [cod] : [];
    const lista = [cod];
    if (cod.length === 12 || cod.length === 13) lista.push("0" + cod);
    if ((cod.length === 13 || cod.length === 14) && cod.charAt(0) === "0")
      lista.push(cod.slice(1));
    return lista;
  }

  // Produto pelo código: EAN (gtin / gtin_tributavel, com ou sem zero), código interno, referência
  function acharProduto(assinanteId, codigoRaw) {
    const cod = esc(String(codigoRaw || "").trim());
    if (!cod) return null;
    const base = "assinante_id = '" + esc(assinanteId) + "'";
    const vs = variantesGtin(cod);
    const partes = [];
    for (let i = 0; i < vs.length; i++) {
      partes.push(
        "gtin = '" + esc(vs[i]) + "' || gtin_tributavel = '" + esc(vs[i]) + "'",
      );
    }
    const tentativas = [];
    if (partes.length > 0)
      tentativas.push(base + " && (" + partes.join(" || ") + ")");
    if (/^\d{1,9}$/.test(cod))
      tentativas.push(base + " && codigo = " + parseInt(cod, 10));
    tentativas.push(base + " && referencia = '" + cod + "'");
    for (let t = 0; t < tentativas.length; t++) {
      try {
        const r = $app.findRecordsByFilter(
          "produtos",
          tentativas[t],
          "-ativo,-created",
          1,
          0,
        );
        if (r && r.length > 0) return r[0];
      } catch (_) {}
    }
    return null;
  }

  function saldoAtual(empresaId, produtoId) {
    try {
      const r = $app.findRecordsByFilter(
        "estoque_saldos",
        "empresa_id = '" +
          esc(empresaId) +
          "' && produto_id = '" +
          esc(produtoId) +
          "'",
        "-updated",
        1,
        0,
      );
      if (r && r.length > 0) {
        return {
          quantidade: r[0].getFloat("quantidade"),
          custo: r[0].getFloat("custo_medio"),
        };
      }
    } catch (_) {}
    return { quantidade: 0, custo: 0 };
  }

  function validarProdutoContavel(prod) {
    if (String(prod.getString("tipo") || "").toLowerCase() === "kit") {
      return "É um kit: conte os produtos que fazem parte dele, não o kit.";
    }
    if (String(prod.getString("tipo") || "").toLowerCase() === "serviço") {
      return "Serviço não tem estoque.";
    }
    if (!prod.getBool("controla_estoque")) {
      return "Este produto está marcado para não controlar estoque.";
    }
    return "";
  }

  // Lê um produto: cria o item na 1ª leitura (com o estoque do sistema daquele instante),
  // soma a quantidade e grava a leitura. Roda dentro de uma transação.
  function registrarLeitura(
    txApp,
    ctx,
    inv,
    prod,
    quantidade,
    origem,
    codigoLido,
  ) {
    const agora = new Date().toISOString();
    const empresaId = inv.getString("empresa_id");
    let item = null;
    try {
      const r = txApp.findRecordsByFilter(
        "inventarios_itens",
        "inventario_id = '" +
          esc(inv.id) +
          "' && produto_id = '" +
          esc(prod.id) +
          "'",
        "created",
        1,
        0,
      );
      if (r && r.length > 0) item = r[0];
    } catch (_) {}

    if (!item) {
      if (quantidade < 0) {
        throw new BadRequestError(
          "Este produto ainda não foi contado; não há o que diminuir.",
        );
      }
      let saldoQ = 0;
      let custo = 0;
      try {
        const s = txApp.findRecordsByFilter(
          "estoque_saldos",
          "empresa_id = '" +
            esc(empresaId) +
            "' && produto_id = '" +
            esc(prod.id) +
            "'",
          "-updated",
          1,
          0,
        );
        if (s && s.length > 0) {
          saldoQ = s[0].getFloat("quantidade");
          custo = s[0].getFloat("custo_medio");
        }
      } catch (_) {}
      if (!custo) custo = prod.getFloat("preco_custo") || 0;
      const colItens = txApp.findCollectionByNameOrId("inventarios_itens");
      item = new Record(colItens);
      item.set("inventario_id", inv.id);
      item.set("produto_id", prod.id);
      item.set("saldo_sistema", saldoQ);
      item.set("saldo_na_contagem", saldoQ);
      item.set("custo_unitario", custo);
      item.set("quantidade_contada", 0);
      item.set("primeira_leitura_em", agora);
      item.set("qtd_leituras", 0);
      item.set("ativo", true);
    } else if (item.getBool("nao_contado")) {
      // Produto que estava na lista "a zerar" e foi achado: passa a ser contado a partir de agora
      const s2 = saldoAtual(empresaId, prod.id);
      item.set("nao_contado", false);
      item.set("saldo_sistema", s2.quantidade);
      item.set("saldo_na_contagem", s2.quantidade);
      item.set("quantidade_contada", 0);
      item.set("primeira_leitura_em", agora);
    }

    const contadaAntes = item.getFloat("quantidade_contada") || 0;
    const contada = arred(contadaAntes + quantidade, 4);
    if (contada < 0) {
      throw new BadRequestError(
        "A quantidade contada não pode ficar negativa (contado até agora: " +
          contadaAntes +
          ").",
      );
    }
    const snap = item.getFloat("saldo_na_contagem");
    const custoItem = item.getFloat("custo_unitario");
    const dif = arred(contada - snap, 4);
    item.set("quantidade_contada", contada);
    item.set("diferenca", dif);
    item.set("valor_diferenca", arred(dif * custoItem, 2));
    item.set("contado_por", ctx.usuario.id);
    item.set("contado_em", agora);
    item.set("ultima_leitura_em", agora);
    item.set("qtd_leituras", (item.getInt("qtd_leituras") || 0) + 1);
    txApp.save(item);

    const colLeit = txApp.findCollectionByNameOrId("inventarios_leituras");
    const leit = new Record(colLeit);
    leit.set("inventario_id", inv.id);
    leit.set("item_id", item.id);
    leit.set("produto_id", prod.id);
    leit.set("quantidade", quantidade);
    leit.set("origem", origem || "Digitação");
    leit.set("codigo_lido", String(codigoLido || "").slice(0, 60));
    leit.set("usuario_id", ctx.usuario.id);
    leit.set("usuario_nome", ctx.usuario.getString("nome"));
    txApp.save(leit);

    if (inv.getString("status") === "Aberto") {
      inv.set("status", "Em contagem");
      txApp.save(inv);
    }

    return {
      leitura_id: leit.id,
      item_id: item.id,
      produto_id: prod.id,
      codigo: prod.getInt("codigo"),
      descricao: prod.getString("descricao"),
      quantidade_lida: quantidade,
      quantidade_contada: contada,
    };
  }

  function produtoResumo(prodId, cache) {
    if (cache[prodId]) return cache[prodId];
    let p = null;
    try {
      const r = $app.findRecordById("produtos", prodId);
      let unidade = "";
      try {
        const uId = r.getString("unidade_id");
        if (uId)
          unidade = $app
            .findRecordById("unidades_medida", uId)
            .getString("sigla");
      } catch (_) {}
      p = {
        id: r.id,
        codigo: r.getInt("codigo"),
        descricao: r.getString("descricao"),
        gtin: r.getString("gtin"),
        referencia: r.getString("referencia"),
        unidade: unidade,
        controla_lote: r.getBool("controla_lote_validade"),
        ativo: r.getBool("ativo"),
      };
    } catch (_) {
      p = {
        id: prodId,
        codigo: 0,
        descricao: "(produto não encontrado)",
        gtin: "",
        referencia: "",
      };
    }
    cache[prodId] = p;
    return p;
  }

  try {
    const ctx = contexto(authRecord);
    if (!ctx.perm.ver)
      throw new ForbiddenError("Sem acesso ao módulo Estoque.");

    // ------------------------------------------------------------------ ler
    if (acao === "ler") {
      if (!ctx.perm.criar)
        throw new ForbiddenError("Sem permissão para lançar contagem.");
      const b = carregarBalanco(ctx, esc(body.inventario_id));
      exigirAberto(b.inv);
      const qtd =
        body.quantidade === undefined || body.quantidade === null
          ? 1
          : num(body.quantidade);
      if (!qtd)
        throw new BadRequestError("Informe uma quantidade diferente de zero.");
      if (Math.abs(qtd) > 1000000)
        throw new BadRequestError("Quantidade muito alta.");
      let prod = null;
      if (body.produto_id) {
        try {
          prod = $app.findRecordById("produtos", esc(body.produto_id));
          if (prod.getString("assinante_id") !== ctx.assinanteId) prod = null;
        } catch (_) {
          prod = null;
        }
      } else {
        prod = acharProduto(ctx.assinanteId, body.codigo);
      }
      if (!prod) {
        return c.json(404, {
          sucesso: false,
          message:
            'Produto não encontrado pelo código "' + esc(body.codigo) + '".',
        });
      }
      const motivo = validarProdutoContavel(prod);
      if (motivo) return c.json(400, { sucesso: false, message: motivo });
      let res = null;
      $app.runInTransaction((txApp) => {
        const invTx = txApp.findRecordById("inventarios", b.inv.id);
        res = registrarLeitura(
          txApp,
          ctx,
          invTx,
          prod,
          qtd,
          esc(body.origem) || "Digitação",
          body.codigo || "",
        );
      });
      return c.json(200, { sucesso: true, leitura: res });
    }

    // ------------------------------------------------------------- ler-lote
    if (acao === "ler-lote") {
      if (!ctx.perm.criar)
        throw new ForbiddenError("Sem permissão para lançar contagem.");
      const b = carregarBalanco(ctx, esc(body.inventario_id));
      exigirAberto(b.inv);
      const linhas = Array.isArray(body.linhas) ? body.linhas : [];
      if (linhas.length === 0)
        throw new BadRequestError("Nenhuma linha enviada.");
      if (linhas.length > 1000)
        throw new BadRequestError("Envie no máximo 1000 linhas por vez.");
      const origem = esc(body.origem) || "Arquivo";
      const gravadas = [];
      const problemas = [];
      $app.runInTransaction((txApp) => {
        const invTx = txApp.findRecordById("inventarios", b.inv.id);
        for (let i = 0; i < linhas.length; i++) {
          const ln = linhas[i] || {};
          const cod = String(ln.codigo || "").trim();
          const q = num(ln.quantidade);
          const ref = ln.linha || i + 1;
          if (!cod) {
            problemas.push({
              linha: ref,
              codigo: "",
              motivo: "Linha sem código.",
            });
            continue;
          }
          if (!q || q < 0) {
            problemas.push({
              linha: ref,
              codigo: cod,
              motivo: "Quantidade inválida.",
            });
            continue;
          }
          const prod = acharProduto(ctx.assinanteId, cod);
          if (!prod) {
            problemas.push({
              linha: ref,
              codigo: cod,
              motivo: "Produto não encontrado.",
            });
            continue;
          }
          const motivo = validarProdutoContavel(prod);
          if (motivo) {
            problemas.push({ linha: ref, codigo: cod, motivo: motivo });
            continue;
          }
          gravadas.push(
            registrarLeitura(txApp, ctx, invTx, prod, q, origem, cod),
          );
        }
      });
      return c.json(200, {
        sucesso: true,
        gravadas: gravadas.length,
        problemas: problemas,
      });
    }

    // ------------------------------------------------------------- desfazer
    if (acao === "desfazer") {
      if (!ctx.perm.criar)
        throw new ForbiddenError("Sem permissão para corrigir contagem.");
      let leit = null;
      try {
        leit = $app.findRecordById(
          "inventarios_leituras",
          esc(body.leitura_id),
        );
      } catch (_) {}
      if (!leit) throw new NotFoundError("Leitura não encontrada.");
      const b = carregarBalanco(ctx, leit.getString("inventario_id"));
      exigirAberto(b.inv);
      if (leit.getBool("desfeita")) {
        return c.json(200, {
          sucesso: true,
          message: "Leitura já tinha sido desfeita.",
        });
      }
      $app.runInTransaction((txApp) => {
        const l = txApp.findRecordById("inventarios_leituras", leit.id);
        l.set("desfeita", true);
        txApp.save(l);
        const itemId = l.getString("item_id");
        if (!itemId) return;
        let item = null;
        try {
          item = txApp.findRecordById("inventarios_itens", itemId);
        } catch (_) {}
        if (!item) return;
        const restantes = txApp.findRecordsByFilter(
          "inventarios_leituras",
          "item_id = '" + esc(itemId) + "' && desfeita = false",
          "",
          1,
          0,
        );
        if (!restantes || restantes.length === 0) {
          // Nenhuma leitura válida: o produto volta a "não contado" (some da lista)
          txApp.delete(item);
          return;
        }
        let contada = arred(
          item.getFloat("quantidade_contada") - l.getFloat("quantidade"),
          4,
        );
        if (contada < 0) contada = 0;
        const dif = arred(contada - item.getFloat("saldo_na_contagem"), 4);
        item.set("quantidade_contada", contada);
        item.set("diferenca", dif);
        item.set(
          "valor_diferenca",
          arred(dif * item.getFloat("custo_unitario"), 2),
        );
        item.set(
          "qtd_leituras",
          Math.max(0, (item.getInt("qtd_leituras") || 1) - 1),
        );
        txApp.save(item);
      });
      return c.json(200, { sucesso: true });
    }

    // ------------------------------------------------------------- leituras
    if (acao === "leituras") {
      const b = carregarBalanco(ctx, esc(body.inventario_id));
      const limite = Math.min(
        Math.max(parseInt(body.limite, 10) || 30, 1),
        500,
      );
      const recs = $app.findRecordsByFilter(
        "inventarios_leituras",
        "inventario_id = '" + esc(b.inv.id) + "'",
        "-created",
        limite,
        0,
      );
      const cache = {};
      const lista = [];
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        const p = produtoResumo(r.getString("produto_id"), cache);
        lista.push({
          id: r.id,
          produto_id: r.getString("produto_id"),
          codigo: p.codigo,
          descricao: p.descricao,
          quantidade: r.getFloat("quantidade"),
          origem: r.getString("origem"),
          codigo_lido: r.getString("codigo_lido"),
          usuario_nome: r.getString("usuario_nome"),
          desfeita: r.getBool("desfeita"),
          criado_em: String(r.get("created")),
        });
      }
      return c.json(200, { sucesso: true, leituras: lista });
    }

    // ------------------------------------------------- incluir-nao-contados
    if (acao === "incluir-nao-contados") {
      if (!ctx.perm.editar)
        throw new ForbiddenError("Sem permissão para preparar o ajuste.");
      const b = carregarBalanco(ctx, esc(body.inventario_id));
      exigirAberto(b.inv);
      if (b.inv.getString("tipo") !== "Geral") {
        throw new BadRequestError(
          "Só o balanço geral zera os produtos não contados.",
        );
      }
      const empresaId = b.inv.getString("empresa_id");
      const jaTem = {};
      const existentes = $app.findRecordsByFilter(
        "inventarios_itens",
        "inventario_id = '" + esc(b.inv.id) + "'",
        "",
        100000,
        0,
      );
      for (let i = 0; i < existentes.length; i++)
        jaTem[existentes[i].getString("produto_id")] = 1;
      const saldos = $app.findRecordsByFilter(
        "estoque_saldos",
        "empresa_id = '" + esc(empresaId) + "' && quantidade != 0",
        "",
        100000,
        0,
      );
      let criados = 0;
      $app.runInTransaction((txApp) => {
        const colItens = txApp.findCollectionByNameOrId("inventarios_itens");
        for (let i = 0; i < saldos.length; i++) {
          const s = saldos[i];
          const pid = s.getString("produto_id");
          if (!pid || jaTem[pid]) continue;
          let prod = null;
          try {
            prod = txApp.findRecordById("produtos", pid);
          } catch (_) {}
          if (!prod || validarProdutoContavel(prod)) continue;
          jaTem[pid] = 1;
          const q = s.getFloat("quantidade");
          const custo =
            s.getFloat("custo_medio") || prod.getFloat("preco_custo") || 0;
          const it = new Record(colItens);
          it.set("inventario_id", b.inv.id);
          it.set("produto_id", pid);
          it.set("saldo_sistema", q);
          it.set("saldo_na_contagem", q);
          it.set("quantidade_contada", 0);
          it.set("diferenca", arred(-q, 4));
          it.set("valor_diferenca", arred(-q * custo, 2));
          it.set("custo_unitario", custo);
          it.set("nao_contado", true);
          it.set("qtd_leituras", 0);
          it.set("ativo", true);
          txApp.save(it);
          criados++;
        }
      });
      return c.json(200, { sucesso: true, incluidos: criados });
    }

    // ----------------------------------------------------------- conferencia
    if (acao === "conferencia" || acao === "concluir") {
      const b = carregarBalanco(ctx, esc(body.inventario_id));
      const empresaId = b.inv.getString("empresa_id");
      const itens = $app.findRecordsByFilter(
        "inventarios_itens",
        "inventario_id = '" + esc(b.inv.id) + "'",
        "created",
        100000,
        0,
      );
      // Estoque atual da empresa (uma leitura só)
      const saldoMap = {};
      const saldos = $app.findRecordsByFilter(
        "estoque_saldos",
        "empresa_id = '" + esc(empresaId) + "'",
        "",
        100000,
        0,
      );
      for (let i = 0; i < saldos.length; i++) {
        saldoMap[saldos[i].getString("produto_id")] = {
          q: saldos[i].getFloat("quantidade"),
          c: saldos[i].getFloat("custo_medio"),
        };
      }
      // Ajustes já lançados no Kardex por este balanço
      const aplicado = {};
      const movs = $app.findRecordsByFilter(
        "estoque_movimentos",
        "empresa_id = '" +
          esc(empresaId) +
          "' && documento_id = '" +
          esc(b.inv.id) +
          "'",
        "",
        100000,
        0,
      );
      for (let i = 0; i < movs.length; i++) {
        const pid = movs[i].getString("produto_id");
        const sinal = movs[i].getString("tipo") === "Saída" ? -1 : 1;
        aplicado[pid] = arred(
          (aplicado[pid] || 0) + sinal * movs[i].getFloat("quantidade"),
          4,
        );
      }

      const cache = {};
      const lista = [];
      let pendentes = 0;
      for (let i = 0; i < itens.length; i++) {
        const it = itens[i];
        const pid = it.getString("produto_id");
        const naoContado = it.getBool("nao_contado");
        const atual = saldoMap[pid] ? saldoMap[pid].q : 0;
        const custo =
          it.getFloat("custo_unitario") ||
          (saldoMap[pid] ? saldoMap[pid].c : 0);
        const snapRaw = it.get("saldo_na_contagem");
        const snap =
          snapRaw === null || snapRaw === undefined || snapRaw === ""
            ? it.getFloat("saldo_sistema")
            : it.getFloat("saldo_na_contagem");
        const contada = it.getFloat("quantidade_contada");
        const jaAplicado = aplicado[pid] !== undefined;
        // Não contado (balanço geral): zera o que houver AGORA
        let ajuste = naoContado ? arred(-atual, 4) : arred(contada - snap, 4);
        if (jaAplicado) ajuste = aplicado[pid];
        const p = produtoResumo(pid, cache);
        const loteSemNumero = p.controla_lote && ajuste > 0 && !jaAplicado;
        if (!jaAplicado && ajuste !== 0 && !loteSemNumero) pendentes++;
        lista.push({
          item_id: it.id,
          produto_id: pid,
          codigo: p.codigo,
          descricao: p.descricao,
          gtin: p.gtin,
          referencia: p.referencia,
          unidade: p.unidade,
          produto_ativo: p.ativo,
          nao_contado: naoContado,
          quantidade_contada: contada,
          saldo_na_contagem: snap,
          saldo_atual: atual,
          movimentou_durante: !naoContado && arred(atual - snap, 4) !== 0,
          ajuste: ajuste,
          custo_unitario: custo,
          custo_atual: (saldoMap[pid] && saldoMap[pid].c) || custo,
          valor_ajuste: arred(ajuste * custo, 2),
          ja_aplicado: jaAplicado,
          lote_requer_manual: loteSemNumero,
          qtd_leituras: it.getInt("qtd_leituras"),
          primeira_leitura_em: it.getString("primeira_leitura_em"),
          ultima_leitura_em: it.getString("ultima_leitura_em"),
        });
      }

      if (acao === "conferencia") {
        return c.json(200, {
          sucesso: true,
          balanco: {
            id: b.inv.id,
            numero: b.inv.getInt("numero"),
            status: b.inv.getString("status"),
            tipo: b.inv.getString("tipo"),
            empresa_id: empresaId,
          },
          itens: lista,
          pendentes: pendentes,
        });
      }

      // concluir
      if (!ctx.perm.editar)
        throw new ForbiddenError("Sem permissão para aplicar o balanço.");
      exigirAberto(b.inv);
      if (pendentes > 0) {
        throw new BadRequestError(
          "Ainda há " +
            pendentes +
            " ajuste(s) sem lançamento no Kardex. Clique em Aplicar de novo.",
        );
      }
      const agora = new Date().toISOString();
      $app.runInTransaction((txApp) => {
        for (let i = 0; i < lista.length; i++) {
          const l = lista[i];
          if (!l.nao_contado) continue;
          try {
            const it = txApp.findRecordById("inventarios_itens", l.item_id);
            it.set("diferenca", l.ajuste);
            it.set("valor_diferenca", l.valor_ajuste);
            txApp.save(it);
          } catch (_) {}
        }
        const invTx = txApp.findRecordById("inventarios", b.inv.id);
        invTx.set("status", "Finalizado");
        invTx.set("data_finalizacao", agora);
        invTx.set("aplicado_em", agora);
        invTx.set("usuario_finalizacao_id", ctx.usuario.id);
        txApp.save(invTx);
      });
      return c.json(200, { sucesso: true, message: "Balanço finalizado." });
    }

    return c.json(400, {
      sucesso: false,
      message: "Ação desconhecida: " + esc(acao),
    });
  } catch (err) {
    const msg = (err && err.message) || String(err);
    let status = 500;
    if (err instanceof BadRequestError) status = 400;
    else if (err instanceof ForbiddenError) status = 403;
    else if (err instanceof NotFoundError) status = 404;
    else if (/não|sem |Informe|Envie|Quantidade|kit/i.test(msg)) status = 400;
    return c.json(status, { sucesso: false, message: msg });
  }
});
