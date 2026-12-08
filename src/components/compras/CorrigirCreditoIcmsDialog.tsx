import { useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'

/**
 * Correção única do crédito de ICMS das notas de entrada importadas antes da correção da
 * importação do XML (itens ficavam com o crédito desmarcado). Primeiro mostra a prévia,
 * depois grava. Só para administrador.
 */

interface LinhaCorrecao {
  nota: number
  empresa: string
  status_nota: string
  item: number
  produto_codigo: number | null
  descricao: string
  aliquota_icms: number
  credito_icms: number
  custo_unitario_antes: number
  custo_unitario_depois: number
  preco_custo: string
  custo_medio: string
  conferir: string
}

interface LinhaCustoMedio {
  nota: number
  empresa: string
  produto_codigo: number | null
  descricao: string
  custo_medio_atual: number
  custo_medio_novo: number
  movimentos_refeitos: number
}

interface RespostaCustoMedio {
  sucesso: boolean
  executado: boolean
  versao_hook?: string
  itens: LinhaCustoMedio[]
  erros: string[]
  resumo: { itens: number }
}

interface RespostaCorrecao {
  sucesso: boolean
  executado: boolean
  versao_hook?: string
  itens: LinhaCorrecao[]
  erros: string[]
  resumo: { itens: number; notas?: number; credito_total?: number; conferir?: number }
}

const fmt = (v: number, casas = 2) =>
  (Number(v) || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })

export function CorrigirCreditoIcmsDialog({
  aberto,
  onClose,
  onConcluido,
}: {
  aberto: boolean
  onClose: () => void
  onConcluido?: () => void
}) {
  const { toast } = useToast()
  const [carregando, setCarregando] = useState(false)
  const [resposta, setResposta] = useState<RespostaCorrecao | null>(null)
  const [aba, setAba] = useState<'credito' | 'custo_medio'>('credito')
  const [respCm, setRespCm] = useState<RespostaCustoMedio | null>(null)

  const chamarCustoMedio = async (gravar: boolean) => {
    setCarregando(true)
    try {
      const res = await pb.send<RespostaCustoMedio>(
        '/backend/v1/notas-entrada/corrigir-credito-icms',
        { method: 'POST', body: { modo: gravar ? 'custo_medio_executar' : 'custo_medio_previa' } },
      )
      setRespCm(res)
      if (gravar) {
        toast({
          title: res.sucesso ? 'Custo médio recalculado' : 'Recálculo com erros',
          description: `${res.resumo.itens} produto(s)`,
          variant: res.sucesso ? 'default' : 'destructive',
        })
        onConcluido?.()
      }
    } catch (err: unknown) {
      toast({
        title: 'Erro ao recalcular o custo médio',
        description: err instanceof Error ? err.message : 'Falha na chamada',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  const chamar = async (modo: 'previa' | 'executar') => {
    setCarregando(true)
    try {
      const res = await pb.send<RespostaCorrecao>(
        '/backend/v1/notas-entrada/corrigir-credito-icms',
        { method: 'POST', body: { modo } },
      )
      setResposta(res)
      if (modo === 'executar') {
        toast({
          title: res.sucesso ? 'Crédito de ICMS corrigido' : 'Correção com erros',
          description: `${res.resumo.itens} item(ns), crédito R$ ${fmt(res.resumo.credito_total || 0)}`,
          variant: res.sucesso ? 'default' : 'destructive',
        })
        onConcluido?.()
      }
    } catch (err: unknown) {
      toast({
        title: 'Erro na correção do crédito de ICMS',
        description: err instanceof Error ? err.message : 'Falha na chamada',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  const fechar = () => {
    setResposta(null)
    setRespCm(null)
    setAba('credito')
    onClose()
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-w-6xl notranslate" translate="no">
        <DialogHeader>
          <DialogTitle>Corrigir crédito de ICMS das notas de entrada</DialogTitle>
          <DialogDescription>
            Notas importadas antes da correção ficaram com o crédito de ICMS desmarcado. Isto marca
            o crédito, tira o ICMS do custo do item e, nas notas lançadas, corrige o preço de custo
            e o custo médio. Veja a prévia antes de gravar.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Button
            size="sm"
            variant={aba === 'credito' ? 'default' : 'outline'}
            onClick={() => setAba('credito')}
          >
            1. Crédito de ICMS
          </Button>
          <Button
            size="sm"
            variant={aba === 'custo_medio' ? 'default' : 'outline'}
            onClick={() => setAba('custo_medio')}
          >
            2. Custo médio (todas as lojas)
          </Button>
        </div>

        {aba === 'custo_medio' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Refaz o histórico de estoque dos produtos das notas lançadas, em todas as lojas, com o
              custo de compra já corrigido no passo 1. As transferências levam o custo recalculado
              para a loja de destino e as vendas passam a registrar o custo médio novo. Rode depois
              de gravar o passo 1; rodar de novo não muda nada.
            </p>
            {respCm && (
              <>
                <p className="text-sm text-slate-700">
                  {respCm.executado ? 'Gravado: ' : 'Prévia: '}
                  <strong>{respCm.resumo.itens}</strong> produto(s)
                  {respCm.versao_hook ? (
                    <span className="text-xs text-slate-400"> · versão {respCm.versao_hook}</span>
                  ) : null}
                </p>
                {respCm.erros?.length > 0 && (
                  <div className="text-sm text-red-700">{respCm.erros.join(' | ')}</div>
                )}
                <div className="max-h-[50vh] overflow-auto border rounded">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 sticky top-0">
                      <tr className="text-left">
                        <th className="p-2">Nota</th>
                        <th className="p-2">Empresa</th>
                        <th className="p-2">Produto</th>
                        <th className="p-2 text-right">Custo médio atual</th>
                        <th className="p-2 text-right">Custo médio novo</th>
                        <th className="p-2 text-right">Movimentos refeitos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {respCm.itens.map((l) => (
                        <tr key={`${l.nota}-${l.produto_codigo}-${l.empresa}`} className="border-t">
                          <td className="p-2">{l.nota}</td>
                          <td className="p-2">{l.empresa}</td>
                          <td className="p-2">
                            {l.produto_codigo ? `${l.produto_codigo} - ` : ''}
                            {l.descricao}
                          </td>
                          <td className="p-2 text-right">{fmt(l.custo_medio_atual, 4)}</td>
                          <td className="p-2 text-right">{fmt(l.custo_medio_novo, 4)}</td>
                          <td className="p-2 text-right">{l.movimentos_refeitos}</td>
                        </tr>
                      ))}
                      {respCm.itens.length === 0 && (
                        <tr>
                          <td colSpan={6} className="p-4 text-center text-slate-500">
                            Nenhum produto para recalcular.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {aba === 'credito' && resposta && (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              {resposta.executado ? 'Gravado: ' : 'Prévia: '}
              <strong>{resposta.resumo.itens}</strong> item(ns) em{' '}
              <strong>{resposta.resumo.notas || 0}</strong> nota(s), crédito de ICMS de{' '}
              <strong>R$ {fmt(resposta.resumo.credito_total || 0)}</strong>
              {resposta.resumo.conferir ? (
                <>
                  {' '}
                  · <span className="text-amber-700">{resposta.resumo.conferir} para conferir</span>
                </>
              ) : null}
              {resposta.versao_hook ? (
                <span className="text-xs text-slate-400"> · versão {resposta.versao_hook}</span>
              ) : null}
            </p>
            {resposta.erros?.length > 0 && (
              <div className="text-sm text-red-700">{resposta.erros.join(' | ')}</div>
            )}
            <div className="max-h-[55vh] overflow-auto border rounded">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 sticky top-0">
                  <tr className="text-left">
                    <th className="p-2">Nota</th>
                    <th className="p-2">Empresa</th>
                    <th className="p-2">Item</th>
                    <th className="p-2">Produto</th>
                    <th className="p-2 text-right">ICMS %</th>
                    <th className="p-2 text-right">Crédito</th>
                    <th className="p-2 text-right">Custo un. antes</th>
                    <th className="p-2 text-right">Custo un. depois</th>
                    <th className="p-2">Preço de custo</th>
                    <th className="p-2">Custo médio</th>
                    <th className="p-2">Conferir</th>
                  </tr>
                </thead>
                <tbody>
                  {resposta.itens.map((l) => (
                    <tr key={`${l.nota}-${l.empresa}-${l.item}`} className="border-t">
                      <td className="p-2">{l.nota}</td>
                      <td className="p-2">{l.empresa}</td>
                      <td className="p-2">{l.item}</td>
                      <td className="p-2">
                        {l.produto_codigo ? `${l.produto_codigo} - ` : ''}
                        {l.descricao}
                      </td>
                      <td className="p-2 text-right">{fmt(l.aliquota_icms)}</td>
                      <td className="p-2 text-right">{fmt(l.credito_icms)}</td>
                      <td className="p-2 text-right">{fmt(l.custo_unitario_antes, 4)}</td>
                      <td className="p-2 text-right">{fmt(l.custo_unitario_depois, 4)}</td>
                      <td className="p-2">{l.preco_custo}</td>
                      <td className="p-2">{l.custo_medio}</td>
                      <td className="p-2 text-amber-700">{l.conferir}</td>
                    </tr>
                  ))}
                  {resposta.itens.length === 0 && (
                    <tr>
                      <td colSpan={11} className="p-4 text-center text-slate-500">
                        Nenhum item para corrigir.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={carregando}>
            Fechar
          </Button>
          {aba === 'custo_medio' && !respCm?.executado && (
            <Button variant="outline" onClick={() => chamarCustoMedio(false)} disabled={carregando}>
              {carregando ? 'Calculando...' : 'Ver prévia'}
            </Button>
          )}
          {aba === 'custo_medio' && respCm && !respCm.executado && respCm.itens.length > 0 && (
            <Button
              onClick={() => chamarCustoMedio(true)}
              disabled={carregando}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              Gravar custo médio
            </Button>
          )}
          {aba === 'credito' && !resposta?.executado && (
            <Button variant="outline" onClick={() => chamar('previa')} disabled={carregando}>
              {carregando ? 'Calculando...' : 'Ver prévia'}
            </Button>
          )}
          {aba === 'credito' && resposta && !resposta.executado && resposta.itens.length > 0 && (
            <Button
              onClick={() => chamar('executar')}
              disabled={carregando}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              Gravar correção
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
