/// <reference path="../pb_data/types.d.ts" />
/**
 * Limpeza do MOVIMENTO de teste antes da virada (uso único, 30/11/2026).
 *
 * POST /backend/v1/master/limpeza-movimentos-v3
 *   body { acao: 'previa' }                         -> contagem do que será apagado/ajustado
 *   body { acao: 'backup' }                         -> JSON com todos os registros que serão apagados
 *   body { acao: 'executar', confirmacao: 'LIMPAR' } -> apaga tudo numa transação
 *
 * MANTÉM os cadastros reais: produtos, clientes, fornecedores, marcas, classificação, perfis,
 * preços por loja/canal, vínculos de anúncios, usuários, empresas, configurações, Focus,
 * contas financeiras (saldo atual volta ao inicial), terminais, notas antigas do Uniplus,
 * integrações, logs. Documentos fiscais de PRODUÇÃO nunca são apagados.
 * APAGA movimento: vendas/pedidos, caixas, financeiro, compras, notas de entrada, estoque
 * (saldos, movimentos, lotes), transferências, inventários, documentos fiscais de homologação,
 * SPED, vales-troca, fila do ML e os cadastros de treino (nome com "TREINO").
 * Zera a numeração de vendas, pedidos de compra, transferências e inventários, limpa o
 * "preço de compra da última nota" que veio de notas de teste e, no fim, zera relações
 * opcionais que ficaram apontando para registros apagados (lição de 21/11).
 *
 * Exclusões por SQL direto (ignora os hooks de "nunca apagar", de propósito).
 * Helpers dentro do callback, sem require, sem spread.
 */
routerAdd(
  'POST',
  '/backend/v1/master/limpeza-movimentos-v3',
  (c) => {
    function exigirMaster(auth) {
      if (!auth || !auth.id) {
        throw new ForbiddenError('Acesso restrito ao usuário Master.')
      }
      let userRec = null
      try {
        userRec = $app.findRecordById('_pb_users_auth_', auth.id)
      } catch (_) {
        throw new ForbiddenError('Usuário não localizado.')
      }
      if (!userRec || userRec.getString('tipo') !== 'master') {
        throw new ForbiddenError(
          'Acesso negado. Apenas o usuário Master pode limpar os dados de teste.',
        )
      }
      return userRec
    }

    function assinanteDoMaster(auth) {
      let recs = []
      try {
        recs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + auth.id + "'",
          '-created',
          1,
          0,
        )
      } catch (_) {}
      if ((!recs || recs.length === 0) && auth.getString('email')) {
        try {
          recs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + auth.getString('email') + "'",
            '-created',
            1,
            0,
          )
        } catch (_) {}
      }
      if (!recs || recs.length === 0 || !recs[0].getString('assinante_id')) {
        throw new BadRequestError('Não encontrei o assinante do usuário Master.')
      }
      return $app.findRecordById('assinantes', recs[0].getString('assinante_id'))
    }

    function contar(app, tabela, where) {
      const m = new DynamicModel({ total: 0 })
      app
        .db()
        .newQuery('SELECT COUNT(*) AS total FROM ' + tabela + ' WHERE ' + where)
        .one(m)
      return m.total || 0
    }

    function listarIds(app, tabela, where) {
      const rows = arrayOf(new DynamicModel({ id: '' }))
      app
        .db()
        .newQuery('SELECT id FROM ' + tabela + ' WHERE ' + where + ' LIMIT 20000')
        .all(rows)
      const ids = []
      for (let i = 0; i < rows.length; i++) ids.push(rows[i].id)
      return ids
    }

    function montarPlano(ass) {
      const A = "'" + ass.id + "'"
      const empresas = $app.findRecordsByFilter('empresas', 'assinante_id = ' + A, 'codigo', 500, 0)
      const empIds = []
      for (let i = 0; i < empresas.length; i++) empIds.push("'" + empresas[i].id + "'")
      const E = empIds.length > 0 ? empIds.join(',') : "''"

      // Documentos fiscais: só homologação (produção nunca sai)
      const DOCS = 'empresa_id IN (' + E + ") AND COALESCE(ambiente, '') != 'Produção'"
      // Cadastros de treino
      const PT = 'assinante_id = ' + A + " AND descricao LIKE '%TREINO%'"
      const PTsub = 'produto_id IN (SELECT id FROM produtos WHERE ' + PT + ')'
      const CT = 'assinante_id = ' + A + " AND nome_razao_social LIKE '%TREINO%'"
      const FT = 'assinante_id = ' + A + " AND razao_social LIKE '%TREINO%'"

      // Ordem: filhos antes dos pais. [grupo, tabela, where]
      const apagar = [
        [
          'Fiscal',
          'documentos_fiscais_itens',
          'documento_id IN (SELECT id FROM documentos_fiscais WHERE ' + DOCS + ')',
        ],
        [
          'Fiscal',
          'documentos_fiscais_cartas',
          'documento_id IN (SELECT id FROM documentos_fiscais WHERE ' + DOCS + ')',
        ],
        ['Fiscal', 'documentos_fiscais', DOCS],
        ['Fiscal', 'inutilizacoes', 'empresa_id IN (' + E + ')'],
        ['SPED', 'sped_ajustes_apuracao', 'empresa_id IN (' + E + ')'],
        ['SPED', 'sped_arquivos', 'empresa_id IN (' + E + ')'],
        [
          'Vendas',
          'vendas_pagamentos',
          'venda_id IN (SELECT id FROM vendas WHERE empresa_id IN (' + E + '))',
        ],
        [
          'Vendas',
          'vendas_itens',
          'venda_id IN (SELECT id FROM vendas WHERE empresa_id IN (' + E + '))',
        ],
        ['Vendas', 'vales_troca', 'empresa_id IN (' + E + ')'],
        ['Vendas', 'pdv_vendas_pendentes', 'empresa_id IN (' + E + ')'],
        ['Vendas', 'vendas', 'empresa_id IN (' + E + ')'],
        [
          'Caixa',
          'caixa_sessoes_movimentos',
          'caixa_sessao_id IN (SELECT id FROM caixa_sessoes WHERE empresa_id IN (' +
            E +
            ')) OR empresa_id IN (' +
            E +
            ')',
        ],
        ['Caixa', 'caixa_sessoes', 'empresa_id IN (' + E + ')'],
        ['Financeiro', 'extratos_linhas', 'empresa_id IN (' + E + ')'],
        ['Financeiro', 'pagamentos_baixas', 'empresa_id IN (' + E + ')'],
        ['Financeiro', 'movimentacoes_financeiras', 'empresa_id IN (' + E + ')'],
        ['Financeiro', 'contas_receber', 'empresa_id IN (' + E + ')'],
        ['Financeiro', 'contas_pagar', 'empresa_id IN (' + E + ')'],
        ['Financeiro', 'pagamentos_lotes', 'empresa_id IN (' + E + ')'],
        [
          'Compras',
          'notas_entrada_parcelas',
          'nota_id IN (SELECT id FROM notas_entrada WHERE empresa_id IN (' + E + '))',
        ],
        [
          'Compras',
          'notas_entrada_itens',
          'nota_id IN (SELECT id FROM notas_entrada WHERE empresa_id IN (' + E + '))',
        ],
        ['Compras', 'notas_entrada', 'empresa_id IN (' + E + ')'],
        [
          'Compras',
          'pedidos_compra_itens',
          'pedido_id IN (SELECT id FROM pedidos_compra WHERE empresa_id IN (' + E + '))',
        ],
        ['Compras', 'pedidos_compra', 'empresa_id IN (' + E + ')'],
        [
          'Estoque',
          'inventarios_itens',
          'inventario_id IN (SELECT id FROM inventarios WHERE empresa_id IN (' + E + '))',
        ],
        ['Estoque', 'inventarios', 'empresa_id IN (' + E + ')'],
        [
          'Estoque',
          'transferencias_itens',
          'transferencia_id IN (SELECT id FROM transferencias WHERE empresa_origem_id IN (' +
            E +
            ') OR empresa_destino_id IN (' +
            E +
            '))',
        ],
        [
          'Estoque',
          'transferencias',
          'empresa_origem_id IN (' + E + ') OR empresa_destino_id IN (' + E + ')',
        ],
        ['Estoque', 'lotes', 'empresa_id IN (' + E + ')'],
        ['Estoque', 'estoque_movimentos', 'empresa_id IN (' + E + ')'],
        ['Estoque', 'estoque_saldos', 'empresa_id IN (' + E + ')'],
        [
          'Integrações',
          'mercadolivre_notificacoes',
          'assinante_id = ' + A + ' OR empresa_id IN (' + E + ')',
        ],
        [
          'Treino',
          'produtos_kit_itens',
          'produto_kit_id IN (SELECT id FROM produtos WHERE ' +
            PT +
            ') OR produto_item_id IN (SELECT id FROM produtos WHERE ' +
            PT +
            ')',
        ],
        ['Treino', 'produtos_fornecedores', PTsub],
        ['Treino', 'produtos_conversoes_unidade', PTsub],
        ['Treino', 'produtos_historico', PTsub],
        ['Treino', 'produtos_precos_canal', PTsub],
        ['Treino', 'produtos_precos_empresa', PTsub],
        ['Treino', 'produtos_vinculos_anuncios', PTsub],
        ['Treino', 'produtos', PT],
        ['Treino', 'clientes', CT],
        [
          'Treino',
          'produtos_fornecedores',
          'fornecedor_id IN (SELECT id FROM fornecedores WHERE ' + FT + ')',
        ],
        ['Treino', 'fornecedores', FT],
        [
          'Numeração',
          'sequencias',
          'assinante_id = ' +
            A +
            " AND tipo IN ('vendas','pedidos_compra','transferencias','inventarios')",
        ],
      ]

      const atualizar = [
        [
          'Financeiro',
          'contas_financeiras',
          'saldo_atual = saldo_inicial',
          'empresa_id IN (' + E + ')',
          'Saldo atual volta ao saldo inicial',
        ],
        [
          'Cadastros',
          'produtos',
          "preco_compra = 0, creditos_compra_unitario = 0, data_ultima_compra = '', nota_ultima_compra = ''",
          'assinante_id = ' + A + " AND nota_ultima_compra LIKE 'NF %'",
          'Preço de compra da última nota (vinha de notas de teste)',
        ],
      ]

      return {
        empresas: empresas,
        apagar: apagar,
        atualizar: atualizar,
        A: A,
        E: E,
      }
    }

    function listarNomes(app, sql) {
      const rows = arrayOf(new DynamicModel({ nome: '' }))
      try {
        app.db().newQuery(sql).all(rows)
      } catch (_) {}
      const out = []
      for (let i = 0; i < rows.length; i++) out.push(rows[i].nome)
      return out
    }

    // Zera relações opcionais (seleção única) que apontam para registros que não existem mais.
    function zerarOrfaos(app) {
      let total = 0
      let colecoes = []
      try {
        colecoes = app.findAllCollections()
      } catch (_) {
        return 0
      }
      for (let i = 0; i < colecoes.length; i++) {
        const col = colecoes[i]
        if (!col || col.type === 'view' || col.system) continue
        const campos = col.fields || []
        for (let j = 0; j < campos.length; j++) {
          const f = campos[j]
          if (!f) continue
          const tipo = typeof f.type === 'function' ? f.type() : f.type
          if (tipo !== 'relation') continue
          if (Number(f.maxSelect || 1) > 1 || f.required) continue
          let destino = ''
          try {
            const cd = app.findCollectionByNameOrId(f.collectionId)
            if (!cd || cd.type === 'view') continue
            destino = cd.name
          } catch (_) {
            continue
          }
          try {
            const res = app
              .db()
              .newQuery(
                'UPDATE [' +
                  col.name +
                  '] SET [' +
                  f.name +
                  "] = '' WHERE [" +
                  f.name +
                  "] != '' AND [" +
                  f.name +
                  '] NOT IN (SELECT id FROM [' +
                  destino +
                  '])',
              )
              .execute()
            try {
              total += Number(res.rowsAffected()) || 0
            } catch (_) {}
          } catch (_) {}
        }
      }
      return total
    }

    const auth = c.auth || c.get('authRecord')

    try {
      exigirMaster(auth)
      const ass = assinanteDoMaster(auth)

      let body = {}
      try {
        body = c.requestInfo().body || {}
      } catch (_) {}
      const acao = (body.acao || 'previa').toString()

      const plano = montarPlano(ass)

      if (acao === 'previa') {
        const itens = []
        const erros = []
        for (let i = 0; i < plano.apagar.length; i++) {
          const p = plano.apagar[i]
          try {
            if (!$app.hasTable(p[1])) continue
            itens.push({
              grupo: p[0],
              tabela: p[1],
              registros: contar($app, p[1], p[2]),
              acao: 'apagar',
            })
          } catch (e) {
            erros.push({ tabela: p[1], erro: (e && e.message) || String(e) })
          }
        }
        for (let j = 0; j < plano.atualizar.length; j++) {
          const u = plano.atualizar[j]
          try {
            if (!$app.hasTable(u[1])) continue
            itens.push({
              grupo: u[0],
              tabela: u[1],
              registros: contar($app, u[1], u[3]),
              acao: 'ajustar',
              detalhe: u[4],
            })
          } catch (e) {
            erros.push({ tabela: u[1], erro: (e && e.message) || String(e) })
          }
        }

        const produtosTreino = listarNomes(
          $app,
          "SELECT codigo || ' - ' || descricao AS nome FROM produtos WHERE assinante_id = " +
            plano.A +
            " AND descricao LIKE '%TREINO%' ORDER BY codigo LIMIT 50",
        )
        const clientesTreino = listarNomes(
          $app,
          'SELECT nome_razao_social AS nome FROM clientes WHERE assinante_id = ' +
            plano.A +
            " AND nome_razao_social LIKE '%TREINO%' LIMIT 50",
        )
        const produtosTeste = listarNomes(
          $app,
          "SELECT codigo || ' - ' || descricao AS nome FROM produtos WHERE assinante_id = " +
            plano.A +
            " AND descricao LIKE '%TESTE%' AND descricao NOT LIKE '%TREINO%' ORDER BY codigo LIMIT 50",
        )
        const clientesTeste = listarNomes(
          $app,
          'SELECT nome_razao_social AS nome FROM clientes WHERE assinante_id = ' +
            plano.A +
            " AND nome_razao_social LIKE '%TESTE%' AND nome_razao_social NOT LIKE '%TREINO%' LIMIT 50",
        )
        let docsProducao = 0
        try {
          docsProducao = contar(
            $app,
            'documentos_fiscais',
            'empresa_id IN (' + plano.E + ") AND ambiente = 'Produção'",
          )
        } catch (_) {}

        const empresas = []
        for (let k = 0; k < plano.empresas.length; k++) {
          empresas.push({
            id: plano.empresas[k].id,
            nome:
              plano.empresas[k].getString('nome_fantasia') ||
              plano.empresas[k].getString('razao_social'),
          })
        }

        return c.json(200, {
          sucesso: true,
          versao_hook: 'limpeza-movimentos-v3',
          assinante: { id: ass.id, nome: ass.getString('nome') },
          empresas: empresas,
          produtos_treino: produtosTreino,
          clientes_treino: clientesTreino,
          produtos_teste_mantidos: produtosTeste,
          clientes_teste_mantidos: clientesTeste,
          documentos_producao_mantidos: docsProducao,
          itens: itens,
          erros: erros,
        })
      }

      if (acao === 'backup') {
        const tabelas = {}
        for (let i = 0; i < plano.apagar.length; i++) {
          const p = plano.apagar[i]
          if (!$app.hasTable(p[1])) continue
          const ids = listarIds($app, p[1], p[2])
          if (ids.length === 0) continue
          let recs = []
          try {
            recs = $app.findRecordsByIds(p[1], ids)
          } catch (e) {
            tabelas[p[1]] = { erro: (e && e.message) || String(e), ids: ids }
            continue
          }
          tabelas[p[1]] = recs
        }
        return c.json(200, {
          sucesso: true,
          gerado_em: new Date().toISOString(),
          assinante: { id: ass.id, nome: ass.getString('nome') },
          tabelas: tabelas,
        })
      }

      if (acao === 'executar') {
        if ((body.confirmacao || '').toString().trim().toUpperCase() !== 'LIMPAR') {
          return c.json(400, {
            sucesso: false,
            message: 'Para executar, digite LIMPAR no campo de confirmação.',
          })
        }

        const resultado = []
        $app.runInTransaction((tx) => {
          for (let i = 0; i < plano.apagar.length; i++) {
            const p = plano.apagar[i]
            if (!tx.hasTable(p[1])) continue
            const antes = contar(tx, p[1], p[2])
            if (antes > 0) {
              tx.db()
                .newQuery('DELETE FROM ' + p[1] + ' WHERE ' + p[2])
                .execute()
            }
            resultado.push({ tabela: p[1], apagados: antes })
          }
          for (let j = 0; j < plano.atualizar.length; j++) {
            const u = plano.atualizar[j]
            if (!tx.hasTable(u[1])) continue
            tx.db()
              .newQuery('UPDATE ' + u[1] + ' SET ' + u[2] + ' WHERE ' + u[3])
              .execute()
            resultado.push({ tabela: u[1], ajustado: u[4] })
          }
          // Relações opcionais que ficaram apontando para registros apagados
          const orfaos = zerarOrfaos(tx)
          resultado.push({ tabela: 'relacoes_orfas', ajustado: orfaos + ' campo(s) zerado(s)' })
        })

        try {
          const laCol = $app.findCollectionByNameOrId('logs_auditoria')
          const logRec = new Record(laCol)
          logRec.set('usuario_id', auth.id)
          logRec.set(
            'usuario_nome',
            (auth.getString('name') || auth.getString('email')) + ' (modo master)',
          )
          logRec.set('tabela', 'limpeza_movimentos_teste')
          logRec.set('registro_id', ass.id)
          logRec.set('acao', 'exclusao')
          logRec.set('valores_depois', {
            evento: 'Limpeza do movimento de teste (virada)',
            resultado: resultado,
          })
          $app.save(logRec)
        } catch (errLog) {
          console.warn('[master/limpeza-movimentos] Não gravou o log de auditoria: ' + errLog)
        }

        return c.json(200, {
          sucesso: true,
          message:
            'Limpeza concluída. O movimento de teste foi apagado; os cadastros reais ficaram.',
          resultado: resultado,
        })
      }

      return c.json(400, {
        sucesso: false,
        message: 'Ação inválida. Use previa, backup ou executar.',
      })
    } catch (err) {
      if (err instanceof ForbiddenError || (err && err.name === 'ForbiddenError')) {
        return c.json(403, { sucesso: false, message: err.message })
      }
      console.error('[master/limpeza-movimentos] ' + ((err && err.message) || err))
      return c.json(500, {
        sucesso: false,
        message: 'Erro na limpeza dos dados de teste: ' + ((err && err.message) || String(err)),
      })
    }
  },
  $apis.requireAuth(),
)
