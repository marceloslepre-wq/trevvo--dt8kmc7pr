/// <reference path="../types.d.ts" />

// [recarga v0.0.778 — rodada de conferência shopee_anuncios + anuncios_saude] 05/12/2026: hook novo (Saúde dos anúncios da Shopee).
/**
 * shopee_anuncios.js — Saúde dos anúncios da Shopee e vínculos automáticos pelo SKU.
 *
 * SOMENTE LEITURA na Shopee. No Trevvo grava:
 *  - anuncios_saude (marketplace 'shopee'): anúncios banidos, em revisão, deslistados com saldo
 *    no Trevvo e sem estoque na Shopee com saldo no Trevvo;
 *  - produtos_vinculos_anuncios (marketplace 'shopee'): cria o vínculo quando o SKU do anúncio
 *    (ou da variação) é o código de um produto do Trevvo. Nunca altera um vínculo existente.
 *
 * A fila é a mesma da Saúde dos anúncios (anuncios_saude_execucoes, marketplace 'shopee'):
 * o botão "Verificar agora" usa POST /backend/v1/anuncios-saude/verificar?marketplace=shopee
 * (anuncios_saude.js) e este agendamento processa e agenda a verificação diária (6h Brasília).
 *
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; helpers DENTRO do callback.
 * Tokens nunca vão para o log.
 */

cronAdd('shopee_saude_monitor', '*/5 * * * *', () => {
  // ---- Helpers locais ----
  function segredosShopee() {
    let pid = ''
    let key = ''
    let amb = ''
    try {
      pid = ($os.getenv('SHOPEE_PARTNER_ID') || '').trim()
    } catch (_) {}
    try {
      key = ($os.getenv('SHOPEE_PARTNER_KEY') || '').trim()
    } catch (_) {}
    try {
      amb = ($os.getenv('SHOPEE_AMBIENTE') || '').trim().toLowerCase()
    } catch (_) {}
    const host =
      amb === 'teste' || amb === 'sandbox'
        ? 'https://partner.test-stable.shopeemobile.com'
        : 'https://partner.shopeemobile.com'
    return { partnerId: pid.replace(/[^0-9]/g, ''), key: key, host: host, ok: !!(pid && key) }
  }

  function lerJson(res) {
    if (res && res.json) return res.json
    try {
      return JSON.parse(res.raw || '{}')
    } catch (_) {
      return {}
    }
  }

  function chamarLoja(seg, caminho, token, shopId, extras) {
    const ts = Math.floor(Date.now() / 1000)
    const sign = $security.hs256(seg.partnerId + caminho + ts + token + shopId, seg.key)
    const url =
      seg.host +
      caminho +
      '?partner_id=' +
      seg.partnerId +
      '&timestamp=' +
      ts +
      '&access_token=' +
      encodeURIComponent(token) +
      '&shop_id=' +
      shopId +
      '&sign=' +
      sign +
      (extras || '')
    const res = $http.send({
      method: 'GET',
      url: url,
      headers: { Accept: 'application/json' },
      timeout: 20,
    })
    return { status: res.statusCode, dados: lerJson(res) }
  }

  function erroShopee(r) {
    const d = (r && r.dados) || {}
    const txt = [d.error || '', d.message || ''].filter((x) => !!x).join(' - ')
    return 'Shopee respondeu HTTP ' + (r ? r.status : '?') + (txt ? ': ' + txt : '')
  }

  function okShopee(r) {
    return r && r.status === 200 && r.dados && !r.dados.error
  }

  function diaBrasilia(ms) {
    return new Date(ms - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }

  function horaBrasilia(ms) {
    return new Date(ms - 3 * 60 * 60 * 1000).getUTCHours()
  }

  function estoqueDe(obj) {
    if (!obj) return 0
    const v2 = obj.stock_info_v2 && obj.stock_info_v2.summary_info
    if (v2 && v2.total_available_stock !== undefined) {
      return parseInt(v2.total_available_stock, 10) || 0
    }
    const v1 = obj.stock_info || []
    let t = 0
    for (let i = 0; i < v1.length; i++) {
      t += parseInt(v1[i].current_stock || v1[i].normal_stock || 0, 10) || 0
    }
    return t
  }

  function skuValido(sku) {
    return !!sku && /^[A-Za-z0-9._\-\/ ]{1,60}$/.test(sku)
  }

  // Produto pelo vínculo (conferido à mão) ou pelo SKU: na Shopee o SKU é o código do Trevvo
  // (matrícula do Uniplus); como reserva, tenta a referência.
  function produtoPorVinculo(empresaId, itemId, modelId) {
    try {
      const v = $app.findRecordsByFilter(
        'produtos_vinculos_anuncios',
        "empresa_id = '" +
          empresaId +
          "' && marketplace = 'shopee' && anuncio_id = '" +
          itemId +
          "' && variacao_id = '" +
          (modelId || '') +
          "'",
        '',
        1,
        0,
      )
      if (v && v.length > 0) return $app.findRecordById('produtos', v[0].getString('produto_id'))
    } catch (_) {}
    return null
  }

  function produtoPorSku(assinanteId, sku) {
    if (!skuValido(sku)) return null
    const campos = ['codigo', 'referencia']
    for (let i = 0; i < campos.length; i++) {
      try {
        const recs = $app.findRecordsByFilter(
          'produtos',
          "assinante_id = '" + assinanteId + "' && " + campos[i] + " = '" + sku + "'",
          'codigo',
          1,
          0,
        )
        if (recs && recs.length > 0) return recs[0]
      } catch (_) {}
    }
    return null
  }

  function saldoTrevvo(empresaId, produtoId) {
    if (!produtoId) return 0
    try {
      const s = $app.findRecordsByFilter(
        'estoque_saldos',
        "empresa_id = '" + empresaId + "' && produto_id = '" + produtoId + "'",
        '',
        1,
        0,
      )
      if (s && s.length > 0) return s[0].getFloat('quantidade') || 0
    } catch (_) {}
    return 0
  }

  // Cria o vínculo se ainda não existir nenhum para o anúncio/variação. Devolve true se criou.
  function criarVinculo(assinanteId, empresaId, itemId, modelId, titulo, produto) {
    try {
      const ex = $app.findRecordsByFilter(
        'produtos_vinculos_anuncios',
        "empresa_id = '" +
          empresaId +
          "' && marketplace = 'shopee' && anuncio_id = '" +
          itemId +
          "' && variacao_id = '" +
          (modelId || '') +
          "'",
        '',
        1,
        0,
      )
      if (ex && ex.length > 0) return false
      const col = $app.findCollectionByNameOrId('produtos_vinculos_anuncios')
      const rec = new Record(col)
      rec.set('assinante_id', assinanteId)
      rec.set('produto_id', produto.id)
      rec.set('empresa_id', empresaId)
      rec.set('marketplace', 'shopee')
      rec.set('anuncio_id', itemId)
      rec.set('variacao_id', modelId || '')
      rec.set('titulo', String(titulo || '').slice(0, 300))
      rec.set('unidades', 1)
      $app.save(rec)
      return true
    } catch (errV) {
      console.log('[shopee_saude] Falha ao criar vínculo ' + itemId + ': ' + errV)
      return false
    }
  }

  const NOME_STATUS = {
    NORMAL: 'ativo',
    BANNED: 'banido',
    UNLIST: 'deslistado',
    REVIEWING: 'em revisão',
  }

  function verificarShopee(exec) {
    const seg = segredosShopee()
    if (!seg.ok) throw new Error('Segredos SHOPEE_PARTNER_ID/SHOPEE_PARTNER_KEY não configurados.')
    const empresaId = exec.getString('empresa_id')
    const assinanteId = exec.getString('assinante_id')
    const contas = $app.findRecordsByFilter(
      'shopee_contas',
      "empresa_id = '" + empresaId + "' && status = 'Conectada'",
      '-created',
      1,
      0,
    )
    if (!contas || contas.length === 0) throw new Error('Loja da Shopee não conectada.')
    const conta = contas[0]
    const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
    if (!expira || expira < Date.now() + 60 * 1000) {
      throw new Error('Acesso à Shopee vencido; a renovação automática tenta de novo.')
    }
    const token = conta.getString('access_token')
    const shopId = conta.getString('shop_id').replace(/[^0-9]/g, '')

    // 1) Ids de todos os anúncios (ativos, banidos, deslistados e em revisão).
    const status = {}
    const ids = []
    const statusBusca = ['NORMAL', 'BANNED', 'UNLIST', 'REVIEWING']
    for (let s = 0; s < statusBusca.length; s++) {
      let offset = 0
      for (let pag = 0; pag < 100; pag++) {
        const r = chamarLoja(
          seg,
          '/api/v2/product/get_item_list',
          token,
          shopId,
          '&offset=' + offset + '&page_size=100&item_status=' + statusBusca[s],
        )
        if (!okShopee(r)) throw new Error('Falha ao listar anúncios. ' + erroShopee(r))
        const resp = r.dados.response || {}
        const lista = resp.item || []
        for (let i = 0; i < lista.length; i++) {
          const id = String(lista[i].item_id || '').replace(/[^0-9]/g, '')
          if (id && !status[id]) {
            status[id] = String(lista[i].item_status || statusBusca[s])
            ids.push(id)
          }
        }
        if (!resp.has_next_page || lista.length === 0) break
        offset = parseInt(resp.next_offset, 10) || offset + lista.length
      }
    }

    // 2) Detalhes em lotes de 50 (nome, SKU, estoque, variações) e vendas.
    const agoraIso = new Date().toISOString()
    const problemas = []
    const contagem = {
      ativos: 0,
      banidos: 0,
      deslistados: 0,
      em_revisao: 0,
      vinculos_criados: 0,
      sem_produto_no_trevvo: 0,
    }
    for (let i = 0; i < ids.length; i += 50) {
      const lote = ids.slice(i, i + 50)
      const r = chamarLoja(
        seg,
        '/api/v2/product/get_item_base_info',
        token,
        shopId,
        '&item_id_list=' + lote.join(','),
      )
      if (!okShopee(r)) {
        console.log('[shopee_saude] get_item_base_info: ' + erroShopee(r))
        continue
      }
      const itens = (r.dados.response && r.dados.response.item_list) || []
      const vendas = {}
      try {
        const rx = chamarLoja(
          seg,
          '/api/v2/product/get_item_extra_info',
          token,
          shopId,
          '&item_id_list=' + lote.join(','),
        )
        const lx = (okShopee(rx) && rx.dados.response && rx.dados.response.item_list) || []
        for (let k = 0; k < lx.length; k++) {
          vendas[String(lx[k].item_id)] = parseInt(lx[k].sale, 10) || 0
        }
      } catch (_) {}

      for (let k = 0; k < itens.length; k++) {
        const item = itens[k]
        const itemId = String(item.item_id || '')
        const st = String(item.item_status || status[itemId] || '')
        if (st === 'NORMAL') contagem.ativos++
        else if (st === 'BANNED') contagem.banidos++
        else if (st === 'UNLIST') contagem.deslistados++
        else if (st === 'REVIEWING') contagem.em_revisao++
        const titulo = String(item.item_name || '')

        // Alvos: o próprio anúncio ou cada variação (model).
        const alvos = []
        if (item.has_model) {
          const rm = chamarLoja(
            seg,
            '/api/v2/product/get_model_list',
            token,
            shopId,
            '&item_id=' + itemId,
          )
          const modelos = (okShopee(rm) && rm.dados.response && rm.dados.response.model) || []
          for (let m = 0; m < modelos.length; m++) {
            alvos.push({
              modelId: String(modelos[m].model_id || ''),
              sku: String(modelos[m].model_sku || '').trim(),
              estoque: estoqueDe(modelos[m]),
            })
          }
        }
        if (alvos.length === 0) {
          alvos.push({
            modelId: '',
            sku: String(item.item_sku || '').trim(),
            estoque: estoqueDe(item),
          })
        }

        let estoqueCanal = 0
        let saldo = 0
        const skus = []
        let produtoPrincipal = null
        for (let a = 0; a < alvos.length; a++) {
          const alvo = alvos[a]
          estoqueCanal += alvo.estoque
          if (alvo.sku && skus.indexOf(alvo.sku) < 0) skus.push(alvo.sku)
          let produto = produtoPorVinculo(empresaId, itemId, alvo.modelId)
          if (!produto) {
            produto = produtoPorSku(assinanteId, alvo.sku)
            if (
              produto &&
              criarVinculo(assinanteId, empresaId, itemId, alvo.modelId, titulo, produto)
            ) {
              contagem.vinculos_criados++
            }
          }
          if (!produto) {
            contagem.sem_produto_no_trevvo++
            continue
          }
          if (!produtoPrincipal) produtoPrincipal = produto
          if (produto.getBool('ativo') !== false) saldo += saldoTrevvo(empresaId, produto.id)
        }

        const suspenso = !!produtoPrincipal && produtoPrincipal.getBool('ativo') === false
        let situacao = ''
        let motivo = ''
        let acao = ''
        if (st === 'BANNED' || st === 'REVIEWING') {
          if (suspenso) continue // produto suspenso no Trevvo: não vendemos mais
          situacao = 'Política'
          if (st === 'BANNED') {
            motivo = 'Anúncio banido pela Shopee (violação de regra ou categoria).'
            acao =
              'Na Central do Vendedor, abra Meus Produtos > Violação para ver o motivo, corrija o anúncio (categoria, ANVISA, fotos) e envie para nova análise.'
          } else {
            motivo = 'Anúncio em revisão pela Shopee.'
            acao =
              'Aguarde a análise. Se passar de 2 dias, confira o anúncio na Central do Vendedor.'
          }
        } else if (st === 'UNLIST') {
          if (!produtoPrincipal || suspenso || saldo <= 0) continue
          situacao = 'Pausado sem motivo'
          motivo = 'Deslistado na Shopee, mas o Trevvo tem ' + saldo + ' em estoque na empresa.'
          acao =
            'Confira se a Tray deslistou por falta de estoque. Se não, publique o anúncio de novo.'
        } else if (st === 'NORMAL' && estoqueCanal <= 0) {
          if (!produtoPrincipal || suspenso || saldo <= 0) continue
          situacao = 'Estoque divergente'
          motivo = 'Sem estoque na Shopee, mas o Trevvo tem ' + saldo + ' na empresa.'
          acao = 'A Tray não enviou o estoque. Confira o estoque do produto na Tray.'
        } else {
          continue
        }

        problemas.push({
          anuncio_id: itemId,
          titulo: titulo,
          sku: skus.join(', '),
          produto_id: produtoPrincipal ? produtoPrincipal.id : '',
          produto_codigo: produtoPrincipal ? produtoPrincipal.getString('codigo') : '',
          situacao: situacao,
          status_canal: NOME_STATUS[st] || st,
          motivo: motivo,
          acao: acao,
          estoque_canal: estoqueCanal,
          estoque_trevvo: saldo,
          vendidos: vendas[itemId] || 0,
          link: 'https://shopee.com.br/product/' + shopId + '/' + itemId,
        })
      }
    }

    // 3) Grava: atualiza, cria e apaga os que se resolveram.
    const col = $app.findCollectionByNameOrId('anuncios_saude')
    let existentes = []
    try {
      existentes = $app.findRecordsByFilter(
        'anuncios_saude',
        "empresa_id = '" + empresaId + "' && marketplace = 'shopee'",
        '',
        5000,
        0,
      )
    } catch (_) {
      existentes = []
    }
    const porAnuncio = {}
    for (let i = 0; i < existentes.length; i++) {
      porAnuncio[existentes[i].getString('anuncio_id')] = existentes[i]
    }
    const resumo = { Política: 0, 'Pausado sem motivo': 0, 'Estoque divergente': 0 }
    const encontrados = {}
    for (let i = 0; i < problemas.length; i++) {
      const p = problemas[i]
      encontrados[p.anuncio_id] = true
      resumo[p.situacao] = (resumo[p.situacao] || 0) + 1
      let rec = porAnuncio[p.anuncio_id]
      if (!rec) {
        rec = new Record(col)
        rec.set('assinante_id', assinanteId)
        rec.set('empresa_id', empresaId)
        rec.set('marketplace', 'shopee')
        rec.set('anuncio_id', p.anuncio_id)
        rec.set('primeira_vez_em', agoraIso)
      }
      rec.set('titulo', p.titulo.slice(0, 300))
      rec.set('sku', p.sku.slice(0, 300))
      rec.set('produto_id', p.produto_id)
      rec.set('produto_codigo', p.produto_codigo)
      rec.set('situacao', p.situacao)
      rec.set('status_canal', p.status_canal)
      rec.set('sub_status', '')
      rec.set('motivo', p.motivo.slice(0, 500))
      rec.set('acao_sugerida', p.acao.slice(0, 1000))
      rec.set('estoque_canal', p.estoque_canal)
      rec.set('estoque_trevvo', p.estoque_trevvo)
      rec.set('vendidos', p.vendidos)
      rec.set('link', p.link.slice(0, 500))
      rec.set('verificado_em', agoraIso)
      try {
        $app.save(rec)
      } catch (errSave) {
        console.log('[shopee_saude] Falha ao gravar ' + p.anuncio_id + ': ' + errSave)
      }
    }
    for (let i = 0; i < existentes.length; i++) {
      if (!encontrados[existentes[i].getString('anuncio_id')]) {
        try {
          $app.delete(existentes[i])
        } catch (_) {}
      }
    }
    for (const c in contagem) resumo[c] = contagem[c]
    return { lidos: ids.length, problemas: problemas.length, resumo: resumo }
  }

  try {
    if (!$app.hasTable('anuncios_saude_execucoes') || !$app.hasTable('shopee_contas')) return
    const agora = Date.now()
    const hoje = diaBrasilia(agora)

    // a) Execução travada há mais de 30 minutos vira erro.
    try {
      const travadas = $app.findRecordsByFilter(
        'anuncios_saude_execucoes',
        "marketplace = 'shopee' && status = 'Executando'",
        '',
        50,
        0,
      )
      for (let i = 0; i < travadas.length; i++) {
        const ini = new Date(travadas[i].getString('iniciada_em') || 0).getTime()
        if (!ini || agora - ini > 30 * 60 * 1000) {
          travadas[i].set('status', 'Erro')
          travadas[i].set('mensagem', 'A verificação não terminou (tempo esgotado).')
          $app.save(travadas[i])
        }
      }
    } catch (_) {}

    // b) A partir das 6h (Brasília), agenda a verificação do dia de cada loja conectada.
    if (horaBrasilia(agora) >= 6) {
      let contas = []
      try {
        contas = $app.findRecordsByFilter('shopee_contas', "status = 'Conectada'", '', 500, 0)
      } catch (_) {
        contas = []
      }
      const colExec = $app.findCollectionByNameOrId('anuncios_saude_execucoes')
      for (let i = 0; i < contas.length; i++) {
        const empresaId = contas[i].getString('empresa_id')
        if (!empresaId) continue
        let jaTem = false
        try {
          const ex = $app.findRecordsByFilter(
            'anuncios_saude_execucoes',
            "empresa_id = '" +
              empresaId +
              "' && marketplace = 'shopee' && origem = 'Agendada' && dia = '" +
              hoje +
              "'",
            '',
            1,
            0,
          )
          jaTem = ex && ex.length > 0
        } catch (_) {}
        if (jaTem) continue
        try {
          const emp = $app.findRecordById('empresas', empresaId)
          const rec = new Record(colExec)
          rec.set('assinante_id', emp.getString('assinante_id'))
          rec.set('empresa_id', empresaId)
          rec.set('marketplace', 'shopee')
          rec.set('status', 'Pendente')
          rec.set('origem', 'Agendada')
          rec.set('dia', hoje)
          $app.save(rec)
        } catch (errAg) {
          console.log('[shopee_saude] Falha ao agendar: ' + errAg)
        }
      }
    }

    // c) Processa UMA verificação pendente da Shopee por vez.
    let pendentes = []
    try {
      pendentes = $app.findRecordsByFilter(
        'anuncios_saude_execucoes',
        "marketplace = 'shopee' && status = 'Pendente'",
        'created',
        1,
        0,
      )
    } catch (_) {
      pendentes = []
    }
    if (!pendentes || pendentes.length === 0) return
    const exec = pendentes[0]
    exec.set('status', 'Executando')
    exec.set('iniciada_em', new Date().toISOString())
    $app.save(exec)
    try {
      const r = verificarShopee(exec)
      exec.set('status', 'Concluída')
      exec.set('total_lidos', r.lidos)
      exec.set('total_problemas', r.problemas)
      exec.set('resumo', r.resumo)
      exec.set('mensagem', '')
    } catch (errExec) {
      exec.set('status', 'Erro')
      exec.set(
        'mensagem',
        String(errExec && errExec.message ? errExec.message : errExec).slice(0, 1000),
      )
    }
    exec.set('concluida_em', new Date().toISOString())
    $app.save(exec)
  } catch (err) {
    console.log('[shopee_saude] Erro: ' + (err && err.message ? err.message : String(err)))
  }
})
