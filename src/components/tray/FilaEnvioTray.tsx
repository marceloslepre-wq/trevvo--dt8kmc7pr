import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, PackageSearch, Printer, RefreshCw, ScanBarcode } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import { imprimirDanfeEtiquetas } from '@/lib/danfeEtiqueta'

/**
 * Fila de envio dos pedidos importados da Tray (somente leitura).
 * Agrupa os pedidos em aberto pela data limite de envio (Atrasados, Hoje, Amanhã, Próximos
 * dias, Sem data) e acha o pedido pela etiqueta: basta bipar o código de barras da etiqueta
 * (número do Envio no Mercado Livre, rastreio BR... da Shopee) ou digitar o número do pedido
 * no marketplace, do pedido Tray ou do pedido Trevvo.
 * A busca pela etiqueta também acha pedidos já faturados (para separar e embalar) e aceita o
 * código de barras da chave da NF-e impresso no DANFE simplificado da etiqueta.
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
  status?: string
  documento_fiscal_status?: string
  nf_numero?: number
  nf_serie?: string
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
/** Minúsculas e sem acento, para comparar nomes ("Fátima" = "fatima"). */
const semAcento = (v: string) =>
  (v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
/** Palavras de um nome digitado (3+ letras), sem acento. */
const palavrasDoNome = (v: string) =>
  semAcento(v)
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3)
/** Texto com letras e sem números: tratar como nome do cliente. */
const pareceNome = (v: string) => /[A-Za-zÀ-ÿ]{3,}/.test(v) && !/\d/.test(v)
const nomeConfere = (nome: string, palavras: string[]) => {
  const n = semAcento(nome)
  return palavras.length > 0 && palavras.every((w) => n.includes(w))
}
const aspas = (v: string) => v.replace(/'/g, '')

/** Partes de um texto bipado que podem ser número de pedido, envio ou rastreio. */
const candidatos = (valor: string): string[] => {
  const out: string[] = []
  const add = (x: string) => {
    const t = (x || '').trim()
    if (t && !out.includes(t)) out.push(t)
  }
  add(valor)
  add(soAlfa(valor))
  for (const t of (valor || '').match(/[0-9A-Za-z-]{6,}/g) || []) {
    add(t)
    add(soAlfa(t))
  }
  for (const t of [...out]) {
    const d = t.replace(/-/g, '')
    // Amazon: 701-0318719-3930667
    if (/^\d{17}$/.test(d)) add(`${d.slice(0, 3)}-${d.slice(3, 10)}-${d.slice(10)}`)
  }
  return out.slice(0, 12)
}

/** Chave de NF-e: nº, série e CNPJ do emitente (posições fixas da chave de 44 dígitos). */
const lerChave = (chave: string) => ({
  cnpj: chave.slice(6, 20),
  modelo: chave.slice(20, 22),
  serie: String(Number(chave.slice(22, 25))),
  numero: Number(chave.slice(25, 34)),
})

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

  const CAMPOS_VENDA =
    'id,numero,status,documento_fiscal_status,data_emissao,valor_total,canal_externo,pedido_externo_id,pedido_marketplace,envio_marketplace,rastreio_marketplace,enviar_ate,expand.cliente_id.nome_razao_social'

  type VendaRec = PedidoFila & { expand?: { cliente_id?: { nome_razao_social?: string } } }
  const paraPedido = (r: VendaRec): PedidoFila => ({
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
    status: r.status || '',
    documento_fiscal_status: r.documento_fiscal_status || '',
  })

  /** Procura em todos os pedidos da Tray desta empresa (também os já faturados). */
  const procurarNoServidor = async (valor: string): Promise<PedidoFila | null> => {
    const lista = candidatos(valor).map(aspas)
    if (lista.length === 0) return null
    const partes: string[] = []
    for (const c of lista) {
      partes.push(
        `envio_marketplace = '${c}'`,
        `rastreio_marketplace = '${c}'`,
        `pedido_marketplace = '${c}'`,
        `pedido_externo_id = '${c}'`,
      )
    }
    const recs = await pb.collection('vendas').getList<VendaRec>(1, 5, {
      filter: `empresa_id = '${empresaId}' && origem_externa = 'tray' && (${partes.join(' || ')})`,
      fields: CAMPOS_VENDA,
      expand: 'cliente_id',
      sort: '-created',
      requestKey: null,
    })
    if (recs.items.length > 0) return paraPedido(recs.items[0])
    if (pareceNome(valor)) return procurarPorNome(valor)
    const v = soAlfa(valor)
    if (/^\d{1,8}$/.test(v)) {
      const porNumero = await pb.collection('vendas').getList<VendaRec>(1, 1, {
        filter: `empresa_id = '${empresaId}' && origem_externa = 'tray' && numero = ${Number(v)}`,
        fields: CAMPOS_VENDA,
        expand: 'cliente_id',
        requestKey: null,
      })
      if (porNumero.items.length > 0) return paraPedido(porNumero.items[0])
    }
    return null
  }

  /**
   * Procura pelo nome do cliente, sem diferenciar acento e maiúsculas.
   * O banco não ignora acento, então busca por qualquer palavra e confere
   * todas as palavras aqui.
   */
  const procurarPorNome = async (valor: string): Promise<PedidoFila | null> => {
    const palavras = palavrasDoNome(valor)
    if (palavras.length === 0) return null
    const partes = palavras.map((w) => `cliente_id.nome_razao_social ~ '${aspas(w)}'`)
    const recs = await pb.collection('vendas').getList<VendaRec>(1, 200, {
      filter: `empresa_id = '${empresaId}' && origem_externa = 'tray' && (${partes.join(' || ')})`,
      fields: CAMPOS_VENDA,
      expand: 'cliente_id',
      sort: '-created',
      requestKey: null,
    })
    const achados = recs.items.filter((r) =>
      nomeConfere(r.expand?.cliente_id?.nome_razao_social || '', palavras),
    )
    if (achados.length > 1) {
      toast({
        title: `${achados.length} pedidos com esse nome`,
        description: 'Mostrando o mais recente. Use o número do pedido para escolher outro.',
      })
    }
    return achados[0] ? paraPedido(achados[0]) : null
  }

  /** Código de barras da chave da NF-e (DANFE simplificado da etiqueta). */
  const procurarPorChave = async (chave: string): Promise<PedidoFila | null | 'fora'> => {
    const docs = await pb
      .collection('documentos_fiscais')
      .getList<{ venda_id: string; numero: number; serie: string; status: string }>(1, 1, {
        filter: `chave_acesso = '${chave}'`,
        fields: 'venda_id,numero,serie,status',
        requestKey: null,
      })
    const doc = docs.items[0]
    if (!doc || !doc.venda_id) {
      const k = lerChave(chave)
      toast({
        title: `Nota nº ${k.numero} série ${k.serie} não foi emitida pelo Trevvo`,
        description:
          'Essa etiqueta tem uma nota emitida fora do Trevvo (provavelmente pelo Uniplus). ' +
          'Bipe o código de rastreio da etiqueta ou digite o número do pedido no marketplace.',
        variant: 'destructive',
      })
      return 'fora'
    }
    const r = await pb.collection('vendas').getOne<VendaRec>(doc.venda_id, {
      fields: CAMPOS_VENDA,
      expand: 'cliente_id',
      requestKey: null,
    })
    const p = paraPedido(r)
    p.nf_numero = doc.numero
    p.nf_serie = doc.serie
    return p
  }

  const imprimirEtiqueta = async (vendaId: string) => {
    try {
      const n = await imprimirDanfeEtiquetas([vendaId])
      if (n === 0) toast({ title: 'Este pedido não tem NF-e autorizada no Trevvo' })
    } catch (err) {
      toast({
        title: 'Não foi possível gerar a etiqueta',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    }
  }

  const procurar = async (valorLido: string) => {
    // Código de barras "P272" do DANFE etiqueta do Trevvo = pedido nº 272
    const mPedido = /^P(\d{1,9})$/i.exec((valorLido || '').trim())
    const valor = mPedido ? mPedido[1] : valorLido
    const v = soAlfa(valor)
    if (!v) return
    setAchado(null)
    setItens([])
    let p: PedidoFila | null =
      pedidos.find(
        (x) =>
          soAlfa(x.envio_marketplace) === v ||
          soAlfa(x.rastreio_marketplace) === v ||
          soAlfa(x.pedido_marketplace) === v ||
          soAlfa(x.pedido_externo_id) === v,
      ) ||
      pedidos.find((x) => String(x.numero) === v) ||
      (pareceNome(valor)
        ? pedidos.find((x) => nomeConfere(x.cliente_nome, palavrasDoNome(valor)))
        : undefined) ||
      null
    try {
      if (!p && /^\d{44}$/.test(v)) {
        const r = await procurarPorChave(v)
        if (r === 'fora') return
        p = r
      }
      if (!p) p = await procurarNoServidor(valor)
      if (p && !p.nf_numero && p.status !== 'Pedido em aberto') {
        const docs = await pb
          .collection('documentos_fiscais')
          .getList<{ numero: number; serie: string }>(1, 1, {
            filter: `venda_id = '${p.id}' && status = 'Autorizada'`,
            fields: 'numero,serie',
            requestKey: null,
          })
        if (docs.items[0]) {
          p.nf_numero = docs.items[0].numero
          p.nf_serie = docs.items[0].serie
        }
      }
    } catch (err) {
      toast({
        title: 'Não foi possível procurar o pedido',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
      return
    }
    setAchado(p)
    if (!p) {
      toast({
        title: pareceNome(valor)
          ? 'Nenhum pedido da Tray com esse nome'
          : 'Nenhum pedido da Tray com esse código',
        description: /^TBR\d+$/.test(v)
          ? 'Na etiqueta da Amazon, digite o Order ID (ex.: 701-0318719-3930667).'
          : 'Confira se o pedido já foi importado da Tray (veja a data "a partir de" na importação), ou digite o número do pedido no marketplace.',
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
          Pedidos importados ainda sem nota, pela data limite de envio. Para separar e embalar, bipe
          o código de barras da etiqueta (Envio do Mercado Livre, rastreio BR... da Shopee ou a
          chave da NF-e do DANFE simplificado) ou digite o número do pedido no marketplace (Order ID
          da Amazon). Acha também os pedidos já faturados.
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
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
              Pedido nº {achado.numero} · {achado.cliente_nome}
              {achado.nf_numero ? (
                <>
                  <Badge className="bg-green-600 hover:bg-green-600">
                    Faturado · NF-e nº {achado.nf_numero}
                    {achado.nf_serie ? ` série ${achado.nf_serie}` : ''}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => imprimirEtiqueta(achado.id)}
                  >
                    <Printer className="mr-1 h-3.5 w-3.5" />
                    DANFE etiqueta 10x15
                  </Button>
                </>
              ) : achado.status === 'Cancelada' ? (
                <Badge variant="destructive">Cancelado / faturado fora do Trevvo</Badge>
              ) : achado.status && achado.status !== 'Pedido em aberto' ? (
                <Badge variant="outline">
                  {achado.status}
                  {achado.documento_fiscal_status
                    ? ` · NF-e ${achado.documento_fiscal_status}`
                    : ''}
                </Badge>
              ) : (
                <Badge variant="outline" className="border-amber-300 text-amber-700">
                  Em aberto, ainda sem nota
                </Badge>
              )}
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
