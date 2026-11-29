import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, PackageSearch, RefreshCw, ScanBarcode } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'

/**
 * Fila de envio dos pedidos importados da Tray (somente leitura).
 * Agrupa os pedidos em aberto pela data limite de envio (Atrasados, Hoje, Amanhã, Próximos
 * dias, Sem data) e acha o pedido pela etiqueta: basta bipar o código de barras da etiqueta
 * (número do Envio no Mercado Livre, rastreio BR... da Shopee) ou digitar o número do pedido
 * no marketplace, do pedido Tray ou do pedido Trevvo.
 */

interface Props {
  empresaId: string
}

interface PedidoFila {
  id: string
  numero: number
  data_emissao: string
  valor_total: number
  canal_externo: string
  pedido_externo_id: string
  pedido_marketplace: string
  envio_marketplace: string
  rastreio_marketplace: string
  enviar_ate: string
  cliente_nome: string
}

interface ItemPedido {
  descricao: string
  quantidade: number
  unidade: string
  codigo: string
  ean: string
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '')
  return m ? `${m[3]}/${m[2]}` : '-'
}
const hojeLocal = (somaDias = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + somaDias)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const soAlfa = (v: string) => (v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase()

const GRUPOS = ['Atrasados', 'Hoje', 'Amanhã', 'Próximos dias', 'Sem data'] as const

export const FilaEnvioTray: React.FC<Props> = ({ empresaId }) => {
  const [carregando, setCarregando] = useState(false)
  const [pedidos, setPedidos] = useState<PedidoFila[]>([])
  const [busca, setBusca] = useState('')
  const [achado, setAchado] = useState<PedidoFila | null>(null)
  const [itens, setItens] = useState<ItemPedido[]>([])
  const buscaRef = useRef<HTMLInputElement>(null)

  const carregar = async () => {
    setCarregando(true)
    try {
      const recs = await pb
        .collection('vendas')
        .getFullList<PedidoFila & { expand?: { cliente_id?: { nome_razao_social?: string } } }>({
          filter: `empresa_id = '${empresaId}' && origem_externa = 'tray' && status = 'Pedido em aberto' && ativo = true`,
          fields:
            'id,numero,data_emissao,valor_total,canal_externo,pedido_externo_id,pedido_marketplace,envio_marketplace,rastreio_marketplace,enviar_ate,expand.cliente_id.nome_razao_social',
          expand: 'cliente_id',
          sort: 'enviar_ate,numero',
          batch: 500,
          requestKey: null,
        })
      setPedidos(
        recs.map((r) => ({
          id: r.id,
          numero: r.numero,
          data_emissao: r.data_emissao,
          valor_total: r.valor_total,
          canal_externo: r.canal_externo || '',
          pedido_externo_id: r.pedido_externo_id || '',
          pedido_marketplace: r.pedido_marketplace || '',
          envio_marketplace: r.envio_marketplace || '',
          rastreio_marketplace: r.rastreio_marketplace || '',
          enviar_ate: r.enviar_ate || '',
          cliente_nome: r.expand?.cliente_id?.nome_razao_social || '-',
        })),
      )
    } catch (err) {
      toast({
        title: 'Não foi possível ler a fila de envio',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId])

  const grupos = useMemo(() => {
    const hoje = hojeLocal(0)
    const amanha = hojeLocal(1)
    const g: Record<string, PedidoFila[]> = {}
    for (const n of GRUPOS) g[n] = []
    for (const p of pedidos) {
      const d = (p.enviar_ate || '').slice(0, 10)
      if (!d) g['Sem data'].push(p)
      else if (d < hoje) g['Atrasados'].push(p)
      else if (d === hoje) g['Hoje'].push(p)
      else if (d === amanha) g['Amanhã'].push(p)
      else g['Próximos dias'].push(p)
    }
    return g
  }, [pedidos])

  const procurar = async (valor: string) => {
    const v = soAlfa(valor)
    if (!v) return
    const p =
      pedidos.find(
        (x) =>
          soAlfa(x.envio_marketplace) === v ||
          soAlfa(x.rastreio_marketplace) === v ||
          soAlfa(x.pedido_marketplace) === v ||
          soAlfa(x.pedido_externo_id) === v,
      ) || pedidos.find((x) => String(x.numero) === v)
    setAchado(p || null)
    setItens([])
    if (!p) {
      toast({
        title: 'Nenhum pedido em aberto com esse número',
        description: 'Confira se o pedido já foi importado da Tray.',
        variant: 'destructive',
      })
      return
    }
    try {
      const recs = await pb.collection('vendas_itens').getFullList<{
        descricao: string
        quantidade: number
        unidade: string
        expand?: { produto_id?: { codigo?: number; gtin?: string } }
      }>({
        filter: `venda_id = '${p.id}'`,
        expand: 'produto_id',
        sort: 'item',
        requestKey: null,
      })
      setItens(
        recs.map((r) => ({
          descricao: r.descricao,
          quantidade: r.quantidade,
          unidade: r.unidade,
          codigo: String(r.expand?.produto_id?.codigo ?? ''),
          ean: r.expand?.produto_id?.gtin || '',
        })),
      )
    } catch {
      /* mostra o pedido mesmo sem itens */
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PackageSearch className="h-4 w-4 text-blue-600" />
          Fila de envio (pedidos da Tray em aberto)
        </CardTitle>
        <CardDescription className="text-xs">
          Pedidos importados ainda sem nota, pela data limite de envio. Para saber de qual pedido é
          uma etiqueta, bipe o código de barras dela (Envio do Mercado Livre, rastreio da Shopee) ou
          digite o número do pedido no marketplace.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void procurar(busca)
            setBusca('')
            buscaRef.current?.focus()
          }}
        >
          <ScanBarcode className="h-4 w-4 text-slate-500" />
          <Input
            ref={buscaRef}
            className="h-8 w-[280px] text-xs"
            placeholder="Bipe a etiqueta ou digite o número"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <Button size="sm" type="submit" variant="outline">
            Procurar
          </Button>
          <Button
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => void carregar()}
            disabled={carregando}
          >
            {carregando ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
            )}
            Atualizar
          </Button>
          <span className="text-slate-600">{pedidos.length} pedidos em aberto</span>
        </form>

        {achado && (
          <div className="rounded-md border-2 border-blue-300 bg-blue-50 p-3">
            <div className="text-sm font-bold">
              Pedido nº {achado.numero} · {achado.cliente_nome}
            </div>
            <div className="text-slate-600">
              {achado.canal_externo} {achado.pedido_marketplace} · Tray #{achado.pedido_externo_id}
              {achado.envio_marketplace ? ` · Envio ${achado.envio_marketplace}` : ''}
              {achado.rastreio_marketplace ? ` · ${achado.rastreio_marketplace}` : ''}
              {achado.enviar_ate ? ` · Enviar até ${dataBr(achado.enviar_ate)}` : ''} ·{' '}
              {fmt(achado.valor_total)}
            </div>
            <div className="mt-2 space-y-1">
              {itens.map((it, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="min-w-[48px] font-bold">
                    {it.quantidade.toLocaleString('pt-BR')} {it.unidade}
                  </span>
                  <span>{it.descricao}</span>
                  <span className="text-xs text-slate-500">
                    #{it.codigo}
                    {it.ean ? ` · EAN ${it.ean}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {pedidos.length > 0 && (
          <div className="max-h-[420px] space-y-2 overflow-auto">
            {GRUPOS.filter((n) => grupos[n].length > 0).map((n) => (
              <div key={n}>
                <div className="mb-1 flex items-center gap-2 font-semibold">
                  {n}
                  <Badge
                    variant="outline"
                    className={
                      n === 'Atrasados'
                        ? 'border-red-300 text-red-700'
                        : n === 'Hoje'
                          ? 'border-amber-300 text-amber-700'
                          : 'border-slate-300 text-slate-600'
                    }
                  >
                    {grupos[n].length}
                  </Badge>
                </div>
                {grupos[n].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="flex w-full flex-wrap justify-between gap-2 border-b border-slate-100 py-1 text-left hover:bg-slate-50"
                    onClick={() => void procurar(String(p.numero))}
                  >
                    <span>
                      <span className="font-mono font-bold">nº {p.numero}</span> · {p.cliente_nome}{' '}
                      <span className="text-slate-500">
                        · {p.canal_externo || 'Loja'}
                        {p.envio_marketplace ? ` · Envio ${p.envio_marketplace}` : ''}
                        {p.rastreio_marketplace ? ` · ${p.rastreio_marketplace}` : ''}
                      </span>
                    </span>
                    <span className="text-slate-600">
                      {p.enviar_ate ? `até ${dataBr(p.enviar_ate)} ` : ''}
                      {fmt(p.valor_total)}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default FilaEnvioTray
