/**
 * Regra de senha do Trevvo (Política de Segurança da Mill). O servidor confere a mesma regra
 * em pocketbase/hooks/auth_seguranca.js.
 */
export const REGRA_SENHA = 'Mínimo de 12 caracteres, com letra, número e caractere especial.'

/** Devolve a mensagem de erro, ou '' quando a senha atende à regra. */
export function erroSenhaFraca(senha: string): string {
  const s = senha || ''
  if (s.length < 12) return 'A senha deve ter no mínimo 12 caracteres.'
  if (!/[A-Za-z]/.test(s)) return 'A senha deve ter pelo menos uma letra.'
  if (!/[0-9]/.test(s)) return 'A senha deve ter pelo menos um número.'
  if (!/[^A-Za-z0-9]/.test(s))
    return 'A senha deve ter pelo menos um caractere especial (ex.: @ # ! %).'
  return ''
}
