import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, Lock, Mail, Loader2, ShieldCheck } from 'lucide-react'
import { useAuth, ehDesafioLogin, type DesafioLogin } from '@/contexts/AuthContext'
import { REGRA_SENHA, erroSenhaFraca } from '@/lib/senhaForte'
import { useConfiguracoes } from '@/contexts/ConfiguracoesContext'
import { useToast } from '@/hooks/use-toast'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export default function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})

  // Segundo passo: código por e-mail (MFA) ou troca de senha obrigatória.
  const [desafio, setDesafio] = useState<DesafioLogin | null>(null)
  const [codigo, setCodigo] = useState('')
  const [novaSenha, setNovaSenha] = useState('')
  const [novaSenhaConfirm, setNovaSenhaConfirm] = useState('')
  const [erroPasso, setErroPasso] = useState('')

  const { login, loginComCodigo, reenviarCodigo, trocarSenha } = useAuth()
  const { config } = useConfiguracoes()
  const { toast } = useToast()
  const navigate = useNavigate()

  const validate = (): boolean => {
    const errs: { email?: string; password?: string } = {}
    if (!email.trim()) {
      errs.email = 'E-mail é obrigatório.'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Informe um e-mail válido.'
    }

    if (!password) {
      errs.password = 'Senha é obrigatória.'
    }

    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setIsSubmitting(true)
    try {
      const resultado = await login(email, password)
      if (ehDesafioLogin(resultado)) {
        setDesafio(resultado)
        setCodigo('')
        setNovaSenha('')
        setNovaSenhaConfirm('')
        setErroPasso('')
        return
      }
      entrou()
    } catch (err: any) {
      const errMsg = err?.message || ''
      const ehLicencaBloqueada =
        errMsg.includes('Licença pausada ou vencida') || errMsg.includes('Fale com o suporte')

      toast({
        variant: 'destructive',
        title: ehLicencaBloqueada ? 'Acesso bloqueado' : 'Falha no login',
        description: ehLicencaBloqueada
          ? 'Licença pausada ou vencida. Fale com o suporte.'
          : 'E-mail ou senha incorretos.',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const entrou = () => {
    toast({
      title: 'Login efetuado com sucesso',
      description: 'Bem-vindo ao sistema de gestão comercial.',
    })
    navigate('/painel', { replace: true })
  }

  const enviarCodigo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!desafio || desafio.tipo !== 'codigo') return
    if (!/^\d{6}$/.test(codigo.trim())) {
      setErroPasso('Digite o código de 6 números enviado para o seu e-mail.')
      return
    }
    setIsSubmitting(true)
    setErroPasso('')
    try {
      await loginComCodigo(desafio.otpId, codigo, desafio.mfaId)
      entrou()
    } catch {
      setErroPasso('Código inválido ou vencido. Confira o e-mail ou peça um novo código.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const pedirNovoCodigo = async () => {
    if (!desafio || desafio.tipo !== 'codigo') return
    setIsSubmitting(true)
    setErroPasso('')
    try {
      const otpId = await reenviarCodigo(desafio.email)
      setDesafio({ ...desafio, otpId })
      toast({ title: 'Enviamos um novo código para o seu e-mail.' })
    } catch {
      setErroPasso('Não foi possível enviar um novo código. Tente de novo em instantes.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const enviarNovaSenha = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!desafio || desafio.tipo !== 'trocar_senha') return
    const erro = erroSenhaFraca(novaSenha)
    if (erro) {
      setErroPasso(erro)
      return
    }
    if (novaSenha !== novaSenhaConfirm) {
      setErroPasso('As senhas não conferem.')
      return
    }
    if (novaSenha === password) {
      setErroPasso('A senha nova deve ser diferente da atual.')
      return
    }
    setIsSubmitting(true)
    setErroPasso('')
    try {
      await trocarSenha(desafio.email, password, novaSenha)
      setPassword(novaSenha)
      // Entra de novo com a senha nova (pode pedir o código por e-mail).
      const resultado = await login(desafio.email, novaSenha)
      if (ehDesafioLogin(resultado)) {
        setDesafio(resultado)
        setCodigo('')
        return
      }
      entrou()
    } catch (err: any) {
      setErroPasso(err?.response?.message || err?.message || 'Não foi possível trocar a senha.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const voltar = () => {
    setDesafio(null)
    setErroPasso('')
    setPassword('')
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4 font-sans text-slate-900">
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-6">
          <Logo size="lg" />
        </div>

        <Card className="border-slate-200 shadow-md bg-white">
          <CardHeader className="space-y-1 text-center pb-6">
            <CardTitle className="text-xl font-bold tracking-tight text-slate-900">
              {config?.nome_sistema || 'Acesso ao Sistema'}
            </CardTitle>
            <CardDescription className="text-sm text-slate-600">
              Informe suas credenciais para entrar na plataforma
            </CardDescription>
          </CardHeader>
          <CardContent>
            {desafio?.tipo === 'codigo' && (
              <form onSubmit={enviarCodigo} className="space-y-4" noValidate>
                <div className="flex items-start gap-2 rounded-md bg-blue-50 p-3 text-sm text-slate-700">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                  <span>
                    Enviamos um código de 6 números para <strong>{desafio.email}</strong>. Ele vale
                    por 5 minutos.
                  </span>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="codigo" className="text-sm font-medium text-slate-700">
                    Código de acesso
                  </Label>
                  <Input
                    id="codigo"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
                    className="text-center text-lg tracking-[0.4em]"
                    disabled={isSubmitting}
                    autoFocus
                  />
                </div>
                {erroPasso && <p className="text-xs text-red-600">{erroPasso}</p>}
                <Button
                  type="submit"
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium h-10"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Confirmar código
                </Button>
                <div className="flex justify-between text-xs">
                  <button
                    type="button"
                    onClick={voltar}
                    className="text-slate-500 hover:underline"
                    disabled={isSubmitting}
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    onClick={pedirNovoCodigo}
                    className="font-medium text-blue-600 hover:underline"
                    disabled={isSubmitting}
                  >
                    Enviar outro código
                  </button>
                </div>
              </form>
            )}

            {desafio?.tipo === 'trocar_senha' && (
              <form onSubmit={enviarNovaSenha} className="space-y-4" noValidate>
                <div className="flex items-start gap-2 rounded-md bg-amber-50 p-3 text-sm text-slate-700">
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>{desafio.motivo}</span>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nova-senha" className="text-sm font-medium text-slate-700">
                    Senha nova
                  </Label>
                  <Input
                    id="nova-senha"
                    type="password"
                    autoComplete="new-password"
                    placeholder={REGRA_SENHA}
                    value={novaSenha}
                    onChange={(e) => setNovaSenha(e.target.value)}
                    disabled={isSubmitting}
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label
                    htmlFor="nova-senha-confirm"
                    className="text-sm font-medium text-slate-700"
                  >
                    Repita a senha nova
                  </Label>
                  <Input
                    id="nova-senha-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={novaSenhaConfirm}
                    onChange={(e) => setNovaSenhaConfirm(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
                <p className="text-[11px] text-slate-500">{REGRA_SENHA}</p>
                {erroPasso && <p className="text-xs text-red-600">{erroPasso}</p>}
                <Button
                  type="submit"
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium h-10"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Salvar senha nova e entrar
                </Button>
                <button
                  type="button"
                  onClick={voltar}
                  className="text-xs text-slate-500 hover:underline"
                  disabled={isSubmitting}
                >
                  Voltar
                </button>
              </form>
            )}

            {!desafio && (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-sm font-medium text-slate-700">
                    E-mail
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      placeholder="seu.email@empresa.com.br"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }))
                      }}
                      className={`pl-9 border-slate-300 focus-visible:border-blue-600 focus-visible:ring-blue-100 ${
                        errors.email ? 'border-red-500 focus-visible:ring-red-100' : ''
                      }`}
                      disabled={isSubmitting}
                    />
                  </div>
                  {errors.email && <p className="text-xs text-red-600">{errors.email}</p>}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="text-sm font-medium text-slate-700">
                      Senha
                    </Label>
                    <Link
                      to="/esqueci-senha"
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline"
                    >
                      Esqueci minha senha
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value)
                        if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }))
                      }}
                      className={`pl-9 pr-10 border-slate-300 focus-visible:border-blue-600 focus-visible:ring-blue-100 ${
                        errors.password ? 'border-red-500 focus-visible:ring-red-100' : ''
                      }`}
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                      tabIndex={-1}
                      aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.password && <p className="text-xs text-red-600">{errors.password}</p>}
                </div>

                <Button
                  type="submit"
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors h-10 shadow-sm"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Entrando...
                    </>
                  ) : (
                    'Entrar'
                  )}
                </Button>
              </form>
            )}

            <div className="mt-6 pt-4 border-t border-slate-100 text-center space-y-2">
              <p className="text-xs text-slate-600">
                Quer criar um novo ambiente para sua empresa?{' '}
                <Link
                  to="/cadastro"
                  className="font-semibold text-blue-600 hover:text-blue-700 underline"
                >
                  Cadastre-se grátis
                </Link>
              </p>
              <p className="text-[11px] text-slate-400">
                Usuários adicionais de empresas já existentes são gerenciados pelo administrador.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
