import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FileUp, Loader2, Printer, RefreshCw, Search } from 'lucide-react'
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
import { imprimirDanfeEtiquetas } from '@/lib/danfeEtiqueta'
import { registrarPendencia, resolverPendencias } from '@/services/integracaoPendencias'
import {
  notasFiscaisTray,
  situacaoPedidosMarketplace,
  type ResultadoNotaTray,
  type SituacaoMarketplace,
} from '@/services/tray'

const semAcento = (v: string) =>
  (v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/**
 * Nota fiscal nos pedidos da Tray.
 *
 * - "Faturados no Trevvo": vendas Tray com NF-e autorizada. "Conferir na Tray" mostra se a nota
 *   já está no pedido; "Enviar notas marcadas" registra a NF-e no pedido da Tray (a Tray repassa
 *   ao marketplace e libera o envio). Nunca envia se o pedido já tem outra nota na Tray.
 * - "Em aberto": pedidos importados ainda não faturados. "Conferir na Tray" mostra se já existe
 *   nota no pedido (por exemplo, emitida pelo Uniplus): esses NÃO devem ser faturados de novo.
 *
 * Só "Enviar" grava na Tray, e sempre com confirmação.
 */

interface Props {
  empresaId: string
}

interface Linha {
  id: string
  numero: number
  canal: string
  pedido_tray: string
  pedido_marketplace: string
  cliente: string
  data: string
  total: number
}

type Lista = 'pendentes' | 'enviadas' | 'faturados' | 'abertos'

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '')
  return m ? `${m[3]}/${m[2]}` : '-'
}
const msgErro = (err: unknown) => {
  const e = err as { response?: { mensagem?: string; message?: string }; message?: string }
  return e?.response?.mensagem || e?.response?.message || e?.message || 'Erro desconhecido.'
}
const LOTE = 10

export const NotasFiscaisTray: React.FC<Props> = ({ empresaId }) => {
  const [lista, setLista] = useState<Lista>('pendentes')
  const [dias, setDias] = useState('15')
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [carregando, setCarregando] = useState(false)
  const [rodando, setRodando] = useState('')
  const [estado, setEstado] = useState<Record<string, ResultadoNotaTray>>({})
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [filtro, setFiltro] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [confirmarFora, setConfirmarFora] = useState(false)
  const [situacao, setSituacao] = useState<Record<string, SituacaoMarketplace>>({})
  const [colados, setColados] = useState('')
  const [formato, setFormato] = useState<'form' | 'form-invoice' | 'json'>('form')

  const carregar = useCallback(async () => {
    if (!empresaId) return
    setCarregando(true)
    setEstado({})
    setSituacao({})
    setMarcados(new Set())
    try {
      const n = Math.min(Math.max(parseInt(dias, 10) || 15, 1), 120)
      const d = new Date()
      d.setDate(d.getDate() - n)
      const desde = d.toISOString().slice(0, 10)
      const filtroStatus =
        lista !== 'abertos'
          ? `status = 'Finalizada' && documento_fiscal_status = 'Autorizada' && data_emissao >= '${desde}'`
          : `status = 'Pedido em aberto'`
      const recs = await pb.collection('vendas').getFullList<{
        id: string
        numero: number
        canal_externo: string
        pedido_externo_id: string
        pedido_marketplace: string
        data_emissao: string
        valor_total: number
        expand?: { cliente_id?: { nome_razao_social?: string } }
      }>({
        filter: `empresa_id = '${empresaId}' && origem_externa = 'tray' && ativo = true && ${filtroStatus}`,
        fields:
          'id,numero,canal_externo,pedido_externo_id,pedido_marketplace,data_emissao,valor_total,expand.cliente_id.nome_razao_social',
        expand: 'cliente_id',
        sort: '-numero',
        batch: 500,
        requestKey: null,
      })
      // Pendentes / já enviadas: separa pelo registro de envio da nota (tray_envios_log, gravado
      // ao enviar e ao conferir uma nota que já estava na Tray).
      const enviadas = new Set<string>()
      if (lista === 'pendentes' || lista === 'enviadas') {
        const ids = recs.map((r) => r.id)
        for (let i = 0; i < ids.length; i += 40) {
          const lote = ids.slice(i, i + 40)
          const logs = await pb.collection('tray_envios_log').getFullList<{ produto_id: string }>({
            filter:
              `empresa_id = '${empresaId}' && tipo = 'nota_fiscal' && sucesso = true && (` +
              lote.map((id) => `produto_id = '${id}'`).join(' || ') +
              ')',
            fields: 'produto_id',
            requestKey: null,
          })
          for (const l of logs) enviadas.add(l.produto_id)
        }
      }
      const filtradas =
        lista === 'pendentes'
          ? recs.filter((r) => !enviadas.has(r.id))
          : lista === 'enviadas'
            ? recs.filter((r) => enviadas.has(r.id))
            : recs
      setLinhas(
        filtradas.map((r) => ({
          id: r.id,
          numero: r.numero,
          canal: (r.canal_externo || '').trim() || 'Sem canal',
          pedido_tray: r.pedido_externo_id || '',
          pedido_marketplace: r.pedido_marketplace || '',
          cliente: r.expand?.cliente_id?.nome_razao_social || '-',
          data: r.data_emissao || '',
          total: Number(r.valor_total) || 0,
        })),
      )
    } catch (err) {
      toast({
        title: 'Erro ao carregar pedidos',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [empresaId, lista, dias])

  useEffect(() => {
    carregar()
  }, [carregar])

  const visiveis = useMemo(() => {
    const f = semAcento(filtro.trim())
    if (!f) return linhas
    return linhas.filter(
      (l) =>
        semAcento(l.cliente).includes(f) ||
        semAcento(l.canal).includes(f) ||
        l.pedido_tray.includes(f) ||
        String(l.numero) === f,
    )
  }, [linhas, filtro])

  const executar = async (acao: 'consultar' | 'enviar', ids: string[]) => {
    if (ids.length === 0) return
    const prontos = new Set<string>()
    try {
      for (let i = 0; i < ids.length; i += LOTE) {
        const parte = ids.slice(i, i + LOTE)
        setRodando(
          `${acao === 'enviar' ? 'Enviando' : 'Conferindo'} ${Math.min(i + LOTE, ids.length)} de ${ids.length}...`,
        )
        try {
          const r = await notasFiscaisTray(empresaId, acao, parte, formato)
          for (const res of r.resultados || []) {
            const naTray =
              res.ok && (res.enviada || !!res.enviada_pelo_trevvo_em || res.notas_tray?.length > 0)
            if (res.ok && (res.enviada || !!res.enviada_pelo_trevvo_em)) prontos.add(res.venda_id)
            // Pendência "envio da nota": abre quando o envio falha, resolve quando a nota está na Tray.
            if (naTray) {
              void resolverPendencias({ empresa_id: empresaId, venda_id: res.venda_id }, [
                'envio_nota',
              ])
            } else if (acao === 'enviar' && !res.ok) {
              void registrarPendencia({
                empresa_id: empresaId,
                etapa: 'envio_nota',
                venda_id: res.venda_id,
                venda_numero: res.numero,
                pedido_externo_id: res.pedido_tray,
                mensagem: res.mensagem || 'A Tray não aceitou a nota.',
              })
            }
          }
          setEstado((ant) => {
            const novo = { ...ant }
            for (const res of r.resultados || []) {
              novo[res.venda_id] = res
            }
            return novo
          })
        } catch (err) {
          const msg = msgErro(err)
          if (acao === 'enviar') {
            for (const id of parte) {
              void registrarPendencia({
                empresa_id: empresaId,
                etapa: 'envio_nota',
                venda_id: id,
                mensagem: msg,
              })
            }
          }
          setEstado((ant) => {
            const novo = { ...ant }
            for (const id of parte) {
              novo[id] = {
                venda_id: id,
                numero: 0,
                pedido_tray: '',
                ok: false,
                enviada: false,
                mensagem: msg,
                notas_tray: [],
              }
            }
            return novo
          })
        }
      }
    } finally {
      setRodando('')
    }
    // Lista "ainda não enviada": tira da tela os que a conferência ou o envio confirmaram na Tray.
    if (lista === 'pendentes' && prontos.size) {
      setLinhas((ls) => ls.filter((l) => !prontos.has(l.id)))
    }
    if (acao === 'enviar') {
      setMarcados(new Set())
      toast({
        title: 'Envio de notas para a Tray concluído',
        description: 'Veja a coluna "Nota na Tray" de cada pedido.',
      })
    }
  }

  const consultarMarketplace = async (ids: string[]) => {
    try {
      for (let i = 0; i < ids.length; i += LOTE) {
        const parte = ids.slice(i, i + LOTE)
        setRodando(
          `Consultando o Mercado Livre e a Amazon ${Math.min(i + LOTE, ids.length)} de ${ids.length}...`,
        )
        try {
          const r = await situacaoPedidosMarketplace(empresaId, 'consultar', parte)
          setSituacao((ant) => {
            const novo = { ...ant }
            for (const x of r.resultados || []) {
              // Linhas de outros marketplaces: mantém o resultado da comparação com a lista colada.
              const naoMl =
                (x.canal || '').indexOf('MERCADO') < 0 && (x.canal || '').indexOf('AMAZON') < 0
              if (naoMl && novo[x.venda_id]) continue
              novo[x.venda_id] = x
            }
            return novo
          })
        } catch (err) {
          const msg = msgErro(err)
          setSituacao((ant) => {
            const novo = { ...ant }
            for (const id of parte)
              novo[id] = { venda_id: id, numero: 0, conclusao: 'indefinido', detalhe: msg }
            return novo
          })
        }
      }
    } finally {
      setRodando('')
    }
  }

  const marcarFora = async (idsMarcados: string[]) => {
    let ok = 0
    const falhas: string[] = []
    // Trava: sem a nota conferida na Tray, o pedido não sai do Trevvo
    const ids = idsMarcados.filter((id) => temNotaNaTray(id))
    const barrados = idsMarcados.filter((id) => !temNotaNaTray(id))
    for (const id of barrados) {
      const l = linhas.find((x) => x.id === id)
      falhas.push(`nº ${l?.numero ?? '?'}: sem nota na Tray (clique "Conferir na Tray" antes)`)
    }
    try {
      for (let i = 0; i < ids.length; i += LOTE) {
        const parte = ids.slice(i, i + LOTE)
        setRodando(`Marcando ${Math.min(i + LOTE, ids.length)} de ${ids.length}...`)
        try {
          const r = await situacaoPedidosMarketplace(empresaId, 'marcar_fora', parte)
          for (const x of r.resultados || []) {
            if (x.ok) ok++
            else falhas.push(`nº ${x.numero}: ${x.mensagem || ''}`)
          }
        } catch (err) {
          falhas.push(msgErro(err))
        }
      }
    } finally {
      setRodando('')
    }
    toast({
      title: `${ok} pedido(s) marcados como faturados fora do Trevvo`,
      description: falhas.length
        ? falhas.slice(0, 5).join(' | ')
        : 'Eles saíram de "Pedidos a faturar".',
      variant: falhas.length ? 'destructive' : undefined,
    })
    await carregar()
  }

  // Compara com a lista colada de pedidos que o marketplace mostra "aguardando nota fiscal".
  // Só julga o marketplace que tem ao menos um número na lista (Amazon 000-0000000-0000000,
  // Shopee 6 dígitos + 8 letras/números, Mercado Livre 10 a 20 dígitos).
  const tipoCodigo = (cod: string) => {
    const c = (cod || '').trim().toUpperCase()
    if (/^\d{3}-?\d{7}-?\d{7}$/.test(c)) return 'amazon'
    if (/^\d{6}[A-Z0-9]{8}$/.test(c) && /[A-Z]/.test(c)) return 'shopee'
    if (/^\d{10,20}$/.test(c)) return 'ml'
    return ''
  }
  const compararColados = () => {
    const lista = colados
      .split(/[\s,;]+/)
      .map((x) => x.trim().toUpperCase())
      .filter((x) => x && !x.startsWith('#'))
    const conj = new Set(lista.map((x) => x.replace(/[^0-9A-Z]/g, '')))
    const tipos = new Set(lista.map(tipoCodigo).filter(Boolean))
    if (tipos.size === 0) {
      toast({
        title: 'Nenhum número de pedido reconhecido na lista colada.',
        variant: 'destructive',
      })
      return
    }
    const nomes: Record<string, string> = {
      amazon: 'Amazon',
      shopee: 'Shopee',
      ml: 'Mercado Livre',
    }
    setSituacao((ant) => {
      const novo = { ...ant }
      for (const l of linhas) {
        const tipo = tipoCodigo(l.pedido_marketplace)
        if (!tipo || !tipos.has(tipo)) continue
        const cod = l.pedido_marketplace.toUpperCase().replace(/[^0-9A-Z]/g, '')
        if (conj.has(cod)) {
          novo[l.id] = {
            venda_id: l.id,
            numero: l.numero,
            conclusao: 'pendente',
            detalhe: `Aguardando NF na ${nomes[tipo]} (lista colada).`,
          }
        } else {
          // Não estar na lista do marketplace NÃO prova que foi faturado: a Shopee/ML só
          // mostram "aguardando NF" depois de liberar a etiqueta. Sem nota na Tray, o pedido
          // fica "a conferir" e não pode ser tirado do Trevvo (02/12: 5 pedidos Shopee
          // cancelados por engano assim).
          novo[l.id] = {
            venda_id: l.id,
            numero: l.numero,
            conclusao: 'a_conferir',
            detalhe: `Fora da lista colada da ${nomes[tipo]} (etiqueta ainda não liberada?). Só tire do Trevvo se a Tray mostrar a nota.`,
          }
        }
      }
      return novo
    })
    toast({
      title: 'Comparação feita',
      description: `Marketplaces na lista: ${Array.from(tipos)
        .map((t) => nomes[t])
        .join(', ')}. Veja a coluna Marketplace.`,
    })
  }

  // CSV da lista visível com a situação no marketplace (Excel abre com ;).
  const baixarCsv = () => {
    const esc = (v: string | number) => {
      const t = String(v ?? '')
      return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t
    }
    const situ = (id: string) => {
      const x = situacao[id]
      if (!x) return ['nao consultado', '']
      const c =
        x.conclusao === 'ja_tratado'
          ? 'JA TRATADO'
          : x.conclusao === 'pendente'
            ? 'PENDENTE'
            : 'INDEFINIDO'
      return [c, x.detalhe || '']
    }
    const linhasCsv = [
      [
        'Nº',
        'Data',
        'Canal',
        'Pedido Tray',
        'Pedido marketplace',
        'Cliente',
        'Total',
        'Situação',
        'Detalhe',
      ].join(';'),
      ...visiveis.map((l) => {
        const [c, d] = situ(l.id)
        return [
          l.numero,
          dataBr(l.data),
          l.canal,
          l.pedido_tray,
          l.pedido_marketplace,
          l.cliente,
          l.total.toFixed(2).replace('.', ','),
          c,
          d,
        ]
          .map(esc)
          .join(';')
      }),
    ]
    const blob = new Blob(['\ufeff' + linhasCsv.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `pedidos-tray-${lista}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  /** Só pode sair do Trevvo como "faturado fora" o pedido cuja nota a Tray mostra. */
  const temNotaNaTray = (id: string) => {
    const e = estado[id]
    return !!e && e.ok && e.notas_tray.length > 0
  }
  const jaTratados = visiveis.filter(
    (l) => situacao[l.id]?.conclusao === 'ja_tratado' && temNotaNaTray(l.id),
  )

  const celulaMarketplace = (l: Linha) => {
    const s = situacao[l.id]
    if (!s) return <span className="text-slate-400">não consultado</span>
    if (s.conclusao === 'ja_tratado')
      return <span className="font-semibold text-red-700">JÁ TRATADO: {s.detalhe}</span>
    if (s.conclusao === 'a_conferir')
      return <span className="font-semibold text-amber-700">A CONFERIR: {s.detalhe}</span>
    if (s.conclusao === 'pendente')
      return <span className="text-green-700">Pendente (pode faturar): {s.detalhe}</span>
    return <span className="text-slate-500">{s.detalhe || 'Indefinido'}</span>
  }

  const alternar = (id: string) =>
    setMarcados((ant) => {
      const novo = new Set(ant)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return novo
    })

  const semNotaNaTray = visiveis.filter((l) => {
    const e = estado[l.id]
    return e && e.ok && e.notas_tray.length === 0 && !e.enviada_pelo_trevvo_em
  })

  const celulaNota = (l: Linha) => {
    const e = estado[l.id]
    if (!e) return <span className="text-slate-400">não conferido</span>
    if (!e.ok) return <span className="text-red-700">{e.mensagem}</span>
    if (e.notas_tray.length === 0 && e.enviada_pelo_trevvo_em) {
      return (
        <span className="text-green-700">
          Enviada pelo Trevvo em {dataBr(e.enviada_pelo_trevvo_em)} (a Tray não devolve na leitura)
        </span>
      )
    }
    if (e.notas_tray.length === 0) {
      return lista !== 'abertos' ? (
        <Badge variant="outline" className="border-amber-500 text-amber-700">
          Sem nota na Tray
        </Badge>
      ) : (
        <span className="text-slate-600">Sem nota (pode faturar)</span>
      )
    }
    const n = e.notas_tray[0]
    return (
      <span className={lista === 'abertos' ? 'font-semibold text-red-700' : 'text-green-700'}>
        {lista === 'abertos' ? 'JÁ TEM NOTA na Tray: ' : e.enviada ? 'Enviada: ' : 'Na Tray: '}
        nº {n.numero}
        {n.serie ? ` série ${n.serie}` : ''}
        {n.data ? ` (${dataBr(n.data)})` : ''}
        {e.notas_tray.length > 1 ? ` +${e.notas_tray.length - 1}` : ''}
      </span>
    )
  }

  return (
    <Card className="notranslate" translate="no">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileUp className="h-4 w-4" />
          Nota fiscal nos pedidos da Tray
        </CardTitle>
        <CardDescription>
          A Tray só libera o envio (e repassa ao marketplace) quando o pedido tem a nota fiscal.
          Confira e envie aqui a NF-e dos pedidos faturados no Trevvo. Em "Em aberto", confira se um
          pedido já tem nota na Tray (por exemplo, emitida pelo Uniplus) antes de faturar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            value={lista}
            disabled={!!rodando}
            onChange={(e) => setLista(e.target.value as Lista)}
          >
            <option value="pendentes">Faturados, nota ainda não enviada à Tray</option>
            <option value="enviadas">Faturados, nota já enviada à Tray</option>
            <option value="faturados">Todos os faturados no Trevvo</option>
            <option value="abertos">Em aberto (ainda não faturados)</option>
          </select>
          {lista !== 'abertos' && (
            <label className="flex items-center gap-1">
              últimos
              <Input
                className="h-8 w-16 text-xs"
                value={dias}
                onChange={(e) => setDias(e.target.value.replace(/\D/g, ''))}
              />
              dias
            </label>
          )}
          <Button size="sm" variant="outline" onClick={carregar} disabled={carregando || !!rodando}>
            <RefreshCw className="mr-1 h-3 w-3" />
            Recarregar
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!!rodando || visiveis.length === 0}
            onClick={() =>
              executar(
                'consultar',
                visiveis.map((l) => l.id),
              )
            }
          >
            <Search className="mr-1 h-3 w-3" />
            Conferir na Tray ({visiveis.length})
          </Button>
          {lista === 'abertos' && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!!rodando || visiveis.length === 0}
                onClick={() => consultarMarketplace(visiveis.map((l) => l.id))}
              >
                <Search className="mr-1 h-3 w-3" />
                Conferir no Mercado Livre e na Amazon ({visiveis.length})
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={visiveis.length === 0}
                onClick={baixarCsv}
              >
                Baixar lista (CSV)
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!!rodando || jaTratados.length === 0}
                onClick={() => setMarcados(new Set(jaTratados.map((l) => l.id)))}
              >
                Marcar os já tratados ({jaTratados.length})
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={!!rodando || marcados.size === 0}
                onClick={() => setConfirmarFora(true)}
              >
                Tirar do Trevvo: faturado fora ({marcados.size})
              </Button>
            </>
          )}
          {lista !== 'abertos' && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!!rodando || semNotaNaTray.length === 0}
                onClick={() => setMarcados(new Set(semNotaNaTray.map((l) => l.id)))}
              >
                Marcar os sem nota na Tray ({semNotaNaTray.length})
              </Button>
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={formato}
                disabled={!!rodando}
                title="Formato do envio para a Tray (teste)"
                onChange={(e) => setFormato(e.target.value as 'form' | 'form-invoice' | 'json')}
              >
                <option value="form">Formato A (form)</option>
                <option value="form-invoice">Formato B (Invoice[])</option>
                <option value="json">Formato C (JSON)</option>
              </select>
              <Button
                size="sm"
                disabled={!!rodando || marcados.size === 0}
                onClick={() => setConfirmar(true)}
              >
                <FileUp className="mr-1 h-3 w-3" />
                Enviar notas marcadas ({marcados.size})
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={marcados.size === 0}
                onClick={async () => {
                  try {
                    const n = await imprimirDanfeEtiquetas(
                      linhas.filter((l) => marcados.has(l.id)).map((l) => l.id),
                    )
                    if (n === 0) toast({ title: 'Nenhuma NF-e autorizada nos marcados' })
                  } catch (err) {
                    toast({
                      title: 'Não foi possível gerar as etiquetas',
                      description: msgErro(err),
                      variant: 'destructive',
                    })
                  }
                }}
              >
                <Printer className="mr-1 h-3 w-3" />
                DANFE etiqueta 10x15 ({marcados.size})
              </Button>
            </>
          )}
          {rodando && (
            <span className="flex items-center gap-1 text-blue-700">
              <Loader2 className="h-3 w-3 animate-spin" />
              {rodando}
            </span>
          )}
        </div>

        {lista === 'abertos' && (
          <div className="space-y-1 rounded-md border border-dashed p-2">
            <div className="text-slate-600">
              Cole aqui os números dos pedidos que a Shopee, a Amazon ou o Mercado Livre mostram
              como <b>aguardando nota fiscal</b>. Pedidos do mesmo marketplace que estão em aberto
              no Trevvo e NÃO aparecem na lista ficam como "JÁ TRATADO".
            </div>
            <textarea
              className="h-20 w-full rounded-md border border-input bg-background p-1 font-mono text-[11px]"
              value={colados}
              onChange={(e) => setColados(e.target.value)}
              placeholder="701-2868410-5885045&#10;261201PCJ3HG9Q&#10;..."
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!!rodando || !colados.trim()}
              onClick={compararColados}
            >
              Comparar com a lista colada
            </Button>
          </div>
        )}

        <Input
          className="h-8 max-w-md text-xs"
          placeholder="Filtrar por cliente, canal, pedido Tray ou nº da venda"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />

        {carregando ? (
          <div className="flex items-center gap-2 text-slate-500">
            <Loader2 className="h-3 w-3 animate-spin" /> Carregando...
          </div>
        ) : visiveis.length === 0 ? (
          <div className="text-slate-500">Nenhum pedido nesta lista.</div>
        ) : (
          <div className="max-h-96 overflow-auto rounded-md border">
            <table className="w-full">
              <thead className="sticky top-0 bg-slate-50 text-left">
                <tr>
                  <th className="p-1">
                    <input
                      type="checkbox"
                      title="Marcar ou desmarcar todos da lista"
                      checked={visiveis.length > 0 && visiveis.every((l) => marcados.has(l.id))}
                      disabled={!!rodando || visiveis.length === 0}
                      onChange={(e) =>
                        setMarcados(
                          e.target.checked ? new Set(visiveis.map((l) => l.id)) : new Set(),
                        )
                      }
                    />
                  </th>
                  <th className="p-1">Nº</th>
                  <th className="p-1">Data</th>
                  <th className="p-1">Canal</th>
                  <th className="p-1">Pedido Tray</th>
                  <th className="p-1">Cliente</th>
                  <th className="p-1 text-right">Total</th>
                  <th className="p-1">Nota na Tray</th>
                  {lista === 'abertos' && <th className="p-1">Marketplace</th>}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="p-1">
                      <input
                        type="checkbox"
                        checked={marcados.has(l.id)}
                        disabled={!!rodando}
                        onChange={() => alternar(l.id)}
                      />
                    </td>
                    <td className="p-1">{l.numero}</td>
                    <td className="p-1">{dataBr(l.data)}</td>
                    <td className="p-1">{l.canal}</td>
                    <td className="p-1">{l.pedido_tray}</td>
                    <td className="p-1">{l.cliente}</td>
                    <td className="p-1 text-right">{fmt(l.total)}</td>
                    <td className="p-1">
                      {celulaNota(l)}
                      {estado[l.id]?.mensagem && estado[l.id]?.ok && (
                        <div className="text-slate-500">{estado[l.id]?.mensagem}</div>
                      )}
                      {estado[l.id]?.resposta_tray && (
                        <details>
                          <summary className="cursor-pointer text-slate-400">
                            resposta da Tray
                          </summary>
                          <div className="max-w-xl break-all font-mono text-[10px] text-slate-600">
                            {estado[l.id]?.resposta_tray}
                          </div>
                        </details>
                      )}
                    </td>
                    {lista === 'abertos' && <td className="p-1">{celulaMarketplace(l)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <AlertDialog open={confirmarFora} onOpenChange={setConfirmarFora}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Tirar {marcados.size} pedido(s) do Trevvo como "faturado fora"?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Use só para pedidos que já foram faturados pelo Uniplus. Só saem os pedidos cuja
                nota aparece na Tray ("Conferir na Tray"); os outros são recusados. Eles ficam como
                "Cancelada" no Trevvo, com a observação "Faturado fora do Trevvo (Uniplus)", saem de
                "Pedidos a faturar" e não voltam na próxima importação. Nada é alterado na Tray nem
                no marketplace. Pedidos com NF-e autorizada no Trevvo não são alterados.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmarFora(false)
                  const ids = Array.from(marcados)
                  setMarcados(new Set())
                  marcarFora(ids)
                }}
              >
                Tirar do Trevvo
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Enviar {marcados.size} nota(s) para a Tray?</AlertDialogTitle>
              <AlertDialogDescription>
                A NF-e autorizada de cada pedido marcado será registrada no pedido da Tray (chave,
                número, série, data e valor). A Tray repassa a nota ao marketplace. Pedidos que já
                têm nota na Tray são pulados.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmar(false)
                  executar('enviar', Array.from(marcados))
                }}
              >
                Enviar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  )
}

export default NotasFiscaisTray
