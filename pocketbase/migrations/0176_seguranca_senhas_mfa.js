/// <reference path="../types.d.ts" />

/**
 * Segurança de acesso (exigências da política de proteção de dados da Amazon SP-API e da
 * Política de Segurança da Mill):
 *
 * - users.password: mínimo de 12 caracteres (a regra de letra, número e caractere especial
 *   fica no hook auth_seguranca.js, porque o validador de padrão do PocketBase não tem lookahead).
 * - users.senha_alterada_em: data da última troca de senha (expira em 365 dias).
 * - users.senha_provisoria: senha definida por um administrador; o usuário troca no 1º login.
 * - users.mfa_obrigatorio: exige o 2º fator (código de uso único por e-mail) no login.
 * - OTP por e-mail ligado (6 dígitos, vale 5 minutos) e MFA ligado só para quem tem
 *   mfa_obrigatorio = true. A virada para todos os usuários é feita depois de confirmar que o
 *   envio de e-mail funciona em produção.
 * - O navegador não pode alterar esses três campos.
 *
 * Não altera nenhum registro existente. Idempotente.
 */
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')

    if (!users.fields.getByName('senha_alterada_em')) {
      users.fields.add(new DateField({ name: 'senha_alterada_em', required: false }))
    }
    if (!users.fields.getByName('senha_provisoria')) {
      users.fields.add(new BoolField({ name: 'senha_provisoria', required: false }))
    }
    if (!users.fields.getByName('mfa_obrigatorio')) {
      users.fields.add(new BoolField({ name: 'mfa_obrigatorio', required: false }))
    }

    const campoSenha = users.fields.getByName('password')
    if (campoSenha) {
      campoSenha.min = 12
    }

    const travas = [
      '@request.body.senha_alterada_em:isset = false',
      '@request.body.senha_provisoria:isset = false',
      '@request.body.mfa_obrigatorio:isset = false',
    ]
    let regra = users.updateRule
    if (regra !== null && regra !== undefined && String(regra).trim() !== '') {
      regra = String(regra)
      for (let i = 0; i < travas.length; i++) {
        if (regra.indexOf(travas[i]) < 0) {
          regra = regra + ' && ' + travas[i]
        }
      }
      users.updateRule = regra
    }

    unmarshal(
      {
        otp: {
          enabled: true,
          duration: 300,
          length: 6,
          emailTemplate: {
            subject: 'Seu código de acesso ao {APP_NAME}',
            body:
              '<p>Olá,</p>' +
              '<p>Seu código de acesso ao {APP_NAME} é:</p>' +
              '<p style="font-size:24px;font-weight:bold;letter-spacing:4px">{OTP}</p>' +
              '<p>O código vale por 5 minutos. Se não foi você que tentou entrar, troque sua senha e avise o administrador.</p>',
          },
        },
        mfa: {
          enabled: true,
          duration: 600,
          rule: 'mfa_obrigatorio = true',
        },
      },
      users,
    )

    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    unmarshal({ mfa: { enabled: false, rule: '' }, otp: { enabled: false } }, users)
    const campoSenha = users.fields.getByName('password')
    if (campoSenha) {
      campoSenha.min = 8
    }
    app.save(users)
  },
)
