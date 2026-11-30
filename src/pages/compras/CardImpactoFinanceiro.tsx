import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, DollarSign, Plus, RefreshCw, Trash2, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import {
  ParcelaPrevista,
  ResultadoImpacto,
  calcularImpactoCompra,
  carregarCondicao,
  gerarParcelasPrevistas,
} from '@/services/impactoCompra'

interface Props {
  pedidoId?: string
  empresaId: string
  valorTotal: number
  condicaoPagamentoId?: string
  dataBase: string
  parcelas: ParcelaPrevista[]
  editadas: boolean
  somenteLeitura: boolean
  onChange: (parcelas: ParcelaPrevista[], editadas: boolean) => void
}

const moeda = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

const dataBr = (iso: string) => {
  const [a, m, d] = (iso || '').slice(0, 10).split('-')
  return a && m && d ? `${d}/${m}/${a}` : iso
}

export const CardImpactoFinanceiro: React.FC<Props> = ({
  pedidoId,
  empresaId,
  valorTotal,
  condicaoPagamentoId,
  dataBase,
  parcelas,
  editadas,
  somenteLeitura,
  onChange,
}) => {
  const { empresas } = useEmpresaAtiva()
  const [escopo, setEscopo] = useState<'empresa' | 'todas'>('empresa')
  const [resultado, setResultado] = useState<ResultadoImpacto | null>(null)
  const [calculando, setCalculando] = useState(false)
  const [erro, setErro] = useState('')
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const editadasRef = useRef(editadas)
  editadasRef.current = editadas

  // Duplicatas automáticas pela condição enquanto o comprador não editar
  const recalcularPelaCondicao = useCallback(
    async (forcar: boolean) => {
      if (!forcar && editadas) return
      const condicao = await carregarCondicao(condicaoPagamentoId)
      // o comprador pode ter editado enquanto a condição carregava
      if (!forcar && editadasRef.current) return
      onChangeRef.current(gerarParcelasPrevistas(condicao, valorTotal, dataBase), false)
    },
    [condicaoPagamentoId, valorTotal, dataBase, editadas],
  )

  useEffect(() => {
    if (somenteLeitura && parcelas.length > 0) return
    recalcularPelaCondicao(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [condicaoPagamentoId, valorTotal, dataBase])

  const empresaIds = useMemo(() => {
    if (escopo === 'todas') {
      const ids = (empresas || []).map((e) => e.id).filter(Boolean)
      return ids.length > 0 ? ids : [empresaId]
    }
    return empresaId ? [empresaId] : []
  }, [escopo, empresas, empresaId])

  const chaveParcelas = JSON.stringify(parcelas)
  const calcular = useCallback(async () => {
    if (empresaIds.length === 0) return
    setCalculando(true)
    setErro('')
    try {
      const r = await calcularImpactoCompra({
        empresaIds,
        parcelas,
        pedidoIdAtual: pedidoId,
      })
      setResultado(r)
    } catch (e: unknown) {
      setErro(e instanceof Error ? e.message : 'Falha ao calcular o impacto.')
    } finally {
      setCalculando(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaIds, chaveParcelas, pedidoId])

  // Recalcula com atraso para não consultar o financeiro a cada tecla
  useEffect(() => {
    const t = setTimeout(() => {
      calcular()
    }, 900)
    return () => clearTimeout(t)
  }, [calcular])

  const somaParcelas = useMemo(
    () => Math.round(parcelas.reduce((s, p) => s + (Number(p.valor) || 0), 0) * 100) / 100,
    [parcelas],
  )
  const diferenca = Math.round((somaParcelas - (valorTotal || 0)) * 100) / 100

  const alterarParcela = (idx: number, campo: 'data_vencimento' | 'valor', valor: string) => {
    const nova = parcelas.map((p, i) =>
      i === idx
        ? {
            ...p,
            [campo]: campo === 'valor' ? Math.max(0, Number(valor.replace(',', '.')) || 0) : valor,
          }
        : p,
    )
    onChange(nova, true)
  }

  const adicionarParcela = () => {
    const ultima = parcelas[parcelas.length - 1]
    let data = dataBase
    if (ultima?.data_vencimento) {
      const d = new Date(ultima.data_vencimento + 'T00:00:00')
      d.setDate(d.getDate() + 30)
      data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate(),
      ).padStart(2, '0')}`
    }
    const resto = Math.max(0, Math.round(((valorTotal || 0) - somaParcelas) * 100) / 100)
    onChange(
      [...parcelas, { numero: parcelas.length + 1, data_vencimento: data, valor: resto }],
      true,
    )
  }

  const removerParcela = (idx: number) => {
    onChange(
      parcelas.filter((_, i) => i !== idx).map((p, i) => ({ ...p, numero: i + 1 })),
      true,
    )
  }

  const saldoNegativo = resultado ? resultado.menorSaldo < 0 : false

  return (
    <Card className="border-slate-200 shadow-xs">
      <CardHeader className="py-3 px-4 border-b border-slate-100 bg-slate-50/50">
        <CardTitle className="text-sm font-semibold text-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-emerald-600" />
            Impacto no financeiro (simulação do contas a pagar)
          </span>
          <span className="flex items-center gap-2">
            <Select value={escopo} onValueChange={(v) => setEscopo(v as 'empresa' | 'todas')}>
              <SelectTrigger className="h-8 w-[190px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="empresa">Caixa da empresa do pedido</SelectItem>
                <SelectItem value="todas">Caixa de todas as empresas</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => calcular()}
              disabled={calculando}
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${calculando ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 space-y-5">
        {/* Duplicatas previstas */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-700">
              Duplicatas previstas{' '}
              <span className="font-normal text-slate-500">
                {editadas
                  ? '(ajustadas manualmente)'
                  : '(pela condição de pagamento, a partir da previsão de entrega)'}
              </span>
            </p>
            {!somenteLeitura && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={adicionarParcela}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Parcela
                </Button>
                {editadas && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => recalcularPelaCondicao(true)}
                  >
                    <Wand2 className="h-3.5 w-3.5 mr-1" />
                    Recalcular pela condição
                  </Button>
                )}
              </div>
            )}
          </div>

          {parcelas.length === 0 ? (
            <p className="text-xs text-slate-500">
              Informe itens e a condição de pagamento para ver as duplicatas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="text-left py-1.5 pr-2 w-10">Nº</th>
                    <th className="text-left py-1.5 pr-2">Vencimento</th>
                    <th className="text-right py-1.5 pr-2">Valor</th>
                    {!somenteLeitura && <th className="w-8" />}
                  </tr>
                </thead>
                <tbody>
                  {parcelas.map((p, idx) => (
                    <tr key={idx} className="border-b border-slate-100">
                      <td className="py-1 pr-2 font-mono">{idx + 1}</td>
                      <td className="py-1 pr-2">
                        {somenteLeitura ? (
                          dataBr(p.data_vencimento)
                        ) : (
                          <Input
                            type="date"
                            value={p.data_vencimento}
                            onChange={(e) => alterarParcela(idx, 'data_vencimento', e.target.value)}
                            className="h-7 text-xs w-[150px]"
                          />
                        )}
                      </td>
                      <td className="py-1 pr-2 text-right font-mono">
                        {somenteLeitura ? (
                          moeda(p.valor)
                        ) : (
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={p.valor}
                            onChange={(e) => alterarParcela(idx, 'valor', e.target.value)}
                            className="h-7 text-xs w-[130px] ml-auto text-right"
                          />
                        )}
                      </td>
                      {!somenteLeitura && (
                        <td className="py-1 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-rose-500"
                            onClick={() => removerParcela(idx)}
                            title="Remover parcela"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className="py-1.5" colSpan={2}>
                      Total das duplicatas
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">{moeda(somaParcelas)}</td>
                    {!somenteLeitura && <td />}
                  </tr>
                </tbody>
              </table>
              {Math.abs(diferenca) >= 0.01 && (
                <p className="mt-1 text-xs text-amber-700 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  As duplicatas somam {moeda(somaParcelas)}, mas o pedido é {moeda(valorTotal)}{' '}
                  (diferença {moeda(diferenca)}).
                </p>
              )}
            </div>
          )}
        </div>

        {/* Saldo projetado */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700">Saldo projetado mês a mês</p>
          {erro && <p className="text-xs text-rose-600">{erro}</p>}
          {!resultado && !erro && (
            <p className="text-xs text-slate-500">
              {calculando ? 'Calculando...' : 'Aguardando cálculo...'}
            </p>
          )}
          {resultado && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="rounded-md border border-slate-200 p-2">
                  <p className="text-[11px] text-slate-500">Esta compra</p>
                  <p className="font-mono font-semibold text-sm">
                    {moeda(resultado.totalEstaCompra)}
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 p-2">
                  <p className="text-[11px] text-slate-500">
                    Outras compras aprovadas (não recebidas)
                  </p>
                  <p className="font-mono font-semibold text-sm">
                    {moeda(resultado.totalOutrasCompras)}
                  </p>
                </div>
                <div
                  className={`rounded-md border p-2 ${
                    saldoNegativo
                      ? 'border-rose-300 bg-rose-50'
                      : 'border-emerald-200 bg-emerald-50'
                  }`}
                >
                  <p className="text-[11px] text-slate-500">Menor saldo projetado</p>
                  <p
                    className={`font-mono font-semibold text-sm ${
                      saldoNegativo ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {moeda(resultado.menorSaldo)}{' '}
                    <span className="font-sans font-normal text-[11px]">
                      ({resultado.mesMenorSaldo})
                    </span>
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[640px]">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200">
                      <th className="text-left py-1.5 pr-2">Mês</th>
                      <th className="text-right py-1.5 pr-2">Saldo inicial</th>
                      <th className="text-right py-1.5 pr-2">A receber</th>
                      <th className="text-right py-1.5 pr-2">A pagar (lançado)</th>
                      <th className="text-right py-1.5 pr-2">Outras compras</th>
                      <th className="text-right py-1.5 pr-2">Esta compra</th>
                      <th className="text-right py-1.5">Saldo projetado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.meses.map((m) => (
                      <tr key={m.chave} className="border-b border-slate-100">
                        <td className="py-1.5 pr-2 font-medium">{m.rotulo}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">
                          {moeda(m.saldoInicial)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono text-emerald-700">
                          {moeda(m.aReceber)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono text-rose-700">
                          {moeda(m.aPagar)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono text-amber-700">
                          {moeda(m.outrasCompras)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono font-semibold text-blue-700">
                          {moeda(m.estaCompra)}
                        </td>
                        <td
                          className={`py-1.5 text-right font-mono font-bold ${
                            m.saldoFinal < 0 ? 'text-rose-700 bg-rose-50' : 'text-slate-900'
                          }`}
                        >
                          {moeda(m.saldoFinal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500">
                A receber e a pagar vêm do Financeiro (títulos em aberto; os vencidos entram no
                primeiro mês). Outras compras são pedidos aprovados ou enviados ainda não recebidos.
              </p>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default CardImpactoFinanceiro
