import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronUp, CloudDownload, FileText, RefreshCw, Search } from 'lucide-react'
import { abrirJanela, mostrarDanfe } from '@/lib/danfe'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { useToast } from '@/hooks/use-toast'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { usePermissoes } from '@/contexts/PermissoesContext'
import {
  ControleNfesRecebidas,
  NfeRecebida,
  StatusNfeRecebida,
  configurarNfesRecebidas,
  consultarNfesRecebidas,
  listarNfesRecebidas,
  obterXmlNfeRecebida,
  marcarNfeRecebida,
  obterControleNfesRecebidas,
  processarNfesRecebidasProntas,
  sincronizarNfesRecebidas,
} from '@/services/nfesRecebidas'

const COR_STATUS: Record<StatusNfeRecebida, string> = {
  'Aguardando XML': 'bg-amber-50 text-amber-700 border-amber-200',
  Pronta: 'bg-blue-50 text-blue-700 border-blue-200',
  Importando: 'bg-blue-50 text-blue-700 border-blue-200',
  Importada: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Ignorada: 'bg-slate-50 text-slate-600 border-slate-200',
  Cancelada: 'bg-red-50 text-red-700 border-red-200',
  Erro: 'bg-red-50 text-red-700 border-red-200',
}

function formatarData(iso?: string): string {
  if (!iso) return '-'
  const d = iso.slice(0, 10).split('-')
  return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : iso
}

function formatarDataHora(iso?: string): string {
  if (!iso) return '-'
  const d = new Date(iso)
  return isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR')
}

/**
 * Caixa de entrada das NF-e emitidas contra a empresa ativa (Focus NFe).
 * Ao abrir, importa sozinha as notas "Prontas" como notas de entrada "Em conferência".
 */
export const NfesRecebidasPainel: React.FC<{ onNotasCriadas?: () => void }> = ({
  onNotasCriadas,
}) => {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { empresaAtiva } = useEmpresaAtiva()
  const { administrador, pode } = usePermissoes()
  const podeImportar = pode('notas_entrada', 'criar')

  const [controle, setControle] = useState<ControleNfesRecebidas | null>(null)
  const [notas, setNotas] = useState<NfeRecebida[]>([])
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [dataCorte, setDataCorte] = useState('')
  const [pendentes, setPendentes] = useState(0)
  const [busca, setBusca] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalItems, setTotalItems] = useState(0)
  const [abrindoDanfe, setAbrindoDanfe] = useState<string | null>(null)
  const processandoRef = useRef(false)

  const carregar = useCallback(async () => {
    if (!empresaAtiva) return
    try {
      const [ctrl, res, pend] = await Promise.all([
        obterControleNfesRecebidas(empresaAtiva.id),
        consultarNfesRecebidas({
          empresaId: empresaAtiva.id,
          busca,
          dataInicio: dataInicio || undefined,
          dataFim: dataFim || undefined,
          page,
          perPage: 20,
        }),
        listarNfesRecebidas(empresaAtiva.id, {
          status: ['Aguardando XML', 'Pronta', 'Importando', 'Erro'],
          limite: 100,
        }),
      ])
      setControle(ctrl)
      setNotas(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(Math.max(1, res.totalPages))
      setPendentes(pend.length)
      setDataCorte(ctrl?.data_corte || new Date().toISOString().slice(0, 10))
    } catch {
      // coleção ainda não existe (migration não aplicada): painel fica vazio
      setControle(null)
      setNotas([])
    }
  }, [empresaAtiva, busca, dataInicio, dataFim, page])

  const processarProntas = useCallback(async () => {
    if (!empresaAtiva || !podeImportar || processandoRef.current) return
    processandoRef.current = true
    try {
      const r = await processarNfesRecebidasProntas(empresaAtiva.id, empresaAtiva.cnpj)
      if (r.importadas > 0) {
        toast({
          title: `${r.importadas} nota(s) recebida(s) da SEFAZ`,
          description: 'Criadas como Em conferência. Confira e lance quando a mercadoria chegar.',
        })
        onNotasCriadas?.()
      }
      if (r.erros > 0) {
        toast({
          title: `${r.erros} nota(s) recebida(s) com erro na importação`,
          description: 'Veja o motivo em "Notas recebidas da SEFAZ".',
          variant: 'destructive',
        })
      }
      if (r.importadas > 0 || r.erros > 0 || r.ignoradas > 0) await carregar()
    } catch {
      // silencioso: tenta de novo na próxima abertura
    } finally {
      processandoRef.current = false
    }
  }, [empresaAtiva, podeImportar, toast, onNotasCriadas, carregar])

  useEffect(() => {
    carregar().then(() => processarProntas())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaAtiva?.id])

  // Paginação: recarrega só a lista
  useEffect(() => {
    if (aberto) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  const filtrar = () => {
    if (page !== 1) setPage(1)
    else carregar()
  }

  const verDanfe = async (n: NfeRecebida) => {
    const janela = abrirJanela()
    if (!janela) {
      toast({
        title: 'Pop-up bloqueado',
        description: 'Permita pop-ups para este site e clique de novo.',
        variant: 'destructive',
      })
      return
    }
    setAbrindoDanfe(n.id)
    try {
      const xml = await obterXmlNfeRecebida(n.id)
      if (!xml) throw new Error('O XML desta nota ainda não chegou.')
      await mostrarDanfe(janela, xml, {
        cancelada: n.status === 'Cancelada' || !!n.cancelada_emitente,
        rodape: 'Gerada pelo Trevvo a partir do XML recebido da SEFAZ (Focus NFe)',
      })
    } catch (err: unknown) {
      janela.close()
      toast({
        title: 'Não foi possível abrir a DANFE',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setAbrindoDanfe(null)
    }
  }

  const buscarAgora = async () => {
    if (!empresaAtiva) return
    setOcupado(true)
    try {
      const r = await sincronizarNfesRecebidas(empresaAtiva.id)
      toast({
        title: r.sucesso ? 'Busca concluída' : 'A busca não foi concluída',
        description: r.mensagem || r.message || '',
        variant: r.sucesso ? undefined : 'destructive',
      })
      await carregar()
      await processarProntas()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao buscar notas na Focus NFe',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setOcupado(false)
    }
  }

  const alternarAutomatico = async (ativo: boolean) => {
    if (!empresaAtiva) return
    setOcupado(true)
    try {
      const r = await configurarNfesRecebidas({
        empresa_id: empresaAtiva.id,
        ativo,
        data_corte: dataCorte || undefined,
      })
      if (!r.sucesso) throw new Error(r.message || 'Falha ao salvar.')
      toast({
        title: ativo ? 'Busca automática ligada' : 'Busca automática desligada',
        description: ativo
          ? `O Trevvo busca as notas a cada 15 minutos. Notas emitidas antes de ${formatarData(r.data_corte)} são ignoradas.`
          : '',
      })
      await carregar()
      if (ativo) await processarProntas()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar a configuração',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setOcupado(false)
    }
  }

  const acaoNota = async (nr: NfeRecebida, acao: 'reabrir' | 'ignorar') => {
    try {
      const r = await marcarNfeRecebida({ id: nr.id, acao })
      if (!r.sucesso) throw new Error(r.message || 'Falha.')
      await carregar()
      if (acao === 'reabrir') await processarProntas()
    } catch (err: unknown) {
      toast({
        title: 'Não foi possível atualizar a nota',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    }
  }

  if (!empresaAtiva) return null

  const ativo = !!controle?.ativo

  return (
    <Card className="border-slate-200">
      <CardHeader className="py-3 cursor-pointer" onClick={() => setAberto((v) => !v)}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CloudDownload className="h-5 w-5 text-blue-600" />
            <CardTitle className="text-base">Notas recebidas da SEFAZ</CardTitle>
            <Badge
              variant="outline"
              className={ativo ? 'border-emerald-300 text-emerald-700' : 'border-slate-300'}
            >
              {ativo ? 'Busca automática ligada' : 'Busca automática desligada'}
            </Badge>
            {pendentes > 0 && (
              <Badge variant="outline" className="border-amber-300 text-amber-700">
                {pendentes} pendente(s)
              </Badge>
            )}
          </div>
          {aberto ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </div>
        <CardDescription className="text-xs">
          NF-e que os fornecedores emitem contra esta empresa chegam pela Focus NFe e viram nota de
          entrada Em conferência. Estoque e financeiro só entram quando a nota é lançada.
          {controle?.ultima_sincronizacao && (
            <>
              {' '}
              Última busca: {formatarDataHora(controle.ultima_sincronizacao)}
              {controle.ultimo_sucesso === false && controle.ultimo_resultado
                ? ` (${controle.ultimo_resultado})`
                : ''}
              .
            </>
          )}
        </CardDescription>
      </CardHeader>

      {aberto && (
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
            {administrador ? (
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={ativo}
                    disabled={ocupado}
                    onCheckedChange={(v) => alternarAutomatico(v)}
                  />
                  <span className="font-medium text-slate-700">
                    Buscar automaticamente (a cada 15 min)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Ignorar notas emitidas antes de</span>
                  <Input
                    type="date"
                    value={dataCorte}
                    disabled={ocupado || ativo}
                    onChange={(e) => setDataCorte(e.target.value)}
                    className="h-8 w-40 text-xs"
                  />
                </div>
              </div>
            ) : (
              <span className="text-slate-500">
                Só um administrador liga ou desliga a busca automática.
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={ocupado}
              onClick={buscarAgora}
              className="gap-2"
            >
              <RefreshCw size={14} className={ocupado ? 'animate-spin' : ''} />
              Buscar agora
            </Button>
          </div>

          <div className="flex flex-col md:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Fornecedor (nome ou CNPJ) ou chave..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && filtrar()}
                className="pl-9 h-8 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Emissão de</span>
              <Input
                type="date"
                value={dataInicio}
                onChange={(e) => setDataInicio(e.target.value)}
                className="h-8 w-36 text-xs"
              />
              <span className="text-slate-500">até</span>
              <Input
                type="date"
                value={dataFim}
                onChange={(e) => setDataFim(e.target.value)}
                className="h-8 w-36 text-xs"
              />
              <Button size="sm" variant="secondary" onClick={filtrar}>
                Filtrar
              </Button>
            </div>
          </div>

          {notas.length === 0 ? (
            <p className="text-slate-500 py-4 text-center">
              {busca || dataInicio || dataFim
                ? 'Nenhuma nota recebida com esses filtros.'
                : 'Nenhuma nota recebida ainda. Para funcionar, ligue "Recebimento de NFes" no cadastro desta empresa no painel da Focus NFe.'}
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="text-left py-2 px-3">Emissão</th>
                    <th className="text-left py-2 px-3">Número</th>
                    <th className="text-left py-2 px-3">Emitente</th>
                    <th className="text-right py-2 px-3">Valor</th>
                    <th className="text-left py-2 px-3">Situação</th>
                    <th className="text-right py-2 px-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {notas.map((n) => (
                    <tr key={n.id}>
                      <td className="py-2 px-3">{formatarData(n.data_emissao)}</td>
                      <td className="py-2 px-3 font-mono">{n.numero || '-'}</td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-800 truncate max-w-xs">
                          {n.emitente_nome || '-'}
                        </div>
                        <div className="text-[10px] text-slate-400">{n.emitente_documento}</div>
                      </td>
                      <td className="py-2 px-3 text-right">
                        {(n.valor_total || 0).toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        })}
                      </td>
                      <td className="py-2 px-3">
                        <Badge variant="outline" className={COR_STATUS[n.status]}>
                          {n.status}
                        </Badge>
                        {n.cancelada_emitente && (
                          <Badge variant="outline" className="ml-1 bg-red-50 text-red-700">
                            Cancelada pelo emitente
                          </Badge>
                        )}
                        {(n.motivo || n.ultimo_erro) && (
                          <div className="text-[10px] text-slate-500 mt-1 max-w-sm">
                            {n.ultimo_erro || n.motivo}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {n.nfe_completa && n.status !== 'Aguardando XML' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="gap-1"
                            disabled={abrindoDanfe === n.id}
                            onClick={() => verDanfe(n)}
                          >
                            <FileText size={14} />
                            DANFE
                          </Button>
                        ) : (
                          <span className="text-[10px] text-slate-400 mr-2">
                            DANFE quando o XML chegar
                          </span>
                        )}
                        {n.status === 'Importada' && n.nota_entrada_id && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => navigate(`/compras/notas-entrada/${n.nota_entrada_id}`)}
                          >
                            Abrir nota
                          </Button>
                        )}
                        {podeImportar && (n.status === 'Erro' || n.status === 'Ignorada') && (
                          <Button size="sm" variant="ghost" onClick={() => acaoNota(n, 'reabrir')}>
                            Importar
                          </Button>
                        )}
                        {podeImportar &&
                          (n.status === 'Aguardando XML' ||
                            n.status === 'Pronta' ||
                            n.status === 'Erro') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-slate-500"
                              onClick={() => acaoNota(n, 'ignorar')}
                            >
                              Ignorar
                            </Button>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-center justify-between px-3 py-2 bg-slate-50 text-slate-500">
                <span>{totalItems} nota(s)</span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Anterior
                  </Button>
                  <span>
                    {page} / {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}
