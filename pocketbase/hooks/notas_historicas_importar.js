// @ts-check
/// <reference path="../types.d.ts" />

/**
 * POST /backend/v1/notas-historicas/importar   (administrador)
 *
 * Grava um lote de notas antigas (XML autorizado de outro sistema, ex.: Uniplus) em
 * notas_historicas, só para consulta e reimpressão do DANFE. Não mexe em estoque,
 * financeiro, livros nem SPED.
 *
 * body {
 *   notas: [{ chave, modelo, serie, numero, tipo, data_emissao, natureza, dest_doc, dest_nome,
 *             dest_uf, valor_total, protocolo, xml, arquivo }],
 *   cancelamentos: [{ chave, data, motivo, xml }]
 * }
 * A empresa de cada nota vem do CNPJ do emitente dentro da chave (posições 7 a 20): precisa
 * ser uma empresa ativa do assinante. Chave já gravada = pulada (não sobrescreve).
 * Resposta { sucesso, gravadas, repetidas, recusadas: [{chave, motivo}], canceladas,
 *            cancelamentos_sem_nota }
 *
 * Helpers ficam DENTRO do callback (JSVM). Sem spread, sem require.
 */
routerAdd(
  'POST',
  '/backend/v1/notas-historicas/importar',
  (c) => {
    try {
      const auth = c.auth || c.get('authRecord')
      if (!auth)
        return c.json(401, {
          sucesso: false,
          mensagem: 'Autenticação obrigatória.',
        })

      function eMasterLocal() {
        try {
          const userRec = $app.findRecordById('_pb_users_auth_', auth.id)
          return !!(userRec && userRec.getString('tipo') === 'master')
        } catch (_) {
          return false
        }
      }

      function texto(v, max) {
        if (v === null || v === undefined) return ''
        let s = String(v).trim()
        if (max && s.length > max) s = s.substring(0, max)
        return s
      }

      function soDigitos(v) {
        return String(v || '').replace(/[^0-9]/g, '')
      }

      // ---- Contexto: assinante e admin (mesma regra de tenancy.js) ----
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + auth.id + "' || id = '" + auth.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}
      if (!usuarioRec) {
        return c.json(400, {
          sucesso: false,
          mensagem: 'Registro de usuário ERP não encontrado.',
        })
      }
      let assinanteId = usuarioRec.getString('assinante_id')
      const master = eMasterLocal()
      if (master) {
        try {
          if ($app.hasTable('master_impersonacoes')) {
            const imp = $app.findRecordsByFilter(
              'master_impersonacoes',
              "user_id = '" + auth.id + "'",
              '-created',
              1,
              0,
            )
            if (imp && imp.length > 0 && imp[0].getString('assinante_id')) {
              assinanteId = imp[0].getString('assinante_id')
            }
          }
        } catch (_) {}
      }
      if (!assinanteId) {
        return c.json(400, {
          sucesso: false,
          mensagem: 'Usuário sem vínculo com assinante.',
        })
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
      if (!admin) {
        return c.json(403, {
          sucesso: false,
          mensagem: 'Somente administradores podem importar notas antigas.',
        })
      }

      // Empresas do assinante por CNPJ (só dígitos)
      const empresaPorCnpj = {}
      try {
        const emps = $app.findRecordsByFilter(
          'empresas',
          "assinante_id = '" + assinanteId + "' && ativo = true",
          'codigo',
          500,
          0,
        )
        for (let i = 0; i < emps.length; i++) {
          const cnpj = soDigitos(emps[i].getString('cnpj'))
          if (cnpj) empresaPorCnpj[cnpj] = emps[i].id
        }
      } catch (_) {}

      let body = {}
      try {
        const info = c.requestInfo()
        body = (info && info.body) || {}
      } catch (_) {
        body = {}
      }
      const notas = Array.isArray(body.notas) ? body.notas : []
      const cancelamentos = Array.isArray(body.cancelamentos) ? body.cancelamentos : []
      if (notas.length > 300 || cancelamentos.length > 300) {
        return c.json(400, {
          sucesso: false,
          mensagem: 'Lote grande demais (máximo 300).',
        })
      }

      const resultado = {
        sucesso: true,
        gravadas: 0,
        repetidas: 0,
        recusadas: [],
        canceladas: 0,
        cancelamentos_sem_nota: 0,
      }

      // ---- Notas: valida, descobre empresa, pula as que já existem ----
      const validas = []
      const vistas = {}
      for (let i = 0; i < notas.length; i++) {
        const n = notas[i] || {}
        const chave = soDigitos(n.chave)
        if (chave.length !== 44) {
          resultado.recusadas.push({
            chave: texto(n.chave, 60),
            motivo: 'Chave inválida.',
          })
          continue
        }
        if (vistas[chave]) {
          resultado.repetidas++
          continue
        }
        vistas[chave] = true
        const xml = typeof n.xml === 'string' ? n.xml : ''
        if (!xml || xml.indexOf(chave) < 0) {
          resultado.recusadas.push({
            chave: chave,
            motivo: 'XML ausente ou não confere com a chave.',
          })
          continue
        }
        const empresaId = empresaPorCnpj[chave.substring(6, 20)]
        if (!empresaId) {
          resultado.recusadas.push({
            chave: chave,
            motivo:
              'Emitente (CNPJ ' + chave.substring(6, 20) + ') não é empresa ativa deste assinante.',
          })
          continue
        }
        validas.push({ n: n, chave: chave, xml: xml, empresaId: empresaId })
      }

      const existentes = {}
      if (validas.length > 0) {
        const partes = []
        for (let i = 0; i < validas.length; i++) partes.push("chave = '" + validas[i].chave + "'")
        try {
          const recs = $app.findRecordsByFilter(
            'notas_historicas',
            "assinante_id = '" + assinanteId + "' && (" + partes.join(' || ') + ')',
            '',
            validas.length + 5,
            0,
          )
          for (let i = 0; i < recs.length; i++) existentes[recs[i].getString('chave')] = true
        } catch (_) {}
      }

      const col = $app.findCollectionByNameOrId('notas_historicas')
      for (let i = 0; i < validas.length; i++) {
        const v = validas[i]
        if (existentes[v.chave]) {
          resultado.repetidas++
          continue
        }
        const n = v.n
        const rec = new Record(col)
        rec.set('assinante_id', assinanteId)
        rec.set('empresa_id', v.empresaId)
        rec.set('chave', v.chave)
        rec.set('modelo', texto(n.modelo, 2) || v.chave.substring(20, 22))
        rec.set('serie', texto(n.serie, 3))
        const numero = parseInt(String(n.numero || ''), 10)
        if (numero > 0) rec.set('numero', numero)
        rec.set('tipo', texto(n.tipo, 10))
        rec.set('data_emissao', texto(n.data_emissao, 40))
        rec.set('data', texto(n.data_emissao, 10))
        rec.set('natureza', texto(n.natureza, 120))
        rec.set('dest_doc', soDigitos(n.dest_doc).substring(0, 20))
        rec.set('dest_nome', texto(n.dest_nome, 120))
        rec.set('dest_uf', texto(n.dest_uf, 2).toUpperCase())
        const valor = parseFloat(String(n.valor_total || '0'))
        if (valor > 0) rec.set('valor_total', valor)
        rec.set('protocolo', texto(n.protocolo, 20))
        rec.set('situacao', 'Autorizada')
        rec.set('xml', v.xml)
        rec.set('origem', texto(n.origem, 40) || 'Importação de XML')
        rec.set('arquivo', texto(n.arquivo, 200))
        try {
          $app.save(rec)
          existentes[v.chave] = true
          resultado.gravadas++
        } catch (errSalvar) {
          resultado.recusadas.push({
            chave: v.chave,
            motivo: 'Erro ao gravar: ' + texto(errSalvar && errSalvar.message, 200),
          })
        }
      }

      // ---- Cancelamentos: marcam a nota já gravada ----
      for (let i = 0; i < cancelamentos.length; i++) {
        const k = cancelamentos[i] || {}
        const chave = soDigitos(k.chave)
        if (chave.length !== 44) continue
        let rec = null
        try {
          const recs = $app.findRecordsByFilter(
            'notas_historicas',
            "assinante_id = '" + assinanteId + "' && chave = '" + chave + "'",
            '',
            1,
            0,
          )
          if (recs && recs.length > 0) rec = recs[0]
        } catch (_) {}
        if (!rec) {
          resultado.cancelamentos_sem_nota++
          continue
        }
        if (rec.getString('situacao') === 'Cancelada') {
          resultado.repetidas++
          continue
        }
        rec.set('situacao', 'Cancelada')
        rec.set('cancelamento_data', texto(k.data, 40))
        rec.set('cancelamento_motivo', texto(k.motivo, 300))
        const xmlCanc = typeof k.xml === 'string' ? k.xml : ''
        if (xmlCanc && xmlCanc.length < 200000) rec.set('xml_cancelamento', xmlCanc)
        $app.save(rec)
        resultado.canceladas++
      }

      return c.json(200, resultado)
    } catch (err) {
      return c.json(400, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha ao importar as notas.',
      })
    }
  },
  $apis.requireAuth(),
)
