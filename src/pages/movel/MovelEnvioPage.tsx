import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
  Check,
  Loader2,
  Package,
  PackageCheck,
  Printer,
  RefreshCw,
  ScanBarcode,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { useCameraLeitor } from '@/pages/movel/useCameraLeitor'
import { imprimirDanfeEtiquetas } from '@/lib/danfeEtiqueta'
import {
  carregarPedidoEnvio,
  itensDoPedido,
  listarPedidosParaEmbalar,
  procurarPedidoEnvio,
  salvarSeparacao,
  type ItemEnvio,
  type PedidoEnvio,
} from '@/services/separacaoEnvio'

/**
 * Trevvo Móvel > Separação e envio
 * 1) lista de pedidos para embalar + leitura da etiqueta (chave da NF-e, envio ML...)
 * 2) separar itens (toque ou EAN do produto pela câmera)
 * 3) embalar e liberar (só com NF-e autorizada)
 * Nada aqui fatura, mexe no estoque ou envia para a Tray/marketplace.
 */

type Tela = 'lista' | 'pedido' | 'embalar'
type ModoCamera = 'etiqueta' | 'produto'

const msgErro = (err: unknown) => {
  const e = err as { response?: { message?: string }; message?: string }
  return e?.response?.message || e?.message || 'Tente novamente.'
}

const dataCurta = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '')
  return m ? `${m[3]}/${m[2]}` : ''
}

const hojeIso = () => {
  const d = new Date()
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function BadgeCanal({ canal }: { canal: string }) {
  const c = canal.toUpperCase()
  let cls = 'bg-blue-100 text-blue-800'
  let txt = canal || 'Site'
  if (c.includes('MERCADO')) {
    cls = 'bg-yellow-300 text-yellow-950'
    txt = 'ML'
  } else if (c.includes('SHOPEE')) {
    cls = 'bg-orange-500 text-white'
    txt = 'SHOPEE'
  } else if (c.includes('AMAZON')) {
    cls = 'bg-black text-white'
    txt = 'AMAZON'
  } else if (c.includes('TIKTOK')) {
    cls = 'bg-slate-800 text-white'
    txt = 'TIKTOK'
  }
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>
      {txt}
    </span>
  )
}

function BadgePrazo({ enviarAte }: { enviarAte: string }) {
  const d = (enviarAte || '').slice(0, 10)
  if (!d) return null
  const hoje = hojeIso()
  if (d < hoje)
    return (
      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
        atrasado
      </span>
    )
  if (d === hoje)
    return (
      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
        hoje
      </span>
    )
  return <span className="text-[11px] text-slate-500">{dataCurta(d)}</span>
}

export default function MovelEnvioPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { empresaAtiva } = useEmpresaAtiva()
  const empresaId = empresaAtiva?.id || ''
  const nomeUsuario = user?.name || 'Usuário'

  const [tela, setTela] = useState<Tela>('lista')
  const [lista, setLista] = useState<PedidoEnvio[]>([])
  const [carregandoLista, setCarregandoLista] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [procurando, setProcurando] = useState(false)
  const [opcoes, setOpcoes] = useState<PedidoEnvio[]>([])

  const [pedido, setPedido] = useState<PedidoEnvio | null>(null)
  const [itens, setItens] = useState<ItemEnvio[]>([])
  const [separados, setSeparados] = useState<Record<string, number>>({})
  const [carregandoPedido, setCarregandoPedido] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [conferencia, setConferencia] = useState({ caixa: false, etiqueta: false, danfe: false })
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null)

  const modoCameraRef = useRef<ModoCamera>('etiqueta')
  const [modoCamera, setModoCamera] = useState<ModoCamera>('etiqueta')
  const salvarTimer = useRef<number | null>(null)

  // ---------------- Lista ----------------
  const carregarLista = useCallback(async () => {
    if (!empresaId) return
    setCarregandoLista(true)
    try {
      setLista(await listarPedidosParaEmbalar(empresaId))
    } catch (err) {
      toast({
        title: 'Erro ao carregar pedidos',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setCarregandoLista(false)
    }
  }, [empresaId])

  useEffect(() => {
    void carregarLista()
  }, [carregarLista])

  // ---------------- Abrir pedido ----------------
  const abrirPedido = useCallback(async (p: PedidoEnvio) => {
    setCarregandoPedido(true)
    setOpcoes([])
    setAviso(null)
    setConferencia({ caixa: false, etiqueta: false, danfe: false })
    try {
      const [cab, its] = await Promise.all([carregarPedidoEnvio(p.id), itensDoPedido(p.id)])
      const atual = cab || p
      setPedido(atual)
      setItens(its)
      setSeparados({ ...(atual.separacao?.itens_separados || {}) })
      setTela('pedido')
    } catch (err) {
      toast({ title: 'Erro ao abrir o pedido', description: msgErro(err), variant: 'destructive' })
    } finally {
      setCarregandoPedido(false)
    }
  }, [])

  const procurar = useCallback(
    async (valor: string) => {
      const v = valor.trim()
      if (!v || !empresaId) return
      setProcurando(true)
      setOpcoes([])
      try {
        const achados = await procurarPedidoEnvio(empresaId, v)
        if (achados.length === 0) {
          toast({
            title: 'Nenhum pedido encontrado',
            description: /^\d{44}$/.test(v.replace(/\s/g, ''))
              ? 'Essa nota não foi emitida pelo Trevvo nesta empresa.'
              : 'Bipe a chave da NF-e do DANFE simplificado ou digite o nº do pedido.',
            variant: 'destructive',
          })
        } else if (achados.length === 1) {
          setCodigo('')
          await abrirPedido(achados[0])
        } else {
          setOpcoes(achados)
        }
      } catch (err) {
        toast({ title: 'Erro ao procurar', description: msgErro(err), variant: 'destructive' })
      } finally {
        setProcurando(false)
      }
    },
    [empresaId, abrirPedido],
  )

  // ---------------- Separação ----------------
  const totalItens = itens.length
  const itensCompletos = useMemo(
    () => itens.filter((it) => (separados[it.id] || 0) >= it.quantidade).length,
    [itens, separados],
  )
  const tudoSeparado = totalItens > 0 && itensCompletos === totalItens
  const faturado = pedido?.nota?.status === 'Autorizada'
  const jaEmbalado = pedido?.separacao?.status === 'Embalado'

  const gravarSeparados = useCallback(
    (novo: Record<string, number>) => {
      if (!pedido || !empresaId) return
      if (salvarTimer.current) window.clearTimeout(salvarTimer.current)
      salvarTimer.current = window.setTimeout(async () => {
        try {
          const salvo = await salvarSeparacao(empresaId, pedido.id, pedido.separacao, {
            itens_separados: novo,
            separado_por: nomeUsuario,
            ...(pedido.separacao?.status ? {} : { status: 'Em separação' as const }),
          })
          setPedido((p) => (p ? { ...p, separacao: salvo } : p))
        } catch (err) {
          toast({
            title: 'Não foi possível salvar a separação',
            description: msgErro(err),
            variant: 'destructive',
          })
        }
      }, 500)
    },
    [pedido, empresaId, nomeUsuario],
  )

  const alternarItem = (it: ItemEnvio) => {
    if (jaEmbalado) return
    const atual = separados[it.id] || 0
    const novo = { ...separados, [it.id]: atual >= it.quantidade ? 0 : it.quantidade }
    setSeparados(novo)
    gravarSeparados(novo)
  }

  const conferirEan = (ean: string) => {
    const v = ean.trim()
    const candidatos = itens.filter((it) => it.gtin && it.gtin === v)
    const it = candidatos.find((x) => (separados[x.id] || 0) < x.quantidade) || candidatos[0]
    if (!it) {
      setAviso({ tipo: 'erro', texto: `Produto ${v} NÃO é deste pedido.` })
      if (navigator.vibrate) navigator.vibrate([200, 100, 200])
      return
    }
    const atual = separados[it.id] || 0
    if (atual >= it.quantidade) {
      setAviso({ tipo: 'erro', texto: `${it.descricao}: já separou ${it.quantidade}.` })
      return
    }
    const novo = { ...separados, [it.id]: atual + 1 }
    setSeparados(novo)
    gravarSeparados(novo)
    setAviso({
      tipo: 'ok',
      texto: `${it.descricao}: ${atual + 1} de ${it.quantidade}`,
    })
  }

  // ---------------- Câmera ----------------
  const camera = useCameraLeitor({
    aoLer: (lido) => {
      if (modoCameraRef.current === 'produto') {
        conferirEan(lido)
        // continua lendo o próximo produto
        window.setTimeout(() => void camera.iniciar(), 700)
      } else {
        setCodigo(lido)
        void procurar(lido)
      }
    },
  })

  const abrirCamera = (modo: ModoCamera) => {
    modoCameraRef.current = modo
    setModoCamera(modo)
    void camera.iniciar()
  }

  useEffect(() => {
    camera.parar()
    // ao trocar de tela, desliga a câmera
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tela])

  // ---------------- Embalar ----------------
  const embalar = async () => {
    if (!pedido || !empresaId) return
    setSalvando(true)
    try {
      await salvarSeparacao(empresaId, pedido.id, pedido.separacao, {
        status: 'Embalado',
        itens_separados: separados,
        embalado_em: new Date().toISOString(),
        embalado_por: nomeUsuario,
      })
      toast({ title: `Pedido nº ${pedido.numero} embalado e liberado para entrega` })
      setPedido(null)
      setTela('lista')
      void carregarLista()
    } catch (err) {
      toast({
        title: 'Não foi possível concluir',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const reabrir = async () => {
    if (!pedido || !empresaId) return
    try {
      const salvo = await salvarSeparacao(empresaId, pedido.id, pedido.separacao, {
        status: 'Em separação',
        embalado_em: '',
        embalado_por: '',
      })
      setPedido({ ...pedido, separacao: salvo })
    } catch (err) {
      toast({
        title: 'Não foi possível reabrir',
        description: msgErro(err),
        variant: 'destructive',
      })
    }
  }

  const imprimirEtiqueta = async () => {
    if (!pedido) return
    try {
      const n = await imprimirDanfeEtiquetas([pedido.id])
      if (n === 0) toast({ title: 'Este pedido não tem NF-e autorizada no Trevvo' })
    } catch (err) {
      toast({
        title: 'Não foi possível gerar a etiqueta',
        description: msgErro(err),
        variant: 'destructive',
      })
    }
  }

  // ---------------- Render ----------------
  const blocoCamera = camera.ativa && (
    <div className="rounded-xl bg-slate-900 p-2">
      <div className="relative overflow-hidden rounded-lg bg-black">
        <video
          ref={camera.videoRef}
          className="aspect-[4/3] w-full bg-black object-cover"
          playsInline
          muted
          autoPlay
        />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-full px-6">
            <div className="relative h-16 w-full rounded-md border-2 border-green-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.3)]">
              <div className="absolute left-2 right-2 top-1/2 h-0.5 -translate-y-1/2 bg-red-500" />
            </div>
            <p className="mt-2 text-center text-xs font-medium text-white drop-shadow">
              {modoCamera === 'produto'
                ? 'Aponte para o código de barras (EAN) do produto'
                : 'Aponte para o código de barras da chave da NF-e ou do envio'}
            </p>
          </div>
        </div>
      </div>
      <Button variant="ghost" className="mt-1 h-10 w-full text-white" onClick={camera.parar}>
        Fechar câmera
      </Button>
    </div>
  )

  const avisoCamera = camera.aviso && (
    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
      {camera.aviso}
    </p>
  )

  if (tela === 'lista') {
    return (
      <div
        className="notranslate flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-slate-50"
        translate="no"
      >
        <main className="min-h-0 w-full min-w-0 flex-1 space-y-3 px-4 py-4">
          <div className="flex items-center justify-between">
            <button
              className="flex items-center gap-1 text-sm text-slate-600"
              onClick={() => navigate('/movel')}
            >
              <ArrowLeft className="h-4 w-4" /> Voltar
            </button>
            <p className="text-base font-bold text-slate-900">Separação e envio</p>
            <button
              className="text-slate-600"
              onClick={() => void carregarLista()}
              aria-label="Atualizar"
            >
              <RefreshCw className={`h-5 w-5 ${carregandoLista ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <Button className="h-14 w-full gap-2 text-base" onClick={() => abrirCamera('etiqueta')}>
            <Camera className="h-5 w-5" /> Bipar etiqueta
          </Button>
          {avisoCamera}
          {blocoCamera}

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void procurar(codigo)
            }}
          >
            <Input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="ou digite pedido, NF, envio, nº marketplace..."
              className="h-12 text-sm"
              inputMode="text"
            />
            <Button
              type="submit"
              variant="outline"
              className="h-12 w-12 shrink-0 p-0"
              disabled={procurando}
            >
              {procurando ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ScanBarcode className="h-5 w-5" />
              )}
            </Button>
          </form>

          {opcoes.length > 1 && (
            <div className="space-y-2 rounded-xl border-2 border-blue-200 bg-blue-50 p-2">
              <p className="text-xs font-bold text-blue-900">{opcoes.length} pedidos encontrados</p>
              {opcoes.map((p) => (
                <CartaoPedido key={p.id} p={p} onClick={() => void abrirPedido(p)} />
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Para embalar
            </p>
            <p className="text-[11px] text-slate-500">{lista.length} pedidos</p>
          </div>
          {carregandoLista && lista.length === 0 && (
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          )}
          {!carregandoLista && lista.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500">Nenhum pedido para embalar.</p>
          )}
          <div className="space-y-2 pb-6">
            {lista.map((p) => (
              <CartaoPedido key={p.id} p={p} onClick={() => void abrirPedido(p)} />
            ))}
          </div>
          {carregandoPedido && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20">
              <Loader2 className="h-8 w-8 animate-spin text-white" />
            </div>
          )}
        </main>
      </div>
    )
  }

  if (!pedido) return null

  const cabecalho = (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <p className="text-sm font-bold text-slate-900">
        nº {pedido.numero} · {pedido.cliente}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
        <BadgeCanal canal={pedido.canal} />
        {pedido.pedido_marketplace && <span>{pedido.pedido_marketplace}</span>}
        {pedido.enviar_ate && <span>· até {dataCurta(pedido.enviar_ate)}</span>}
      </div>
      <div className="mt-1.5">
        {faturado ? (
          <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">
            NF-e {pedido.nota?.numero} série {pedido.nota?.serie} autorizada
          </span>
        ) : (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
            Sem NF-e autorizada: pode separar, embalar só depois de faturar
          </span>
        )}
      </div>
      {jaEmbalado && (
        <div className="mt-2 rounded-lg bg-slate-100 p-2 text-xs text-slate-700">
          Já embalado por {pedido.separacao?.embalado_por || '-'}
          {pedido.separacao?.embalado_em
            ? ` em ${new Date(pedido.separacao.embalado_em).toLocaleString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}`
            : ''}
          .{' '}
          <button className="font-bold text-blue-700 underline" onClick={() => void reabrir()}>
            Reabrir separação
          </button>
        </div>
      )}
    </div>
  )

  if (tela === 'pedido') {
    return (
      <div
        className="notranslate flex min-h-0 w-full min-w-0 flex-1 flex-col bg-slate-50"
        translate="no"
      >
        <main className="min-h-0 w-full min-w-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 py-4">
          <button
            className="flex items-center gap-1 text-sm text-slate-600"
            onClick={() => {
              setTela('lista')
              void carregarLista()
            }}
          >
            <ArrowLeft className="h-4 w-4" /> Pedidos
          </button>
          {cabecalho}

          <p className="pt-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Itens · {itensCompletos} de {totalItens} separados
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full bg-green-600 transition-all"
              style={{ width: `${totalItens ? (itensCompletos / totalItens) * 100 : 0}%` }}
            />
          </div>

          {aviso && (
            <p
              className={`rounded-lg px-3 py-2 text-sm font-bold ${
                aviso.tipo === 'ok' ? 'bg-green-100 text-green-800' : 'bg-red-600 text-white'
              }`}
            >
              {aviso.texto}
            </p>
          )}

          {itens.map((it) => {
            const sep = separados[it.id] || 0
            const ok = sep >= it.quantidade
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => alternarItem(it)}
                className={`flex w-full items-center gap-2.5 rounded-xl border-2 p-2 text-left ${
                  ok ? 'border-green-300 bg-green-50' : 'border-slate-200 bg-white'
                }`}
              >
                {it.fotoUrl ? (
                  <img
                    src={it.fotoUrl}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                    <Package className="h-5 w-5 text-slate-400" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[13px] font-bold leading-tight text-slate-900">
                    {it.descricao}
                  </p>
                  {it.marca && (
                    <p className="mt-0.5 text-[12px] font-semibold uppercase leading-tight text-blue-700">
                      {it.marca}
                    </p>
                  )}
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {it.codigo && `#${it.codigo}`}
                    {it.gtin && (
                      <span className="font-mono text-slate-700">
                        {it.codigo ? ' · ' : ''}EAN {it.gtin}
                      </span>
                    )}
                    {it.localizacao && ` · Local ${it.localizacao}`}
                    {!ok && sep > 0 && ` · ${sep} de ${it.quantidade}`}
                  </p>
                </div>
                <div className="min-w-[36px] text-center text-lg font-extrabold text-slate-900">
                  {it.quantidade.toLocaleString('pt-BR')}
                  <span className="block text-[9px] font-normal text-slate-500">{it.unidade}</span>
                </div>
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 ${
                    ok ? 'border-green-600 bg-green-600' : 'border-slate-400'
                  }`}
                >
                  {ok && <Check className="h-5 w-5 text-white" />}
                </div>
              </button>
            )
          })}

          {!jaEmbalado && (
            <Button
              variant="outline"
              className="h-12 w-full gap-2"
              onClick={() => abrirCamera('produto')}
            >
              <Camera className="h-4 w-4" /> Bipar produto (EAN) para conferir
            </Button>
          )}
          {avisoCamera}
          {blocoCamera}
        </main>
        {!jaEmbalado && (
          <div className="border-t border-slate-200 bg-white p-3">
            <Button
              className="h-14 w-full text-base"
              disabled={!tudoSeparado}
              onClick={() => setTela('embalar')}
            >
              {tudoSeparado
                ? 'Embalar'
                : `Embalar (falta ${totalItens - itensCompletos} ${
                    totalItens - itensCompletos === 1 ? 'item' : 'itens'
                  })`}
            </Button>
          </div>
        )}
      </div>
    )
  }

  // tela === 'embalar'
  const podeLiberar = faturado && conferencia.caixa && conferencia.etiqueta && conferencia.danfe
  const itemConferencia = (chave: keyof typeof conferencia, texto: string) => (
    <button
      key={chave}
      type="button"
      onClick={() => setConferencia((c) => ({ ...c, [chave]: !c[chave] }))}
      className="flex w-full items-center gap-3 rounded-xl border-2 border-slate-200 bg-white p-3 text-left text-sm text-slate-900"
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 ${
          conferencia[chave] ? 'border-green-600 bg-green-600' : 'border-slate-400'
        }`}
      >
        {conferencia[chave] && <Check className="h-5 w-5 text-white" />}
      </div>
      {texto}
    </button>
  )

  return (
    <div
      className="notranslate flex min-h-0 w-full min-w-0 flex-1 flex-col bg-slate-50"
      translate="no"
    >
      <main className="min-h-0 w-full min-w-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-4">
        <button
          className="flex items-center gap-1 text-sm text-slate-600"
          onClick={() => setTela('pedido')}
        >
          <ArrowLeft className="h-4 w-4" /> Itens
        </button>
        {cabecalho}
        <div className="flex flex-col items-center py-2">
          <PackageCheck className="h-12 w-12 text-green-600" />
          <p className="mt-1 text-base font-bold text-slate-900">Todos os itens separados</p>
        </div>
        {itemConferencia('caixa', 'Produtos na caixa e caixa fechada')}
        {itemConferencia('etiqueta', 'Etiqueta do marketplace colada')}
        {itemConferencia('danfe', 'DANFE simplificado junto (Amazon: imprimir o nosso)')}
        {faturado && (
          <Button
            variant="outline"
            className="h-12 w-full gap-2"
            onClick={() => void imprimirEtiqueta()}
          >
            <Printer className="h-4 w-4" /> Imprimir DANFE etiqueta 10x15
          </Button>
        )}
        {!faturado && (
          <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
            Este pedido ainda não tem NF-e autorizada. Fature o pedido e volte aqui para liberar. A
            separação fica salva.
          </p>
        )}
      </main>
      <div className="space-y-1 border-t border-slate-200 bg-white p-3">
        <Button
          className="h-14 w-full gap-2 bg-green-600 text-base hover:bg-green-700"
          disabled={!podeLiberar || salvando}
          onClick={() => void embalar()}
        >
          {salvando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
          Embalado, liberar para entrega
        </Button>
        <p className="text-center text-[11px] text-slate-500">
          Grava quem embalou e a hora. O pedido sai da lista.
        </p>
      </div>
    </div>
  )
}

function CartaoPedido({ p, onClick }: { p: PedidoEnvio; onClick: () => void }) {
  const faturado = p.nota?.status === 'Autorizada'
  const sep = p.separacao?.status === 'Em separação'
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-xl border border-slate-200 bg-white p-3 text-left ${
        faturado ? '' : 'opacity-70'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[13px] font-bold text-slate-900">
          nº {p.numero} · {p.cliente}
        </p>
        <BadgePrazo enviarAte={p.enviar_ate} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
        <BadgeCanal canal={p.canal} />
        {faturado ? (
          <span>NF-e {p.nota?.numero}</span>
        ) : (
          <span className="font-bold text-amber-700">sem nota</span>
        )}
        <span>
          · {p.qtd_itens} {p.qtd_itens === 1 ? 'item' : 'itens'}
        </span>
        {sep && <span className="font-bold text-blue-700">· em separação</span>}
      </div>
    </button>
  )
}
