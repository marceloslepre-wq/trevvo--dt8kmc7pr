/// <reference path="../types.d.ts" />

/**
 * precos_canal_auto.js — atualização automática do preço e do valor recebido por canal
 * (Relatórios > Margem por Canal), lendo o marketplace no servidor. SOMENTE LEITURA no
 * marketplace: só grava no Trevvo (produtos_precos_canal do canal do marketplace).
 *
 * Mercado Livre (esta versão):
 *   1. lista os anúncios ativos e pausados da conta (items/search scan);
 *   2. para cada anúncio/variação lê o preço de venda atual (sale_price, com promoção), a
 *      tarifa de venda (listing_prices) e o envio cobrado do vendedor no Mercado Envios
 *      (shipping_options/free), mesma conta do botão "Preencher preço e valor recebido";
 *   3. acha o produto pelo vínculo (produtos_vinculos_anuncios) ou pelo SKU = Referência
 *      (ou código numérico) do produto;
 *   4. por produto vale o anúncio ativo de menor valor recebido (margem mais conservadora);
 *   5. grava preco, valor_recebido, origem 'api_mercadolivre' e precos_atualizados_em.
 *
 * A rodada sempre grava o valor lido (também por cima do que foi digitado à mão), para o preço
 * do canal ficar sempre atualizado.
 *
 * Amazon (vínculo obrigatório, porque os SKUs da Amazon misturam códigos):
 *   1. lê as transações dos últimos 30 dias (Finances API v2024-06-19 listTransactions), que
 *      inclui as vendas DIFERIDAS (a v0 listFinancialEvents só mostrava depois de liberadas, e
 *      as vendas mais recentes ficavam de fora);
 *   2. junta por pedido como o "Visualizar transações": total = soma de tudo do pedido (venda,
 *      comissão, tarifa Delivery by Amazon lançada à parte);
 *   3. por SKU, preço e recebido das MESMAS vendas: preço atual = mediana das 3 vendas mais
 *      recentes; recebido = mediana das vendas nesse preço (±1%). Só pedidos com um SKU, sem
 *      reembolso e, se tiverem menos de 5 dias, com a tarifa de envio já lançada;
 *   4. grava no canal Amazon o produto do vínculo (anuncio_id = SKU), com as unidades vendidas.
 *   SKU sem venda no período fica como está (a data antiga aparece no relatório).

 *
 * Rodada: todo dia a partir das 6h (Brasília) quando ligada, ou "Executar agora". O cron roda a
 * cada 2 minutos e processa a rodada aos poucos (até ~45 s por vez), guardando o andamento em
 * precos_canal_automacao.estado.
 *
 * Rota (autenticada):
 *   POST /backend/v1/precos-canal/automacao
 *     { acao: 'estado' | 'salvar' | 'executar_agora', empresa_id, marketplace: 'mercadolivre',
 *       ativo? }
 *
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; helpers DENTRO dos callbacks; sem
 * spread de objetos; sem parâmetros de caminho na rota. Tokens nunca vão para o log.
 * TikTok Shop: extratos (Finance 202309) dos últimos 30 dias -> settlement_amount por pedido;
 *   itens do pedido (Order 202309) -> SKU e preço pago; mesma regra da Amazon (mediana),
 *   produto pelo vínculo (produto/SKU do TikTok) ou SKU = Referência; origem 'api_tiktok'.
 * Preço digitado na aba Preços (origem 'manual') mais novo que as vendas: Amazon e TikTok NÃO
 *   gravam por cima com vendas do preço antigo. Só gravam quando há venda depois da mudança
 *   no preço digitado (±1%): preço = digitado, recebido = mediana dessas vendas.
 * Mercado Livre: produto de um anúncio cuja leitura falhou (envio/tarifa) não é mais zerado
 *   como "SKU repetido de outro produto" (est.casados).
 * Mercado Livre: anúncio que falhou na leitura (lote, envio, tarifa) é lido de novo, um a um,
 *   no fim da rodada; erros contados são só os que falharam também na segunda leitura. Sem
 *   anúncio ilegível, nada é zerado por SKU repetido.
 * [recarga 2026-12-11b — ML segunda leitura; versao_hook ml-releitura-2026-12-11]
 * [recarga 2026-12-11 — ML casados + versão no resumo; versao_hook ml-casados-2026-12-11]
 * [recarga 2026-12-10b — manual protegido em Amazon/TikTok; versao_hook manual-2026-12-10]
 * [recarga 2026-12-10 — TikTok Shop; versao_hook tiktok-2026-12-10]
 * [recarga 2026-12-09 — PR 195: Amazon Finances v2024-06-19, ML SKU repetido; versao_hook pr195]
 */

routerAdd(
  'POST',
  '/backend/v1/precos-canal/automacao',
  (c) => {
    const auth = c.auth || c.get('authRecord')
    if (!auth)
      return c.json(401, {
        sucesso: false,
        mensagem: 'Autenticação obrigatória.',
      })

    const MARKETPLACES = ['mercadolivre', 'amazon', 'tiktok']

    function idValido(v) {
      return typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v)
    }

    function contexto() {
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          'auth_user_id = {:a} || id = {:a}',
          '-created',
          1,
          0,
          { a: auth.id },
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}
      if (!usuarioRec) throw new BadRequestError('Registro de usuário ERP não encontrado.')
      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) throw new BadRequestError('Usuário sem vínculo com assinante.')

      let master = false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', auth.id)
        master = !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {}
      if (master) {
        try {
          if ($app.hasTable('master_impersonacoes')) {
            const imp = $app.findRecordsByFilter(
              'master_impersonacoes',
              'user_id = {:u}',
              '-created',
              1,
              0,
              { u: auth.id },
            )
            if (imp && imp.length > 0 && imp[0].getString('assinante_id')) {
              assinanteId = imp[0].getString('assinante_id')
            }
          }
        } catch (_) {}
      }
      let admin = master
      const perfilId = usuarioRec.getString('perfil_id')
      if (!admin && perfilId) {
        try {
          const perfilRec = $app.findRecordById('perfis_acesso', perfilId)
          if (perfilRec && perfilRec.getBool('ativo') && perfilRec.getBool('administrador')) {
            admin = true
          }
        } catch (_) {}
      }
      const ids = {}
      if (admin) {
        try {
          const emps = $app.findRecordsByFilter(
            'empresas',
            'assinante_id = {:a} && ativo = true',
            'codigo',
            500,
            0,
            { a: assinanteId },
          )
          for (let i = 0; i < emps.length; i++) ids[emps[i].id] = true
        } catch (_) {}
      } else {
        const padraoId = usuarioRec.getString('empresa_padrao_id')
        if (padraoId) ids[padraoId] = true
        try {
          const vinc = $app.findRecordsByFilter(
            'usuarios_empresas',
            'usuario_id = {:u} && ativo = true',
            '',
            500,
            0,
            { u: usuarioRec.id },
          )
          for (let i = 0; i < vinc.length; i++) {
            const eId = vinc[i].getString('empresa_id')
            if (eId) ids[eId] = true
          }
        } catch (_) {}
      }
      return { assinanteId: assinanteId, admin: admin, empresas: ids }
    }

    function registro(empresaId, marketplace) {
      try {
        const recs = $app.findRecordsByFilter(
          'precos_canal_automacao',
          'empresa_id = {:e} && marketplace = {:m}',
          '',
          1,
          0,
          { e: empresaId, m: marketplace },
        )
        if (recs && recs.length > 0) return recs[0]
      } catch (_) {}
      return null
    }

    function paraResposta(rec) {
      if (!rec) {
        return {
          ativo: false,
          status: '',
          ultimo_dia: '',
          iniciado_em: '',
          terminado_em: '',
        }
      }
      let resumo = null
      try {
        resumo = rec.getString('resumo') ? JSON.parse(rec.getString('resumo')) : null
      } catch (_) {
        resumo = null
      }
      let progresso = null
      if (rec.getString('status') === 'Executando') {
        try {
          const txt = rec.getString('estado')
          const est = (txt ? JSON.parse(txt) : {}) || {}
          progresso = {
            fase: String(est.fase || ''),
            feitos: Number(est.pos || 0),
            total: est.ids ? est.ids.length : 0,
          }
        } catch (_) {
          progresso = null
        }
      }
      return {
        ativo: rec.getBool('ativo'),
        executar_agora: rec.getBool('executar_agora'),
        status: rec.getString('status'),
        ultimo_dia: rec.getString('ultimo_dia'),
        iniciado_em: rec.getString('iniciado_em'),
        terminado_em: rec.getString('terminado_em'),
        mensagem: rec.getString('mensagem'),
        resumo: resumo,
        progresso: progresso,
      }
    }

    try {
      const body = c.requestInfo().body || {}
      const acao = String(body.acao || '')
      const empresaId = String(body.empresa_id || '').trim()
      const marketplace = String(body.marketplace || '').trim()
      if (!idValido(empresaId)) throw new BadRequestError('ID da empresa é obrigatório.')
      if (MARKETPLACES.indexOf(marketplace) < 0) {
        throw new BadRequestError('Marketplace ainda não suportado nesta rotina.')
      }
      const ctx = contexto()
      if (!ctx.empresas[empresaId]) {
        throw new ForbiddenError('Acesso negado à empresa especificada para este usuário.')
      }
      let rec = registro(empresaId, marketplace)

      if (acao === 'estado') {
        return c.json(200, {
          sucesso: true,
          versao_hook: 'ml-releitura-2026-12-11',
          automacao: paraResposta(rec),
        })
      }
      if (acao !== 'salvar' && acao !== 'executar_agora') {
        throw new BadRequestError('Ação inválida.')
      }
      if (!ctx.admin) {
        throw new ForbiddenError('Só administradores podem alterar a atualização automática.')
      }
      if (!rec) {
        const col = $app.findCollectionByNameOrId('precos_canal_automacao')
        rec = new Record(col)
        rec.set('assinante_id', ctx.assinanteId)
        rec.set('empresa_id', empresaId)
        rec.set('marketplace', marketplace)
        rec.set('ativo', false)
      }
      if (acao === 'salvar') {
        rec.set('ativo', !!body.ativo)
      } else {
        if (rec.getString('status') === 'Executando') {
          return c.json(200, {
            sucesso: true,
            automacao: paraResposta(rec),
            mensagem: 'Já existe uma atualização em andamento.',
          })
        }
        rec.set('executar_agora', true)
      }
      $app.save(rec)
      return c.json(200, {
        sucesso: true,
        versao_hook: 'ml-releitura-2026-12-11',
        automacao: paraResposta(rec),
      })
    } catch (err) {
      const status = err && err.status ? err.status : 400
      return c.json(status, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha na atualização automática.',
      })
    }
  },
  $apis.requireAuth(),
)

cronAdd('precos_canal_auto', '*/2 * * * *', () => {
  const LIMITE_MS = 45 * 1000
  const inicioTick = Date.now()

  function tempoAcabou() {
    return Date.now() - inicioTick > LIMITE_MS
  }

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

  function lerEstado(rec) {
    try {
      const txt = rec.getString('estado')
      const o = txt ? JSON.parse(txt) : {}
      return o && typeof o === 'object' ? o : {}
    } catch (_) {
      return {}
    }
  }

  // ---------------- Mercado Livre ----------------

  // Token válido da conta do Mercado Livre da empresa (renova com menos de 5 min).
  function tokenML(empresaId) {
    let conta = null
    try {
      const recs = $app.findRecordsByFilter(
        'mercadolivre_contas',
        'empresa_id = {:e}',
        '-created',
        1,
        0,
        { e: empresaId },
      )
      if (recs && recs.length > 0) conta = recs[0]
    } catch (_) {}
    if (!conta || conta.getString('status') !== 'Conectada' || !conta.getString('refresh_token')) {
      throw new Error('Nenhuma conta do Mercado Livre conectada nesta empresa.')
    }
    const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
    if (!expira || expira - Date.now() < 5 * 60 * 1000) {
      const appId = ler('ML_APP_ID')
      const secret = ler('ML_CLIENT_SECRET')
      if (!appId || !secret) throw new Error('Segredos ML_APP_ID e ML_CLIENT_SECRET ausentes.')
      // Nunca registrar em log os parâmetros desta chamada.
      const res = $http.send({
        method: 'POST',
        url: 'https://api.mercadolibre.com/oauth/token',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body:
          'grant_type=refresh_token&client_id=' +
          encodeURIComponent(appId) +
          '&client_secret=' +
          encodeURIComponent(secret) +
          '&refresh_token=' +
          encodeURIComponent(conta.getString('refresh_token')),
        timeout: 20,
      })
      const d = lerJson(res)
      if (res.statusCode !== 200 || !d || !d.access_token) {
        throw new Error('Falha ao renovar o token do Mercado Livre (HTTP ' + res.statusCode + ').')
      }
      conta.set('access_token', d.access_token)
      // O refresh_token do Mercado Livre é de uso único: sempre gravar o novo.
      if (d.refresh_token) conta.set('refresh_token', d.refresh_token)
      conta.set(
        'token_expira_em',
        new Date(Date.now() + (parseInt(d.expires_in, 10) || 21600) * 1000).toISOString(),
      )
      conta.set('ultima_renovacao_em', new Date().toISOString())
      conta.set('ultimo_erro', '')
      $app.save(conta)
    }
    return {
      token: conta.getString('access_token'),
      userId: conta.getString('ml_user_id').replace(/[^0-9]/g, ''),
    }
  }

  function chamarML(caminho, token) {
    for (let t = 0; t < 3; t++) {
      let res = null
      try {
        res = $http.send({
          method: 'GET',
          url: 'https://api.mercadolibre.com' + caminho,
          headers: {
            Authorization: 'Bearer ' + token,
            Accept: 'application/json',
          },
          timeout: 15,
        })
      } catch (_) {
        res = null
      }
      if (res && res.statusCode !== 429 && res.statusCode < 500) {
        return { status: res.statusCode, dados: lerJson(res) }
      }
      sleep(1500 * (t + 1))
    }
    return { status: 0, dados: {} }
  }

  function skuDosAtributos(attrs) {
    if (!attrs || !attrs.length) return ''
    for (let i = 0; i < attrs.length; i++) {
      if (attrs[i] && attrs[i].id === 'SELLER_SKU') return String(attrs[i].value_name || '').trim()
    }
    return ''
  }

  function canalDoMarketplace(assinanteId, empresaId, padrao) {
    try {
      const canais = $app.findRecordsByFilter(
        'canais_margem',
        'assinante_id = {:a} && empresa_id = {:e}',
        'ordem,nome',
        200,
        0,
        { a: assinanteId, e: empresaId },
      )
      for (let i = 0; i < canais.length; i++) {
        if (!canais[i].getBool('ativo')) continue
        if (padrao.test(canais[i].getString('nome'))) return canais[i].id
      }
    } catch (_) {}
    return ''
  }

  // Produtos do assinante cujo SKU é a Referência (ou o código, quando numérico).
  function produtosDoSku(assinanteId, sku, cache) {
    if (!sku) return []
    if (cache[sku]) return cache[sku]
    const ids = []
    try {
      const filtro = /^[0-9]+$/.test(sku)
        ? 'assinante_id = {:a} && (referencia = {:s} || codigo = {:s})'
        : 'assinante_id = {:a} && referencia = {:s}'
      const recs = $app.findRecordsByFilter('produtos', filtro, '-ativo', 5, 0, {
        a: assinanteId,
        s: sku,
      })
      for (let i = 0; i < recs.length; i++) {
        ids.push({ id: recs[i].id, d: recs[i].getString('descricao') })
      }
    } catch (_) {}
    cache[sku] = ids
    return ids
  }

  // Palavras (4 primeiras letras, sem acento) de um texto, para comparar título e descrição.
  function radicais(txt) {
    const mapa = {}
    const limpo = String(txt || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
    const partes = limpo.split(' ')
    for (let i = 0; i < partes.length; i++) {
      const w = partes[i]
      if (w.length >= 3 && !/^\d+$/.test(w)) mapa[w.slice(0, 4)] = 1
    }
    return mapa
  }

  // Mesmo SKU em mais de um produto (SKU = Referência de um e Código de outro): fica com o(s)
  // produto(s) cuja descrição mais combina com o título do anúncio. Sem combinação clara
  // (menos de 2 palavras em comum), não grava em nenhum e avisa no resumo.
  function escolherPorTitulo(candidatos, titulo) {
    if (candidatos.length <= 1) return candidatos.map((c) => c.id)
    const t = radicais(titulo)
    let melhor = 0
    const pontos = []
    for (let i = 0; i < candidatos.length; i++) {
      const d = radicais(candidatos[i].d)
      let n = 0
      const ks = Object.keys(d)
      for (let k = 0; k < ks.length; k++) if (t[ks[k]]) n++
      pontos.push(n)
      if (n > melhor) melhor = n
    }
    if (melhor < 2) return []
    const ids = []
    for (let i = 0; i < candidatos.length; i++) {
      if (pontos[i] === melhor) ids.push(candidatos[i].id)
    }
    return ids
  }

  // vinculos[variacao_id] = [produto_id] ('' = anúncio inteiro).
  function vinculosDoAnuncio(empresaId, itemId) {
    const mapa = {}
    try {
      const recs = $app.findRecordsByFilter(
        'produtos_vinculos_anuncios',
        "empresa_id = {:e} && marketplace = 'mercadolivre' && anuncio_id = {:i}",
        'created',
        50,
        0,
        { e: empresaId, i: itemId },
      )
      for (let i = 0; i < recs.length; i++) {
        const v = recs[i].getString('variacao_id')
        if (!mapa[v]) mapa[v] = []
        if (mapa[v].indexOf(recs[i].getString('produto_id')) < 0)
          mapa[v].push(recs[i].getString('produto_id'))
      }
    } catch (_) {}
    return mapa
  }

  // Anúncio para ler de novo no fim da rodada (falha na primeira leitura).
  function repetirDepois(est, itemId) {
    if (est.fase !== 'precos' || !itemId) return
    if (!est.repetir) est.repetir = []
    if (est.repetir.indexOf(itemId) < 0) est.repetir.push(itemId)
  }

  function contarErro(est, tipo, n) {
    est.erros = (est.erros || 0) + n
    if (!est.errosTipo) est.errosTipo = {}
    est.errosTipo[tipo] = (est.errosTipo[tipo] || 0) + n
  }

  function processarItemML(item, ctx, est, caches) {
    const status = String(item.status || '')
    if (status !== 'active' && status !== 'paused') {
      est.ignorados = (est.ignorados || 0) + 1
      return
    }
    est.lidos = (est.lidos || 0) + 1
    const itemId = String(item.id || '')
    const listingType = String(item.listing_type_id || '')
    const categoria = String(item.category_id || '')
    const shipping = item.shipping || {}
    const freteGratis = !!shipping.free_shipping
    const me2 = String(shipping.mode || '') === 'me2'
    const variacoes = item.variations || []

    let precoAtual = 0
    if (variacoes.length === 0) {
      const sp = chamarML('/items/' + itemId + '/sale_price?context=channel_marketplace', ctx.token)
      if (sp.status === 200 && sp.dados && Number(sp.dados.amount) > 0) {
        precoAtual = Number(sp.dados.amount)
      }
    }

    // Produtos deste anúncio (vínculo ou SKU + título), marcados antes de qualquer leitura que
    // possa falhar: assim o limparAntigos não zera um produto só porque a leitura do envio ou
    // da tarifa do anúncio dele falhou nesta rodada.
    {
      const skuPre =
        skuDosAtributos(item.attributes) || String(item.seller_custom_field || '').trim()
      const vincPre = vinculosDoAnuncio(ctx.empresaId, itemId)
      const listaPre = []
      if (variacoes.length === 0) listaPre.push({ vid: '', sku: skuPre })
      for (let v = 0; v < variacoes.length; v++) {
        const va = variacoes[v] || {}
        const skuVa = skuDosAtributos(va.attributes) || String(va.seller_custom_field || '').trim()
        listaPre.push({ vid: String(va.id || ''), sku: skuVa || skuPre })
      }
      if (!est.casados) est.casados = {}
      for (let a = 0; a < listaPre.length; a++) {
        let prods = vincPre[listaPre[a].vid] || vincPre[''] || []
        if (prods.length === 0) {
          prods = escolherPorTitulo(
            produtosDoSku(ctx.assinanteId, listaPre[a].sku, caches.sku),
            item.title,
          )
        }
        for (let k = 0; k < prods.length; k++) est.casados[prods[k]] = 1
      }
    }

    // Mercado Envios (me2): o ML cobra do vendedor o custo de envio de shipping_options/free
    // mesmo quando o anúncio diz "Envio por conta do comprador". Fora do me2 não desconta.
    let envio = 0
    if (freteGratis || me2) {
      const fr = chamarML(
        '/users/' + ctx.userId + '/shipping_options/free?item_id=' + itemId,
        ctx.token,
      )
      const cov = fr.dados && fr.dados.coverage && fr.dados.coverage.all_country
      if (fr.status === 200 && cov && cov.list_cost !== undefined && cov.list_cost !== null) {
        envio = Number(cov.list_cost) || 0
      } else {
        contarErro(est, 'envio', 1)
        repetirDepois(est, itemId)
        return
      }
    }

    const skuItem =
      skuDosAtributos(item.attributes) || String(item.seller_custom_field || '').trim()
    const vinc = vinculosDoAnuncio(ctx.empresaId, itemId)
    const alvos = []
    if (variacoes.length === 0) {
      alvos.push({
        vid: '',
        sku: skuItem,
        preco: precoAtual > 0 ? precoAtual : Number(item.price),
        vendidos: Number(item.sold_quantity) || 0,
      })
    } else {
      for (let v = 0; v < variacoes.length; v++) {
        const va = variacoes[v] || {}
        const skuVa = skuDosAtributos(va.attributes) || String(va.seller_custom_field || '').trim()
        alvos.push({
          vid: String(va.id || ''),
          sku: skuVa || skuItem,
          preco: Number(va.price || item.price) || 0,
          vendidos: Number(va.sold_quantity) || 0,
        })
      }
    }

    for (let a = 0; a < alvos.length; a++) {
      const alvo = alvos[a]
      if (!(alvo.preco > 0)) continue
      let produtos = vinc[alvo.vid] || vinc[''] || []
      if (produtos.length === 0) {
        const candidatos = produtosDoSku(ctx.assinanteId, alvo.sku, caches.sku)
        produtos = escolherPorTitulo(candidatos, item.title)
        // Os que tinham o mesmo SKU mas não são deste anúncio (ex.: tornozeleira com a
        // Referência igual ao código da loção): valor antigo do Mercado Livre sai no fim.
        for (let c = 0; c < candidatos.length; c++) {
          if (produtos.indexOf(candidatos[c].id) < 0) {
            if (!est.excluidos) est.excluidos = {}
            est.excluidos[candidatos[c].id] = 1
          }
        }
        if (candidatos.length > 1 && produtos.length === 0) {
          if (!est.ambiguos) est.ambiguos = {}
          if (Object.keys(est.ambiguos).length < 100) est.ambiguos[alvo.sku] = itemId
          est.ambiguosTotal = (est.ambiguosTotal || 0) + 1
          continue
        }
      }
      if (produtos.length === 0) {
        const chave = alvo.sku || '(sem SKU) ' + itemId
        if (!est.semProduto) est.semProduto = {}
        if (est.semProduto[chave] || Object.keys(est.semProduto).length < 300) {
          est.semProduto[chave] = itemId
        }
        est.semProdutoTotal = (est.semProdutoTotal || 0) + 1
        continue
      }
      const chaveTarifa = alvo.preco.toFixed(2) + '|' + listingType + '|' + categoria
      let tarifa = caches.tarifa[chaveTarifa]
      if (tarifa === undefined) {
        tarifa = null
        const lp = chamarML(
          '/sites/MLB/listing_prices?price=' +
            alvo.preco.toFixed(2) +
            '&listing_type_id=' +
            encodeURIComponent(listingType) +
            (categoria ? '&category_id=' + encodeURIComponent(categoria) : ''),
          ctx.token,
        )
        let d = lp.dados
        if (d && d.length !== undefined) d = d[0]
        if (lp.status === 200 && d && d.sale_fee_amount !== undefined) {
          tarifa = Number(d.sale_fee_amount) || 0
        }
        caches.tarifa[chaveTarifa] = tarifa
      }
      if (tarifa === null) {
        contarErro(est, 'tarifa', 1)
        repetirDepois(est, itemId)
        continue
      }
      const recebido = Number((alvo.preco - tarifa - envio).toFixed(2))
      if (!(recebido > 0)) continue
      const cand = {
        p: Number(alvo.preco.toFixed(2)),
        r: recebido,
        at: status === 'active' ? 1 : 0,
        v: alvo.vendidos || 0,
        an: itemId + (alvo.vid ? '/' + alvo.vid : ''),
      }
      // Vários anúncios do mesmo produto: vale o ativo que mais vende (é por ele que o dinheiro
      // entra); empate, o de menor valor recebido.
      if (!est.melhores) est.melhores = {}
      for (let k = 0; k < produtos.length; k++) {
        const atual = est.melhores[produtos[k]]
        if (
          !atual ||
          cand.at > atual.at ||
          (cand.at === atual.at && cand.v > (atual.v || 0)) ||
          (cand.at === atual.at && cand.v === (atual.v || 0) && cand.r < atual.r)
        ) {
          est.melhores[produtos[k]] = cand
        }
      }
    }
  }

  // Grava est.melhores[produto] = { p, r, u? } no canal est.canalId. Guarda as maiores
  // diferenças para o resumo. Devolve true quando gravou tudo.
  function gravarCanal(assinanteId, est, origem) {
    const col = $app.findCollectionByNameOrId('produtos_precos_canal')
    const chaves = Object.keys(est.melhores || {})
    const agoraIso = new Date().toISOString()
    if (!est.gravPos) est.gravPos = 0
    if (!est.diferencas) est.diferencas = []
    while (est.gravPos < chaves.length && !tempoAcabou()) {
      const produtoId = chaves[est.gravPos]
      const m = est.melhores[produtoId]
      est.gravPos++
      try {
        let reg = null
        try {
          reg = $app.findFirstRecordByFilter(
            'produtos_precos_canal',
            'produto_id = {:p} && canal_id = {:c}',
            { p: produtoId, c: est.canalId },
          )
        } catch (_) {
          reg = null
        }
        if (!reg) {
          reg = new Record(col)
          reg.set('assinante_id', assinanteId)
          reg.set('produto_id', produtoId)
          reg.set('canal_id', est.canalId)
          est.novos = (est.novos || 0) + 1
        } else {
          // Preço digitado na aba Preços depois das vendas lidas (Amazon/TikTok): não volta
          // para o preço antigo. Só grava com vendas feitas depois, no preço digitado.
          if (m.vs && reg.getString('origem') === 'manual') {
            const pMan = Number(reg.get('preco')) || 0
            const tolMan = Math.max(0.5, pMan * 0.01)
            if (pMan > 0 && Math.abs(pMan - m.p) > tolMan) {
              const quandoMan = dataMs(
                String(reg.get('precos_atualizados_em') || '').replace(' ', 'T'),
              )
              const rNovo = []
              for (let iv = 0; iv < m.vs.length; iv++) {
                const vv = m.vs[iv]
                if (vv[0] > quandoMan && Math.abs(vv[1] - pMan) <= tolMan) rNovo.push(vv[2])
              }
              if (rNovo.length === 0) {
                est.mantidosManual = (est.mantidosManual || 0) + 1
                continue
              }
              m.p = pMan
              m.r = Number(mediana(rNovo).toFixed(2))
            }
          }
          const pAnt = Number(reg.get('preco')) || 0
          const rAnt = Number(reg.get('valor_recebido')) || 0
          if (Math.abs(pAnt - m.p) > 0.009 || Math.abs(rAnt - m.r) > 0.009) {
            est.alterados = (est.alterados || 0) + 1
            est.diferencas.push({
              produto: produtoId,
              anuncio: m.an || '',
              preco_antes: pAnt,
              preco: m.p,
              recebido_antes: rAnt,
              recebido: m.r,
              origem_antes: reg.getString('origem'),
            })
            if (est.diferencas.length > 60) {
              est.diferencas.sort(
                (a, b) =>
                  Math.abs(b.recebido - b.recebido_antes) - Math.abs(a.recebido - a.recebido_antes),
              )
              est.diferencas = est.diferencas.slice(0, 30)
            }
          }
        }
        reg.set('preco', m.p)
        reg.set('valor_recebido', m.r)
        if (m.u !== undefined) {
          reg.set('unidades_vendidas', m.u)
          reg.set('vendas_atualizadas_em', agoraIso)
        }
        reg.set('origem', origem)
        reg.set('precos_atualizados_em', agoraIso)
        $app.save(reg)
        est.gravados = (est.gravados || 0) + 1
      } catch (eG) {
        est.erros = (est.erros || 0) + 1
      }
    }
    return est.gravPos >= chaves.length
  }

  // Diferenças maiores primeiro, com código e nome do produto.
  function diferencasParaResumo(est) {
    const lista = (est.diferencas || []).slice()
    lista.sort(
      (a, b) => Math.abs(b.recebido - b.recebido_antes) - Math.abs(a.recebido - a.recebido_antes),
    )
    const saida = []
    for (let i = 0; i < lista.length && i < 30; i++) {
      const d = lista[i]
      let codigo = ''
      let nome = ''
      try {
        const pr = $app.findRecordById('produtos', d.produto)
        codigo = String(pr.get('codigo') || '')
        nome = (pr.getString('descricao') || pr.getString('nome')).slice(0, 60)
      } catch (_) {}
      saida.push({
        codigo: codigo,
        nome: nome,
        anuncio: d.anuncio,
        preco_antes: d.preco_antes,
        preco: d.preco,
        recebido_antes: d.recebido_antes,
        recebido: d.recebido,
        origem_antes: d.origem_antes,
      })
    }
    return saida
  }

  // ---------------- Amazon ----------------

  function tokenAmazon(empresaId) {
    let conta = null
    try {
      const recs = $app.findRecordsByFilter(
        'amazon_contas',
        'empresa_id = {:e}',
        '-created',
        1,
        0,
        { e: empresaId },
      )
      if (recs && recs.length > 0) conta = recs[0]
    } catch (_) {}
    if (!conta || conta.getString('status') !== 'Conectada' || !conta.getString('refresh_token')) {
      throw new Error('Nenhuma conta da Amazon conectada nesta empresa.')
    }
    const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
    if (conta.getString('access_token') && expira > Date.now() + 5 * 60 * 1000) {
      return conta.getString('access_token')
    }
    const clientId = ler('AMAZON_LWA_CLIENT_ID')
    const clientSecret = ler('AMAZON_LWA_CLIENT_SECRET')
    if (!clientId || !clientSecret) {
      throw new Error('Segredos AMAZON_LWA_CLIENT_ID/AMAZON_LWA_CLIENT_SECRET não configurados.')
    }
    // Nunca registrar em log os parâmetros desta chamada.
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
      throw new Error('A Amazon recusou a renovação do acesso (HTTP ' + res.statusCode + ').')
    }
    conta.set('access_token', d.access_token)
    conta.set(
      'token_expira_em',
      new Date(Date.now() + (parseInt(d.expires_in, 10) || 3600) * 1000).toISOString(),
    )
    conta.set('ultima_renovacao_em', new Date().toISOString())
    conta.set('ultimo_erro', '')
    $app.save(conta)
    return d.access_token
  }

  function chamarAmazon(token, caminho) {
    const esperas = [0, 2500, 6000]
    let res = null
    for (let t = 0; t < esperas.length; t++) {
      if (esperas[t]) sleep(esperas[t])
      try {
        res = $http.send({
          method: 'GET',
          url: 'https://sellingpartnerapi-na.amazon.com' + caminho,
          headers: { 'x-amz-access-token': token, Accept: 'application/json' },
          timeout: 30,
        })
      } catch (_) {
        res = null
      }
      if (res && res.statusCode !== 429 && res.statusCode < 500) break
    }
    return { status: res ? res.statusCode : 0, dados: res ? lerJson(res) : {} }
  }

  // Valor de um Currency da Amazon (v2024-06-19 usa currencyAmount; v0 usava CurrencyAmount).
  function valor(m) {
    if (!m) return 0
    if (m.currencyAmount !== undefined) return Number(m.currencyAmount) || 0
    if (m.CurrencyAmount !== undefined) return Number(m.CurrencyAmount) || 0
    return 0
  }

  function mediana(lista) {
    if (!lista || lista.length === 0) return 0
    const v = lista.slice().sort((a, b) => a - b)
    const m = Math.floor(v.length / 2)
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
  }

  function dataMs(txt) {
    const t = new Date(String(txt || '')).getTime()
    return isNaN(t) ? 0 : t
  }

  // Junta as transações por pedido (Finances API v2024-06-19, que traz também as vendas
  // DIFERIDAS, como no "Visualizar transações" do Seller Central): total = soma de tudo do
  // pedido (venda, comissão, tarifa Delivery by Amazon, promoções).
  function juntarTransacoes(lista, est) {
    if (!est.pedidos) est.pedidos = {}
    if (!est.vistos) est.vistos = {}
    if (!est.diag) est.diag = { tipos: {}, quebras: {}, liberacoes: 0, repetidas: 0 }
    for (let i = 0; i < (lista || []).length; i++) {
      const tx = lista[i] || {}
      const tipo = String(tx.transactionType || '')
      const status = String(tx.transactionStatus || '')
      const chaveDiag = tipo + '|' + status
      est.diag.tipos[chaveDiag] = (est.diag.tipos[chaveDiag] || 0) + 1
      const txId = String(tx.transactionId || '')
      if (txId) {
        if (est.vistos[txId]) {
          est.diag.repetidas++
          continue
        }
        est.vistos[txId] = 1
      }
      let pedidoId = ''
      let ehLiberacao = false
      const ids = tx.relatedIdentifiers || []
      for (let k = 0; k < ids.length; k++) {
        const nome = String(ids[k].relatedIdentifierName || '')
        if (nome === 'ORDER_ID') pedidoId = String(ids[k].relatedIdentifierValue || '')
        if (nome === 'DEFERRED_TRANSACTION_ID') ehLiberacao = true
      }
      if (!pedidoId) continue
      // A liberação de uma venda diferida repete os valores da original: não soma de novo.
      if (ehLiberacao) {
        est.diag.liberacoes++
        continue
      }
      let p = est.pedidos[pedidoId]
      if (!p) {
        p = { s: {}, q: 0, t: 0, v: 0, f: 0, r: 0, d: 0 }
        est.pedidos[pedidoId] = p
      }
      const total = valor(tx.totalAmount)
      p.t += total
      // Só pelo tipo: a descrição da tarifa Delivery by Amazon também fala em "estorno".
      if (/refund|chargeback|reembolso/i.test(tipo)) {
        p.r = 1
        continue
      }
      const itens = tx.items || []
      let temProduto = false
      for (let k = 0; k < itens.length; k++) {
        const it = itens[k] || {}
        const ctxs = it.contexts || []
        let sku = ''
        let qtd = 0
        for (let c = 0; c < ctxs.length; c++) {
          if (ctxs[c] && ctxs[c].sku !== undefined) {
            sku = String(ctxs[c].sku || '').trim()
            qtd = Number(ctxs[c].quantityShipped) || 0
          }
        }
        if (!sku || qtd <= 0) continue
        temProduto = true
        p.s[sku] = (p.s[sku] || 0) + qtd
        p.q += qtd
        // Preço pago pelo cliente: quebra "Sales" do item (senão, a soma das quebras positivas).
        const quebras = it.breakdowns || []
        let venda = null
        let positivas = 0
        for (let c = 0; c < quebras.length; c++) {
          const nomeQ = String(quebras[c].breakdownType || '')
          const vq = valor(quebras[c].breakdownAmount)
          est.diag.quebras[nomeQ] = (est.diag.quebras[nomeQ] || 0) + 1
          if (/^sales$/i.test(nomeQ)) venda = vq
          if (vq > 0) positivas += vq
        }
        p.v += venda !== null ? venda : positivas
      }
      if (temProduto) {
        const dt = dataMs(tx.postedDate)
        if (dt > p.d) p.d = dt
      } else if (total < 0) {
        // Tarifa lançada à parte (Delivery by Amazon / envio): o pedido já está completo.
        p.f = 1
      }
    }
  }

  // Escolhe preço e recebido das MESMAS vendas: preço atual = mediana das 3 vendas mais
  // recentes; recebido = mediana das vendas (até 15, mais recentes) nesse mesmo preço.
  // Assim uma mudança de preço não mistura recebido antigo com preço novo.
  function escolherPrecoRecebido(vendas) {
    if (!vendas || vendas.length === 0) return null
    const ord = vendas.slice().sort((a, b) => b.d - a.d)
    const recentes = []
    for (let i = 0; i < ord.length && recentes.length < 3; i++) recentes.push(ord[i].pu)
    const atual = mediana(recentes)
    if (!(atual > 0)) return null
    const tol = Math.max(0.5, atual * 0.01)
    const ru = []
    for (let i = 0; i < ord.length && ru.length < 15; i++) {
      if (Math.abs(ord[i].pu - atual) <= tol) ru.push(ord[i].ru)
    }
    if (ru.length === 0) return null
    return { p: atual, r: mediana(ru), n: ru.length, d: ord[0].d }
  }

  // Até 15 vendas mais recentes como [data ms, preço unitário, recebido unitário], para a
  // regra do preço digitado em gravarCanal.
  function vendasCompactas(vendas) {
    const ord = (vendas || []).slice().sort((a, b) => b.d - a.d)
    const saida = []
    for (let i = 0; i < ord.length && i < 15; i++) {
      saida.push([ord[i].d, Number(ord[i].pu.toFixed(2)), Number(ord[i].ru.toFixed(2))])
    }
    return saida
  }

  // Avança a rodada da Amazon (vendas dos últimos 30 dias). Devolve true quando terminou.
  function avancarAmazon(rec, est) {
    const empresaId = rec.getString('empresa_id')
    const assinanteId = rec.getString('assinante_id')
    if (!est.canalId) {
      est.canalId = canalDoMarketplace(assinanteId, empresaId, /amazon/i)
      if (!est.canalId) {
        throw new Error(
          'Cadastre em "Canais de venda (margem)" um canal Amazon ligado a esta empresa.',
        )
      }
    }
    if (est.fase === 'listar') {
      const token = tokenAmazon(empresaId)
      if (!est.desde) {
        est.desde = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
      }
      if (!est.marketplaceId) {
        let mkt = ''
        try {
          const contas = $app.findRecordsByFilter(
            'amazon_contas',
            'empresa_id = {:e}',
            '-created',
            1,
            0,
            { e: empresaId },
          )
          if (contas && contas.length > 0) mkt = contas[0].getString('marketplace_id')
        } catch (_) {}
        est.marketplaceId = mkt || 'A2Q3Y263D00KWC'
      }
      while (est.fase === 'listar' && !tempoAcabou()) {
        const caminho =
          '/finances/2024-06-19/transactions?postedAfter=' +
          encodeURIComponent(est.desde) +
          '&marketplaceId=' +
          encodeURIComponent(est.marketplaceId) +
          (est.proximo ? '&nextToken=' + encodeURIComponent(est.proximo) : '')
        const r = chamarAmazon(token, caminho)
        if (r.status !== 200 || !r.dados || !r.dados.payload) {
          const erros = (r.dados && r.dados.errors) || []
          throw new Error(
            'Falha ao ler as transações da Amazon (HTTP ' +
              r.status +
              (erros.length ? ': ' + String(erros[0].message || erros[0].code || '') : '') +
              ').',
          )
        }
        juntarTransacoes(r.dados.payload.transactions || [], est)
        est.paginas = (est.paginas || 0) + 1
        est.proximo = String(r.dados.payload.nextToken || '')
        if (!est.proximo) est.fase = 'calcular'
        else sleep(2100)
      }
    }

    if (est.fase === 'calcular') {
      // Por SKU: só pedidos de um SKU, sem reembolso. A tarifa Delivery by Amazon é lançada à
      // parte; pedido com menos de 5 dias sem ela ainda está incompleto e fica de fora.
      const agoraMs = Date.now()
      const vendasSku = {}
      const vendidas = {}
      const ids = Object.keys(est.pedidos || {})
      let usados = 0
      for (let i = 0; i < ids.length; i++) {
        const p = est.pedidos[ids[i]]
        const skus = Object.keys(p.s)
        for (let k = 0; k < skus.length; k++)
          vendidas[skus[k]] = (vendidas[skus[k]] || 0) + p.s[skus[k]]
        if (skus.length !== 1 || p.q <= 0 || p.r || !(p.v > 0) || !(p.t > 0)) continue
        if (!p.f && agoraMs - p.d < 5 * 24 * 60 * 60 * 1000) {
          est.incompletos = (est.incompletos || 0) + 1
          continue
        }
        usados++
        const sku = skus[0]
        if (!vendasSku[sku]) vendasSku[sku] = []
        vendasSku[sku].push({ d: p.d, pu: p.v / p.q, ru: p.t / p.q })
      }
      est.pedidosLidos = ids.length
      est.pedidosUsados = usados
      est.melhores = {}
      est.semProduto = {}
      const skus = Object.keys(vendasSku)
      est.skusComVenda = skus.length
      for (let i = 0; i < skus.length; i++) {
        const sku = skus[i]
        const esc = escolherPrecoRecebido(vendasSku[sku])
        if (!esc) continue
        const r = Number(esc.r.toFixed(2))
        const pv = Number(esc.p.toFixed(2))
        if (!(r > 0) || !(pv > 0)) continue
        let produtoId = ''
        try {
          const v = $app.findRecordsByFilter(
            'produtos_vinculos_anuncios',
            "empresa_id = {:e} && marketplace = 'amazon' && anuncio_id = {:a}",
            '',
            1,
            0,
            { e: empresaId, a: sku.slice(0, 40) },
          )
          if (v && v.length > 0) produtoId = v[0].getString('produto_id')
        } catch (_) {}
        if (!produtoId) {
          if (Object.keys(est.semProduto).length < 300) est.semProduto[sku] = sku
          est.semProdutoTotal = (est.semProdutoTotal || 0) + 1
          continue
        }
        const atual = est.melhores[produtoId]
        const unidades = (atual ? atual.u : 0) + (vendidas[sku] || 0)
        // Mais de um SKU no mesmo produto: vale o que vendeu por último (preço atual).
        if (!atual || esc.d > atual.at) {
          est.melhores[produtoId] = {
            p: pv,
            r: r,
            u: unidades,
            an: sku,
            at: esc.d,
            vs: vendasCompactas(vendasSku[sku]),
          }
        } else {
          atual.u = unidades
        }
      }
      est.pedidos = {}
      est.vistos = {}
      est.fase = 'gravar'
      est.gravPos = 0
    }

    if (est.fase === 'gravar') return gravarCanal(assinanteId, est, 'api_amazon')
    return false
  }

  // ---------------- TikTok Shop ----------------

  function segredosTikTok() {
    const s = { appKey: ler('TIKTOK_APP_KEY'), appSecret: ler('TIKTOK_APP_SECRET') }
    if (!s.appKey || !s.appSecret) {
      throw new Error('Segredos TIKTOK_APP_KEY/TIKTOK_APP_SECRET não configurados.')
    }
    return s
  }

  // Conta conectada da empresa com access token válido (renova com menos de 1 hora).
  function contaTikTok(seg, empresaId) {
    let conta = null
    try {
      const recs = $app.findRecordsByFilter(
        'tiktok_contas',
        'empresa_id = {:e}',
        '-created',
        1,
        0,
        { e: empresaId },
      )
      if (recs && recs.length > 0) conta = recs[0]
    } catch (_) {}
    if (!conta || conta.getString('status') !== 'Conectada' || !conta.getString('refresh_token')) {
      throw new Error('Nenhuma loja do TikTok Shop conectada nesta empresa.')
    }
    if (!conta.getString('loja_cipher')) {
      throw new Error('Clique em "Testar conexão" na página do TikTok Shop antes de atualizar.')
    }
    const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
    if (conta.getString('access_token') && expira > Date.now() + 60 * 60 * 1000) {
      return { token: conta.getString('access_token'), cipher: conta.getString('loja_cipher') }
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
      throw new Error('O TikTok recusou a renovação do acesso (HTTP ' + res.statusCode + ').')
    }
    conta.set('access_token', dados.access_token)
    if (dados.refresh_token) conta.set('refresh_token', dados.refresh_token)
    const n = parseInt(dados.access_token_expire_in, 10) || 0
    conta.set(
      'token_expira_em',
      n > 1000000000
        ? new Date(n * 1000).toISOString()
        : new Date(Date.now() + (n || 7 * 24 * 3600) * 1000).toISOString(),
    )
    conta.set('ultima_renovacao_em', new Date().toISOString())
    conta.set('ultimo_erro', '')
    $app.save(conta)
    return { token: dados.access_token, cipher: conta.getString('loja_cipher') }
  }

  // GET assinado na API do TikTok Shop (mesma assinatura de tiktok_conexao.js).
  function chamarTikTok(seg, acesso, caminho, params) {
    const p = {}
    const chaves0 = Object.keys(params || {})
    for (let i = 0; i < chaves0.length; i++) p[chaves0[i]] = String(params[chaves0[i]])
    p.app_key = seg.appKey
    p.shop_cipher = acesso.cipher
    p.timestamp = String(Math.floor(Date.now() / 1000))
    const chaves = Object.keys(p).sort()
    let base = seg.appSecret + caminho
    for (let i = 0; i < chaves.length; i++) base += chaves[i] + p[chaves[i]]
    base += seg.appSecret
    const sign = $security.hs256(base, seg.appSecret)
    const qs = []
    for (let i = 0; i < chaves.length; i++) {
      qs.push(encodeURIComponent(chaves[i]) + '=' + encodeURIComponent(p[chaves[i]]))
    }
    qs.push('sign=' + sign)
    const esperas = [0, 2000, 5000]
    let res = null
    for (let t = 0; t < esperas.length; t++) {
      if (esperas[t]) sleep(esperas[t])
      try {
        res = $http.send({
          method: 'GET',
          url: 'https://open-api.tiktokglobalshop.com' + caminho + '?' + qs.join('&'),
          headers: {
            'x-tts-access-token': acesso.token,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          timeout: 30,
        })
      } catch (_) {
        res = null
      }
      if (res && res.statusCode !== 429 && res.statusCode < 500) break
    }
    const dados = res ? lerJson(res) : {}
    if (!res || res.statusCode !== 200 || dados.code !== 0) {
      throw new Error(
        'Falha ao ler ' +
          caminho.replace(/\/[0-9]{10,}/g, '/…') +
          ' no TikTok (HTTP ' +
          (res ? res.statusCode : 0) +
          (dados.code !== undefined ? ', código ' + dados.code : '') +
          (dados.message ? ': ' + dados.message : '') +
          ').',
      )
    }
    return dados.data || {}
  }

  function numero(v) {
    const n = Number(v)
    return isNaN(n) ? 0 : n
  }

  // Avança a rodada do TikTok Shop (pedidos liquidados nos últimos 30 dias). Valor recebido =
  // settlement_amount do pedido (já sem comissão, taxas e frete), igual ao extrato do TikTok.
  // Devolve true quando terminou.
  function avancarTikTok(rec, est) {
    const empresaId = rec.getString('empresa_id')
    const assinanteId = rec.getString('assinante_id')
    if (!est.canalId) {
      est.canalId = canalDoMarketplace(assinanteId, empresaId, /tik\s*tok/i)
      if (!est.canalId) {
        throw new Error(
          'Cadastre em "Canais de venda (margem)" um canal TikTok Shop ligado a esta empresa.',
        )
      }
    }
    if (!est.diag) est.diag = { tipos: {}, campos_transacao: [], campos_item: [] }
    const seg = segredosTikTok()

    // 1) Extratos (statements) dos últimos 30 dias.
    if (est.fase === 'listar') {
      const acesso = contaTikTok(seg, empresaId)
      if (!est.desde) est.desde = Math.floor(Date.now() / 1000) - 30 * 24 * 3600
      if (!est.extratos) est.extratos = []
      while (est.fase === 'listar' && !tempoAcabou()) {
        const params = {
          statement_time_ge: est.desde,
          statement_time_lt: Math.floor(Date.now() / 1000),
          page_size: 100,
          sort_field: 'statement_time',
        }
        if (est.proximo) params.page_token = est.proximo
        const d = chamarTikTok(seg, acesso, '/finance/202309/statements', params)
        const lista = d.statements || []
        for (let i = 0; i < lista.length; i++) {
          const id = String(lista[i].id || '')
          if (id && est.extratos.indexOf(id) < 0) est.extratos.push(id)
        }
        est.proximo = String(d.next_page_token || '')
        if (!est.proximo || lista.length === 0) {
          est.fase = 'transacoes'
          est.extPos = 0
          est.proximo = ''
        }
      }
    }

    // 2) Transações de cada extrato: valor liquidado por pedido.
    if (est.fase === 'transacoes') {
      const acesso = contaTikTok(seg, empresaId)
      if (!est.pedidos) est.pedidos = {}
      while (est.fase === 'transacoes' && !tempoAcabou()) {
        if (est.extPos >= est.extratos.length) {
          est.fase = 'pedidos'
          est.ids = Object.keys(est.pedidos)
          est.pos = 0
          break
        }
        const extId = est.extratos[est.extPos]
        const params = { page_size: 100, sort_field: 'order_create_time' }
        if (est.proximo) params.page_token = est.proximo
        const d = chamarTikTok(
          seg,
          acesso,
          '/finance/202309/statements/' + extId + '/statement_transactions',
          params,
        )
        const lista = d.statement_transactions || []
        for (let i = 0; i < lista.length; i++) {
          const tx = lista[i] || {}
          if (est.diag.campos_transacao.length === 0) est.diag.campos_transacao = Object.keys(tx)
          const tipo = String(tx.type || '')
          est.diag.tipos[tipo] = (est.diag.tipos[tipo] || 0) + 1
          const pedidoId = String(tx.order_id || '')
          if (!pedidoId) continue
          let p = est.pedidos[pedidoId]
          if (!p) {
            p = { t: 0, r: 0 }
            est.pedidos[pedidoId] = p
          }
          // Só a liquidação da venda; reembolso ou ajuste no pedido tira o pedido da conta.
          if (tipo && tipo !== 'ORDER') {
            p.r = 1
            continue
          }
          p.t += numero(tx.settlement_amount)
        }
        est.proximo = String(d.next_page_token || '')
        if (!est.proximo || lista.length === 0) {
          est.extPos++
          est.proximo = ''
        }
      }
    }

    // 3) Itens dos pedidos (50 por chamada): SKU, preço pago e data.
    if (est.fase === 'pedidos') {
      const acesso = contaTikTok(seg, empresaId)
      while (est.fase === 'pedidos' && !tempoAcabou()) {
        if (est.pos >= est.ids.length) {
          est.fase = 'calcular'
          break
        }
        const lote = []
        while (lote.length < 50 && est.pos < est.ids.length) {
          const id = est.ids[est.pos]
          est.pos++
          if (!est.pedidos[id].r) lote.push(id)
        }
        if (lote.length === 0) continue
        const d = chamarTikTok(seg, acesso, '/order/202309/orders', { ids: lote.join(',') })
        const ordens = d.orders || []
        for (let i = 0; i < ordens.length; i++) {
          const o = ordens[i] || {}
          const p = est.pedidos[String(o.id || '')]
          if (!p) continue
          if (/cancel/i.test(String(o.status || ''))) p.r = 1
          p.d = (parseInt(o.create_time, 10) || 0) * 1000
          p.s = {}
          p.q = 0
          p.v = 0
          const itens = o.line_items || []
          for (let k = 0; k < itens.length; k++) {
            const it = itens[k] || {}
            if (est.diag.campos_item.length === 0) est.diag.campos_item = Object.keys(it)
            // Cada line_item do TikTok é uma unidade.
            const skuId = String(it.sku_id || '')
            if (!skuId) continue
            if (!p.s[skuId]) {
              p.s[skuId] = {
                n: 0,
                sku: String(it.seller_sku || '').trim(),
                prod: String(it.product_id || ''),
                nome: String(it.product_name || '').slice(0, 60),
              }
            }
            p.s[skuId].n++
            p.q++
            p.v += numero(it.sale_price)
          }
        }
      }
    }

    // 4) Por SKU: só pedidos de um SKU, sem reembolso/cancelamento.
    if (est.fase === 'calcular') {
      const vendasSku = {}
      const vendidas = {}
      const infoSku = {}
      const ids = Object.keys(est.pedidos || {})
      let usados = 0
      for (let i = 0; i < ids.length; i++) {
        const p = est.pedidos[ids[i]]
        if (!p.s) continue
        const skus = Object.keys(p.s)
        for (let k = 0; k < skus.length; k++) {
          vendidas[skus[k]] = (vendidas[skus[k]] || 0) + p.s[skus[k]].n
          infoSku[skus[k]] = p.s[skus[k]]
        }
        if (skus.length !== 1 || p.q <= 0 || p.r || !(p.v > 0) || !(p.t > 0)) continue
        usados++
        const skuId = skus[0]
        if (!vendasSku[skuId]) vendasSku[skuId] = []
        vendasSku[skuId].push({ d: p.d || 0, pu: p.v / p.q, ru: p.t / p.q })
      }
      est.pedidosLidos = ids.length
      est.pedidosUsados = usados
      est.melhores = {}
      est.semProduto = {}
      const cache = {}
      const skuIds = Object.keys(vendasSku)
      est.skusComVenda = skuIds.length
      for (let i = 0; i < skuIds.length; i++) {
        const skuId = skuIds[i]
        const info = infoSku[skuId] || {}
        const esc = escolherPrecoRecebido(vendasSku[skuId])
        if (!esc) continue
        const r = Number(esc.r.toFixed(2))
        const pv = Number(esc.p.toFixed(2))
        if (!(r > 0) || !(pv > 0)) continue
        let produtoId = ''
        try {
          const v = $app.findRecordsByFilter(
            'produtos_vinculos_anuncios',
            "empresa_id = {:e} && marketplace = 'tiktok' && anuncio_id = {:a} && variacao_id = {:v}",
            '',
            1,
            0,
            { e: empresaId, a: info.prod || '', v: skuId },
          )
          if (v && v.length > 0) produtoId = v[0].getString('produto_id')
        } catch (_) {}
        if (!produtoId && info.sku) {
          const cands = produtosDoSku(assinanteId, info.sku, cache)
          if (cands.length === 1) produtoId = cands[0].id
        }
        const rotulo = info.sku || skuId
        if (!produtoId) {
          if (Object.keys(est.semProduto).length < 300) {
            est.semProduto[rotulo] = info.nome || info.prod || skuId
          }
          est.semProdutoTotal = (est.semProdutoTotal || 0) + 1
          continue
        }
        const atual = est.melhores[produtoId]
        const unidades = (atual ? atual.u : 0) + (vendidas[skuId] || 0)
        if (!atual || esc.d > atual.at) {
          est.melhores[produtoId] = {
            p: pv,
            r: r,
            u: unidades,
            an: rotulo,
            at: esc.d,
            vs: vendasCompactas(vendasSku[skuId]),
          }
        } else {
          atual.u = unidades
        }
      }
      est.pedidos = {}
      est.ids = []
      est.fase = 'gravar'
      est.gravPos = 0
    }

    if (est.fase === 'gravar') return gravarCanal(assinanteId, est, 'api_tiktok')
    return false
  }

  // Avança a rodada do Mercado Livre. Devolve true quando terminou.
  function avancarML(rec, est) {
    const empresaId = rec.getString('empresa_id')
    const assinanteId = rec.getString('assinante_id')
    if (!est.canalId) {
      est.canalId = canalDoMarketplace(assinanteId, empresaId, /mercado\s*livre/i)
      if (!est.canalId) {
        throw new Error(
          'Cadastre em "Canais de venda (margem)" um canal Mercado Livre ligado a esta empresa.',
        )
      }
    }
    const t = tokenML(empresaId)
    const ctx = {
      token: t.token,
      userId: t.userId,
      empresaId: empresaId,
      assinanteId: assinanteId,
    }
    const caches = { sku: {}, tarifa: {} }

    // 1. Lista os anúncios ativos e pausados (scan não tem limite de 1.000 como o offset).
    const situacoes = ['active', 'paused']
    while (est.fase === 'listar' && !tempoAcabou()) {
      if (!est.ids) est.ids = []
      const sit = situacoes[est.sitPos || 0]
      if (!sit) {
        est.fase = 'precos'
        est.pos = 0
        break
      }
      const r = chamarML(
        '/users/' +
          ctx.userId +
          '/items/search?search_type=scan&limit=100&status=' +
          sit +
          (est.scroll ? '&scroll_id=' + encodeURIComponent(est.scroll) : ''),
        ctx.token,
      )
      if (r.status !== 200 || !r.dados) {
        throw new Error('Falha ao listar os anúncios do Mercado Livre (HTTP ' + r.status + ').')
      }
      const res = r.dados.results || []
      for (let i = 0; i < res.length; i++) {
        const id = String(res[i]).replace(/[^A-Za-z0-9]/g, '')
        if (id && est.ids.indexOf(id) < 0) est.ids.push(id)
      }
      est.scroll = String(r.dados.scroll_id || '')
      if (res.length === 0 || !est.scroll) {
        est.sitPos = (est.sitPos || 0) + 1
        est.scroll = ''
      }
    }

    // 2. Lê os anúncios em lotes de 20 (multiget).
    while (est.fase === 'precos' && !tempoAcabou()) {
      const lote = est.ids.slice(est.pos, est.pos + 20)
      if (lote.length === 0) {
        // Falhas da primeira leitura: lê de novo, um a um. Os erros passam a contar só o
        // que falhar também agora.
        est.primeiraLeitura = { erros: est.erros || 0, tipos: est.errosTipo || {} }
        est.erros = 0
        est.errosTipo = {}
        est.fase = (est.repetir || []).length > 0 ? 'repetir' : 'gravar'
        est.repPos = 0
        est.gravPos = 0
        break
      }
      const r = chamarML('/items?ids=' + lote.join(',') + '&include_attributes=all', ctx.token)
      if (r.status !== 200 || !r.dados || r.dados.length === undefined) {
        contarErro(est, 'lote_http_' + r.status, lote.length)
        for (let i = 0; i < lote.length; i++) repetirDepois(est, lote[i])
      } else {
        for (let i = 0; i < r.dados.length; i++) {
          const ent = r.dados[i] || {}
          if (ent.code !== 200 || !ent.body) {
            contarErro(est, 'anuncio_http_' + ent.code, 1)
            repetirDepois(est, lote[i])
            continue
          }
          try {
            processarItemML(ent.body, ctx, est, caches)
          } catch (eItem) {
            contarErro(est, 'processar', 1)
          }
        }
      }
      est.pos += lote.length
    }

    // 2b. Segunda leitura dos anúncios que falharam.
    while (est.fase === 'repetir' && !tempoAcabou()) {
      const itemId = (est.repetir || [])[est.repPos || 0]
      if (!itemId) {
        est.fase = 'gravar'
        est.gravPos = 0
        break
      }
      est.repPos = (est.repPos || 0) + 1
      const r1 = chamarML('/items/' + itemId + '?include_attributes=all', ctx.token)
      if (r1.status !== 200 || !r1.dados || !r1.dados.id) {
        contarErro(est, 'anuncio_http_' + r1.status, 1)
        est.ilegiveis = (est.ilegiveis || 0) + 1
        continue
      }
      try {
        processarItemML(r1.dados, ctx, est, caches)
      } catch (eItem) {
        contarErro(est, 'processar', 1)
      }
    }

    // 3. Grava no canal do Mercado Livre.
    if (est.fase === 'gravar') {
      if (!gravarCanal(assinanteId, est, 'api_mercadolivre')) return false
      est.fase = 'limpar'
    }
    // 4. Produto que recebia valor de anúncio de outro produto (SKU repetido): o valor sai.
    if (est.fase === 'limpar') return limparAntigos(est, 'api_mercadolivre')
    return false
  }

  // Zera o valor do Mercado Livre dos produtos que só recebiam por SKU repetido e não são de
  // nenhum anúncio (a margem volta para a regra do canal). Devolve true quando terminou.
  function limparAntigos(est, origem) {
    // Algum anúncio não pôde ser lido: pode ser justamente o do produto; não zera ninguém.
    if ((est.ilegiveis || 0) > 0) return true
    const ids = Object.keys(est.excluidos || {})
    if (!est.limparPos) est.limparPos = 0
    while (est.limparPos < ids.length) {
      if (tempoAcabou()) return false
      const produtoId = ids[est.limparPos]
      est.limparPos++
      if (est.melhores && est.melhores[produtoId]) continue
      if (est.casados && est.casados[produtoId]) continue
      try {
        const reg = $app.findFirstRecordByFilter(
          'produtos_precos_canal',
          'produto_id = {:p} && canal_id = {:c} && origem = {:o}',
          { p: produtoId, c: est.canalId, o: origem },
        )
        reg.set('preco', 0)
        reg.set('valor_recebido', 0)
        reg.set('origem', 'sem_anuncio')
        reg.set('precos_atualizados_em', new Date().toISOString())
        $app.save(reg)
        est.limpos = (est.limpos || 0) + 1
      } catch (_) {}
    }
    return true
  }

  try {
    if (!$app.hasTable('precos_canal_automacao')) return
    const agora = Date.now()
    const hoje = diaBrasilia(agora)
    let recs = []
    try {
      recs = $app.findRecordsByFilter('precos_canal_automacao', "marketplace != ''", '', 200, 0)
    } catch (_) {
      recs = []
    }
    for (let i = 0; i < recs.length && !tempoAcabou(); i++) {
      const rec = recs[i]
      const marketplace = rec.getString('marketplace')
      if (['mercadolivre', 'amazon', 'tiktok'].indexOf(marketplace) < 0) continue
      let status = rec.getString('status')

      // Rodada travada (mais de 6 horas) vira erro.
      if (status === 'Executando') {
        const ini = new Date(rec.getString('iniciado_em') || 0).getTime()
        if (!ini || agora - ini > 6 * 60 * 60 * 1000) {
          rec.set('status', 'Erro')
          rec.set('mensagem', 'A atualização não terminou em 6 horas.')
          rec.set('estado', {})
          rec.set('terminado_em', new Date().toISOString())
          $app.save(rec)
          continue
        }
      } else {
        const agendada =
          rec.getBool('ativo') && horaBrasilia(agora) >= 6 && rec.getString('ultimo_dia') !== hoje
        if (!rec.getBool('executar_agora') && !agendada) continue
        rec.set('status', 'Executando')
        rec.set('executar_agora', false)
        if (agendada) rec.set('ultimo_dia', hoje)
        rec.set('iniciado_em', new Date().toISOString())
        rec.set('terminado_em', '')
        rec.set('mensagem', '')
        rec.set('estado', {
          fase: 'listar',
          ids: [],
          pos: 0,
          sitPos: 0,
          melhores: {},
        })
        $app.save(rec)
        status = 'Executando'
      }

      const est = lerEstado(rec)
      try {
        const terminou =
          marketplace === 'amazon'
            ? avancarAmazon(rec, est)
            : marketplace === 'tiktok'
              ? avancarTikTok(rec, est)
              : avancarML(rec, est)
        if (terminou) {
          const sem = Object.keys(est.semProduto || {})
          rec.set('status', 'Concluída')
          const resumo = {
            anuncios_lidos: est.lidos || 0,
            pedidos_lidos: est.pedidosLidos || 0,
            pedidos_usados: est.pedidosUsados || 0,
            skus_com_venda: est.skusComVenda || 0,
            produtos_gravados: est.gravados || 0,
            novos: est.novos || 0,
            alterados: est.alterados || 0,
            mantidos_preco_digitado: est.mantidosManual || 0,
            limpos: est.limpos || 0,
            versao: 'ml-releitura-2026-12-11',
            sem_produto: est.semProdutoTotal || 0,
            skus_sem_produto: sem.slice(0, 60).map((s) => ({ sku: s, anuncio: est.semProduto[s] })),
            diferencas: diferencasParaResumo(est),
            erros: est.erros || 0,
          }
          // Amazon: o que a API devolveu (para conferir a regra na primeira rodada).
          if (marketplace === 'tiktok') {
            resumo.extratos_lidos = (est.extratos || []).length
            resumo.diagnostico = est.diag || {}
          }
          if (marketplace === 'amazon') {
            resumo.pedidos_incompletos = est.incompletos || 0
            resumo.diagnostico = est.diag || {}
          }
          if (marketplace === 'mercadolivre') {
            resumo.sku_ambiguo = est.ambiguosTotal || 0
            resumo.skus_ambiguos = Object.keys(est.ambiguos || {})
              .slice(0, 40)
              .map((s) => ({ sku: s, anuncio: est.ambiguos[s] }))
            resumo.limpos_sem_anuncio = est.limpos || 0
            resumo.erros_por_tipo = est.errosTipo || {}
            resumo.repetidos = (est.repetir || []).length
            resumo.primeira_leitura = est.primeiraLeitura || null
          }
          let txt = JSON.stringify(resumo)
          if (txt.length > 19000) {
            resumo.skus_sem_produto = resumo.skus_sem_produto.slice(0, 10)
            resumo.diferencas = resumo.diferencas.slice(0, 10)
            txt = JSON.stringify(resumo)
          }
          rec.set('resumo', txt.length > 19000 ? '{}' : txt)
          rec.set('estado', {})
          rec.set('terminado_em', new Date().toISOString())
        } else {
          rec.set('estado', est)
        }
        $app.save(rec)
      } catch (errRodada) {
        rec.set('status', 'Erro')
        rec.set(
          'mensagem',
          String(errRodada && errRodada.message ? errRodada.message : errRodada).slice(0, 1000),
        )
        rec.set('estado', {})
        rec.set('terminado_em', new Date().toISOString())
        $app.save(rec)
      }
    }
  } catch (err) {
    console.log('[precos_canal_auto] Erro: ' + (err && err.message ? err.message : String(err)))
  }
})
