import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { AuthRecord, RecordAuthResponse, RecordModel } from 'pocketbase'
import pb from '@/lib/pocketbase/client'

export interface UserProfile {
  id: string
  email: string
  name: string
  avatar?: string
  verified: boolean
  tipo?: string
}

/**
 * Segundo passo do login. 'codigo': a conta exige o código enviado por e-mail (MFA).
 * 'trocar_senha': a senha venceu, é provisória ou não atende à regra nova.
 */
export type DesafioLogin =
  | { tipo: 'codigo'; mfaId: string; otpId: string; email: string }
  | { tipo: 'trocar_senha'; motivo: string; email: string }

export function ehDesafioLogin(r: UserProfile | DesafioLogin): r is DesafioLogin {
  return !!r && typeof (r as DesafioLogin).tipo === 'string' && !(r as UserProfile).id
}

interface AuthContextType {
  user: UserProfile | null
  token: string
  isLoading: boolean
  isAuthenticated: boolean
  login: (email: string, password: string) => Promise<UserProfile | DesafioLogin>
  loginComCodigo: (otpId: string, codigo: string, mfaId: string) => Promise<UserProfile>
  reenviarCodigo: (email: string) => Promise<string>
  trocarSenha: (email: string, senhaAtual: string, novaSenha: string) => Promise<void>
  logout: () => void
  requestPasswordReset: (email: string) => Promise<boolean>
  confirmPasswordReset: (
    token: string,
    password: string,
    passwordConfirm: string,
  ) => Promise<boolean>
  confirmVerification: (token: string) => Promise<boolean>
  confirmEmailChange: (token: string, password: string) => Promise<boolean>
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

function mapRecordToUser(record: AuthRecord | null): UserProfile | null {
  if (!record) return null
  return {
    id: record.id,
    email: record.email || '',
    name: (record.name as string) || (record.email?.split('@')[0] ?? 'Usuário'),
    avatar: (record.avatar as string) || undefined,
    verified: Boolean(record.verified),
    tipo: (record as any).tipo || '',
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(() => {
    return pb.authStore.isValid ? mapRecordToUser(pb.authStore.record) : null
  })
  const [token, setToken] = useState<string>(() => pb.authStore.token)
  const [isLoading, setIsLoading] = useState<boolean>(true)

  useEffect(() => {
    // Escuta mudanças de authStore do PocketBase
    const unsubscribe = pb.authStore.onChange((newToken, model) => {
      setToken(newToken)
      setUser(mapRecordToUser(model))
    })

    // Valida o token salvo no PocketBase
    const validateSession = async () => {
      try {
        if (pb.authStore.isValid) {
          const authData = await pb.collection('users').authRefresh()
          setUser(mapRecordToUser(authData.record))
        } else {
          setUser(null)
        }
      } catch {
        pb.authStore.clear()
        setUser(null)
      } finally {
        setIsLoading(false)
      }
    }

    validateSession()

    return () => {
      unsubscribe()
    }
  }, [])

  const concluirLogin = async (authData: RecordAuthResponse<RecordModel>): Promise<UserProfile> => {
    const profile = mapRecordToUser(authData.record)!
    setUser(profile)
    setToken(authData.token)

    // Pré-carrega e hidrata no cache o usuário ERP com perfil expandido
    try {
      const u = await pb
        .collection('usuarios')
        .getFirstListItem(`auth_user_id = '${authData.record.id}'`, {
          expand: 'perfil_id,empresa_padrao_id',
          requestKey: null,
        })
      if (u) {
        localStorage.setItem('erp_usuario_logado_cache', JSON.stringify(u))
      }
    } catch {
      // não bloqueia o login
    }

    return profile
  }

  const login = async (email: string, password: string): Promise<UserProfile | DesafioLogin> => {
    const emailLimpo = email.trim()
    try {
      const authData = await pb.collection('users').authWithPassword(emailLimpo, password)
      return await concluirLogin(authData)
    } catch (err: any) {
      const resp = err?.response || {}
      // MFA: a senha conferiu e a conta exige o código por e-mail.
      if (resp.mfaId) {
        const otp = await pb.collection('users').requestOTP(emailLimpo)
        return { tipo: 'codigo', mfaId: resp.mfaId, otpId: otp.otpId, email: emailLimpo }
      }
      // Senha vencida, provisória ou fraca (pocketbase/hooks/auth_seguranca.js).
      const msg: string = resp.message || err?.message || ''
      const m = /^(SENHA_EXPIRADA|SENHA_FRACA|SENHA_PROVISORIA)\|(.*)$/.exec(msg)
      if (m) {
        return { tipo: 'trocar_senha', motivo: m[2], email: emailLimpo }
      }
      throw err
    }
  }

  const loginComCodigo = async (
    otpId: string,
    codigo: string,
    mfaId: string,
  ): Promise<UserProfile> => {
    const authData = await pb.collection('users').authWithOTP(otpId, codigo.trim(), { mfaId })
    return await concluirLogin(authData)
  }

  const reenviarCodigo = async (email: string): Promise<string> => {
    const otp = await pb.collection('users').requestOTP(email.trim())
    return otp.otpId
  }

  const trocarSenha = async (email: string, senhaAtual: string, novaSenha: string) => {
    await pb.send('/backend/v1/auth/trocar-senha', {
      method: 'POST',
      body: { email: email.trim(), senha_atual: senhaAtual, nova_senha: novaSenha },
    })
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
    setToken('')
  }

  const requestPasswordReset = async (email: string): Promise<boolean> => {
    return await pb.collection('users').requestPasswordReset(email.trim())
  }

  const confirmPasswordReset = async (
    resetToken: string,
    password: string,
    passwordConfirm: string,
  ): Promise<boolean> => {
    return await pb.collection('users').confirmPasswordReset(resetToken, password, passwordConfirm)
  }

  const confirmVerification = async (verificationToken: string): Promise<boolean> => {
    return await pb.collection('users').confirmVerification(verificationToken)
  }

  const confirmEmailChange = async (changeToken: string, password: string): Promise<boolean> => {
    return await pb.collection('users').confirmEmailChange(changeToken, password)
  }

  const refreshUser = async () => {
    if (pb.authStore.isValid) {
      try {
        const authData = await pb.collection('users').authRefresh()
        setUser(mapRecordToUser(authData.record))
      } catch {
        // Falha no refresh mantém estado até logout manual
      }
    }
  }

  // isAuthenticated derivado de user/token (mantido fora do state para não criar
  // ciclos de atualização em cascata).
  const isAuthenticated = !!user && !!token

  // Value memoizado: sem isso, um objeto NOVO de contexto a cada render do provider
  // re-renderiza todos os consumidores (guards, Header, páginas) em cascata a cada ciclo
  // de commit dos componentes Radix (refs/setState internos do Presence), alimentando o
  // loop "Maximum update depth exceeded" — mesmo motivo já tratado no PermissoesContext.
  const contextValue = useMemo(
    () => ({
      user,
      token,
      isLoading,
      isAuthenticated,
      login,
      loginComCodigo,
      reenviarCodigo,
      trocarSenha,
      logout,
      requestPasswordReset,
      confirmPasswordReset,
      confirmVerification,
      confirmEmailChange,
      refreshUser,
    }),
    [
      user,
      token,
      isLoading,
      isAuthenticated,
      login,
      loginComCodigo,
      reenviarCodigo,
      trocarSenha,
      logout,
      requestPasswordReset,
      confirmPasswordReset,
      confirmVerification,
      confirmEmailChange,
      refreshUser,
    ],
  )

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider')
  }
  return context
}
