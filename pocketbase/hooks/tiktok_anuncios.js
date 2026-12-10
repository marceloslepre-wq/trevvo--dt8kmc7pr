/// <reference path="../types.d.ts" />

// [recarga 2026-12-10 — novo hook tiktok_anuncios (Saúde dos anúncios do TikTok Shop)]
/**
 * tiktok_anuncios.js — Saúde dos anúncios do TikTok Shop e vínculos automáticos pelo SKU.
 *
 * SOMENTE LEITURA no TikTok. No Trevvo grava:
 *  - anuncios_saude (marketplace 'tiktok'): anúncios reprovados na análise, desativados pela
 *    plataforma ou congelados, desativados pelo vendedor com saldo no Trevvo e ativos sem
 *    estoque no TikTok com saldo no Trevvo;
 *  - produtos_vinculos_anuncios (marketplace 'tiktok', anuncio_id = id do produto no TikTok,
 *    variacao_id = id do SKU): cria o vínculo quando o SKU do vendedor é o código (ou a
 *    referência) de um produto do Trevvo. Nunca altera um vínculo existente.
 *
 * Fila: anuncios_saude_execucoes (marketplace 'tiktok'). O botão "Verificar agora" usa
 * POST /backend/v1/anuncios-saude/verificar?marketplace=tiktok (anuncios_saude.js); este
 * agendamento processa a fila e agenda a verificação diária (6h Brasília).
 *
 * API (mesma assinatura de tiktok_conexao.js, com o corpo no fim quando é POST):
 *   POST /product/202309/products/search   (lista, 100 por página, page_token)
 *   GET  /product/202309/products/{id}     (motivo da reprovação: audit_failed_reasons)
 * Todas com shop_cipher (gravado no Testar conexão).
 *
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; helpers DENTRO do callback; sem
 * spread de objetos. Tokens nunca vão para o log.
 */

cronAdd('tiktok_saude_monitor', '*/5 * * * *', () => {
  const API = 'https://open-api.tiktokglobalshop.com'

  function ler(nome) {
    try {
      return ($os.getenv(nome) || '').trim()
    } catch (_) {
      return ''
    }
  }

  function segredos() {
    const s = { appKey: ler('TIKTOK_APP_KEY'), appSecret: ler('TIKTOK_APP_SECRET') }
    s.ok = !!(s.appKey && s.appSecret)
    return s
  }

  function lerJson(res) {
    if (res && res.json) return res.json
    try {
      return JSON.parse(res.raw || '{}')
    } catch (_) {
      return {}
    }
  }

  function diaBrasilia(ms) {
    return new Date(ms - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }

  function horaBrasilia(ms) {
    return new Date(ms - 3 * 60 * 60 * 1000).getUTCHours()
  }

  function paraData(v, padraoSeg) {
    const n = parseInt(v, 10) || 0
    if (n > 1000000000) return new Date(n * 1000).toISOString()
    return new Date(Date.now() + (n || padraoSeg) * 1000).toISOString()
  }

  // Access token válido (renova quando falta menos de 1 hora), como em tiktok_conexao.js.
  function tokenDaConta(seg, conta) {
    const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
    if (conta.getString('access_token') && expira > Date.now() + 60 * 60 * 1000) {
      return conta.getString('access_token')
    }
    // Nunca registrar esta URL em log (leva o segredo e o refresh_token).
    const res = $http.send({
      method: 'GET',
      url:
        'https://auth.tiktok-shops.com/api/v2/token/refresh?app_key=' +
        encodeURIComponent(seg.appKey) +
        '&app_secret=' +
        encodeURIComponent(seg.appSecret) +
        '&refresh_token=' +
        encodeURIComponent(conta.getString('refresh_token')) +
        '&grant_type=refresh_token',
      timeout: 20,
    })
    const d = lerJson(res)
    const dados = (d && d.data) || {}
    if (res.statusCode !== 200 || d.code !== 0 || !dados.access_token) {
      conta.set('status', 'Reconectar')
      conta.set(
        'ultimo_erro',
        'Renovação do acesso recusada (HTTP ' +
          res.statusCode +
          (d && d.message ? ': ' + d.message : '') +
          '). Conecte de novo.',
      )
      $app.save(conta)
      throw new Error('O TikTok recusou a renovação do acesso. Conecte a loja de novo.')
    }
    conta.set('access_token', dados.access_token)
    if (dados.refresh_token) conta.set('refresh_token', dados.refresh_token)
    conta.set('token_expira_em', paraData(dados.access_token_expire_in, 7 * 24 * 3600))
    if (dados.refresh_token_expire_in) {
      conta.set('refresh_expira_em', paraData(dados.refresh_token_expire_in, 30 * 24 * 3600))
    }
    conta.set('ultima_renovacao_em', new Date().toISOString())
    conta.set('ultimo_erro', '')
    $app.save(conta)
    return dados.access_token
  }

  // Chamada assinada. corpo (objeto) só em POST; vai no fim da assinatura, igual ao enviado.
  function chamar(seg, token, metodo, caminho, params, corpo) {
    const p = {}
    const chaves0 = Object.keys(params || {})
    for (let i = 0; i < chaves0.length; i++) p[chaves0[i]] = String(params[chaves0[i]])
    p.app_key = seg.appKey
    p.timestamp = String(Math.floor(Date.now() / 1000))
    const chaves = Object.keys(p).sort()
    let base = caminho
    for (let i = 0; i < chaves.length; i++) base += chaves[i] + p[chaves[i]]
    const corpoTxt = metodo === 'POST' ? JSON.stringify(corpo || {}) : ''
    base = seg.appSecret + base + corpoTxt + seg.appSecret
    const sign = $security.hs256(base, seg.appSecret)
    const qs = []
    for (let i = 0; i < chaves.length; i++) {
      qs.push(encodeURIComponent(chaves[i]) + '=' + encodeURIComponent(p[chaves[i]]))
    }
    qs.push('sign=' + sign)
    const req = {
      method: metodo,
      url: API + caminho + '?' + qs.join('&'),
      headers: {
        'x-tts-access-token': token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      timeout: 30,
    }
    if (metodo === 'POST') req.body = corpoTxt
    let res = null
    const esperas = [0, 2000, 5000]
    for (let t = 0; t < esperas.length; t++) {
      if (esperas[t]) sleep(esperas[t])
      try {
        res = $http.send(req)
      } catch (_) {
        res = null
      }
      if (res && res.statusCode !== 429 && res.statusCode < 500) break
    }
    return { status: res ? res.statusCode : 0, dados: res ? lerJson(res) : {} }
  }

  function erroTikTok(r) {
    const d = (r && r.dados) || {}
    return (
      'TikTok respondeu HTTP ' +
      (r ? r.status : '?') +
      (d.code !== undefined ? ' (código ' + d.code + ')' : '') +
      (d.message ? ': ' + d.message : '')
    )
  }

  function okTikTok(r) {
    return r && r.status === 200 && r.dados && r.dados.code === 0
  }

  function skuValido(sku) {
    return !!sku && /^[A-Za-z0-9._\-\/ ]{1,60}$/.test(sku)
  }

  function produtoPorVinculo(empresaId, produtoTk, skuTk) {
    try {
      const v = $app.findRecordsByFilter(
        'produtos_vinculos_anuncios',
        "empresa_id = {:e} && marketplace = 'tiktok' && anuncio_id = {:a} && variacao_id = {:v}",
        '',
        1,
        0,
        { e: empresaId, a: produtoTk, v: skuTk || '' },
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
          'assinante_id = {:a} && ' + campos[i] + ' = {:s}',
          'codigo',
          1,
          0,
          { a: assinanteId, s: sku },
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
        'empresa_id = {:e} && produto_id = {:p}',
        '',
        1,
        0,
        { e: empresaId, p: produtoId },
      )
      if (s && s.length > 0) return s[0].getFloat('quantidade') || 0
    } catch (_) {}
    return 0
  }

  function criarVinculo(assinanteId, empresaId, produtoTk, skuTk, titulo, produto) {
    try {
      const ex = $app.findRecordsByFilter(
        'produtos_vinculos_anuncios',
        "empresa_id = {:e} && marketplace = 'tiktok' && anuncio_id = {:a} && variacao_id = {:v}",
        '',
        1,
        0,
        { e: empresaId, a: produtoTk, v: skuTk || '' },
      )
      if (ex && ex.length > 0) return false
      const col = $app.findCollectionByNameOrId('produtos_vinculos_anuncios')
      const rec = new Record(col)
      rec.set('assinante_id', assinanteId)
      rec.set('produto_id', produto.id)
      rec.set('empresa_id', empresaId)
      rec.set('marketplace', 'tiktok')
      rec.set('anuncio_id', produtoTk)
      rec.set('variacao_id', skuTk || '')
      rec.set('titulo', String(titulo || '').slice(0, 300))
      rec.set('unidades', 1)
      $app.save(rec)
      return true
    } catch (errV) {
      console.log('[tiktok_saude] Falha ao criar vínculo ' + produtoTk + ': ' + errV)
      return false
    }
  }

  // Motivo da reprovação/desativação lido do detalhe do produto (audit_failed_reasons).
  function motivoDoDetalhe(seg, token, cipher, produtoTk) {
    try {
      const r = chamar(seg, token, 'GET', '/product/202309/products/' + produtoTk, {
        shop_cipher: cipher,
      })
      if (!okTikTok(r)) return ''
      const d = r.dados.data || {}
      const lista = d.audit_failed_reasons || []
      const partes = []
      for (let i = 0; i < lista.length && partes.length < 4; i++) {
        const it = lista[i] || {}
        const razoes = (it.reasons || []).join('; ')
        const sugest = (it.suggestions || []).join('; ')
        let txt = razoes || ''
        if (it.position) txt = it.position + ': ' + txt
        if (sugest) txt += ' (sugestão: ' + sugest + ')'
        if (txt) partes.push(txt)
      }
      return partes.join(' | ')
    } catch (_) {
      return ''
    }
  }

  const NOME_STATUS = {
    ACTIVATE: 'ativo',
    FAILED: 'reprovado',
    PLATFORM_DEACTIVATED: 'desativado pela plataforma',
    FREEZE: 'congelado',
    SELLER_DEACTIVATED: 'desativado pelo vendedor',
    PENDING: 'em análise',
    DRAFT: 'rascunho',
    DELETED: 'excluído',
  }

  function verificarTikTok(exec) {
    const seg = segredos()
    if (!seg.ok) throw new Error('Segredos TIKTOK_APP_KEY/TIKTOK_APP_SECRET não configurados.')
    const empresaId = exec.getString('empresa_id')
    const assinanteId = exec.getString('assinante_id')
    const contas = $app.findRecordsByFilter(
      'tiktok_contas',
      "empresa_id = {:e} && status = 'Conectada'",
      '-created',
      1,
      0,
      { e: empresaId },
    )
    if (!contas || contas.length === 0) throw new Error('Loja do TikTok Shop não conectada.')
    const conta = contas[0]
    const cipher = conta.getString('loja_cipher')
    if (!cipher) {
      throw new Error('Clique em "Testar conexão" na página do TikTok Shop antes de verificar.')
    }
    const token = tokenDaConta(seg, conta)

    // 1) Todos os produtos (página de 100).
    const produtos = []
    let pageToken = ''
    let corpo = { status: 'ALL' }
    for (let pag = 0; pag < 200; pag++) {
      const params = { page_size: 100, shop_cipher: cipher }
      if (pageToken) params.page_token = pageToken
      let r = chamar(seg, token, 'POST', '/product/202309/products/search', params, corpo)
      if (!okTikTok(r) && pag === 0 && corpo.status) {
        // Se o filtro ALL não for aceito, busca sem filtro.
        corpo = {}
        r = chamar(seg, token, 'POST', '/product/202309/products/search', params, corpo)
      }
      if (!okTikTok(r)) throw new Error('Falha ao listar anúncios. ' + erroTikTok(r))
      const d = r.dados.data || {}
      const lista = d.products || []
      for (let i = 0; i < lista.length; i++) produtos.push(lista[i])
      pageToken = String(d.next_page_token || '')
      if (!pageToken || lista.length === 0) break
    }

    // 2) Situação de cada produto.
    const agoraIso = new Date().toISOString()
    const problemas = []
    const contagem = {
      ativos: 0,
      reprovados: 0,
      desativados_plataforma: 0,
      desativados_vendedor: 0,
      em_analise: 0,
      vinculos_criados: 0,
      sem_produto_no_trevvo: 0,
    }
    let detalhesLidos = 0
    for (let k = 0; k < produtos.length; k++) {
      const item = produtos[k] || {}
      const produtoTk = String(item.id || '')
      if (!produtoTk) continue
      const st = String(item.status || '')
      if (st === 'ACTIVATE') contagem.ativos++
      else if (st === 'FAILED') contagem.reprovados++
      else if (st === 'PLATFORM_DEACTIVATED' || st === 'FREEZE') contagem.desativados_plataforma++
      else if (st === 'SELLER_DEACTIVATED') contagem.desativados_vendedor++
      else if (st === 'PENDING') contagem.em_analise++
      if (st === 'DRAFT' || st === 'DELETED' || st === 'PENDING') continue
      const titulo = String(item.title || '')

      const skusTk = item.skus || []
      let estoqueCanal = 0
      let saldo = 0
      const skus = []
      let produtoPrincipal = null
      for (let a = 0; a < skusTk.length; a++) {
        const s = skusTk[a] || {}
        const skuTk = String(s.id || '')
        const sku = String(s.seller_sku || '').trim()
        const inv = s.inventory || []
        for (let w = 0; w < inv.length; w++) estoqueCanal += parseInt(inv[w].quantity, 10) || 0
        if (sku && skus.indexOf(sku) < 0) skus.push(sku)
        let produto = produtoPorVinculo(empresaId, produtoTk, skuTk)
        if (!produto) {
          produto = produtoPorSku(assinanteId, sku)
          if (produto && criarVinculo(assinanteId, empresaId, produtoTk, skuTk, titulo, produto)) {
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
      if (st === 'FAILED' || st === 'PLATFORM_DEACTIVATED' || st === 'FREEZE') {
        if (suspenso) continue // produto suspenso no Trevvo: não vendemos mais
        let detalhe = ''
        if (detalhesLidos < 80) {
          detalhesLidos++
          detalhe = motivoDoDetalhe(seg, token, cipher, produtoTk)
        }
        if (st === 'FAILED') {
          situacao = 'Cadastro recusado'
          motivo = 'Reprovado na análise do TikTok.' + (detalhe ? ' ' + detalhe : '')
          acao =
            'No Seller Center, abra Produtos > Gerenciar produtos > Reprovados, corrija o que o TikTok apontou e envie de novo.'
        } else {
          situacao = 'Política'
          motivo =
            (st === 'FREEZE'
              ? 'Anúncio congelado pelo TikTok.'
              : 'Anúncio desativado pelo TikTok (regra da plataforma).') +
            (detalhe ? ' ' + detalhe : '')
          acao =
            'No Seller Center, veja o aviso em Saúde da conta / Violações, corrija o anúncio (categoria, ANVISA, fotos) e peça nova análise.'
        }
      } else if (st === 'SELLER_DEACTIVATED') {
        if (!produtoPrincipal || suspenso || saldo <= 0) continue
        situacao = 'Pausado sem motivo'
        motivo = 'Desativado no TikTok, mas o Trevvo tem ' + saldo + ' em estoque na empresa.'
        acao = 'Confira se a Tray desativou por falta de estoque. Se não, ative o anúncio de novo.'
      } else if (st === 'ACTIVATE' && estoqueCanal <= 0) {
        if (!produtoPrincipal || suspenso || saldo <= 0) continue
        situacao = 'Estoque divergente'
        motivo = 'Sem estoque no TikTok, mas o Trevvo tem ' + saldo + ' na empresa.'
        acao = 'A Tray não enviou o estoque. Confira o estoque do produto na Tray.'
      } else {
        continue
      }

      problemas.push({
        anuncio_id: produtoTk,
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
        link:
          st === 'ACTIVATE' || st === 'SELLER_DEACTIVATED'
            ? 'https://shop.tiktok.com/view/product/' + produtoTk + '?region=BR'
            : 'https://seller-br.tiktok.com/product/manage',
      })
    }

    // 3) Grava: atualiza, cria e apaga os que se resolveram.
    const col = $app.findCollectionByNameOrId('anuncios_saude')
    let existentes = []
    try {
      existentes = $app.findRecordsByFilter(
        'anuncios_saude',
        "empresa_id = {:e} && marketplace = 'tiktok'",
        '',
        5000,
        0,
        { e: empresaId },
      )
    } catch (_) {
      existentes = []
    }
    const porAnuncio = {}
    for (let i = 0; i < existentes.length; i++) {
      porAnuncio[existentes[i].getString('anuncio_id')] = existentes[i]
    }
    const resumo = {
      Política: 0,
      'Cadastro recusado': 0,
      'Pausado sem motivo': 0,
      'Estoque divergente': 0,
    }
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
        rec.set('marketplace', 'tiktok')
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
      rec.set('vendidos', 0)
      rec.set('link', p.link.slice(0, 500))
      rec.set('verificado_em', agoraIso)
      try {
        $app.save(rec)
      } catch (errSave) {
        console.log('[tiktok_saude] Falha ao gravar ' + p.anuncio_id + ': ' + errSave)
      }
    }
    for (let i = 0; i < existentes.length; i++) {
      if (!encontrados[existentes[i].getString('anuncio_id')]) {
        try {
          $app.delete(existentes[i])
        } catch (_) {}
      }
    }
    const chavesC = Object.keys(contagem)
    for (let i = 0; i < chavesC.length; i++) resumo[chavesC[i]] = contagem[chavesC[i]]
    return { lidos: produtos.length, problemas: problemas.length, resumo: resumo }
  }

  try {
    if (!$app.hasTable('anuncios_saude_execucoes') || !$app.hasTable('tiktok_contas')) return
    const agora = Date.now()
    const hoje = diaBrasilia(agora)

    // a) Execução travada há mais de 30 minutos vira erro.
    try {
      const travadas = $app.findRecordsByFilter(
        'anuncios_saude_execucoes',
        "marketplace = 'tiktok' && status = 'Executando'",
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
        contas = $app.findRecordsByFilter('tiktok_contas', "status = 'Conectada'", '', 500, 0)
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
            "empresa_id = {:e} && marketplace = 'tiktok' && origem = 'Agendada' && dia = {:d}",
            '',
            1,
            0,
            { e: empresaId, d: hoje },
          )
          jaTem = ex && ex.length > 0
        } catch (_) {}
        if (jaTem) continue
        try {
          const emp = $app.findRecordById('empresas', empresaId)
          const rec = new Record(colExec)
          rec.set('assinante_id', emp.getString('assinante_id'))
          rec.set('empresa_id', empresaId)
          rec.set('marketplace', 'tiktok')
          rec.set('status', 'Pendente')
          rec.set('origem', 'Agendada')
          rec.set('dia', hoje)
          $app.save(rec)
        } catch (errAg) {
          console.log('[tiktok_saude] Falha ao agendar: ' + errAg)
        }
      }
    }

    // c) Processa UMA verificação pendente do TikTok por vez.
    let pendentes = []
    try {
      pendentes = $app.findRecordsByFilter(
        'anuncios_saude_execucoes',
        "marketplace = 'tiktok' && status = 'Pendente'",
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
      const r = verificarTikTok(exec)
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
    console.log('[tiktok_saude] Erro: ' + (err && err.message ? err.message : String(err)))
  }
})
