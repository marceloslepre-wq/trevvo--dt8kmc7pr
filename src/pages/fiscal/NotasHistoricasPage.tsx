import React, { useCallback, useEffect, useRef, useState } from 'react'
import { PermissaoGuard } from '@/components/PermissaoGuard'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { usePermissoes } from '@/contexts/PermissoesContext'
import { useToast } from '@/hooks/use-toast'
import {
  FiltroNotasHistoricas,
  NotaHistorica,
  ProgressoImportacao,
  importarArquivosXml,
  listarNotasHistoricas,
  obterXmlNotaHistorica,
} from '@/services/notasHistoricas'
import { abrirJanela, mostrarDanfe } from '@/lib/danfe'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Archive, Download, FileText, Loader2, Printer, Search, Upload } from 'lucide-react'

function formatarDoc(v: string): string {
  const d = (v || '').replace(/\D/g, '')
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return v || ''
}

function formatarData(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(v || '')
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ' ' + m[4] : ''}` : v
}

const moeda = (v: number) =>
  (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const NotasHistoricasPage: React.FC = () => {
  const { empresas } = useEmpresaAtiva()
  const { administrador } = usePermissoes()
  const { toast } = useToast()

  const [empresaFiltro, setEmpresaFiltro] = useState<string>('todas')
  const [busca, setBusca] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [modelo, setModelo] = useState<'' | '55' | '65'>('')
  const [pagina, setPagina] = useState(1)
  const [notas, setNotas] = useState<NotaHistorica[]>([])
  const [totalItens, setTotalItens] = useState(0)
  const [totalPaginas, setTotalPaginas] = useState(1)
  const [carregando, setCarregando] = useState(false)
  const [abrindo, setAbrindo] = useState<string | null>(null)

  // Importação
  const [dialogImportar, setDialogImportar] = useState(false)
  const [arquivos, setArquivos] = useState<File[]>([])
  const [progresso, setProgresso] = useState<ProgressoImportacao | null>(null)
  const [importando, setImportando] = useState(false)
  const cancelarRef = useRef(false)

  const nomeEmpresa = useCallback(
    (id: string) => {
      const e = empresas.find((x) => x.id === id)
      return e ? e.nome_fantasia || e.razao_social : '—'
    },
    [empresas],
  )

  const pesquisar = useCallback(
    async (paginaDesejada = 1) => {
      if (empresas.length === 0) return
      setCarregando(true)
      try {
        const filtro: FiltroNotasHistoricas = {
          empresasIds: empresaFiltro === 'todas' ? empresas.map((e) => e.id) : [empresaFiltro],
          busca,
          dataInicio,
          dataFim,
          modelo,
          pagina: paginaDesejada,
        }
        const r = await listarNotasHistoricas(filtro)
        setNotas(r.items)
        setTotalItens(r.totalItems)
        setTotalPaginas(Math.max(1, r.totalPages))
        setPagina(paginaDesejada)
      } catch (e: any) {
        toast({
          title: 'Erro ao buscar notas',
          description: e?.message || 'Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setCarregando(false)
      }
    },
    [empresas, empresaFiltro, busca, dataInicio, dataFim, modelo, toast],
  )

  useEffect(() => {
    pesquisar(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresas.length])

  const abrirDanfe = async (n: NotaHistorica) => {
    const janela = abrirJanela()
    if (!janela) {
      toast({
        title: 'Pop-up bloqueado',
        description: 'Permita pop-ups para este site e clique de novo.',
        variant: 'destructive',
      })
      return
    }
    setAbrindo(n.id)
    try {
      const { xml } = await obterXmlNotaHistorica(n.id)
      await mostrarDanfe(janela, xml, {
        cancelada: n.situacao === 'Cancelada',
        rodape: `Reimpressão gerada pelo Trevvo a partir do XML autorizado${n.origem ? ' (' + n.origem + ')' : ''}`,
      })
    } catch (e: any) {
      janela.close()
      toast({ title: 'Erro ao abrir a nota', description: e?.message, variant: 'destructive' })
    } finally {
      setAbrindo(null)
    }
  }

  const baixarXml = async (n: NotaHistorica) => {
    try {
      const { xml, xml_cancelamento } = await obterXmlNotaHistorica(n.id)
      const baixar = (conteudo: string, nome: string) => {
        const url = URL.createObjectURL(new Blob([conteudo], { type: 'application/xml' }))
        const a = document.createElement('a')
        a.href = url
        a.download = nome
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
      }
      baixar(xml, `${n.chave}-procNFe.xml`)
      if (xml_cancelamento) baixar(xml_cancelamento, `${n.chave}-procNFe-canc.xml`)
    } catch (e: any) {
      toast({ title: 'Erro ao baixar XML', description: e?.message, variant: 'destructive' })
    }
  }

  const iniciarImportacao = async () => {
    if (arquivos.length === 0) return
    cancelarRef.current = false
    setImportando(true)
    setProgresso(null)
    try {
      const fim = await importarArquivosXml(
        arquivos,
        'Uniplus',
        setProgresso,
        () => cancelarRef.current,
      )
      toast({
        title: cancelarRef.current ? 'Importação interrompida' : 'Importação concluída',
        description: `${fim.gravadas} nota(s) gravada(s), ${fim.repetidas} já existiam, ${fim.canceladas} cancelada(s).`,
      })
      pesquisar(1)
    } catch (e: any) {
      toast({
        title: 'Importação parou com erro',
        description: `${e?.message || e}. Pode importar o mesmo arquivo de novo: as notas já gravadas são puladas.`,
        variant: 'destructive',
      })
    } finally {
      setImportando(false)
    }
  }

  const ignoradosTexto = progresso
    ? Object.entries(progresso.ignorados)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ')
    : ''

  return (
    <PermissaoGuard modulo="notas_saida" acao="ver">
      <div className="space-y-6 pb-12 max-w-6xl mx-auto notranslate" translate="no">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Archive className="h-7 w-7 text-primary" />
              Notas Antigas
            </h1>
            <p className="text-sm text-slate-500">
              NF-e e NFC-e emitidas antes do Trevvo (Uniplus), guardadas para consulta e reimpressão
              do DANFE. Não entram em estoque, financeiro, livros fiscais nem SPED.
            </p>
          </div>
          {administrador && (
            <Button
              onClick={() => {
                setArquivos([])
                setProgresso(null)
                setDialogImportar(true)
              }}
            >
              <Upload className="h-4 w-4 mr-2" /> Importar XMLs
            </Button>
          )}
        </div>

        <Card>
          <CardContent className="pt-6">
            <form
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              onSubmit={(ev) => {
                ev.preventDefault()
                pesquisar(1)
              }}
            >
              <div className="md:col-span-4 space-y-1">
                <Label>CPF/CNPJ, nome do cliente, nº da nota ou chave</Label>
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Ex.: 123.456.789-00"
                  autoFocus
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label>Empresa</Label>
                <Select value={empresaFiltro} onValueChange={setEmpresaFiltro}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas</SelectItem>
                    {empresas.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nome_fantasia || e.razao_social}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-1 space-y-1">
                <Label>Modelo</Label>
                <Select
                  value={modelo || 'todos'}
                  onValueChange={(v) => setModelo(v === 'todos' ? '' : (v as '55' | '65'))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    <SelectItem value="55">NF-e</SelectItem>
                    <SelectItem value="65">NFC-e</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label>De</Label>
                <Input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label>Até</Label>
                <Input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} />
              </div>
              <div className="md:col-span-1">
                <Button type="submit" className="w-full" disabled={carregando}>
                  {carregando ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-4">
            <div className="text-sm text-slate-500 mb-2">{totalItens} nota(s) encontrada(s)</div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Emissão</TableHead>
                    <TableHead>Empresa</TableHead>
                    <TableHead>Nota</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {notas.length === 0 && !carregando && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-slate-500 py-8">
                        Nenhuma nota encontrada.
                      </TableCell>
                    </TableRow>
                  )}
                  {notas.map((n) => (
                    <TableRow key={n.id}>
                      <TableCell className="whitespace-nowrap">
                        {formatarData(n.data_emissao)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {nomeEmpresa(n.empresa_id)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant="outline" className="mr-1">
                          {n.modelo === '65' ? 'NFC-e' : 'NF-e'}
                        </Badge>
                        {n.numero} / {n.serie}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">
                          {n.dest_nome || 'Consumidor não identificado'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatarDoc(n.dest_doc)} {n.dest_uf ? `· ${n.dest_uf}` : ''}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {moeda(n.valor_total)}
                      </TableCell>
                      <TableCell>
                        {n.situacao === 'Cancelada' ? (
                          <Badge variant="destructive" title={n.cancelamento_motivo || ''}>
                            Cancelada
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-600">Autorizada</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          onClick={() => abrirDanfe(n)}
                          disabled={abrindo === n.id}
                          title="Abrir o DANFE para imprimir ou salvar em PDF"
                        >
                          {abrindo === n.id ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-1" />
                          ) : (
                            <Printer className="h-4 w-4 mr-1" />
                          )}
                          DANFE
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => baixarXml(n)}
                          title="Baixar XML"
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {totalPaginas > 1 && (
              <div className="flex items-center justify-end gap-2 mt-3 text-sm">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pagina <= 1 || carregando}
                  onClick={() => pesquisar(pagina - 1)}
                >
                  Anterior
                </Button>
                <span>
                  Página {pagina} de {totalPaginas}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pagina >= totalPaginas || carregando}
                  onClick={() => pesquisar(pagina + 1)}
                >
                  Próxima
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Dialog open={dialogImportar} onOpenChange={(v) => !importando && setDialogImportar(v)}>
          <DialogContent className="max-w-lg notranslate" translate="no">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" /> Importar XMLs de notas antigas
              </DialogTitle>
              <DialogDescription>
                Escolha um ou mais arquivos .zip (ou .xml) com as notas autorizadas e os
                cancelamentos. A empresa de cada nota é identificada pelo CNPJ do emitente. Notas já
                importadas são puladas, então pode repetir o arquivo sem problema.
              </DialogDescription>
            </DialogHeader>
            <Input
              type="file"
              multiple
              accept=".zip,.xml"
              disabled={importando}
              onChange={(e) => setArquivos(Array.from(e.target.files || []))}
            />
            {progresso && (
              <div className="space-y-2 text-sm">
                <Progress
                  value={
                    progresso.arquivosTotal
                      ? (progresso.arquivosLidos / progresso.arquivosTotal) * 100
                      : 0
                  }
                />
                <div>
                  {progresso.fase === 'concluido' ? 'Concluído. ' : 'Lendo e enviando... '}
                  {progresso.arquivosLidos} de {progresso.arquivosTotal} arquivo(s)
                </div>
                <div>
                  Gravadas: <b>{progresso.gravadas}</b> · Já existiam: {progresso.repetidas} ·
                  Canceladas: {progresso.canceladas}
                  {progresso.cancelamentosSemNota > 0 &&
                    ` · Cancelamentos sem a nota: ${progresso.cancelamentosSemNota}`}
                </div>
                {ignoradosTexto && (
                  <div className="text-slate-500">Ignorados: {ignoradosTexto}</div>
                )}
                {progresso.recusadas.length > 0 && (
                  <div className="text-red-600 max-h-32 overflow-auto text-xs">
                    {progresso.recusadas.length} recusada(s):
                    {progresso.recusadas.slice(0, 50).map((r) => (
                      <div key={r.chave}>
                        {r.chave}: {r.motivo}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <DialogFooter>
              {importando ? (
                <Button variant="outline" onClick={() => (cancelarRef.current = true)}>
                  Parar
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setDialogImportar(false)}>
                  Fechar
                </Button>
              )}
              <Button onClick={iniciarImportacao} disabled={importando || arquivos.length === 0}>
                {importando ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Upload className="h-4 w-4 mr-2" />
                )}
                Importar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </PermissaoGuard>
  )
}

export default NotasHistoricasPage
