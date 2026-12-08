import { useMemo, useState } from 'react'
import { Gift } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Checkbox } from '@/components/ui/checkbox'
import { useToast } from '@/hooks/use-toast'
import type { NotaEntrada, NotaEntradaItem } from '@/services/notasEntrada'
import { calcularBonificacaoNota } from '@/services/bonificacaoEntrada'

const fmt = (v: number, casas = 2) =>
  (Number(v) || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })

/**
 * Bonificação dentro da nota (itens CFOP x910): mostra o valor da bonificação, o valor a
 * pagar, a caixa "Ratear bonificação em todos os produtos" e, desmarcada, a escolha dos
 * produtos que recebem o desconto. O custo com bonificação é aplicado no lançamento.
 */
export function BonificacaoNotaCard({
  nota,
  itens,
  editavel,
  onAlterado,
}: {
  nota: NotaEntrada
  itens: NotaEntradaItem[]
  editavel: boolean
  onAlterado: (nota: Partial<NotaEntrada>, itens: NotaEntradaItem[]) => void
}) {
  const { toast } = useToast()
  const [salvando, setSalvando] = useState(false)
  const ratear = !!nota.ratear_bonificacao

  const resultado = useMemo(
    () => calcularBonificacaoNota(itens, ratear, nota.tipo_entrada),
    [itens, ratear, nota.tipo_entrada],
  )

  if (resultado.valorBonificacao <= 0) return null

  const valorAPagar = Math.max(0, (nota.valor_total || 0) - resultado.valorBonificacao)
  const custoDepois = Math.max(0, resultado.custoTotalAntes - resultado.valorBonificacao)

  const alterarRatear = async (valor: boolean) => {
    setSalvando(true)
    try {
      await pb.collection('notas_entrada').update(nota.id!, {
        ratear_bonificacao: valor,
        updated_by: pb.authStore.record?.id || null,
      })
      onAlterado({ ratear_bonificacao: valor }, itens)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar a bonificação',
        description: err instanceof Error ? err.message : 'Falha ao salvar',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  // Grava a escolha de todos os itens (a primeira escolha sai do padrão "bonificados")
  const alterarRecebe = async (itemId: string, valor: boolean) => {
    setSalvando(true)
    try {
      const novos = itens.map((it) => ({
        ...it,
        recebe_bonificacao: it.id === itemId ? valor : resultado.porItem[it.id]?.recebe || false,
      }))
      for (const it of novos) {
        const antes = itens.find((x) => x.id === it.id)
        if (!!antes?.recebe_bonificacao !== !!it.recebe_bonificacao) {
          await pb
            .collection('notas_entrada_itens')
            .update(it.id, { recebe_bonificacao: !!it.recebe_bonificacao })
        }
      }
      onAlterado({}, novos)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar a escolha',
        description: err instanceof Error ? err.message : 'Falha ao salvar',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div
      className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 space-y-3 notranslate"
      translate="no"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <div className="flex items-center gap-2 font-semibold text-amber-900">
          <Gift className="h-4 w-4" />
          Bonificação na nota
        </div>
        <div>
          Bonificação: <strong className="font-mono">R$ {fmt(resultado.valorBonificacao)}</strong>
        </div>
        <div>
          Valor a pagar: <strong className="font-mono">R$ {fmt(valorAPagar)}</strong>
        </div>
        <div className="text-slate-600">
          Custo total depois dos créditos: <span className="font-mono">R$ {fmt(custoDepois)}</span>
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm cursor-pointer">
        <Checkbox
          checked={ratear}
          disabled={!editavel || salvando}
          onCheckedChange={(v) => alterarRatear(Boolean(v))}
        />
        Ratear bonificação em todos os produtos
      </label>
      {!ratear && (
        <p className="text-xs text-slate-600">
          Marque os produtos que recebem o desconto da bonificação. Sem nenhum marcado, os itens
          bonificados ficam com custo zero.
        </p>
      )}

      <div className="overflow-auto border rounded bg-white">
        <table className="w-full text-xs">
          <thead className="bg-slate-50">
            <tr className="text-left">
              {!ratear && <th className="p-2 w-10">Recebe</th>}
              <th className="p-2">Item</th>
              <th className="p-2">Produto</th>
              <th className="p-2">CFOP</th>
              <th className="p-2 text-right">Custo un. sem bonificação</th>
              <th className="p-2 text-right">Desconto</th>
              <th className="p-2 text-right">Custo un. com bonificação</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((it) => {
              const r = resultado.porItem[it.id]
              const q = it.quantidade_estoque || 0
              const semBonif =
                q > 0 ? (it.custo_total_item || (it.custo_unitario_estoque || 0) * q) / q : 0
              return (
                <tr key={it.id} className={`border-t ${r?.bonificado ? 'bg-amber-50' : ''}`}>
                  {!ratear && (
                    <td className="p-2">
                      <Checkbox
                        checked={!!r?.recebe}
                        disabled={!editavel || salvando}
                        onCheckedChange={(v) => alterarRecebe(it.id, Boolean(v))}
                      />
                    </td>
                  )}
                  <td className="p-2">{it.numero_item}</td>
                  <td className="p-2">
                    {it.expand?.produto_id?.codigo ? `${it.expand.produto_id.codigo} - ` : ''}
                    {it.expand?.produto_id?.descricao || it.descricao_fornecedor}
                    {r?.bonificado && (
                      <span className="ml-2 text-[10px] font-semibold text-amber-700">
                        BONIFICADO
                      </span>
                    )}
                  </td>
                  <td className="p-2">{it.cfop_fornecedor}</td>
                  <td className="p-2 text-right font-mono">{fmt(semBonif, 4)}</td>
                  <td className="p-2 text-right font-mono">{fmt(r?.reducao || 0)}</td>
                  <td className="p-2 text-right font-mono">{fmt(r?.custoUnitNovo || 0, 4)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">
        O custo com bonificação é aplicado ao lançar a nota (preço de custo e custo médio). O total
        da nota e o SPED não mudam; as parcelas devem somar o valor a pagar.
      </p>
    </div>
  )
}
