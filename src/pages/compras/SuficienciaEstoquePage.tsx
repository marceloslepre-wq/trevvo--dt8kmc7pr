import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Calendar,
  Loader2,
  PackageCheck,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  Truck,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { usePermissoes } from '@/contexts/PermissoesContext'
import FiltrosRelatorio from '@/components/relatorios/FiltrosRelatorio'
import {
  ChaveFiltroDeclaravel,
  ObjetoFiltrosRelatorio,
  calcularPeriodoPorAtalho,
  fazerDownloadCsv,
  formatarDataBr,
  gerarCsvRelatorio,
} from '@/services/relatorios'
import {
  ItemSuficiencia,
  ResultadoSuficiencia,
  SugestaoAgente,
  analisarComAgente,
  obterSuficienciaEstoque,
} from '@/services/suficienciaEstoque'
import { salvarPedidoCompra } from '@/services/pedidosCompra'

const FILTROS_DECLARADOS: ChaveFiltroDeclaravel[] = [
  'produto_grupos_categorias',
  'produto_marcas',
  'produto_fornecedores',
  'produto_produtos',
]

const LIMITE_AGENTE = 90

const fmtNum = (v: number, casas = 0) =>
  (v || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
const fmtMoeda = (v: number) =>
  (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const ROTULO_TENDENCIA: Record<ItemSuficiencia['tendencia'], string> = {
  estavel: '',
  queda: 'Queda',
  parada: 'Parou',
  alta: 'Em alta',
}

export const SuficienciaEstoquePage: React.FC = () => {
  const { empresaAtiva } = useEmpresaAtiva()
  const { pode } = usePermissoes()
  const { toast } = useToast()
  const navigate = useNavigate()
  const podeGerarPedido = pode('compras', 'criar')
  const podeVerCusto = pode('produtos', 'ver') || pode('compras', 'ver')

  const [filtros, setFiltros] = useState<ObjetoFiltrosRelatorio>(() => ({
    ver_so_total: false,
    atalho_periodo: 'ultimos_30',
    periodo: calcularPeriodoPorAtalho('ultimos_30'),
  }))
  const [diasCobertura, setDiasCobertura] = useState(30)
  const [prazoEntrega, setPrazoEntrega] = useState(7)
  const [carregando, setCarregando] = useState(false)
  const [dados, setDados] = useState<ResultadoSuficiencia | null>(null)
  const [busca, setBusca] = useState('')
  const [soComSugestao, setSoComSugestao] = useState(false)

  // Edição do comprador
  const [qtdEditada, setQtdEditada] = useState<Record<string, number>>({})
  const [aceito, setAceito] = useState<Record<string, boolean>>({})
  const [agente, setAgente] = useState<Record<string, SugestaoAgente>>({})
  const [analisando, setAnalisando] = useState<{ feitos: number; total: number } | null>(null)
  const [detalhe, setDetalhe] = useState<ItemSuficiencia | null>(null)
  const [confirmarGeracao, setConfirmarGeracao] = useState(false)
  const [gerando, setGerando] = useState(false)

  const carregar = useCallback(async () => {
    if (!filtros.empresas_ids || filtros.empresas_ids.length === 0) return
    setCarregando(true)
    try {
      const res = await obterSuficienciaEstoque({
        filtros,
        dias_cobertura: diasCobertura,
        prazo_entrega: prazoEntrega,
      })
      setDados(res)
      setQtdEditada({})
      setAgente({})
      const marcados: Record<string, boolean> = {}
      res.produtos.forEach((p) => {
        marcados[p.produto_id] = p.sugestao_sistema > 0
      })
      setAceito(marcados)
    } catch (err: any) {
      toast({
        title: 'Erro ao gerar o relatório',
        description: err?.data?.message || err?.message || 'Falha na comunicação com o servidor.',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [filtros, diasCobertura, prazoEntrega, toast])

  // Primeira carga quando a empresa estiver definida
  const [carregouInicial, setCarregouInicial] = useState(false)
  useEffect(() => {
    if (!carregouInicial && filtros.empresas_ids && filtros.empresas_ids.length > 0) {
      setCarregouInicial(true)
      carregar()
    }
  }, [filtros.empresas_ids, carregouInicial, carregar])

  // Depois da primeira carga, qualquer mudança de filtro (empresas, período, grupo,
  // categoria, marca, fornecedor, produto, dias, prazo) atualiza o relatório sozinha,
  // para a tabela nunca ficar mostrando o resultado de outro filtro.
  const chaveFiltros = JSON.stringify([
    filtros.empresas_ids || [],
    filtros.periodo?.dataInicio || '',
    filtros.periodo?.dataFim || '',
    filtros.grupos_ids || [],
    filtros.categorias_ids || [],
    filtros.marcas_ids || [],
    filtros.fornecedores_produto_ids || [],
    filtros.produtos_ids || [],
    diasCobertura,
    prazoEntrega,
  ])
  const ultimaChave = useRef<string | null>(null)
  useEffect(() => {
    if (!carregouInicial) return
    if (ultimaChave.current === null) {
      ultimaChave.current = chaveFiltros
      return
    }
    if (ultimaChave.current === chaveFiltros) return
    const t = setTimeout(() => {
      ultimaChave.current = chaveFiltros
      carregar()
    }, 800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveFiltros, carregouInicial])

  const quantidadeDe = useCallback(
    (p: ItemSuficiencia) => {
      if (qtdEditada[p.produto_id] !== undefined) return qtdEditada[p.produto_id]
      if (agente[p.produto_id]) return agente[p.produto_id].quantidade
      return p.sugestao_sistema
    },
    [qtdEditada, agente],
  )

  const ehInterpretada = (p: ItemSuficiencia) => {
    const ag = agente[p.produto_id]
    if (ag) return ag.interpretou
    return p.ajustada
  }

  const lista = useMemo(() => {
    let itens = dados?.produtos || []
    const t = busca.trim().toLowerCase()
    if (t) {
      itens = itens.filter(
        (p) =>
          p.descricao.toLowerCase().includes(t) ||
          String(p.codigo).includes(t) ||
          p.marca_nome.toLowerCase().includes(t) ||
          p.fornecedor_nome.toLowerCase().includes(t),
      )
    }
    if (soComSugestao) itens = itens.filter((p) => quantidadeDe(p) > 0)
    return itens
  }, [dados, busca, soComSugestao, quantidadeDe])

  const totais = useMemo(() => {
    const produtos = dados?.produtos || []
    const prazo = dados?.parametros.prazo_entrega ?? prazoEntrega
    let criticos = 0
    let analise = 0
    let itensAceitos = 0
    let valorAceito = 0
    produtos.forEach((p) => {
      if (p.suficiencia_dias !== null && p.suficiencia_dias <= prazo) criticos++
      if (p.precisa_analise) analise++
      const q = quantidadeDe(p)
      if (aceito[p.produto_id] && q > 0) {
        itensAceitos++
        valorAceito += q * p.custo_unitario
      }
    })
    return { total: produtos.length, criticos, analise, itensAceitos, valorAceito }
  }, [dados, aceito, quantidadeDe, prazoEntrega])

  const handleAnalisarAgente = async () => {
    if (!dados) return
    const alvo = dados.produtos.filter((p) => p.precisa_analise).slice(0, LIMITE_AGENTE)
    if (alvo.length === 0) {
      toast({
        title: 'Nada para o agente analisar',
        description:
          'Nenhum produto teve venda atípica, queda, parada ou falta de estoque no período. A sugestão do cálculo já vale.',
      })
      return
    }
    setAnalisando({ feitos: 0, total: alvo.length })
    try {
      const sugestoes = await analisarComAgente(dados.parametros, alvo, (feitos, total) =>
        setAnalisando({ feitos, total }),
      )
      const mapa: Record<string, SugestaoAgente> = { ...agente }
      sugestoes.forEach((s) => {
        mapa[s.produto_id] = s
      })
      setAgente(mapa)
      // A sugestão do agente substitui o que não foi editado à mão
      setAceito((prev) => {
        const novo = { ...prev }
        sugestoes.forEach((s) => {
          if (qtdEditada[s.produto_id] === undefined) novo[s.produto_id] = s.quantidade > 0
        })
        return novo
      })
      const restantes = dados.produtos.filter((p) => p.precisa_analise).length - alvo.length
      toast({
        title: 'Análise do agente concluída',
        description:
          `${sugestoes.length} produto(s) analisado(s).` +
          (restantes > 0
            ? ` Ficaram ${restantes} de fora do limite de ${LIMITE_AGENTE}; filtre por fornecedor ou grupo e analise de novo.`
            : ''),
      })
    } catch (err: any) {
      toast({
        title: 'Erro na análise do agente',
        description: err?.data?.message || err?.message || 'Falha ao consultar o agente.',
        variant: 'destructive',
      })
    } finally {
      setAnalisando(null)
    }
  }

  // Itens aceitos agrupados por fornecedor
  const gruposGeracao = useMemo(() => {
    const mapa = new Map<
      string,
      { fornecedor_id: string; fornecedor_nome: string; itens: ItemSuficiencia[]; valor: number }
    >()
    ;(dados?.produtos || []).forEach((p) => {
      const q = quantidadeDe(p)
      if (!aceito[p.produto_id] || q <= 0) return
      const chave = p.fornecedor_id || 'sem_fornecedor'
      const g = mapa.get(chave) || {
        fornecedor_id: p.fornecedor_id,
        fornecedor_nome: p.fornecedor_nome || 'Sem fornecedor principal',
        itens: [],
        valor: 0,
      }
      g.itens.push(p)
      g.valor += q * p.custo_unitario
      mapa.set(chave, g)
    })
    return Array.from(mapa.values()).sort((a, b) => b.valor - a.valor)
  }, [dados, aceito, quantidadeDe])

  const semFornecedor = gruposGeracao.some((g) => !g.fornecedor_id)

  const handleGerarPedidos = async () => {
    if (!empresaAtiva?.id || semFornecedor) return
    setGerando(true)
    const criados: string[] = []
    try {
      for (const g of gruposGeracao) {
        const novo = await salvarPedidoCompra({
          empresa_id: empresaAtiva.id,
          fornecedor_id: g.fornecedor_id,
          data_emissao: new Date().toISOString().slice(0, 10),
          observacao: `Gerado pela Suficiência de Estoque em ${new Date().toLocaleDateString('pt-BR')} (período ${formatarDataBr(dados!.parametros.data_inicio)} a ${formatarDataBr(dados!.parametros.data_fim)}, ${dados!.parametros.dias_cobertura} dias de estoque + ${dados!.parametros.prazo_entrega} de prazo).`,
          itens: g.itens.map((p) => {
            const q = quantidadeDe(p)
            return {
              produto_id: p.produto_id,
              quantidade: q,
              custo_unitario: p.custo_unitario,
              desconto_percentual: 0,
              aliquota_ipi: 0,
              valor_icms_st_estimado: 0,
              valor_total: Math.round(q * p.custo_unitario * 100) / 100,
            }
          }),
        })
        criados.push(novo.id)
      }
      toast({
        title: 'Pedidos de compra gerados',
        description: `${criados.length} pedido(s) em Rascunho. Revise e envie para aprovação.`,
      })
      setConfirmarGeracao(false)
      navigate(criados.length === 1 ? `/compras/pedidos/${criados[0]}` : '/compras/pedidos')
    } catch (err: any) {
      toast({
        title: 'Erro ao gerar pedidos',
        description:
          (err?.message || 'Falha na geração dos pedidos.') +
          (criados.length ? ` ${criados.length} pedido(s) já foram criados em Rascunho.` : ''),
        variant: 'destructive',
      })
    } finally {
      setGerando(false)
    }
  }

  const handleExportarCsv = () => {
    if (!dados) return
    const csv = gerarCsvRelatorio({
      titulo: 'Suficiência de Estoque',
      empresaNome: empresaAtiva?.nome_fantasia || empresaAtiva?.razao_social,
      periodo: { dataInicio: dados.parametros.data_inicio, dataFim: dados.parametros.data_fim },
      colunas: [
        'Código',
        'Produto',
        'Marca',
        'Fornecedor',
        'Vendido',
        'Média/dia',
        'Estoque',
        'Em pedido',
        'Suficiência (dias)',
        'Dias sem estoque',
        'Tendência',
        'Sugestão',
        'Aceito',
        'Custo unit.',
        'Motivos / agente',
      ],
      linhas: lista.map((p) => [
        p.codigo,
        p.descricao,
        p.marca_nome,
        p.fornecedor_nome,
        p.vendido,
        p.media_dia,
        p.estoque_atual,
        p.em_pedido,
        p.suficiencia_dias ?? 'sem giro',
        p.dias_sem_estoque,
        ROTULO_TENDENCIA[p.tendencia],
        quantidadeDe(p),
        aceito[p.produto_id] ? 'Sim' : 'Não',
        podeVerCusto ? p.custo_unitario : '',
        [...p.motivos, agente[p.produto_id]?.explicacao || ''].filter(Boolean).join(' | '),
      ]),
    })
    fazerDownloadCsv(csv, 'suficiencia-estoque')
  }

  const corSuficiencia = (p: ItemSuficiencia) => {
    if (p.suficiencia_dias === null) return 'text-muted-foreground'
    const prazo = dados?.parametros.prazo_entrega ?? prazoEntrega
    if (p.suficiencia_dias <= prazo) return 'text-red-600 font-semibold'
    if (p.suficiencia_dias <= prazo + (dados?.parametros.dias_cobertura ?? diasCobertura) / 2)
      return 'text-amber-600 font-semibold'
    return 'text-emerald-700'
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <PackageCheck className="h-6 w-6 text-primary" /> Suficiência de Estoque
        </h1>
        <p className="text-sm text-muted-foreground">
          Quantos dias o estoque atual dura pela média de vendas do período, e quanto comprar para
          repor. O agente analisa vendas atípicas, quedas de venda e falta de estoque antes de
          sugerir.
        </p>
      </div>

      <FiltrosRelatorio
        relatorioId="compras_suficiencia_estoque"
        tituloRelatorio="Suficiência de Estoque"
        subtituloRelatorio="Vendas x estoque físico por produto, com sugestão de compra."
        filtrosDeclarados={FILTROS_DECLARADOS}
        filtros={filtros}
        onChange={setFiltros}
        onFiltrar={carregar}
        onExportarCsv={handleExportarCsv}
        carregando={carregando}
        filtrosExtras={
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2 md:grid-cols-4">
            <div>
              <Label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Calendar className="h-3.5 w-3.5 text-primary" /> Dias de estoque desejado
              </Label>
              <Input
                type="number"
                min={1}
                max={365}
                value={diasCobertura}
                onChange={(e) => setDiasCobertura(Math.max(1, Number(e.target.value) || 1))}
              />
            </div>
            <div>
              <Label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Truck className="h-3.5 w-3.5 text-primary" /> Prazo de entrega (dias)
              </Label>
              <Input
                type="number"
                min={0}
                max={180}
                value={prazoEntrega}
                onChange={(e) => setPrazoEntrega(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>
        }
      />

      {dados && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Produtos analisados</p>
                <p className="text-2xl font-bold">{fmtNum(totais.total)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">
                  Acabam antes da entrega ({dados.parametros.prazo_entrega} dias)
                </p>
                <p className="text-2xl font-bold text-red-600">{fmtNum(totais.criticos)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Precisam de análise</p>
                <p className="text-2xl font-bold text-amber-600">{fmtNum(totais.analise)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">
                  Aceitos para compra ({fmtNum(totais.itensAceitos)})
                </p>
                <p className="text-2xl font-bold">
                  {podeVerCusto ? fmtMoeda(totais.valorAceito) : fmtNum(totais.itensAceitos)}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Input
              placeholder="Buscar produto, código, marca ou fornecedor..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="max-w-sm"
            />
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={soComSugestao} onCheckedChange={setSoComSugestao} /> Só com sugestão
            </label>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={handleAnalisarAgente}
                disabled={!!analisando || carregando}
              >
                {analisando ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4 text-amber-500" />
                )}
                {analisando
                  ? `Analisando ${analisando.feitos}/${analisando.total}...`
                  : 'Analisar com o agente'}
              </Button>
              {podeGerarPedido && (
                <Button
                  onClick={() => setConfirmarGeracao(true)}
                  disabled={gruposGeracao.length === 0 || !!analisando}
                >
                  <ShoppingCart className="mr-2 h-4 w-4" /> Gerar pedidos de compra
                </Button>
              )}
            </div>
          </div>

          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Produto</th>
                    <th className="p-2 text-left">Fornecedor</th>
                    <th className="p-2 text-right">Vendido</th>
                    <th className="p-2 text-right">Média/dia</th>
                    <th className="p-2 text-right">Estoque</th>
                    <th className="p-2 text-right">Em pedido</th>
                    <th className="p-2 text-right">Suficiência</th>
                    <th className="p-2 text-center">Sugestão</th>
                    {podeVerCusto && <th className="p-2 text-right">Custo</th>}
                    <th className="p-2 text-center">Aceitar</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-6 text-center text-muted-foreground">
                        Nenhum produto com venda no período para os filtros escolhidos.
                      </td>
                    </tr>
                  )}
                  {lista.map((p) => {
                    const q = quantidadeDe(p)
                    const amarela = ehInterpretada(p)
                    const ag = agente[p.produto_id]
                    return (
                      <tr key={p.produto_id} className="border-t align-top">
                        <td className="p-2">
                          <div className="font-medium">
                            {p.codigo} - {p.descricao}
                          </div>
                          <div className="flex flex-wrap gap-1 pt-1 text-xs text-muted-foreground">
                            {p.marca_nome && <span>{p.marca_nome}</span>}
                            {p.tendencia !== 'estavel' && (
                              <Badge
                                variant="outline"
                                className={
                                  p.tendencia === 'alta'
                                    ? 'border-emerald-300 text-emerald-700'
                                    : 'border-amber-300 text-amber-700'
                                }
                              >
                                <TrendingDown className="mr-1 h-3 w-3" />
                                {ROTULO_TENDENCIA[p.tendencia]}
                              </Badge>
                            )}
                            {(p.vendas_atipicas.length > 0 || p.concentracao_cliente) && (
                              <Badge variant="outline" className="border-amber-300 text-amber-700">
                                <AlertTriangle className="mr-1 h-3 w-3" /> Venda atípica
                              </Badge>
                            )}
                            {p.dias_sem_estoque >= 3 && (
                              <Badge variant="outline" className="border-red-300 text-red-700">
                                {p.dias_sem_estoque} dias sem estoque
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="p-2 text-xs">
                          {p.fornecedor_nome || (
                            <span className="text-red-600">Sem fornecedor principal</span>
                          )}
                        </td>
                        <td className="p-2 text-right">{fmtNum(p.vendido, 0)}</td>
                        <td className="p-2 text-right">{fmtNum(p.media_dia, 2)}</td>
                        <td className="p-2 text-right">{fmtNum(p.estoque_atual, 0)}</td>
                        <td className="p-2 text-right">
                          {p.em_pedido > 0 ? fmtNum(p.em_pedido, 0) : '-'}
                        </td>
                        <td className={`p-2 text-right ${corSuficiencia(p)}`}>
                          {p.suficiencia_dias === null
                            ? 'sem giro'
                            : `${fmtNum(p.suficiencia_dias)} dias`}
                        </td>
                        <td className="p-2 text-center">
                          <Input
                            type="number"
                            min={0}
                            value={q}
                            onChange={(e) => {
                              const v = Math.max(0, Math.round(Number(e.target.value) || 0))
                              setQtdEditada((prev) => ({ ...prev, [p.produto_id]: v }))
                              setAceito((prev) => ({ ...prev, [p.produto_id]: v > 0 }))
                            }}
                            className={`mx-auto h-8 w-20 text-right ${
                              amarela && qtdEditada[p.produto_id] === undefined
                                ? 'border-amber-400 bg-amber-100 font-semibold text-amber-900'
                                : ''
                            }`}
                          />
                          {(p.precisa_analise || ag) && (
                            <button
                              type="button"
                              onClick={() => setDetalhe(p)}
                              className="mt-1 text-xs text-amber-700 underline"
                            >
                              {ag ? 'por quê? (agente)' : 'por quê?'}
                            </button>
                          )}
                          {qtdEditada[p.produto_id] !== undefined && (
                            <div className="text-[10px] text-muted-foreground">
                              editado (sugerido {ag ? ag.quantidade : p.sugestao_sistema})
                            </div>
                          )}
                        </td>
                        {podeVerCusto && (
                          <td className="p-2 text-right text-xs">
                            {fmtMoeda(p.custo_unitario)}
                            {q > 0 && (
                              <div className="text-muted-foreground">
                                {fmtMoeda(q * p.custo_unitario)}
                              </div>
                            )}
                          </td>
                        )}
                        <td className="p-2 text-center">
                          <Checkbox
                            checked={!!aceito[p.produto_id]}
                            disabled={q <= 0}
                            onCheckedChange={(v) =>
                              setAceito((prev) => ({ ...prev, [p.produto_id]: v === true }))
                            }
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}

      {/* Por quê? */}
      <Dialog open={!!detalhe} onOpenChange={(v) => !v && setDetalhe(null)}>
        <DialogContent className="max-w-lg">
          {detalhe && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {detalhe.codigo} - {detalhe.descricao}
                </DialogTitle>
                <DialogDescription>Por que esta quantidade foi sugerida</DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                {agente[detalhe.produto_id] && (
                  <div className="rounded border border-amber-300 bg-amber-50 p-3">
                    <p className="mb-1 flex items-center gap-1 font-semibold text-amber-800">
                      <Sparkles className="h-4 w-4" /> Agente:{' '}
                      {agente[detalhe.produto_id].quantidade} {detalhe.unidade_sigla}
                    </p>
                    <p>{agente[detalhe.produto_id].explicacao}</p>
                  </div>
                )}
                {detalhe.motivos.length > 0 && (
                  <div>
                    <p className="mb-1 font-semibold">O que o Trevvo encontrou</p>
                    <ul className="list-disc space-y-1 pl-5">
                      {detalhe.motivos.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded bg-muted/50 p-3 text-xs">
                  <span>Vendido no período</span>
                  <span className="text-right">{fmtNum(detalhe.vendido)}</span>
                  <span>Sem vendas atípicas</span>
                  <span className="text-right">{fmtNum(detalhe.vendido_recorrente)}</span>
                  <span>Média do período</span>
                  <span className="text-right">{fmtNum(detalhe.media_dia, 2)}/dia</span>
                  <span>Média 1ª metade / 2ª metade</span>
                  <span className="text-right">
                    {fmtNum(detalhe.media_primeira_metade, 2)} /{' '}
                    {fmtNum(detalhe.media_segunda_metade, 2)}
                  </span>
                  <span>Média usada pelo Trevvo</span>
                  <span className="text-right">{fmtNum(detalhe.media_ajustada, 2)}/dia</span>
                  <span>Dias sem estoque</span>
                  <span className="text-right">{detalhe.dias_sem_estoque}</span>
                  <span>Última venda</span>
                  <span className="text-right">
                    {detalhe.ultima_venda ? formatarDataBr(detalhe.ultima_venda) : '-'}
                  </span>
                  <span>Cálculo simples (média do período)</span>
                  <span className="text-right">{fmtNum(detalhe.sugestao_simples)}</span>
                  <span>Sugestão do Trevvo</span>
                  <span className="text-right">{fmtNum(detalhe.sugestao_sistema)}</span>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmação da geração dos pedidos */}
      <Dialog open={confirmarGeracao} onOpenChange={setConfirmarGeracao}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Gerar pedidos de compra</DialogTitle>
            <DialogDescription>
              Será criado um pedido em Rascunho por fornecedor, com as quantidades aceitas. Eles
              seguem o fluxo normal de aprovação.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto text-sm">
            {gruposGeracao.map((g) => (
              <div
                key={g.fornecedor_id || 'sem'}
                className={`flex justify-between rounded border p-2 ${
                  g.fornecedor_id ? '' : 'border-red-300 bg-red-50'
                }`}
              >
                <span>
                  {g.fornecedor_nome}{' '}
                  <span className="text-muted-foreground">({g.itens.length} itens)</span>
                </span>
                {podeVerCusto && <span className="font-medium">{fmtMoeda(g.valor)}</span>}
              </div>
            ))}
          </div>
          {semFornecedor && (
            <p className="text-sm text-red-600">
              Há itens aceitos sem fornecedor principal. Vincule o fornecedor no cadastro do produto
              ou desmarque esses itens.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarGeracao(false)}>
              Cancelar
            </Button>
            <Button onClick={handleGerarPedidos} disabled={gerando || semFornecedor}>
              {gerando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Gerar {gruposGeracao.length} pedido(s)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default SuficienciaEstoquePage
