import React, { useEffect, useMemo, useRef, useState } from 'react'
import { FileCheck2, Loader2, RefreshCw, Save, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import { useAssinanteId } from '@/hooks/useAssinanteId'
import { listarFormasPagamento, type FormaPagamento } from '@/services/formasPagamento'
import { listarIntermediadores, type Intermediador } from '@/services/intermediadores'
import { finalizarVenda } from '@/services/vendas'
import { consultarSituacaoNFe, emitirNFeVenda } from '@/services/fiscalIntegracao'
import { registrarPendencia, resolverPendencias } from '@/services/integracaoPendencias'
import { pedidosQueNaoPodemFaturar } from '@/services/tray'
import { carregarComposicoes } from '@/services/kits'

/** Canal vendido no site próprio (Loja virtual): NF-e sem intermediador (indIntermed 0). */
const SEM_INTERMEDIADOR = 'proprio'

/**
 * Faturamento em lote dos pedidos importados da Tray.
 *
 * 1. Por canal (Mercado Livre, Shopee, Amazon...) o usuário diz uma vez qual forma de
 *    pagamento usar (com a operadora = o marketplace, a conta a receber fica contra ele e
 *    vence no prazo de repasse da forma), o intermediador, o identificador do vendedor e
 *    a modalidade de frete.
 * 2. Marca os pedidos (atalho: atrasados e de hoje) e fatura: para cada um, finaliza a
 *    venda (baixa estoque e gera a conta a receber) e emite a NF-e (presença 2 Internet,
 *    intermediador de terceiro, pedido do marketplace e envio nas informações complementares).
 * 3. Pedidos já finalizados cuja NF-e não saiu aparecem de novo para tentar só a nota.
 * Trava: pedido em aberto só é faturado se TODOS os produtos (que controlam estoque) têm saldo
 * positivo e >= quantidade do pedido na empresa; senão fica de fora com "Estoque insuficiente".
 *
 * Nada é enviado para a Tray nem para os marketplaces.
 */

interface Props {
  empresaId: string
}

interface PedidoFat {
  id: string
  numero: number
  status: string
  valor_total: number
  canal_externo: string
  pedido_externo_id: string
  pedido_marketplace: string
  envio_marketplace: string
  rastreio_marketplace: string
  enviar_ate: string
  documento_fiscal_status: string
  cliente_nome: string
  cliente_doc: string
  data_emissao: string
  entrega_resumo: string
  entrega_completo: string
}

interface ConfigCanal {
  id?: string
  canal: string
  forma_pagamento_id: string
  intermediador_id: string
  identificador_intermediador: string
  modalidade_frete: string
}

interface Resultado {
  id: string
  numero: number
  canal: string
  ok: boolean
  texto: string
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
const fmtDoc = (d: string) => {
  const n = (d || '').replace(/\D/g, '')
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return d || '-'
}
const semAcento = (v: string) =>
  (v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const soAlfaNum = (v: string) => (v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase()
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))
const msgErro = (err: unknown) => {
  const e = err as { response?: { message?: string }; message?: string }
  return e?.response?.message || e?.message || 'Erro desconhecido.'
}
const nomeCanal = (c: string) => (c || '').trim() || 'Sem canal'

const GRUPOS = ['Atrasados', 'Hoje', 'Amanhã', 'Próximos dias', 'Sem data'] as const
const grupoDe = (p: PedidoFat): (typeof GRUPOS)[number] => {
  const d = (p.enviar_ate || '').slice(0, 10)
  if (!d) return 'Sem data'
  if (d < hojeLocal(0)) return 'Atrasados'
  if (d === hojeLocal(0)) return 'Hoje'
  if (d === hojeLocal(1)) return 'Amanhã'
  return 'Próximos dias'
}

const MODALIDADES = [
  { v: '0', t: '0 - Por conta do remetente (CIF)' },
  { v: '1', t: '1 - Por conta do destinatário (FOB)' },
  { v: '2', t: '2 - Por conta de terceiros' },
  { v: '9', t: '9 - Sem frete' },
]

const selectCls = 'h-8 w-full rounded-md border border-input bg-background px-2 text-xs'

export const FaturarPedidosTray: React.FC<Props> = ({ empresaId }) => {
  const assinanteId = useAssinanteId()
  const [carregando, setCarregando] = useState(false)
  const [pedidos, setPedidos] = useState<PedidoFat[]>([])
  const [configs, setConfigs] = useState<Record<string, ConfigCanal>>({})
  const [formas, setFormas] = useState<FormaPagamento[]>([])
  const [intermediadores, setIntermediadores] = useState<Intermediador[]>([])
  const [salvandoCanal, setSalvandoCanal] = useState('')
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [filtro, setFiltro] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [rodando, setRodando] = useState(false)
  const [progresso, setProgresso] = useState('')
  const [resultados, setResultados] = useState<Resultado[]>([])
  const pararRef = useRef(false)
  const montadoRef = useRef(true)

  useEffect(() => {
    montadoRef.current = true
    return () => {
      montadoRef.current = false
      pararRef.current = true
    }
  }, [])

  const carregar = async () => {
    setCarregando(true)
    try {
      const [recs, cfgs, fps, ints] = await Promise.all([
        pb.collection('vendas').getFullList<
          PedidoFat & {
            entrega_logradouro?: string
            entrega_numero?: string
            entrega_complemento?: string
            entrega_bairro?: string
            entrega_municipio?: string
            entrega_uf?: string
            entrega_cep?: string
            expand?: { cliente_id?: { nome_razao_social?: string; cpf_cnpj?: string } }
          }
        >({
          filter:
            `empresa_id = '${empresaId}' && origem_externa = 'tray' && ativo = true && ` +
            `(status = 'Pedido em aberto' || (status = 'Finalizada' && ` +
            `documento_fiscal_status != 'Autorizada' && documento_fiscal_status != 'Cancelada'))`,
          fields:
            'id,numero,status,valor_total,canal_externo,pedido_externo_id,pedido_marketplace,envio_marketplace,rastreio_marketplace,enviar_ate,documento_fiscal_status,data_emissao,entrega_logradouro,entrega_numero,entrega_complemento,entrega_bairro,entrega_municipio,entrega_uf,entrega_cep,expand.cliente_id.nome_razao_social,expand.cliente_id.cpf_cnpj',
          expand: 'cliente_id',
          sort: 'enviar_ate,numero',
          batch: 500,
          requestKey: null,
        }),
        pb.collection('tray_canais_faturamento').getFullList<ConfigCanal>({
          filter: `empresa_id = '${empresaId}'`,
          requestKey: null,
        }),
        listarFormasPagamento({ situacao: 'ativos', assinante_id: assinanteId || undefined }),
        listarIntermediadores(true),
      ])
      setPedidos(
        recs.map((r) => ({
          id: r.id,
          numero: r.numero,
          status: r.status,
          valor_total: r.valor_total,
          canal_externo: r.canal_externo || '',
          pedido_externo_id: r.pedido_externo_id || '',
          pedido_marketplace: r.pedido_marketplace || '',
          envio_marketplace: r.envio_marketplace || '',
          rastreio_marketplace: r.rastreio_marketplace || '',
          enviar_ate: r.enviar_ate || '',
          documento_fiscal_status: r.documento_fiscal_status || '',
          cliente_nome: r.expand?.cliente_id?.nome_razao_social || '-',
          cliente_doc: r.expand?.cliente_id?.cpf_cnpj || '',
          data_emissao: r.data_emissao || '',
          entrega_resumo: r.entrega_logradouro
            ? `${r.entrega_municipio || ''}/${r.entrega_uf || ''}`
            : '',
          entrega_completo: r.entrega_logradouro
            ? [
                `${r.entrega_logradouro}, ${r.entrega_numero || 'S/N'}`,
                r.entrega_complemento,
                r.entrega_bairro,
                `${r.entrega_municipio || ''}/${r.entrega_uf || ''}`,
                r.entrega_cep ? `CEP ${r.entrega_cep}` : '',
              ]
                .filter(Boolean)
                .join(' - ')
            : '',
        })),
      )
      const mapa: Record<string, ConfigCanal> = {}
      for (const c of cfgs) {
        mapa[c.canal] = {
          id: c.id,
          canal: c.canal,
          forma_pagamento_id: c.forma_pagamento_id || '',
          intermediador_id: c.intermediador_id || '',
          identificador_intermediador: c.identificador_intermediador || '',
          modalidade_frete: c.modalidade_frete || '0',
        }
      }
      setConfigs(mapa)
      setFormas(fps)
      setIntermediadores(ints)
    } catch (err) {
      toast({
        title: 'Não foi possível ler os pedidos a faturar',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId, assinanteId])

  const canais = useMemo(() => {
    const s = new Set<string>()
    for (const p of pedidos) s.add(nomeCanal(p.canal_externo))
    return Array.from(s).sort()
  }, [pedidos])

  const cfgDo = (canal: string): ConfigCanal =>
    configs[canal] || {
      canal,
      forma_pagamento_id: '',
      intermediador_id: '',
      identificador_intermediador: '',
      modalidade_frete: '0',
    }

  const alterarCfg = (canal: string, campo: keyof ConfigCanal, valor: string) =>
    setConfigs((m) => ({ ...m, [canal]: { ...cfgDo(canal), [campo]: valor } }))

  const salvarCfg = async (canal: string) => {
    const c = cfgDo(canal)
    setSalvandoCanal(canal)
    try {
      const dados = {
        forma_pagamento_id: c.forma_pagamento_id,
        intermediador_id: c.intermediador_id,
        identificador_intermediador: c.identificador_intermediador.trim(),
        modalidade_frete: c.modalidade_frete || '0',
      }
      const rec = c.id
        ? await pb.collection('tray_canais_faturamento').update<ConfigCanal>(c.id, dados)
        : await pb.collection('tray_canais_faturamento').create<ConfigCanal>({
            ...dados,
            canal,
            empresa_id: empresaId,
            assinante_id: assinanteId,
          })
      setConfigs((m) => ({ ...m, [canal]: { ...c, id: rec.id } }))
      toast({ title: `Configuração do canal ${canal} salva` })
    } catch (err) {
      toast({ title: 'Não foi possível salvar', description: msgErro(err), variant: 'destructive' })
    } finally {
      setSalvandoCanal('')
    }
  }

  const problemaCanal = (canal: string): string => {
    const c = configs[canal]
    if (!c || !c.id) return 'configure e salve o canal'
    if (!c.forma_pagamento_id) return 'falta a forma de pagamento'
    if (!c.intermediador_id) return 'falta o intermediador (ou "Sem intermediador")'
    return ''
  }

  const alternar = (id: string) =>
    setMarcados((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const marcarVencidos = () =>
    setMarcados(
      new Set(pedidos.filter((p) => ['Atrasados', 'Hoje'].includes(grupoDe(p))).map((p) => p.id)),
    )

  const visiveis = useMemo(() => {
    const f = filtro.trim()
    if (!f) return pedidos
    const fa = soAlfaNum(f)
    const fl = semAcento(f)
    return pedidos.filter(
      (p) =>
        semAcento(p.cliente_nome).includes(fl) ||
        semAcento(nomeCanal(p.canal_externo)).includes(fl) ||
        (fa !== '' &&
          [
            p.cliente_doc,
            p.pedido_externo_id,
            p.pedido_marketplace,
            p.envio_marketplace,
            p.rastreio_marketplace,
            String(p.numero),
          ].some((v) => soAlfaNum(v).includes(fa))),
    )
  }, [pedidos, filtro])

  const listaMarcada = pedidos.filter((p) => marcados.has(p.id))
  const totalMarcado = listaMarcada.reduce((s, p) => s + (p.valor_total || 0), 0)

  const infoExtra = (p: PedidoFat) => {
    const partes: string[] = []
    if (p.pedido_marketplace)
      partes.push(`Pedido ${nomeCanal(p.canal_externo)}: ${p.pedido_marketplace}`)
    if (p.envio_marketplace) partes.push(`Envio: ${p.envio_marketplace}`)
    if (p.pedido_externo_id) partes.push(`Pedido Tray: ${p.pedido_externo_id}`)
    return partes.join(' - ')
  }

  const faturar = async () => {
    setConfirmar(false)
    pararRef.current = false
    setRodando(true)
    setResultados([])
    const lista = [...listaMarcada]
    const novos: Resultado[] = []
    const registrar = (r: Resultado) => {
      novos.push(r)
      if (montadoRef.current) setResultados([...novos])
      // Guarda o problema (ou resolve o anterior) para aparecer no status do pedido.
      const etapaNfe =
        /NF-e/.test(r.texto) &&
        !/^Canal |^Estoque|^Não foi possível conferir|^Não finalizou/.test(r.texto)
      if (r.ok) {
        void resolverPendencias({ empresa_id: empresaId, venda_id: r.id }, ['faturamento', 'nfe'])
      } else {
        void registrarPendencia({
          empresa_id: empresaId,
          etapa: etapaNfe ? 'nfe' : 'faturamento',
          venda_id: r.id,
          venda_numero: r.numero,
          canal: r.canal,
          mensagem: r.texto,
        })
      }
    }
    // Devolve '' se há estoque para todos os itens; senão, a lista do que falta.
    // Lê o saldo na hora (cada pedido faturado antes já baixou o estoque).
    const faltaDeEstoque = async (vendaId: string): Promise<string> => {
      const itens = await pb.collection('vendas_itens').getFullList<{
        produto_id: string
        quantidade: number
        descricao?: string
        expand?: {
          produto_id?: {
            codigo?: string
            descricao?: string
            controla_estoque?: boolean
            tipo?: string
          }
        }
      }>({
        filter: `venda_id = '${vendaId}'`,
        expand: 'produto_id',
        fields:
          'produto_id,quantidade,descricao,expand.produto_id.codigo,expand.produto_id.descricao,expand.produto_id.controla_estoque,expand.produto_id.tipo',
        requestKey: null,
      })
      const porProduto: Record<string, { qtd: number; nome: string }> = {}
      // Kit: confere o saldo dos itens da composição (qtd do kit x qtd do item)
      const composicoes = await carregarComposicoes(
        itens.filter((it) => it.expand?.produto_id?.tipo === 'Kit').map((it) => it.produto_id),
      )
      for (const it of itens) {
        const prod = it.expand?.produto_id
        if (prod?.tipo === 'Kit') {
          const comp = composicoes.get(it.produto_id) || []
          if (comp.length === 0) {
            porProduto[`kit_${it.produto_id}`] = {
              qtd: Number(it.quantidade) || 1,
              nome: `kit ${prod.codigo || ''} sem composição`,
            }
            continue
          }
          for (const c of comp) {
            if (!c.controla_estoque) continue
            if (!porProduto[c.produto_item_id]) {
              porProduto[c.produto_item_id] = {
                qtd: 0,
                nome: `${c.codigo ? c.codigo + ' ' : ''}${c.descricao || ''}`.trim(),
              }
            }
            porProduto[c.produto_item_id].qtd += (Number(it.quantidade) || 0) * c.quantidade
          }
          continue
        }
        if (!it.produto_id || prod?.controla_estoque === false) continue
        const nome =
          `${prod?.codigo ? prod.codigo + ' ' : ''}${prod?.descricao || it.descricao || ''}`.trim()
        if (!porProduto[it.produto_id]) porProduto[it.produto_id] = { qtd: 0, nome }
        porProduto[it.produto_id].qtd += Number(it.quantidade) || 0
      }
      const ids = Object.keys(porProduto)
      if (ids.length === 0) return ''
      const saldos = await pb.collection('estoque_saldos').getFullList<{
        produto_id: string
        quantidade: number
      }>({
        filter: `empresa_id = '${empresaId}' && (${ids.map((id) => `produto_id = '${id}'`).join(' || ')})`,
        fields: 'produto_id,quantidade',
        requestKey: null,
      })
      const saldoDe: Record<string, number> = {}
      for (const sd of saldos)
        saldoDe[sd.produto_id] = (saldoDe[sd.produto_id] || 0) + (Number(sd.quantidade) || 0)
      const faltas: string[] = []
      for (const id of ids) {
        const saldo = saldoDe[id] || 0
        const qtd = porProduto[id].qtd
        if (saldo <= 0 || qtd > saldo) {
          faltas.push(`${porProduto[id].nome} (estoque ${saldo}, pedido ${qtd})`)
        }
      }
      return faltas.join('; ')
    }

    const aguardando: { p: PedidoFat; docId?: string }[] = []

    // Antes de faturar: o pedido ainda está "A enviar" na Tray? (e não cancelado no ML)
    if (montadoRef.current) setProgresso('Conferindo a situação dos pedidos na Tray e no ML...')
    const bloqueados = await pedidosQueNaoPodemFaturar(
      empresaId,
      lista.filter((p) => p.status === 'Pedido em aberto'),
    )

    for (let i = 0; i < lista.length; i++) {
      if (pararRef.current) break
      const p = lista[i]
      const canal = nomeCanal(p.canal_externo)
      const base = { id: p.id, numero: p.numero, canal }
      if (bloqueados[p.id]) {
        registrar({
          ...base,
          ok: false,
          texto: `Não faturado: ${bloqueados[p.id]}. Confira e cancele o pedido no Trevvo.`,
        })
        continue
      }
      const prob = problemaCanal(canal)
      if (prob) {
        registrar({ ...base, ok: false, texto: `Canal ${canal}: ${prob}.` })
        continue
      }
      const cfg = configs[canal]
      if (montadoRef.current) setProgresso(`Pedido ${i + 1} de ${lista.length} (nº ${p.numero})`)

      if (p.status === 'Pedido em aberto') {
        // Trava de segurança: não fatura se algum produto do pedido estiver com estoque
        // zerado/negativo ou com saldo menor que a quantidade vendida (soma por produto).
        try {
          const falta = await faltaDeEstoque(p.id)
          if (falta) {
            registrar({ ...base, ok: false, texto: `Estoque insuficiente: ${falta}` })
            continue
          }
        } catch (err) {
          registrar({
            ...base,
            ok: false,
            texto: `Não foi possível conferir o estoque: ${msgErro(err)}`,
          })
          continue
        }
        try {
          await finalizarVenda({
            venda_id: p.id,
            pagamentos: [
              {
                forma_pagamento_id: cfg.forma_pagamento_id,
                valor: Math.round((p.valor_total || 0) * 100) / 100,
              },
            ],
          })
        } catch (err) {
          registrar({ ...base, ok: false, texto: `Não finalizou: ${msgErro(err)}` })
          continue
        }
      }

      try {
        const r = await emitirNFeVenda({
          venda_id: p.id,
          presenca_comprador: '2',
          modalidade_frete: Number(cfg.modalidade_frete || '0'),
          ...(cfg.intermediador_id === SEM_INTERMEDIADOR
            ? { tipo_intermediador: 'proprio' as const }
            : {
                tipo_intermediador: 'terceiro' as const,
                intermediador_id: cfg.intermediador_id,
                identificador_intermediador: cfg.identificador_intermediador || undefined,
              }),
          informacoes_complementares_extra: infoExtra(p),
        })
        if (r.status === 'Autorizada' || r.ja_autorizada) {
          registrar({ ...base, ok: true, texto: 'NF-e autorizada.' })
        } else if (r.status === 'Rejeitada' || r.status === 'Denegada' || r.sucesso === false) {
          const pend = r.pendencias && r.pendencias.length ? ` ${r.pendencias.join(' ')}` : ''
          registrar({
            ...base,
            ok: false,
            texto: `Venda finalizada, NF-e não saiu: ${r.message || r.status || ''}${pend}`,
          })
        } else {
          aguardando.push({ p, docId: r.documento_id })
        }
      } catch (err) {
        registrar({ ...base, ok: false, texto: `Venda finalizada, NF-e não saiu: ${msgErro(err)}` })
      }
    }

    // Acompanha as notas em processamento (até ~45 s no total).
    for (let t = 0; t < 15 && aguardando.length > 0; t++) {
      if (montadoRef.current) setProgresso(`Consultando ${aguardando.length} NF-e na SEFAZ...`)
      await espera(3000)
      for (let k = aguardando.length - 1; k >= 0; k--) {
        const { p, docId } = aguardando[k]
        try {
          const s = await consultarSituacaoNFe({ documento_id: docId, venda_id: p.id })
          if (s.status === 'Processando') continue
          aguardando.splice(k, 1)
          registrar({
            id: p.id,
            numero: p.numero,
            canal: nomeCanal(p.canal_externo),
            ok: s.status === 'Autorizada',
            texto:
              s.status === 'Autorizada'
                ? `NF-e nº ${s.numero || ''} autorizada.`
                : `NF-e ${s.status}: ${(s as { mensagem?: string }).mensagem || ''}`,
          })
        } catch {
          /* tenta de novo na próxima volta */
        }
      }
    }
    for (const { p } of aguardando) {
      registrar({
        id: p.id,
        numero: p.numero,
        canal: nomeCanal(p.canal_externo),
        ok: false,
        texto: 'NF-e ainda em processamento. Confira no Monitor fiscal.',
      })
    }

    if (montadoRef.current) {
      setProgresso('')
      setRodando(false)
      setMarcados(new Set())
      const ok = novos.filter((r) => r.ok).length
      toast({
        title: `Faturamento concluído: ${ok} de ${lista.length} com NF-e autorizada`,
        description: pararRef.current ? 'Interrompido pelo usuário.' : undefined,
      })
      void carregar()
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileCheck2 className="h-4 w-4 text-emerald-600" />
          Pedidos a faturar (Tray)
        </CardTitle>
        <CardDescription className="text-xs">
          Finaliza os pedidos marcados (baixa o estoque e gera a conta a receber contra o
          marketplace) e emite a NF-e de cada um. Nada é enviado para a Tray nem para o marketplace.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void carregar()}
            disabled={carregando || rodando}
          >
            {carregando ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 h-3 w-3" />
            )}
            Atualizar
          </Button>
          <span className="text-slate-500">{pedidos.length} pedido(s) a faturar</span>
        </div>

        {canais.length > 0 && (
          <div className="space-y-2">
            <div className="font-medium">Como faturar cada canal</div>
            {canais.map((canal) => {
              const c = cfgDo(canal)
              const forma = formas.find((f) => f.id === c.forma_pagamento_id)
              return (
                <div key={canal} className="rounded-md border p-2">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="font-semibold">{canal}</span>
                    {problemaCanal(canal) ? (
                      <Badge variant="destructive" className="text-[10px]">
                        {problemaCanal(canal)}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        pronto
                      </Badge>
                    )}
                  </div>
                  <div className="grid gap-2 md:grid-cols-5">
                    <label className="space-y-1">
                      <span className="text-slate-500">Forma de pagamento</span>
                      <select
                        className={selectCls}
                        value={c.forma_pagamento_id}
                        onChange={(e) => alterarCfg(canal, 'forma_pagamento_id', e.target.value)}
                      >
                        <option value="">Selecione</option>
                        {formas.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.descricao} (tPag {f.codigo_tpag})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500">Intermediador (NF-e)</span>
                      <select
                        className={selectCls}
                        value={c.intermediador_id}
                        onChange={(e) => alterarCfg(canal, 'intermediador_id', e.target.value)}
                      >
                        <option value="">Selecione</option>
                        <option value={SEM_INTERMEDIADOR}>Sem intermediador (site próprio)</option>
                        {intermediadores.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nome}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500">Seu usuário no marketplace</span>
                      <Input
                        className="h-8 text-xs"
                        value={c.identificador_intermediador}
                        maxLength={60}
                        placeholder="ex.: nome da loja"
                        onChange={(e) =>
                          alterarCfg(canal, 'identificador_intermediador', e.target.value)
                        }
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500">Frete</span>
                      <select
                        className={selectCls}
                        value={c.modalidade_frete}
                        onChange={(e) => alterarCfg(canal, 'modalidade_frete', e.target.value)}
                      >
                        {MODALIDADES.map((m) => (
                          <option key={m.v} value={m.v}>
                            {m.t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="flex items-end">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={salvandoCanal === canal || rodando}
                        onClick={() => void salvarCfg(canal)}
                      >
                        {salvandoCanal === canal ? (
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        ) : (
                          <Save className="mr-1 h-3 w-3" />
                        )}
                        Salvar
                      </Button>
                    </div>
                  </div>
                  {forma && (
                    <div className="mt-1 text-slate-500">
                      Conta a receber contra:{' '}
                      <b>
                        {forma.expand?.operadora_cliente_id?.nome_razao_social ||
                          'o cliente do pedido (forma sem operadora)'}
                      </b>
                      , vencimento em {forma.dias_para_recebimento || 0} dia(s).
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {pedidos.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={marcarVencidos} disabled={rodando}>
                Marcar atrasados e de hoje
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setMarcados(new Set(visiveis.map((p) => p.id)))}
                disabled={rodando}
              >
                Marcar todos
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setMarcados(new Set())}
                disabled={rodando}
              >
                Desmarcar
              </Button>
              <span className="text-slate-500">
                {listaMarcada.length} marcado(s), {fmt(totalMarcado)}
              </span>
              {!rodando ? (
                <Button
                  size="sm"
                  disabled={listaMarcada.length === 0}
                  onClick={() => setConfirmar(true)}
                >
                  <FileCheck2 className="mr-1 h-3 w-3" />
                  Faturar marcados
                </Button>
              ) : (
                <Button size="sm" variant="destructive" onClick={() => (pararRef.current = true)}>
                  <Square className="mr-1 h-3 w-3" />
                  Parar
                </Button>
              )}
              {progresso && (
                <span className="flex items-center gap-1 text-blue-700">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {progresso}
                </span>
              )}
            </div>

            <Input
              className="h-8 max-w-md text-xs"
              placeholder="Filtrar por cliente, CPF/CNPJ, pedido Tray, pedido marketplace, envio ou canal"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
            />
            {filtro && (
              <div className="text-slate-500">
                {visiveis.length} de {pedidos.length} pedido(s) no filtro
              </div>
            )}
            <div className="max-h-96 overflow-auto rounded-md border">
              <table className="w-full">
                <thead className="sticky top-0 bg-slate-50 text-left">
                  <tr>
                    <th className="p-1" />
                    <th className="p-1">Nº</th>
                    <th className="p-1">Enviar até</th>
                    <th className="p-1">Canal</th>
                    <th className="p-1">Data pedido</th>
                    <th className="p-1">Pedido Tray</th>
                    <th className="p-1">Pedido marketplace</th>
                    <th className="p-1">Cliente</th>
                    <th className="p-1">CPF/CNPJ</th>
                    <th className="p-1">Entrega (vai na NF-e)</th>
                    <th className="p-1 text-right">Total</th>
                    <th className="p-1">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((p) => (
                    <tr key={p.id} className="border-t">
                      <td className="p-1">
                        <input
                          type="checkbox"
                          checked={marcados.has(p.id)}
                          disabled={rodando}
                          onChange={() => alternar(p.id)}
                        />
                      </td>
                      <td className="p-1">{p.numero}</td>
                      <td className="p-1">
                        {p.enviar_ate ? dataBr(p.enviar_ate) : '-'}{' '}
                        <span className="text-slate-400">{grupoDe(p)}</span>
                      </td>
                      <td className="p-1">{nomeCanal(p.canal_externo)}</td>
                      <td className="p-1">{dataBr(p.data_emissao)}</td>
                      <td className="p-1">{p.pedido_externo_id}</td>
                      <td className="p-1">{p.pedido_marketplace}</td>
                      <td className="p-1">{p.cliente_nome}</td>
                      <td className="p-1 whitespace-nowrap">{fmtDoc(p.cliente_doc)}</td>
                      <td
                        className="p-1 whitespace-nowrap"
                        title={
                          p.entrega_completo || 'Pedido sem endereço próprio: usa o do cadastro'
                        }
                      >
                        {p.entrega_resumo || <span className="text-slate-400">do cadastro</span>}
                      </td>
                      <td className="p-1 text-right">{fmt(p.valor_total || 0)}</td>
                      <td className="p-1">
                        {p.status === 'Pedido em aberto'
                          ? 'Em aberto'
                          : `Finalizada, NF-e ${p.documento_fiscal_status || 'não emitida'}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {resultados.length > 0 && (
          <div className="space-y-1">
            <div className="font-medium">Resultado</div>
            {resultados.map((r) => (
              <div key={r.id} className={r.ok ? 'text-emerald-700' : 'text-red-700'}>
                Pedido nº {r.numero} ({r.canal}): {r.texto}
              </div>
            ))}
            <div className="text-slate-500">
              Os XMLs das notas saem em Fiscal &gt; Exportar XMLs (por período).
            </div>
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Faturar {listaMarcada.length} pedido(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Para cada pedido o Trevvo finaliza a venda (baixa o estoque e gera a conta a receber)
              e emite a NF-e. Total {fmt(totalMarcado)}. Uma NF-e autorizada só pode ser cancelada
              em até 24 horas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void faturar()}>Faturar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

export default FaturarPedidosTray
