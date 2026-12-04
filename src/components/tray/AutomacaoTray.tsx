import React, { useCallback, useEffect, useState } from 'react'
import { Clock, Loader2, Play, RefreshCw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'

/**
 * Rotina automática da Tray (pocketbase/hooks/tray_automacao.js): nos horários escolhidos,
 * importa os pedidos, fatura (NF-e) e envia as notas autorizadas para a Tray. O que falhar vira
 * pendência (card "Pendências da integração" e link no status do pedido).
 */

interface ConfigAutomacao {
  ativo: boolean
  horarios: string
  dias_importacao: number
  executor_nome: string
  url_base: string
  executar_agora: boolean
}

interface Execucao {
  id: string
  slot: string
  iniciado_em: string
  terminado_em: string
  status: string
  resumo: string
}

interface Resumo {
  importados?: number
  nao_importados?: number
  faturados?: number
  nfe_autorizadas?: number
  notas_enviadas_tray?: number
  problemas?: string[]
  erro?: string
}

const msgErro = (err: unknown) => {
  const e = err as { response?: { mensagem?: string; message?: string }; message?: string }
  return e?.response?.mensagem || e?.response?.message || e?.message || 'Erro desconhecido.'
}

const hora = (iso: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

const corStatus: Record<string, string> = {
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  com_pendencias: 'bg-amber-50 text-amber-700 border-amber-200',
  erro: 'bg-red-50 text-red-700 border-red-200',
  rodando: 'bg-blue-50 text-blue-700 border-blue-200',
}
const rotuloStatus: Record<string, string> = {
  ok: 'OK',
  com_pendencias: 'Com pendências',
  erro: 'Erro',
  rodando: 'Rodando',
}

export const AutomacaoTray: React.FC<{ empresaId: string }> = ({ empresaId }) => {
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [config, setConfig] = useState<ConfigAutomacao | null>(null)
  const [execucoes, setExecucoes] = useState<Execucao[]>([])
  const [ativo, setAtivo] = useState(false)
  const [horarios, setHorarios] = useState('06:00, 11:20, 14:00')
  const [dias, setDias] = useState(3)
  const [aberta, setAberta] = useState<string | null>(null)

  const chamar = useCallback(
    async (acao: 'estado' | 'salvar' | 'executar_agora', extra?: Record<string, unknown>) => {
      const r = await pb.send<{
        sucesso: boolean
        config: ConfigAutomacao | null
        execucoes: Execucao[]
      }>('/backend/v1/tray/automacao', {
        method: 'POST',
        body: { empresa_id: empresaId, acao, ...(extra || {}) },
        requestKey: null,
      })
      setConfig(r.config)
      setExecucoes(r.execucoes || [])
      if (r.config) {
        setAtivo(r.config.ativo)
        setHorarios((r.config.horarios || '').split(',').join(', '))
        setDias(r.config.dias_importacao || 3)
      }
      return r
    },
    [empresaId],
  )

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      await chamar('estado')
    } catch (err) {
      toast({
        title: 'Não foi possível ler a rotina automática',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [chamar])

  useEffect(() => {
    carregar()
  }, [carregar])

  const salvar = async () => {
    setSalvando(true)
    try {
      await chamar('salvar', { ativo, horarios, dias_importacao: dias })
      toast({
        title: ativo ? 'Rotina automática ligada' : 'Rotina automática desligada',
        description: ativo ? `Horários: ${horarios} (horário de Brasília).` : undefined,
      })
    } catch (err) {
      toast({ title: 'Não foi possível salvar', description: msgErro(err), variant: 'destructive' })
    } finally {
      setSalvando(false)
    }
  }

  const executarAgora = async () => {
    setSalvando(true)
    try {
      await chamar('executar_agora')
      toast({
        title: 'Rodada agendada',
        description: 'Começa em até 5 minutos. Clique em Atualizar depois para ver o resultado.',
      })
    } catch (err) {
      toast({
        title: 'Não foi possível agendar',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const resumoDe = (e: Execucao): Resumo => {
    try {
      return JSON.parse(e.resumo || '{}')
    } catch {
      return {}
    }
  }

  return (
    <Card translate="no">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-blue-600" />
          <CardTitle className="text-base">Rotina automática</CardTitle>
          {config?.ativo ? (
            <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 text-[10px]">
              Ligada
            </Badge>
          ) : (
            <Badge variant="secondary" className="text-[10px]">
              Desligada
            </Badge>
          )}
          <Button
            size="sm"
            variant="outline"
            className="ml-auto h-8 text-xs"
            onClick={carregar}
            disabled={carregando}
          >
            {carregando ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            <span className="ml-1">Atualizar</span>
          </Button>
        </div>
        <CardDescription className="text-xs">
          Nos horários abaixo (horário de Brasília), o Trevvo sozinho: 1) importa os pedidos "A
          ENVIAR" da Tray; 2) fatura e emite a NF-e com a configuração de cada canal (pedido sem
          estoque não fatura); 3) envia para a Tray as notas autorizadas, o que libera a etiqueta. O
          que não der certo aparece em "Pendências da integração" e no status do pedido.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto] items-end">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={ativo}
              onChange={(e) => setAtivo(e.target.checked)}
            />
            Ligar rotina
          </label>
          <div className="space-y-1">
            <span className="text-[11px] text-slate-500">Horários (separados por vírgula)</span>
            <Input
              value={horarios}
              onChange={(e) => setHorarios(e.target.value)}
              placeholder="06:00, 11:20, 14:00"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-slate-500">Importar pedidos dos últimos</span>
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={1}
                max={30}
                value={dias}
                onChange={(e) => setDias(Number(e.target.value) || 3)}
                className="h-8 w-16 text-xs"
              />
              <span className="text-xs text-slate-500">dias</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="h-8 text-xs" onClick={salvar} disabled={salvando}>
            {salvando ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
            <span className="ml-1">Salvar</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={executarAgora}
            disabled={salvando || config?.executar_agora}
          >
            <Play className="h-3 w-3" />
            <span className="ml-1">
              {config?.executar_agora ? 'Rodada agendada...' : 'Executar agora'}
            </span>
          </Button>
        </div>
        {config && (
          <p className="text-[11px] text-slate-500">
            Roda em nome de <strong>{config.executor_nome || '-'}</strong> pelo endereço{' '}
            <span className="font-mono">{config.url_base || '-'}</span>. Salve pelo endereço oficial
            do Trevvo (não pela prévia do Skip).
          </p>
        )}

        <div className="space-y-1">
          <p className="text-xs font-semibold text-slate-700">Últimas rodadas</p>
          {execucoes.length === 0 && (
            <p className="text-xs text-slate-500">Nenhuma rodada ainda.</p>
          )}
          {execucoes.map((e) => {
            const r = resumoDe(e)
            return (
              <div key={e.id} className="rounded-md border border-slate-200 p-2 text-xs">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-2 text-left"
                  onClick={() => setAberta(aberta === e.id ? null : e.id)}
                >
                  <span className="font-mono">{e.slot}</span>
                  <Badge variant="outline" className={`text-[10px] ${corStatus[e.status] || ''}`}>
                    {rotuloStatus[e.status] || e.status}
                  </Badge>
                  {e.status !== 'rodando' && (
                    <span className="text-slate-500">
                      {r.importados || 0} importados · {r.nfe_autorizadas || 0} NF-e autorizadas ·{' '}
                      {r.notas_enviadas_tray || 0} notas na Tray
                      {r.problemas?.length ? ` · ${r.problemas.length} problemas` : ''}
                    </span>
                  )}
                  <span className="ml-auto text-slate-400">
                    {hora(e.iniciado_em)}
                    {e.terminado_em ? `–${hora(e.terminado_em)}` : ''}
                  </span>
                </button>
                {aberta === e.id && (
                  <div className="mt-2 space-y-1 border-t pt-2">
                    {r.erro && <p className="text-red-700">Erro: {r.erro}</p>}
                    {(r.problemas || []).map((p, i) => (
                      <p key={i} className="text-amber-800">
                        • {p}
                      </p>
                    ))}
                    {!r.erro && !(r.problemas || []).length && (
                      <p className="text-emerald-700">Tudo certo nesta rodada.</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

export default AutomacaoTray
