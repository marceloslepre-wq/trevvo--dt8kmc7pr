import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import {
  DICA_ETAPA,
  ROTULO_ETAPA,
  PendenciaIntegracao,
  listarPendenciasAbertas,
  marcarPendenciaResolvida,
  motivoRejeicaoDaVenda,
} from '@/services/integracaoPendencias'

const dataHora = (iso?: string) => {
  if (!iso) return ''
  const d = new Date(iso.replace(' ', 'T'))
  return isNaN(d.getTime())
    ? ''
    : d.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
}

const LinhaPendencia: React.FC<{
  p: PendenciaIntegracao
  onResolvida?: (id: string) => void
  mostrarPedido?: boolean
}> = ({ p, onResolvida, mostrarPedido }) => {
  const [salvando, setSalvando] = useState(false)
  const resolver = async () => {
    setSalvando(true)
    try {
      await marcarPendenciaResolvida(p.id)
      onResolvida?.(p.id)
    } catch (err) {
      toast({
        title: 'Não foi possível marcar como resolvida',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }
  return (
    <div className="rounded-md border border-red-200 bg-red-50/60 p-3 text-xs space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="bg-white text-red-700 border-red-300 text-[10px]">
          {ROTULO_ETAPA[p.etapa] || p.etapa}
        </Badge>
        {mostrarPedido && (
          <span className="font-semibold text-slate-700">
            {p.venda_numero ? `Pedido nº ${p.venda_numero}` : 'Ainda sem pedido no Trevvo'}
            {p.pedido_externo_id ? ` · Tray ${p.pedido_externo_id}` : ''}
          </span>
        )}
        {p.canal && <span className="text-slate-500">{p.canal}</span>}
        <span className="ml-auto text-slate-400">
          {dataHora(p.ultima_em || p.created)}
          {(p.ocorrencias || 1) > 1 ? ` · ${p.ocorrencias} tentativas` : ''}
        </span>
      </div>
      <p className="text-red-800 whitespace-pre-wrap break-words">{p.mensagem || '-'}</p>
      <div className="flex items-start gap-2">
        <p className="text-slate-500 flex-1">{DICA_ETAPA[p.etapa]}</p>
        {onResolvida && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] shrink-0"
            disabled={salvando}
            onClick={resolver}
            title="Some da lista. Se o problema voltar na próxima tentativa, ela reaparece."
          >
            {salvando ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Marcar resolvida'}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Diálogo com as pendências de um pedido (aberto pelo link no status da lista de pedidos). */
export const DialogPendenciasPedido: React.FC<{
  aberto: boolean
  onOpenChange: (v: boolean) => void
  vendaId: string
  vendaNumero?: number
  pendencias: PendenciaIntegracao[]
  statusFiscal?: string
  onResolvida?: (id: string) => void
}> = ({ aberto, onOpenChange, vendaId, vendaNumero, pendencias, statusFiscal, onResolvida }) => {
  const [motivoNfe, setMotivoNfe] = useState<string | null>(null)
  const rejeitada = statusFiscal === 'Rejeitada' || statusFiscal === 'Denegada'
  const temPendNfe = pendencias.some((p) => p.etapa === 'nfe')

  useEffect(() => {
    if (!aberto || !rejeitada) return
    setMotivoNfe(null)
    motivoRejeicaoDaVenda(vendaId).then(setMotivoNfe)
  }, [aberto, rejeitada, vendaId])

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto" translate="no">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            Pendências do pedido nº {vendaNumero ?? ''}
          </DialogTitle>
          <DialogDescription className="text-xs">
            O que deu errado neste pedido e o que fazer.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {rejeitada && !temPendNfe && (
            <div className="rounded-md border border-red-200 bg-red-50/60 p-3 text-xs space-y-1">
              <Badge variant="outline" className="bg-white text-red-700 border-red-300 text-[10px]">
                NF-e {statusFiscal}
              </Badge>
              <p className="text-red-800 whitespace-pre-wrap break-words">
                {motivoNfe === null ? 'Buscando o motivo...' : motivoNfe || 'Motivo não informado.'}
              </p>
              <p className="text-slate-500">{DICA_ETAPA.nfe}</p>
            </div>
          )}
          {pendencias.map((p) => (
            <LinhaPendencia key={p.id} p={p} onResolvida={onResolvida} />
          ))}
          {!rejeitada && pendencias.length === 0 && (
            <p className="text-xs text-slate-500">Nenhuma pendência aberta.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Card da tela da Tray: todas as pendências abertas da empresa. */
export const CardPendenciasTray: React.FC<{ empresaId: string }> = ({ empresaId }) => {
  const [carregando, setCarregando] = useState(false)
  const [lista, setLista] = useState<PendenciaIntegracao[]>([])

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      setLista(await listarPendenciasAbertas(empresaId))
    } finally {
      setCarregando(false)
    }
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  return (
    <Card translate="no">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          {lista.length ? (
            <AlertTriangle className="h-4 w-4 text-red-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          )}
          <CardTitle className="text-base">
            Pendências da integração {lista.length ? `(${lista.length})` : ''}
          </CardTitle>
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
          Pedidos que não entraram, não faturaram, tiveram a NF-e rejeitada ou cuja nota não subiu
          para a Tray. Some sozinho quando a etapa dá certo.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {lista.length === 0 && !carregando && (
          <p className="text-xs text-slate-500">Nenhuma pendência aberta.</p>
        )}
        {lista.map((p) => (
          <LinhaPendencia
            key={p.id}
            p={p}
            mostrarPedido
            onResolvida={(id) => setLista((l) => l.filter((x) => x.id !== id))}
          />
        ))}
      </CardContent>
    </Card>
  )
}
