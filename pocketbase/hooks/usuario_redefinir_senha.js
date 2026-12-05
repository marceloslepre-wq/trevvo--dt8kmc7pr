routerAdd(
  'POST',
  '/backend/v1/usuarios-admin/redefinir-senha',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autorizado.' })
    }

    // Helpers locais ao callback (JSVM): chamar eMaster/assinanteDoUsuario definidos em
    // outros arquivos falha com ReferenceError -> 400 genérico do PocketBase.
    function ehMasterLocal(auth) {
      if (!auth) return false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', auth.id)
        return !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {
        return false
      }
    }

    function assinanteIdDoUsuarioLocal(auth) {
      if (!auth) return ''
      let rec = null
      try {
        rec = $app.findFirstRecordByData('usuarios', 'auth_user_id', auth.id)
      } catch (_) {
        rec = null
      }
      if (!rec) {
        try {
          const emailAuth = auth.getString ? auth.getString('email') : auth.email
          if (emailAuth) {
            rec = $app.findFirstRecordByData('usuarios', 'email', emailAuth)
          }
        } catch (_) {
          rec = null
        }
      }
      return rec ? rec.getString('assinante_id') : ''
    }

    // Checar admin exclusivamente pelo perfil do registro em usuarios ligado ao login
    let isAllowed = false
    let callerUser = null
    try {
      try {
        callerUser = $app.findFirstRecordByData('usuarios', 'auth_user_id', authRecord.id)
      } catch (_) {
        if (authRecord.email) {
          callerUser = $app.findFirstRecordByData('usuarios', 'email', authRecord.email)
        }
      }

      if (callerUser && callerUser.getBool('ativo')) {
        const perfilRec = $app.findFirstRecordByData(
          'perfis_acesso',
          'id',
          callerUser.getString('perfil_id'),
        )
        if (perfilRec && perfilRec.getBool('ativo')) {
          if (perfilRec.getBool('administrador')) {
            isAllowed = true
          } else {
            const perms = $app.findRecordsByFilter(
              'permissoes',
              `perfil_id = '${perfilRec.id}' && modulo = 'usuarios' && pode_editar = true && ativo = true`,
              '',
              1,
              0,
            )
            if (perms && perms.length > 0) {
              isAllowed = true
            }
          }
        }
      }
    } catch (_) {}

    if (!isAllowed) {
      return e.json(403, { error: 'Acesso negado: permissão insuficiente para redefinir senha.' })
    }

    const data = e.requestInfo().body || {}
    const usuario_id = data.usuario_id
    const nova_senha = (data.nova_senha || '').trim()

    // Política de senhas (auth_seguranca.js): 12+ caracteres, letra, número e especial.
    if (!usuario_id || !nova_senha || !(nova_senha.length >= 12 && /[A-Za-z]/.test(nova_senha) && /[0-9]/.test(nova_senha) && /[^A-Za-z0-9]/.test(nova_senha))) {
      return e.json(400, {
        error:
          'Informe o usuário e uma senha provisória com no mínimo 12 caracteres, letra, número e caractere especial.',
      })
    }

    // Obter assinante do chamador para validar mesmo tenant
    let callerAssinanteId = ''
    try {
      if (callerUser) {
        callerAssinanteId = callerUser.getString('assinante_id')
      }
      if (!callerAssinanteId && authRecord.getString) {
        callerAssinanteId = authRecord.getString('assinante_id')
      }
    } catch (_) {}
    if (!callerAssinanteId) {
      callerAssinanteId = assinanteIdDoUsuarioLocal(authRecord)
    }

    let usuarioRec
    try {
      usuarioRec = $app.findFirstRecordByData('usuarios', 'id', usuario_id)
    } catch (_) {
      return e.json(404, { error: 'Usuário não encontrado.' })
    }

    if (!usuarioRec) {
      return e.json(404, { error: 'Usuário não encontrado.' })
    }

    // Isolar por assinante: impedir redefinir senha de usuário de outro assinante
    const targetAssinanteId = usuarioRec.getString('assinante_id')
    const ehMasterCaller = ehMasterLocal(authRecord)
    const assinanteChamador = callerAssinanteId || assinanteIdDoUsuarioLocal(authRecord)
    if (!ehMasterCaller && (!assinanteChamador || assinanteChamador !== targetAssinanteId)) {
      return e.json(403, {
        error:
          'Acesso negado: você não pode redefinir a senha de um usuário pertencente a outro assinante.',
      })
    }

    let authRec = null
    const authId = usuarioRec.getString('auth_user_id')
    if (authId) {
      try {
        authRec = $app.findFirstRecordByData('_pb_users_auth_', 'id', authId)
      } catch (_) {}
    }

    if (!authRec) {
      // Buscar por email
      try {
        authRec = $app.findAuthRecordByEmail('_pb_users_auth_', usuarioRec.getString('email'))
      } catch (_) {}
    }

    if (!authRec) {
      return e.json(404, { error: 'Conta de login do usuário não encontrada no Skip Cloud.' })
    }

    try {
      authRec.setPassword(nova_senha)
      // Senha definida pelo administrador: o usuário troca no próximo login.
      authRec.set('senha_provisoria', true)
      $app.save(authRec)
    } catch (errSave) {
      return e.json(400, {
        error:
          'Falha ao gravar a nova senha: ' +
          (errSave && errSave.message ? errSave.message : String(errSave)),
      })
    }

    return e.json(200, { success: true, message: 'Senha redefinida com sucesso.' })
  },
  $apis.requireAuth(),
)
