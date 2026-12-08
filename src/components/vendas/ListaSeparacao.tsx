import React, { useMemo, useState } from 'react'
import { ClipboardList, Loader2, Printer, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { Separacao, salvarSeparacao, separacoesDasVendas } from '@/services/separacaoEnvio'

/**
 * Lista de separação dos pedidos de marketplace / site (Vendas > Separação de pedidos).
 * Soma os produtos dos pedidos vindos de fora (qualquer origem_externa: Tray hoje, e os
 * marketplaces diretos quando importarem pedidos) para separar enquanto o marketplace não
 * libera a etiqueta. Opcionalmente inclui os pedidos em aberto.
 * "Separado" é gravado em vendas_separacao, o mesmo controle do Trevvo Móvel (Separação e
 * envio): todos os itens com a quantidade cheia em itens_separados. Não altera venda,
 * estoque nem nota.
 */

interface Props {
  empresaId: string
}

interface Pedido {
  id: string
  numero: number
  status: string
  canal: string
  pedido_marketplace: string
  enviar_ate: string
  cliente: string
}

interface Item {
  id: string
  venda_id: string
  produto_id: string
  descricao: string
  unidade: string
  quantidade: number
  codigo: string
  ean: string
  localizacao: string
}

const dataBr = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '')
  return m ? `${m[3]}/${m[2]}` : '-'
}
const esc = (v: string) =>
  String(v ?? '').replace(/[&<>"]/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;',
  )
const qtd = (n: number) => n.toLocaleString('pt-BR')
const msgErro = (err: unknown) => (err instanceof Error ? err.message : 'Tente novamente.')

/** Pedido separado = embalado, ou todos os itens com a quantidade cheia separada. */
const estaSeparado = (sep: Separacao | undefined, itensDoPedido: Item[]) => {
  if (!sep) return false
  if (sep.status === 'Embalado') return true
  if (itensDoPedido.length === 0) return false
  const feitos = sep.itens_separados || {}
  return itensDoPedido.every((it) => (Number(feitos[it.id]) || 0) >= it.quantidade)
}

const ListaSeparacao: React.FC<Props> = ({ empresaId }) => {
  const { user } = useAuth()
  const nomeUsuario = user?.name || 'Usuário'
  const [dias, setDias] = useState(7)
  const [incluirAbertos, setIncluirAbertos] = useState(false)
  const [canal, setCanal] = useState('')
  const [modo, setModo] = useState<'produto' | 'pedido'>('produto')
  const [carregando, setCarregando] = useState(false)
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [itens, setItens] = useState<Item[]>([])
  const [separacoes, setSeparacoes] = useState<Record<string, Separacao>>({})
  const [salvando, setSalvando] = useState<Record<string, boolean>>({})
  const [mostrarSeparados, setMostrarSeparados] = useState(false)
  const [carregado, setCarregado] = useState(false)

  const carregar = async () => {
    setCarregando(true)
    try {
      const d = new Date()
      d.setDate(d.getDate() - Math.max(0, dias || 0))
      const desde = d.toISOString().slice(0, 10)
      const statusFiltro = incluirAbertos
        ? `((status = 'Finalizada' && documento_fiscal_status = 'Autorizada') || status = 'Pedido em aberto')`
        : `status = 'Finalizada' && documento_fiscal_status = 'Autorizada'`
      const recs = await pb.collection('vendas').getFullList<{
        id: string
        numero: number
        status: string
        origem_externa: string
        canal_externo: string
        pedido_marketplace: string
        enviar_ate: string
        expand?: { cliente_id?: { nome_razao_social?: string } }
      }>({
        filter: `empresa_id = '${empresaId}' && origem_externa != '' && ativo = true && data_emissao >= '${desde}' && ${statusFiltro}`,
        fields:
          'id,numero,status,origem_externa,canal_externo,pedido_marketplace,enviar_ate,expand.cliente_id.nome_razao_social',
        expand: 'cliente_id',
        sort: 'enviar_ate,numero',
        batch: 500,
        requestKey: null,
      })
      const peds: Pedido[] = recs.map((r) => ({
        id: r.id,
        numero: r.numero,
        status: r.status,
        canal: (r.canal_externo || '').trim() || (r.origem_externa || '').toUpperCase() || 'LOJA',
        pedido_marketplace: r.pedido_marketplace || '',
        enviar_ate: r.enviar_ate || '',
        cliente: r.expand?.cliente_id?.nome_razao_social || '-',
      }))
      const its: Item[] = []
      for (let i = 0; i < peds.length; i += 40) {
        const lote = peds.slice(i, i + 40)
        const filtro = lote.map((p) => `venda_id = '${p.id}'`).join(' || ')
        const rs = await pb.collection('vendas_itens').getFullList<{
          id: string
          venda_id: string
          produto_id: string
          descricao: string
          unidade: string
          quantidade: number
          quantidade_devolvida?: number
          expand?: { produto_id?: { codigo?: number; gtin?: string; localizacao?: string } }
        }>({
          filter: `ativo = true && (${filtro})`,
          fields:
            'id,venda_id,produto_id,descricao,unidade,quantidade,quantidade_devolvida,expand.produto_id.codigo,expand.produto_id.gtin,expand.produto_id.localizacao',
          expand: 'produto_id',
          sort: 'item',
          batch: 500,
          requestKey: null,
        })
        for (const r of rs) {
          const q = Math.max(0, (Number(r.quantidade) || 0) - (Number(r.quantidade_devolvida) || 0))
          if (q <= 0) continue
          its.push({
            id: r.id,
            venda_id: r.venda_id,
            produto_id: r.produto_id,
            descricao: r.descricao,
            unidade: r.unidade || '',
            quantidade: q,
            codigo: String(r.expand?.produto_id?.codigo ?? ''),
            ean: r.expand?.produto_id?.gtin || '',
            localizacao: r.expand?.produto_id?.localizacao || '',
          })
        }
      }
      const seps = await separacoesDasVendas(peds.map((p) => p.id))
      setPedidos(peds)
      setItens(its)
      setSeparacoes(seps)
      setCarregado(true)
    } catch (err) {
      toast({
        title: 'Não foi possível montar a lista de separação',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  const itensPorPedido = useMemo(() => {
    const m: Record<string, Item[]> = {}
    for (const it of itens) {
      if (!m[it.venda_id]) m[it.venda_id] = []
      m[it.venda_id].push(it)
    }
    return m
  }, [itens])

  const separados = useMemo(() => {
    const m: Record<string, boolean> = {}
    for (const p of pedidos) m[p.id] = estaSeparado(separacoes[p.id], itensPorPedido[p.id] || [])
    return m
  }, [pedidos, separacoes, itensPorPedido])

  const canais = useMemo(() => Array.from(new Set(pedidos.map((p) => p.canal))).sort(), [pedidos])

  const pedidosVisiveis = useMemo(
    () =>
      pedidos.filter(
        (p) => (!canal || p.canal === canal) && (mostrarSeparados || !separados[p.id]),
      ),
    [pedidos, canal, separados, mostrarSeparados],
  )

  const porProduto = useMemo(() => {
    const ids = new Set(pedidosVisiveis.map((p) => p.id))
    const m: Record<
      string,
      {
        chave: string
        descricao: string
        codigo: string
        ean: string
        unidade: string
        localizacao: string
        quantidade: number
        pedidos: Set<number>
      }
    > = {}
    const numeroDe: Record<string, number> = {}
    for (const p of pedidosVisiveis) numeroDe[p.id] = p.numero
    for (const it of itens) {
      if (!ids.has(it.venda_id)) continue
      const chave = it.produto_id || it.descricao
      if (!m[chave]) {
        m[chave] = {
          chave,
          descricao: it.descricao,
          codigo: it.codigo,
          ean: it.ean,
          unidade: it.unidade,
          localizacao: it.localizacao,
          quantidade: 0,
          pedidos: new Set<number>(),
        }
      }
      m[chave].quantidade += it.quantidade
      m[chave].pedidos.add(numeroDe[it.venda_id])
    }
    return Object.values(m).sort(
      (a, b) =>
        (a.localizacao || 'zzz').localeCompare(b.localizacao || 'zzz') ||
        a.descricao.localeCompare(b.descricao),
    )
  }, [itens, pedidosVisiveis])

  const totalUnidades = porProduto.reduce((s, p) => s + p.quantidade, 0)

  const marcarSeparado = async (id: string, v: boolean) => {
    const atual = separacoes[id] || null
    if (!v && atual?.status === 'Embalado') {
      toast({
        title: 'Pedido já embalado',
        description: 'Para voltar, desfaça o "Embalado" em Separação e envio (celular).',
        variant: 'destructive',
      })
      return
    }
    const cheio: Record<string, number> = {}
    if (v) for (const it of itensPorPedido[id] || []) cheio[it.id] = it.quantidade
    setSalvando((s) => ({ ...s, [id]: true }))
    try {
      const salvo = await salvarSeparacao(empresaId, id, atual, {
        itens_separados: cheio,
        separado_por: v ? nomeUsuario : '',
        ...(atual?.status ? {} : { status: 'Em separação' as const }),
      })
      setSeparacoes((s) => ({ ...s, [id]: salvo }))
    } catch (err) {
      toast({
        title: 'Não foi possível salvar a separação',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando((s) => {
        const n = { ...s }
        delete n[id]
        return n
      })
    }
  }

  const imprimir = () => {
    const titulo = `Lista de separação · ${new Date().toLocaleString('pt-BR')}${canal ? ` · ${canal}` : ''}`
    let corpo = ''
    if (modo === 'produto') {
      corpo =
        '<table><thead><tr><th>✓</th><th>Qtd</th><th>Produto</th><th>Código</th><th>EAN</th><th>Local</th><th>Pedidos</th></tr></thead><tbody>' +
        porProduto
          .map(
            (p) =>
              `<tr><td class="box"></td><td class="q">${qtd(p.quantidade)} ${esc(p.unidade)}</td><td>${esc(p.descricao)}</td><td>${esc(p.codigo)}</td><td>${esc(p.ean)}</td><td>${esc(p.localizacao)}</td><td>${Array.from(
                p.pedidos,
              )
                .sort((a, b) => a - b)
                .join(', ')}</td></tr>`,
          )
          .join('') +
        '</tbody></table>'
    } else {
      corpo = pedidosVisiveis
        .map(
          (p) =>
            `<div class="ped"><b>nº ${p.numero}</b> · ${esc(p.canal)} ${esc(p.pedido_marketplace)} · ${esc(p.cliente)}${p.enviar_ate ? ` · enviar até ${dataBr(p.enviar_ate)}` : ''}${p.status !== 'Finalizada' ? ' · <i>sem nota</i>' : ''}<table><tbody>` +
            (itensPorPedido[p.id] || [])
              .map(
                (it) =>
                  `<tr><td class="box"></td><td class="q">${qtd(it.quantidade)} ${esc(it.unidade)}</td><td>${esc(it.descricao)}</td><td>${esc(it.codigo)}</td><td>${esc(it.localizacao)}</td></tr>`,
              )
              .join('') +
            '</tbody></table></div>',
        )
        .join('')
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
      body{font-family:Arial,sans-serif;font-size:12px;margin:12px;color:#000}
      h1{font-size:15px;margin:0 0 8px}
      table{border-collapse:collapse;width:100%;margin:4px 0 10px}
      th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}
      td.q{font-weight:bold;white-space:nowrap;font-size:14px}
      td.box{width:18px}
      .ped{page-break-inside:avoid;margin-bottom:6px}
    </style></head><body><h1>${esc(titulo)}</h1>
    <div>${pedidosVisiveis.length} pedidos · ${qtd(totalUnidades)} unidades</div>${corpo}</body></html>`
    const w = window.open('', '_blank')
    if (!w) {
      toast({
        title: 'O navegador bloqueou a janela de impressão',
        description: 'Permita pop-ups para este site e tente de novo.',
        variant: 'destructive',
      })
      return
    }
    w.document.write(html)
    w.document.close()
    w.focus()
    setTimeout(() => w.print(), 300)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="h-4 w-4 text-blue-600" />
          Lista de separação
        </CardTitle>
        <CardDescription className="text-xs">
          Soma os produtos dos pedidos dos marketplaces e do site faturados no Trevvo, para separar
          e embalar enquanto o marketplace não libera a etiqueta. Em "Por pedido", marque "separado"
          para tirar o pedido da lista. A marcação fica salva no Trevvo e aparece também no celular
          (Separação e envio). Não altera a venda, o estoque nem a nota.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span>Pedidos dos últimos</span>
          <Input
            type="number"
            min={0}
            className="h-8 w-[70px] text-xs"
            value={dias}
            onChange={(e) => setDias(Number(e.target.value))}
          />
          <span>dias</span>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={incluirAbertos}
              onChange={(e) => setIncluirAbertos(e.target.checked)}
            />
            incluir pedidos em aberto (ainda sem nota)
          </label>
          <Button size="sm" onClick={() => void carregar()} disabled={carregando}>
            {carregando ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
            )}
            Montar lista
          </Button>
        </div>

        {carregado && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                value={canal}
                onChange={(e) => setCanal(e.target.value)}
              >
                <option value="">Todos os canais</option>
                {canais.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                value={modo}
                onChange={(e) => setModo(e.target.value as 'produto' | 'pedido')}
              >
                <option value="produto">Por produto (somado)</option>
                <option value="pedido">Por pedido</option>
              </select>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={mostrarSeparados}
                  onChange={(e) => setMostrarSeparados(e.target.checked)}
                />
                mostrar os já separados
              </label>
              <Button
                size="sm"
                variant="outline"
                onClick={imprimir}
                disabled={!pedidosVisiveis.length}
              >
                <Printer className="mr-1 h-3.5 w-3.5" />
                Imprimir
              </Button>
              <span className="text-slate-600">
                {pedidosVisiveis.length} pedidos · {porProduto.length} produtos ·{' '}
                {qtd(totalUnidades)} unidades
              </span>
            </div>

            {modo === 'produto' ? (
              <div className="max-h-[480px] overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left">
                    <tr>
                      <th className="p-2">Qtd</th>
                      <th className="p-2">Produto</th>
                      <th className="p-2">Código</th>
                      <th className="p-2">EAN</th>
                      <th className="p-2">Local</th>
                      <th className="p-2">Pedidos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {porProduto.map((p) => (
                      <tr key={p.chave} className="border-t">
                        <td className="whitespace-nowrap p-2 text-sm font-bold">
                          {qtd(p.quantidade)} {p.unidade}
                        </td>
                        <td className="p-2">{p.descricao}</td>
                        <td className="p-2">{p.codigo}</td>
                        <td className="p-2">{p.ean}</td>
                        <td className="p-2">{p.localizacao}</td>
                        <td className="p-2 text-slate-600">
                          {Array.from(p.pedidos)
                            .sort((a, b) => a - b)
                            .join(', ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="max-h-[480px] space-y-2 overflow-auto">
                {pedidosVisiveis.map((p) => (
                  <div key={p.id} className="rounded-md border p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1 font-semibold">
                        <input
                          type="checkbox"
                          checked={!!separados[p.id]}
                          disabled={!!salvando[p.id]}
                          onChange={(e) => void marcarSeparado(p.id, e.target.checked)}
                        />
                        separado
                      </label>
                      {separacoes[p.id]?.status === 'Embalado' && (
                        <Badge variant="outline" className="border-emerald-300 text-emerald-700">
                          embalado
                        </Badge>
                      )}
                      <span className="font-mono font-bold">nº {p.numero}</span>
                      <span>{p.cliente}</span>
                      <span className="text-slate-500">
                        {p.canal} {p.pedido_marketplace}
                        {p.enviar_ate ? ` · enviar até ${dataBr(p.enviar_ate)}` : ''}
                      </span>
                      {p.status !== 'Finalizada' && (
                        <Badge variant="outline" className="border-amber-300 text-amber-700">
                          sem nota
                        </Badge>
                      )}
                    </div>
                    {(itensPorPedido[p.id] || []).map((it, i) => (
                      <div key={i} className="ml-6 flex gap-2">
                        <span className="min-w-[56px] font-bold">
                          {qtd(it.quantidade)} {it.unidade}
                        </span>
                        <span>{it.descricao}</span>
                        <span className="text-slate-500">
                          #{it.codigo}
                          {it.localizacao ? ` · ${it.localizacao}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default ListaSeparacao
