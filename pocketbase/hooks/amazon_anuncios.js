/// <reference path="../types.d.ts" />

// [recarga 2026-12-05 v0.0.780 — rodada de conferência amazon_anuncios + anuncios_saude] hook novo: Saúde dos anúncios da Amazon (SP-API, somente leitura).
/**
 * amazon_anuncios.js — Saúde dos anúncios da Amazon.
 *
 * SOMENTE LEITURA na Amazon (Listings Items API, searchListingsItems). No Trevvo grava só
 * anuncios_saude (marketplace 'amazon'):
 *  - Problema no anúncio: a Amazon aponta um problema de gravidade ERROR (anúncio suprimido ou
 *    impedido de vender), com o texto que a própria Amazon devolve;
 *  - Estoque divergente: sem estoque na Amazon, mas o produto vinculado tem saldo na empresa;
 *  - Cadastro recusado: a Amazon apontou erro, mas o anúncio continua à venda (em geral a
 *    última atualização de cadastro enviada pela Tray foi recusada: imagem, variação, marca).
 *  - Pausado sem motivo: anúncio fora de venda (não "BUYABLE") sem problema apontado, com saldo
 *    no Trevvo.
 *
 * Vínculo: na Amazon o anuncio_id do vínculo é o SKU do vendedor (mesma chave da importação de
 * relatórios). Os SKUs da Amazon misturam códigos da Amazon, da Tray, matrícula e EAN, então
 * este hook NÃO cria vínculos automáticos: usa só os vínculos já gravados e conta os anúncios
 * sem vínculo no resumo.
 *
 * Fila: anuncios_saude_execucoes (marketplace 'amazon'). "Verificar agora" usa
 * POST /backend/v1/anuncios-saude/verificar?marketplace=amazon (anuncios_saude.js); este
 * agendamento processa a fila e agenda a verificação diária (6h Brasília).
 *
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; helpers DENTRO do callback.
 * Tokens nunca vão para o log.
 */

cronAdd('amazon_saude_monitor', '*/5 * * * *', () => {
  const HOST = 'https://sellingpartnerapi-na.amazon.com'
  const MARKETPLACE_BR = 'A2Q3Y263D00KWC'

  function ler(nome) {
    try {
      return ($os.getenv(nome) || '').trim()
    } catch (_) {
      return ''
    }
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

  // Access token válido (renova com o refresh_token quando faltam menos de 5 minutos).
  function tokenDaConta(conta) {
    const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
    if (conta.getString('access_token') && expira > Date.now() + 5 * 60 * 1000) {
      return conta.getString('access_token')
    }
    const clientId = ler('AMAZON_LWA_CLIENT_ID')
    const clientSecret = ler('AMAZON_LWA_CLIENT_SECRET')
    if (!clientId || !clientSecret) {
      throw new Error('Segredos AMAZON_LWA_CLIENT_ID/AMAZON_LWA_CLIENT_SECRET não configurados.')
    }
    const res = $http.send({
      method: 'POST',
      url: 'https://api.amazon.com/auth/o2/token',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:
        'grant_type=refresh_token&refresh_token=' +
        encodeURIComponent(conta.getString('refresh_token')) +
        '&client_id=' +
        encodeURIComponent(clientId) +
        '&client_secret=' +
        encodeURIComponent(clientSecret),
      timeout: 20,
    })
    const d = lerJson(res)
    if (res.statusCode !== 200 || !d.access_token) {
      conta.set('status', 'Reconectar')
      conta.set(
        'ultimo_erro',
        'Renovação do acesso recusada (HTTP ' +
          res.statusCode +
          (d.error ? ': ' + d.error : '') +
          '). Conecte de novo.',
      )
      $app.save(conta)
      throw new Error('A Amazon recusou a renovação do acesso. Conecte a conta de novo.')
    }
    conta.set('access_token', d.access_token)
    conta.set(
      'token_expira_em',
      new Date(Date.now() + (parseInt(d.expires_in, 10) || 3600) * 1000).toISOString(),
    )
    conta.set('ultima_renovacao_em', new Date().toISOString())
    conta.set('status', 'Conectada')
    conta.set('ultimo_erro', '')
    $app.save(conta)
    return d.access_token
  }

  // GET na SP-API com uma nova tentativa em 429 (limite de chamadas).
  function chamar(token, caminho) {
    const esperas = [0, 2000, 5000]
    let res = null
    for (let t = 0; t < esperas.length; t++) {
      if (esperas[t]) sleep(esperas[t])
      res = $http.send({
        method: 'GET',
        url: HOST + caminho,
        headers: { 'x-amz-access-token': token, Accept: 'application/json' },
        timeout: 30,
      })
      if (res.statusCode !== 429) break
    }
    return { status: res.statusCode, dados: lerJson(res) }
  }

  function erroAmazon(r) {
    const d = (r && r.dados) || {}
    const erros = d.errors || []
    const txt = erros.length > 0 ? String(erros[0].message || erros[0].code || '') : ''
    return 'Amazon respondeu HTTP ' + (r ? r.status : '?') + (txt ? ': ' + txt : '')
  }

  function produtoPorVinculo(empresaId, sku) {
    try {
      const v = $app.findRecordsByFilter(
        'produtos_vinculos_anuncios',
        "empresa_id = {:e} && marketplace = 'amazon' && anuncio_id = {:a}",
        '',
        1,
        0,
        { e: empresaId, a: String(sku).slice(0, 40) },
      )
      if (v && v.length > 0) {
        return {
          produto: $app.findRecordById('produtos', v[0].getString('produto_id')),
          unidades: v[0].getFloat('unidades') || 1,
        }
      }
    } catch (_) {}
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

  const NOME_STATUS = {
    BUYABLE: 'à venda',
    DISCOVERABLE: 'visível',
  }

  function verificarAmazon(exec) {
    const empresaId = exec.getString('empresa_id')
    const assinanteId = exec.getString('assinante_id')
    const contas = $app.findRecordsByFilter(
      'amazon_contas',
      "empresa_id = {:e} && status = 'Conectada'",
      '-created',
      1,
      0,
      { e: empresaId },
    )
    if (!contas || contas.length === 0) throw new Error('Conta da Amazon não conectada.')
    const conta = contas[0]
    const sellerId = conta.getString('selling_partner_id').replace(/[^A-Za-z0-9]/g, '')
    if (!sellerId) throw new Error('Conta da Amazon sem ID do vendedor. Conecte de novo.')
    const marketplaceId = conta.getString('marketplace_id') || MARKETPLACE_BR

    // 1) Todos os anúncios do vendedor, 20 por página.
    const itens = []
    let pageToken = ''
    for (let pag = 0; pag < 500; pag++) {
      const token = tokenDaConta(conta)
      const r = chamar(
        token,
        '/listings/2021-08-01/items/' +
          sellerId +
          '?marketplaceIds=' +
          marketplaceId +
          '&includedData=summaries,issues,fulfillmentAvailability&pageSize=20' +
          (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''),
      )
      if (r.status !== 200) throw new Error('Falha ao listar anúncios. ' + erroAmazon(r))
      const lista = (r.dados && r.dados.items) || []
      for (let i = 0; i < lista.length; i++) itens.push(lista[i])
      pageToken = (r.dados && r.dados.pagination && r.dados.pagination.nextToken) || ''
      if (!pageToken || lista.length === 0) break
      sleep(250)
    }

    // 2) Classifica.
    const agoraIso = new Date().toISOString()
    const problemas = []
    const contagem = {
      ativos: 0,
      fora_de_venda: 0,
      com_erro: 0,
      sem_vinculo: 0,
    }
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const sku = String(it.sku || '').trim()
      if (!sku) continue
      const resumos = it.summaries || []
      let resumo = null
      for (let k = 0; k < resumos.length; k++) {
        if (!resumo || resumos[k].marketplaceId === marketplaceId) resumo = resumos[k]
      }
      resumo = resumo || {}
      const statusLista = resumo.status || []
      const aVenda = statusLista.indexOf('BUYABLE') >= 0
      const asin = String(resumo.asin || '')
      const titulo = String(resumo.itemName || '')
      if (aVenda) contagem.ativos++
      else contagem.fora_de_venda++

      let estoqueCanal = 0
      const disp = it.fulfillmentAvailability || []
      for (let k = 0; k < disp.length; k++) estoqueCanal += parseInt(disp[k].quantity, 10) || 0

      const errosAnuncio = []
      const issues = it.issues || []
      for (let k = 0; k < issues.length; k++) {
        if (String(issues[k].severity || '') === 'ERROR') {
          errosAnuncio.push(String(issues[k].message || issues[k].code || '').trim())
        }
      }
      if (errosAnuncio.length > 0) contagem.com_erro++

      const vinc = produtoPorVinculo(empresaId, sku)
      if (!vinc) contagem.sem_vinculo++
      const produto = vinc ? vinc.produto : null
      const suspenso = !!produto && produto.getBool('ativo') === false
      const saldo = produto && !suspenso ? saldoTrevvo(empresaId, produto.id) : 0

      let situacao = ''
      let motivo = ''
      let acao = ''
      if (errosAnuncio.length > 0 && aVenda) {
        if (suspenso) continue // produto suspenso no Trevvo: não vendemos mais
        situacao = 'Cadastro recusado'
        motivo = (
          'O anúncio continua à venda, mas a Amazon recusou a última atualização do cadastro: ' +
          errosAnuncio.join(' | ')
        ).slice(0, 500)
        acao =
          'Sem pressa: a venda não parou. No Seller Central, procure o SKU ' +
          sku +
          ' e corrija o dado apontado; se a atualização veio da Tray, corrija também na Tray.'
      } else if (errosAnuncio.length > 0) {
        if (suspenso) continue // produto suspenso no Trevvo: não vendemos mais
        situacao = 'Política'
        motivo = ('Problema apontado pela Amazon: ' + errosAnuncio.join(' | ')).slice(0, 500)
        acao =
          'No Seller Central, abra Catálogo > Gerenciar todo o inventário, procure o SKU ' +
          sku +
          ' e corrija o que a Amazon pede (atributos, imagens, categoria ou documentos).'
      } else if (estoqueCanal <= 0 && saldo > 0) {
        situacao = 'Estoque divergente'
        motivo = 'Sem estoque na Amazon, mas o Trevvo tem ' + saldo + ' na empresa.'
        acao = 'A Tray não enviou o estoque para a Amazon. Confira o estoque do produto na Tray.'
      } else if (!aVenda && saldo > 0) {
        situacao = 'Pausado sem motivo'
        motivo = 'Fora de venda na Amazon, mas o Trevvo tem ' + saldo + ' na empresa.'
        acao = 'No Seller Central, confira se o anúncio foi inativado e reative se for o caso.'
      } else {
        continue
      }

      problemas.push({
        anuncio_id: sku.slice(0, 40),
        titulo: titulo,
        sku: sku,
        produto_id: produto ? produto.id : '',
        produto_codigo: produto ? produto.getString('codigo') : '',
        situacao: situacao,
        status_canal:
          statusLista
            .map((s) => NOME_STATUS[s] || s)
            .join(', ')
            .slice(0, 100) || 'fora de venda',
        motivo: motivo,
        acao: acao,
        estoque_canal: estoqueCanal,
        estoque_trevvo: saldo,
        link: asin
          ? 'https://www.amazon.com.br/dp/' + asin
          : 'https://sellercentral.amazon.com.br/myinventory/inventory?searchField=all&searchTerm=' +
            encodeURIComponent(sku),
      })
    }

    // 3) Grava: atualiza, cria e apaga os que se resolveram.
    const col = $app.findCollectionByNameOrId('anuncios_saude')
    let existentes = []
    try {
      existentes = $app.findRecordsByFilter(
        'anuncios_saude',
        "empresa_id = {:e} && marketplace = 'amazon'",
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
    const resumoFinal = {
      Política: 0,
      'Cadastro recusado': 0,
      'Pausado sem motivo': 0,
      'Estoque divergente': 0,
    }
    const encontrados = {}
    for (let i = 0; i < problemas.length; i++) {
      const p = problemas[i]
      encontrados[p.anuncio_id] = true
      resumoFinal[p.situacao] = (resumoFinal[p.situacao] || 0) + 1
      let rec = porAnuncio[p.anuncio_id]
      if (!rec) {
        rec = new Record(col)
        rec.set('assinante_id', assinanteId)
        rec.set('empresa_id', empresaId)
        rec.set('marketplace', 'amazon')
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
        console.log('[amazon_saude] Falha ao gravar ' + p.anuncio_id + ': ' + errSave)
      }
    }
    for (let i = 0; i < existentes.length; i++) {
      if (!encontrados[existentes[i].getString('anuncio_id')]) {
        try {
          $app.delete(existentes[i])
        } catch (_) {}
      }
    }
    for (const c in contagem) resumoFinal[c] = contagem[c]
    return { lidos: itens.length, problemas: problemas.length, resumo: resumoFinal }
  }

  try {
    if (!$app.hasTable('anuncios_saude_execucoes') || !$app.hasTable('amazon_contas')) return
    const agora = Date.now()
    const hoje = diaBrasilia(agora)

    // a) Execução travada há mais de 30 minutos vira erro.
    try {
      const travadas = $app.findRecordsByFilter(
        'anuncios_saude_execucoes',
        "marketplace = 'amazon' && status = 'Executando'",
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

    // b) A partir das 6h (Brasília), agenda a verificação do dia de cada conta conectada.
    if (horaBrasilia(agora) >= 6) {
      let contas = []
      try {
        contas = $app.findRecordsByFilter('amazon_contas', "status = 'Conectada'", '', 500, 0)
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
            "empresa_id = {:e} && marketplace = 'amazon' && origem = 'Agendada' && dia = {:d}",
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
          rec.set('marketplace', 'amazon')
          rec.set('status', 'Pendente')
          rec.set('origem', 'Agendada')
          rec.set('dia', hoje)
          $app.save(rec)
        } catch (errAg) {
          console.log('[amazon_saude] Falha ao agendar: ' + errAg)
        }
      }
    }

    // c) Processa UMA verificação pendente da Amazon por vez.
    let pendentes = []
    try {
      pendentes = $app.findRecordsByFilter(
        'anuncios_saude_execucoes',
        "marketplace = 'amazon' && status = 'Pendente'",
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
      const r = verificarAmazon(exec)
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
    console.log('[amazon_saude] Erro: ' + (err && err.message ? err.message : String(err)))
  }
})
