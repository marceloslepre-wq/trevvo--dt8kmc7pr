/// <reference path="../types.d.ts" />
// [recarga 2026-12-08 PR 190] [recarga 2026-12-08 PR 192 — custo médio refeito em todas as lojas] recarga do arquivo para o empacotamento pegar o hook alterado (lição v0.0.641)

/**
 * Correção do crédito de ICMS em notas de entrada (08/12/2026)
 *
 * Rota: POST /backend/v1/notas-entrada/corrigir-credito-icms
 * Body: { modo: 'previa' | 'executar' | 'custo_medio_previa' | 'custo_medio_executar' }
 *
 * Até a correção da importação do XML, cada item entrava com "aproveita crédito de ICMS"
 * desmarcado e o crédito nunca era calculado. Resultado: custo do item, preço de custo do
 * produto e custo médio ficaram sem o desconto do ICMS, e o SPED/Livro de Entradas ficariam
 * sem o crédito.
 *
 * Esta rota procura, nas empresas do assinante do usuário (só administrador), itens de notas
 * de compra (revenda, industrialização, bonificação) não canceladas de empresas do regime
 * normal, com ICMS destacado, CST que dá crédito e crédito desmarcado. Para cada item:
 *   - marca o crédito e grava valor_credito_icms = ICMS do item;
 *   - desconta o crédito do custo total e do custo unitário do item;
 *   - soma o crédito no cabeçalho da nota (credito_icms).
 * Se a nota já está Lançada, também:
 *   - corrige o movimento de estoque da nota (custo unitário, valor e custo médio posterior);
 *   - corrige o custo médio do saldo, se não houve outra entrada do produto depois e o
 *     custo médio atual ainda é o que a nota deixou;
 *   - corrige preço de custo, custo final e margem do produto, se o preço de custo atual
 *     ainda é o que a nota gravou;
 *   - corrige os créditos por unidade da última compra, se esta nota é a última compra.
 * O que não puder ser corrigido sozinho aparece na prévia como "conferir".
 * Fornecedor do Simples (CSOSN) fica de fora: o crédito depende do pCredSN do XML.
 */
routerAdd('POST', '/backend/v1/notas-entrada/corrigir-credito-icms', (c) => {
  const authRecord = c.auth || c.get('authRecord')
  if (!authRecord) {
    return c.json(401, { sucesso: false, message: 'Autenticação necessária.' })
  }

  let body = {}
  try {
    body = c.requestInfo().body || {}
  } catch (_) {}
  const executar = body.modo === 'executar'

  function r2(v) {
    return Math.round((Number(v) || 0) * 100) / 100
  }
  function r4(v) {
    return Math.round((Number(v) || 0) * 10000) / 10000
  }

  // ---------- Usuário, perfil e assinante (helpers dentro do callback: JSVM) ----------
  let usuarioRec = null
  try {
    const uRecs = $app.findRecordsByFilter(
      'usuarios',
      "auth_user_id = '" + authRecord.id + "' || id = '" + authRecord.id + "'",
      '-created',
      1,
      0,
    )
    if (uRecs.length > 0) usuarioRec = uRecs[0]
  } catch (_) {}

  let ehMaster = false
  try {
    const userRec = $app.findRecordById('_pb_users_auth_', authRecord.id)
    ehMaster = !!(userRec && userRec.getString('tipo') === 'master')
  } catch (_) {}

  let assinanteId = ''
  if (ehMaster) {
    try {
      if ($app.hasTable('master_impersonacoes')) {
        const imps = $app.findRecordsByFilter(
          'master_impersonacoes',
          "user_id = '" + authRecord.id + "'",
          '-created',
          1,
          0,
        )
        if (imps.length > 0) assinanteId = imps[0].getString('assinante_id') || ''
      }
    } catch (_) {}
  }
  if (!assinanteId && usuarioRec) assinanteId = usuarioRec.getString('assinante_id') || ''

  let ehAdmin = ehMaster
  if (!ehAdmin && usuarioRec && usuarioRec.getBool('ativo')) {
    try {
      const perfil = $app.findRecordById('perfis_acesso', usuarioRec.getString('perfil_id'))
      ehAdmin = !!(perfil && perfil.getBool('ativo') && perfil.getBool('administrador'))
    } catch (_) {}
  }
  if (!ehAdmin) {
    return c.json(403, { sucesso: false, message: 'Só um administrador pode rodar esta correção.' })
  }
  if (!assinanteId) {
    return c.json(400, { sucesso: false, message: 'Assinante do usuário não encontrado.' })
  }

  // ---------- Empresas do regime normal do assinante ----------
  const empresas = $app.findRecordsByFilter(
    'empresas',
    "assinante_id = '" + assinanteId + "'",
    '',
    0,
    0,
  )
  const empresasNormais = {}
  for (let e = 0; e < empresas.length; e++) {
    const emp = empresas[e]
    const crt = Number(emp.get('crt'))
    const reg = emp.getString('regime_apuracao')
    if (crt === 3 || reg === 'Lucro Real' || reg === 'Lucro Presumido') {
      empresasNormais[emp.id] = emp.getString('nome_fantasia') || emp.getString('razao_social')
    }
  }
  const idsEmpresas = Object.keys(empresasNormais)
  if (idsEmpresas.length === 0) {
    return c.json(200, { sucesso: true, executado: false, itens: [], resumo: { itens: 0 } })
  }

  const filtroEmpresas = idsEmpresas
    .map(function (id) {
      return "empresa_id = '" + id + "'"
    })
    .join(' || ')
  const notas = $app.findRecordsByFilter(
    'notas_entrada',
    '(' +
      filtroEmpresas +
      ") && status != 'Cancelada' && ativo = true && (tipo_entrada = 'Compra para revenda' || tipo_entrada = 'Compra para industrialização' || tipo_entrada = 'Bonificação')",
    'data_entrada,created',
    0,
    0,
  )

  // ---------- Modo custo médio: refaz as entradas que vieram depois da nota ----------
  // Para os produtos em que a correção não pôde mexer no custo médio (houve outra entrada
  // depois da nota), parte do custo médio que a nota deixou e refaz, em ordem, cada
  // movimento posterior do produto na empresa: entrada faz a média ponderada com o custo
  // do movimento (estorno volta pelo custo médio do momento); saída mantém o custo médio e
  // a venda passa a registrar esse custo (CMV). No fim, grava o custo médio do saldo.
  if (body.modo === 'custo_medio_previa' || body.modo === 'custo_medio_executar') {
    const gravarCm = body.modo === 'custo_medio_executar'
    const inicios = {}
    for (let n = 0; n < notas.length; n++) {
      const nt = notas[n]
      if (nt.getString('status') !== 'Lançada') continue
      const itensNt = $app.findRecordsByFilter(
        'notas_entrada_itens',
        "nota_id = '" + nt.id + "' && ativo = true",
        'numero_item',
      )
      for (let i = 0; i < itensNt.length; i++) {
        const it = itensNt[i]
        const prodId = it.getString('produto_id')
        const qtd = it.getFloat('quantidade_estoque') || 0
        if (!prodId || qtd <= 0) continue
        const movs = $app.findRecordsByFilter(
          'estoque_movimentos',
          "documento_id = '" +
            nt.id +
            "' && produto_id = '" +
            prodId +
            "' && tipo = 'Entrada' && estornado = false",
          'created',
        )
        let mov = null
        for (let m = 0; m < movs.length; m++) {
          if (Math.abs((movs[m].getFloat('quantidade') || 0) - qtd) < 0.0001) {
            mov = movs[m]
            break
          }
        }
        if (!mov) continue
        const empId = nt.getString('empresa_id')
        const posteriores = $app.findRecordsByFilter(
          'estoque_movimentos',
          "empresa_id = '" +
            empId +
            "' && produto_id = '" +
            prodId +
            "' && tipo = 'Entrada' && estornado = false && created > '" +
            mov.getString('created') +
            "' && id != '" +
            mov.id +
            "'",
          '',
          1,
          0,
        )
        if (posteriores.length === 0) continue
        const chave = empId + '|' + prodId
        const atual = inicios[chave]
        if (!atual || mov.getString('created') < atual.created) {
          inicios[chave] = {
            created: mov.getString('created'),
            movId: mov.id,
            empId: empId,
            prodId: prodId,
            nota: nt.getInt('numero'),
            descricao: it.getString('descricao_fornecedor'),
            custoItem: it.getFloat('custo_unitario_estoque') || 0,
          }
        }
      }
    }

    const linhasCm = []
    const errosCm = []
    const chaves = Object.keys(inicios)
    for (let k = 0; k < chaves.length; k++) {
      const ini = inicios[chaves[k]]
      const refazer = function (app, gravar) {
        const mov = app.findRecordById('estoque_movimentos', ini.movId)
        const q = mov.getFloat('quantidade') || 0
        const sAnt = mov.getFloat('saldo_anterior') || 0
        const sPost = mov.getFloat('saldo_posterior') || sAnt + q
        const cmAnt = mov.getFloat('custo_medio_anterior') || 0
        let running =
          sAnt > 0 && sPost > 0 ? (sAnt * cmAnt + q * ini.custoItem) / sPost : ini.custoItem
        if (gravar) {
          mov.set('custo_unitario', r4(ini.custoItem))
          mov.set('valor_total', r2(q * ini.custoItem))
          mov.set('custo_medio_posterior', r4(running))
          app.save(mov)
        }
        const seguintes = app.findRecordsByFilter(
          'estoque_movimentos',
          "empresa_id = '" +
            ini.empId +
            "' && produto_id = '" +
            ini.prodId +
            "' && created > '" +
            ini.created +
            "' && id != '" +
            mov.id +
            "'",
          'created',
        )
        for (let s2 = 0; s2 < seguintes.length; s2++) {
          const m2 = seguintes[s2]
          const tipo = m2.getString('tipo')
          const origem = m2.getString('origem')
          const q2 = m2.getFloat('quantidade') || 0
          const antes = running
          if (tipo === 'Entrada') {
            const sa = m2.getFloat('saldo_anterior') || 0
            const sp = m2.getFloat('saldo_posterior') || sa + q2
            const unit = origem === 'ESTORNO' ? running : m2.getFloat('custo_unitario') || 0
            running = sa > 0 && sp > 0 ? (sa * running + q2 * unit) / sp : unit
            if (gravar && origem === 'ESTORNO') {
              m2.set('custo_unitario', r4(unit))
              m2.set('valor_total', r2(q2 * unit))
            }
          } else if (gravar && origem === 'VENDA') {
            m2.set('custo_unitario', r4(running))
            m2.set('valor_total', r2(q2 * running))
          }
          if (gravar) {
            m2.set('custo_medio_anterior', r4(antes))
            m2.set('custo_medio_posterior', r4(running))
            app.save(m2)
          }
        }
        const saldos = app.findRecordsByFilter(
          'estoque_saldos',
          "empresa_id = '" + ini.empId + "' && produto_id = '" + ini.prodId + "'",
          '',
          1,
          0,
        )
        let cmAtual = 0
        if (saldos.length > 0) {
          cmAtual = saldos[0].getFloat('custo_medio') || 0
          if (gravar) {
            const qS = saldos[0].getFloat('quantidade') || 0
            saldos[0].set('custo_medio', r4(running))
            saldos[0].set('valor_total', Math.max(0, r2(qS * running)))
            app.save(saldos[0])
          }
        }
        let codigo = null
        try {
          codigo = app.findRecordById('produtos', ini.prodId).getInt('codigo')
        } catch (_) {}
        return {
          nota: ini.nota,
          empresa: empresasNormais[ini.empId] || '',
          produto_codigo: codigo,
          descricao: ini.descricao,
          custo_medio_atual: r4(cmAtual),
          custo_medio_novo: r4(running),
          movimentos_refeitos: seguintes.length,
        }
      }
      try {
        let linha = null
        if (gravarCm) {
          $app.runInTransaction(function (txApp) {
            linha = refazer(txApp, true)
          })
        } else {
          linha = refazer($app, false)
        }
        linhasCm.push(linha)
      } catch (errCm) {
        errosCm.push(ini.descricao + ': ' + String(errCm))
      }
    }
    return c.json(200, {
      sucesso: errosCm.length === 0,
      executado: gravarCm,
      modo: 'custo_medio',
      versao_hook: '2026-12-08b',
      itens: linhasCm,
      erros: errosCm,
      resumo: { itens: linhasCm.length },
    })
  }

  const linhas = []
  let totalCredito = 0
  const erros = []

  for (let n = 0; n < notas.length; n++) {
    const notaRef = notas[n]
    const itensRef = $app.findRecordsByFilter(
      'notas_entrada_itens',
      "nota_id = '" + notaRef.id + "' && ativo = true",
      'numero_item',
      0,
      0,
    )
    const candidatos = []
    for (let i = 0; i < itensRef.length; i++) {
      const it = itensRef[i]
      if (it.getBool('aproveita_credito_icms')) continue
      const vIcms = r2(it.getFloat('valor_icms'))
      if (vIcms <= 0) continue
      const cst = String(it.getString('cst_icms_fornecedor') || '').replace(/\D/g, '')
      // Fornecedor do Simples: o crédito vem do pCredSN, fora desta correção
      if (['101', '201', '900'].indexOf(cst) >= 0) continue
      const cst2 = cst.slice(-2)
      if (['40', '41', '60', '50'].indexOf(cst2) >= 0) continue
      candidatos.push(it.id)
    }
    if (candidatos.length === 0) continue

    const lancada = notaRef.getString('status') === 'Lançada'
    const empresaId = notaRef.getString('empresa_id')
    const numeroNota = notaRef.getInt('numero')
    const linhasNota = []

    const processarNota = function (app, gravar) {
      const nota = app.findRecordById('notas_entrada', notaRef.id)
      let somaNota = 0
      for (let k = 0; k < candidatos.length; k++) {
        const it = app.findRecordById('notas_entrada_itens', candidatos[k])
        const credito = r2(it.getFloat('valor_icms'))
        const qtd = it.getFloat('quantidade_estoque') || 0
        const custoTotalAntes = it.getFloat('custo_total_item') || 0
        const custoUnitAntes = it.getFloat('custo_unitario_estoque') || 0
        const credUnit = qtd > 0 ? credito / qtd : 0
        const custoUnitDepois = r4(custoUnitAntes - credUnit)
        const prodId = it.getString('produto_id')
        let prod = null
        try {
          if (prodId) prod = app.findRecordById('produtos', prodId)
        } catch (_) {}

        const linha = {
          nota: numeroNota,
          empresa: empresasNormais[empresaId] || '',
          status_nota: nota.getString('status'),
          item: it.getInt('numero_item'),
          produto_codigo: prod ? prod.getInt('codigo') : null,
          descricao: it.getString('descricao_fornecedor'),
          aliquota_icms: it.getFloat('aliquota_icms') || 0,
          credito_icms: credito,
          custo_unitario_antes: r4(custoUnitAntes),
          custo_unitario_depois: custoUnitDepois,
          preco_custo: 'não muda',
          custo_medio: lancada ? 'não muda' : 'nota não lançada',
          conferir: [],
        }

        if (gravar) {
          it.set('aproveita_credito_icms', true)
          it.set('valor_credito_icms', credito)
          it.set('custo_total_item', r2(custoTotalAntes - credito))
          it.set('custo_unitario_estoque', custoUnitDepois)
          app.save(it)
        }
        somaNota += credito

        if (lancada && prodId && qtd > 0) {
          // Movimento de estoque desta nota para este produto
          const movs = app.findRecordsByFilter(
            'estoque_movimentos',
            "documento_id = '" +
              nota.id +
              "' && produto_id = '" +
              prodId +
              "' && tipo = 'Entrada' && estornado = false",
            'created',
            0,
            0,
          )
          let mov = null
          for (let m = 0; m < movs.length; m++) {
            if (Math.abs((movs[m].getFloat('quantidade') || 0) - qtd) < 0.0001) {
              mov = movs[m]
              break
            }
          }
          if (!mov) {
            linha.conferir.push('movimento de estoque não encontrado')
          } else {
            const saldoAnt = mov.getFloat('saldo_anterior') || 0
            const saldoPost = mov.getFloat('saldo_posterior') || saldoAnt + qtd
            const cmAnt = mov.getFloat('custo_medio_anterior') || 0
            const cmPostAntes = mov.getFloat('custo_medio_posterior') || 0
            let cmPostDepois = custoUnitDepois
            if (saldoAnt > 0 && saldoPost > 0) {
              cmPostDepois = (saldoAnt * cmAnt + qtd * custoUnitDepois) / saldoPost
            }
            cmPostDepois = r4(cmPostDepois)

            // Houve outra entrada do produto na mesma empresa depois desta nota?
            const posteriores = app.findRecordsByFilter(
              'estoque_movimentos',
              "empresa_id = '" +
                empresaId +
                "' && produto_id = '" +
                prodId +
                "' && tipo = 'Entrada' && estornado = false && created > '" +
                mov.getString('created') +
                "' && id != '" +
                mov.id +
                "'",
              '',
              1,
              0,
            )
            const saldos = app.findRecordsByFilter(
              'estoque_saldos',
              "empresa_id = '" + empresaId + "' && produto_id = '" + prodId + "'",
              '',
              1,
              0,
            )
            const saldoRec = saldos.length > 0 ? saldos[0] : null
            const cmAtual = saldoRec ? saldoRec.getFloat('custo_medio') || 0 : 0
            const podeSaldo =
              saldoRec && posteriores.length === 0 && Math.abs(cmAtual - cmPostAntes) < 0.0005

            linha.custo_medio = podeSaldo
              ? r4(cmAtual) + ' → ' + cmPostDepois
              : 'conferir (atual ' + r4(cmAtual) + ')'
            if (!podeSaldo) {
              linha.conferir.push(
                posteriores.length > 0
                  ? 'houve outra entrada do produto depois desta nota: custo médio não alterado'
                  : 'custo médio mudou depois da nota: não alterado',
              )
            }

            if (gravar) {
              mov.set('custo_unitario', custoUnitDepois)
              mov.set('valor_total', r2(qtd * custoUnitDepois))
              mov.set('custo_medio_posterior', cmPostDepois)
              app.save(mov)
              if (podeSaldo) {
                const qSaldo = saldoRec.getFloat('quantidade') || 0
                saldoRec.set('custo_medio', cmPostDepois)
                saldoRec.set('valor_total', Math.max(0, r2(qSaldo * cmPostDepois)))
                app.save(saldoRec)
              }
            }
          }

          // Preço de custo do produto (só se ainda é o desta nota)
          if (prod) {
            const pcAtual = prod.getFloat('preco_custo') || 0
            if (Math.abs(pcAtual - custoUnitAntes) < 0.0005) {
              linha.preco_custo = r4(pcAtual) + ' → ' + custoUnitDepois
              if (gravar) {
                const despesasPct = prod.getFloat('outras_despesas_percentual') || 0
                let rebaixaPct = prod.getFloat('rebaixa_percentual') || 0
                if (rebaixaPct < 0) rebaixaPct = 0
                if (rebaixaPct > 100) rebaixaPct = 100
                const custoFinal =
                  custoUnitDepois * (1 - rebaixaPct / 100) * (1 + despesasPct / 100)
                const pv = prod.getFloat('preco_venda') || 0
                prod.set('preco_custo', custoUnitDepois)
                prod.set('custo_final', custoFinal)
                if (custoFinal > 0 && pv > 0) {
                  prod.set('margem_percentual', ((pv - custoFinal) / custoFinal) * 100)
                }
              }
            } else {
              linha.preco_custo = 'conferir (atual ' + r4(pcAtual) + ')'
              linha.conferir.push('preço de custo mudou depois da nota: não alterado')
            }
            const notaUlt = String(prod.getString('nota_ultima_compra') || '')
            if (gravar && notaUlt.indexOf('NF ' + numeroNota + ' - ') === 0) {
              prod.set(
                'creditos_compra_unitario',
                r4((prod.getFloat('creditos_compra_unitario') || 0) + credUnit),
              )
            }
            if (gravar) app.save(prod)
          }
        }
        linha.conferir = linha.conferir.join('; ')
        linhasNota.push(linha)
      }
      if (gravar) {
        nota.set('credito_icms', r2((nota.getFloat('credito_icms') || 0) + somaNota))
        app.save(nota)
      }
      return somaNota
    }

    try {
      let soma = 0
      if (executar) {
        $app.runInTransaction(function (txApp) {
          soma = processarNota(txApp, true)
        })
      } else {
        soma = processarNota($app, false)
      }
      totalCredito += soma
      for (let l = 0; l < linhasNota.length; l++) linhas.push(linhasNota[l])
    } catch (err) {
      erros.push('NF ' + numeroNota + ': ' + String(err))
    }
  }

  if (executar) {
    console.log(
      '[corrigir-credito-icms] ' +
        linhas.length +
        ' itens, crédito ' +
        r2(totalCredito) +
        ', usuário ' +
        authRecord.id,
    )
  }

  return c.json(200, {
    sucesso: erros.length === 0,
    executado: executar,
    versao_hook: '2026-12-08b',
    itens: linhas,
    erros: erros,
    resumo: {
      itens: linhas.length,
      notas: linhas
        .map(function (l) {
          return l.nota
        })
        .filter(function (v, idx, arr) {
          return arr.indexOf(v) === idx
        }).length,
      credito_total: r2(totalCredito),
      conferir: linhas.filter(function (l) {
        return !!l.conferir
      }).length,
    },
  })
})
