/// <reference path="../types.d.ts" />
// [recarga 2026-12-05] arquivo novo: regras de senha, expiração e MFA (migration 0176).

/**
 * Segurança de acesso ao Trevvo (Política de Segurança da Mill / exigências da Amazon SP-API):
 *
 * - Senha forte: mínimo de 12 caracteres, com letra, número e caractere especial, em todo
 *   lugar onde a senha é definida (cadastro, troca pelo próprio usuário, "esqueci a senha").
 * - Expiração: a senha vale 365 dias. Depois disso o login pede a troca.
 * - Senha provisória (definida por administrador) e senha antiga fraca: o login pede a troca.
 * - A troca pedida no login usa POST /backend/v1/auth/trocar-senha (e-mail + senha atual).
 * - Autorização de supervisor no PDV: POST /backend/v1/auth/validar-supervisor confere a senha
 *   no servidor, sem abrir sessão (o login com MFA exigiria o código por e-mail).
 *
 * Códigos devolvidos no login (prefixo da mensagem, lido pelo LoginScreen):
 *   SENHA_EXPIRADA | SENHA_FRACA | SENHA_PROVISORIA
 */

onRecordAuthWithPasswordRequest((e) => {
  const rec = e.record
  if (!rec || !e.password) {
    return e.next()
  }
  // Senha errada segue o fluxo normal (o PocketBase responde "credenciais inválidas").
  let senhaConfere = false
  try {
    senhaConfere = rec.validatePassword(e.password)
  } catch (_) {
    senhaConfere = false
  }
  if (!senhaConfere) {
    return e.next()
  }

  const senha = String(e.password)
  const forte =
    senha.length >= 12 &&
    /[A-Za-z]/.test(senha) &&
    /[0-9]/.test(senha) &&
    /[^A-Za-z0-9]/.test(senha)

  if (rec.getBool('senha_provisoria')) {
    throw new BadRequestError(
      'SENHA_PROVISORIA|Esta é uma senha provisória. Defina uma senha nova para continuar.',
    )
  }
  if (!forte) {
    throw new BadRequestError(
      'SENHA_FRACA|Sua senha não atende à nova regra de segurança. Defina uma senha nova para continuar.',
    )
  }

  const alteradaEm = rec.getString('senha_alterada_em')
  if (!alteradaEm) {
    // Primeiro login depois da regra nova: começa a contar os 365 dias agora.
    try {
      rec.set('senha_alterada_em', new DateTime())
      $app.save(rec)
    } catch (_) {}
  } else {
    const ms = Date.parse(String(alteradaEm).replace(' ', 'T'))
    if (!isNaN(ms) && Date.now() - ms > 365 * 24 * 60 * 60 * 1000) {
      throw new BadRequestError(
        'SENHA_EXPIRADA|Sua senha venceu (ela vale 365 dias). Defina uma senha nova para continuar.',
      )
    }
  }

  return e.next()
}, 'users')

onRecordCreateRequest((e) => {
  const body = e.requestInfo().body || {}
  const senha = body.password ? String(body.password) : ''
  if (senha) {
    const forte =
      senha.length >= 12 &&
      /[A-Za-z]/.test(senha) &&
      /[0-9]/.test(senha) &&
      /[^A-Za-z0-9]/.test(senha)
    if (!forte) {
      throw new BadRequestError(
        'A senha deve ter no mínimo 12 caracteres, com letra, número e caractere especial.',
      )
    }
    e.record.set('senha_alterada_em', new DateTime())
    e.record.set('senha_provisoria', false)
  }
  return e.next()
}, 'users')

onRecordUpdateRequest((e) => {
  const body = e.requestInfo().body || {}
  const senha = body.password ? String(body.password) : ''
  if (senha) {
    const forte =
      senha.length >= 12 &&
      /[A-Za-z]/.test(senha) &&
      /[0-9]/.test(senha) &&
      /[^A-Za-z0-9]/.test(senha)
    if (!forte) {
      throw new BadRequestError(
        'A senha deve ter no mínimo 12 caracteres, com letra, número e caractere especial.',
      )
    }
    if (body.oldPassword && String(body.oldPassword) === senha) {
      throw new BadRequestError('A senha nova deve ser diferente da atual.')
    }
    e.record.set('senha_alterada_em', new DateTime())
    e.record.set('senha_provisoria', false)
  }
  return e.next()
}, 'users')

onRecordConfirmPasswordResetRequest((e) => {
  const body = e.requestInfo().body || {}
  const senha = body.password ? String(body.password) : ''
  const forte =
    senha.length >= 12 &&
    /[A-Za-z]/.test(senha) &&
    /[0-9]/.test(senha) &&
    /[^A-Za-z0-9]/.test(senha)
  if (!forte) {
    throw new BadRequestError(
      'A senha deve ter no mínimo 12 caracteres, com letra, número e caractere especial.',
    )
  }
  if (e.record) {
    e.record.set('senha_alterada_em', new DateTime())
    e.record.set('senha_provisoria', false)
  }
  return e.next()
}, 'users')

routerAdd('POST', '/backend/v1/auth/trocar-senha', (e) => {
  const body = e.requestInfo().body || {}
  const email = String(body.email || '')
    .trim()
    .toLowerCase()
  const atual = String(body.senha_atual || '')
  const nova = String(body.nova_senha || '')

  if (!email || !atual || !nova) {
    return e.json(400, { message: 'Informe o e-mail, a senha atual e a senha nova.' })
  }

  let rec = null
  try {
    rec = $app.findAuthRecordByEmail('_pb_users_auth_', email)
  } catch (_) {
    rec = null
  }
  let confere = false
  try {
    confere = !!rec && rec.validatePassword(atual)
  } catch (_) {
    confere = false
  }
  if (!confere) {
    return e.json(400, { message: 'E-mail ou senha atual incorretos.' })
  }

  const forte =
    nova.length >= 12 && /[A-Za-z]/.test(nova) && /[0-9]/.test(nova) && /[^A-Za-z0-9]/.test(nova)
  if (!forte) {
    return e.json(400, {
      message:
        'A senha nova deve ter no mínimo 12 caracteres, com letra, número e caractere especial.',
    })
  }
  if (nova === atual) {
    return e.json(400, { message: 'A senha nova deve ser diferente da atual.' })
  }

  rec.setPassword(nova)
  rec.set('senha_alterada_em', new DateTime())
  rec.set('senha_provisoria', false)
  $app.save(rec)

  return e.json(200, { sucesso: true, message: 'Senha alterada. Entre com a senha nova.' })
})

routerAdd(
  'POST',
  '/backend/v1/auth/validar-supervisor',
  (e) => {
    const body = e.requestInfo().body || {}
    const email = String(body.email || '')
      .trim()
      .toLowerCase()
    const senha = String(body.senha || '')
    if (!email || !senha) {
      return e.json(400, { message: 'Informe o e-mail e a senha do supervisor.' })
    }

    let rec = null
    try {
      rec = $app.findAuthRecordByEmail('_pb_users_auth_', email)
    } catch (_) {
      rec = null
    }
    let confere = false
    try {
      confere = !!rec && rec.validatePassword(senha)
    } catch (_) {
      confere = false
    }
    if (!confere) {
      return e.json(400, { message: 'E-mail ou senha do supervisor incorretos.' })
    }

    // O supervisor precisa ser do mesmo assinante de quem está operando.
    let assinanteChamador = ''
    let chamadorMaster = false
    try {
      const chamador = $app.findRecordById('_pb_users_auth_', e.auth.id)
      assinanteChamador = chamador.getString('assinante_id')
      chamadorMaster = chamador.getString('tipo') === 'master'
    } catch (_) {}
    const assinanteSupervisor = rec.getString('assinante_id')
    if (
      !chamadorMaster &&
      assinanteChamador &&
      assinanteSupervisor &&
      assinanteChamador !== assinanteSupervisor
    ) {
      return e.json(403, { message: 'Este supervisor não pertence à sua empresa.' })
    }

    let usuario = null
    let usuarioRec = null
    try {
      const lista = $app.findRecordsByFilter(
        'usuarios',
        'auth_user_id = {:id} && ativo = true',
        '-created',
        1,
        0,
        { id: rec.id },
      )
      if (lista && lista.length > 0) usuarioRec = lista[0]
    } catch (_) {}
    if (!usuarioRec) {
      try {
        const lista = $app.findRecordsByFilter(
          'usuarios',
          'email = {:email} && ativo = true',
          '-created',
          1,
          0,
          { email: email },
        )
        if (lista && lista.length > 0) usuarioRec = lista[0]
      } catch (_) {}
    }
    if (usuarioRec) {
      let perfil = null
      try {
        const p = $app.findRecordById('perfis_acesso', usuarioRec.getString('perfil_id'))
        perfil = { nome: p.getString('nome'), administrador: p.getBool('administrador') }
      } catch (_) {}
      usuario = {
        id: usuarioRec.id,
        nome: usuarioRec.getString('nome'),
        desconto_maximo_percentual: usuarioRec.getFloat('desconto_maximo_percentual'),
        perfil: perfil,
      }
    }

    return e.json(200, {
      auth_id: rec.id,
      email: rec.getString('email'),
      nome: rec.getString('name'),
      usuario: usuario,
    })
  },
  $apis.requireAuth(),
)
