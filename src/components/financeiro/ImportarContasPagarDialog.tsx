import { useRef, useState } from 'react'
import { Download, FileUp, Loader2, Upload } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { normalizarCpfCnpj, salvarFornecedor } from '@/services/fornecedores'
import { salvarContaPagar } from '@/services/financeiro'
import { validarCNPJ } from '@/lib/validacoes'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/**
 * Importação de contas a pagar em aberto (carga inicial vinda do Uniplus) por CSV separado por ";".
 * Colunas: empresa_cnpj, fornecedor_cnpj, fornecedor_nome, numero_documento, parcela,
 * data_emissao, data_vencimento (AAAA-MM-DD), valor (ponto decimal), plano_codigo, descricao, observacao.
 *
 * Segurança da carga:
 * - empresa achada pelo CNPJ entre as empresas do usuário (nunca a empresa do cabeçalho por engano);
 * - fornecedor achado pelo CNPJ; se não existir, é cadastrado (sem IE, indicador 9) antes do título;
 * - plano de contas achado pelo código e precisa ser analítico;
 * - não duplica: pula o título se já existir (empresa + fornecedor + documento + nº da parcela),
 *   e bloqueia o documento se ele já tiver títulos no Trevvo com outras parcelas (ex.: nota lançada);
 * - nada é gravado antes da prévia; cada título é gravado pelo mesmo serviço da tela (com auditoria).
 */

type Situacao = 'novo' | 'novo_fornecedor' | 'existe' | 'erro'

interface Linha {
  linha: number
  empresa_cnpj: string
  empresa_id: string
  empresa_nome: string
  fornecedor_cnpj: string
  fornecedor_nome: string
  fornecedor_id: string
  numero_documento: string
  parcela: string
  data_emissao: string
  data_vencimento: string
  valor: number
  plano_codigo: string
  plano_conta_id: string
  descricao: string
  observacao: string
  situacao: Situacao
  motivo: string
  resultado?: 'gravado' | 'falhou'
  erroGravacao?: string
}

interface ContaPagarExistente {
  id: string
  empresa_id: string
  fornecedor_id: string
  numero_documento: string
  parcela: string
  status: string
}

function lerCsv(texto: string): Record<string, string>[] {
  const linhas = texto
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
  if (linhas.length < 2) return []
  const cabecalho = linhas[0].split(';').map((c) => c.trim().toLowerCase())
  return linhas.slice(1).map((l) => {
    const valores = l.split(';')
    const registro: Record<string, string> = {}
    cabecalho.forEach((c, i) => {
      registro[c] = (valores[i] || '').trim().replace(/^"|"$/g, '')
    })
    return registro
  })
}

/** Documento sem zeros à esquerda e sem espaços, para comparar "000123" com "123". */
function chaveDocumento(doc: string): string {
  const limpo = (doc || '').trim().toUpperCase()
  const semZeros = limpo.replace(/^0+(?=\d)/, '')
  return semZeros
}

/** Número da parcela: "2/5" -> "2", "02" -> "2". */
function numeroParcela(parcela: string): string {
  const antes = (parcela || '').split('/')[0].trim()
  return antes.replace(/^0+(?=\d)/, '') || '1'
}

function dataValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function moeda(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function dataBr(s: string): string {
  return s ? s.split('-').reverse().join('/') : ''
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Repete a chamada quando o servidor responde 429 (muitas requisições). */
async function comRepeticao<T>(fn: () => Promise<T>): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await fn()
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 429 && tentativa < 10) {
        await esperar(2000 * tentativa)
        continue
      }
      throw err
    }
  }
}

interface Props {
  aberto: boolean
  onFechar: () => void
  onConcluido: () => void
}

export default function ImportarContasPagarDialog({ aberto, onFechar, onConcluido }: Props) {
  const { empresas, assinanteId } = useEmpresaAtiva()
  const inputRef = useRef<HTMLInputElement>(null)
  const [nomeArquivo, setNomeArquivo] = useState('')
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [lendo, setLendo] = useState(false)
  const [erroLeitura, setErroLeitura] = useState('')
  const [importando, setImportando] = useState(false)
  const [progresso, setProgresso] = useState(0)
  const [concluido, setConcluido] = useState(false)

  const aGravar = linhas.filter((l) => l.situacao === 'novo' || l.situacao === 'novo_fornecedor')
  const existentes = linhas.filter((l) => l.situacao === 'existe')
  const comErro = linhas.filter((l) => l.situacao === 'erro')
  const gravados = linhas.filter((l) => l.resultado === 'gravado')
  const falhas = linhas.filter((l) => l.resultado === 'falhou')
  const fornecedoresNovos = new Set(
    linhas.filter((l) => l.situacao === 'novo_fornecedor').map((l) => l.fornecedor_cnpj),
  )
  const totalAGravar = aGravar.reduce((s, l) => s + l.valor, 0)
  const totalArquivo = linhas.reduce((s, l) => s + (l.valor || 0), 0)

  function limpar() {
    setNomeArquivo('')
    setLinhas([])
    setErroLeitura('')
    setProgresso(0)
    setConcluido(false)
    if (inputRef.current) inputRef.current.value = ''
  }

  function fechar() {
    if (importando) return
    if (concluido) onConcluido()
    limpar()
    onFechar()
  }

  async function aoEscolherArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0]
    if (!arquivo) return
    limpar()
    setNomeArquivo(arquivo.name)
    setLendo(true)
    try {
      const registros = lerCsv(await arquivo.text())
      if (registros.length === 0) throw new Error('O arquivo está vazio ou não tem cabeçalho.')
      const obrigatorias = [
        'empresa_cnpj',
        'fornecedor_cnpj',
        'numero_documento',
        'parcela',
        'data_emissao',
        'data_vencimento',
        'valor',
        'plano_codigo',
      ]
      const faltando = obrigatorias.filter((c) => !(c in registros[0]))
      if (faltando.length) {
        throw new Error(`Faltam as colunas: ${faltando.join(', ')} (separadas por ";").`)
      }

      // Empresas do usuário, pelo CNPJ
      const empresaPorCnpj = new Map<string, { id: string; nome: string }>()
      for (const emp of empresas) {
        const c = normalizarCpfCnpj(emp.cnpj)
        if (c)
          empresaPorCnpj.set(c, { id: emp.id, nome: emp.nome_fantasia || emp.razao_social || c })
      }

      // Fornecedores do assinante, pelo CNPJ (a regra da coleção limita ao assinante do usuário)
      const fornecedores = await comRepeticao(() =>
        pb
          .collection('fornecedores')
          .getFullList<{ id: string; cpf_cnpj: string }>({ fields: 'id,cpf_cnpj', batch: 500 }),
      )
      const fornecedorPorCnpj = new Map<string, string>()
      fornecedores.forEach((f) => {
        const c = normalizarCpfCnpj(f.cpf_cnpj)
        if (c && !fornecedorPorCnpj.has(c)) fornecedorPorCnpj.set(c, f.id)
      })

      // Plano de contas analítico, pelo código
      const planos = await comRepeticao(() =>
        pb
          .collection('plano_contas')
          .getFullList<{ id: string; codigo: string; natureza: string }>({
            fields: 'id,codigo,natureza',
            filter: assinanteId ? `assinante_id = '${assinanteId}'` : '',
            batch: 500,
          }),
      )
      const planoPorCodigo = new Map<string, { id: string; natureza: string }>()
      planos.forEach((p) => planoPorCodigo.set((p.codigo || '').trim(), p))

      // Títulos já existentes nas empresas do arquivo (menos os cancelados)
      const empresasDoArquivo = new Set<string>()
      registros.forEach((r) => {
        const emp = empresaPorCnpj.get(normalizarCpfCnpj(r.empresa_cnpj))
        if (emp) empresasDoArquivo.add(emp.id)
      })
      const existentesBanco: ContaPagarExistente[] = []
      for (const empId of empresasDoArquivo) {
        const lista = await comRepeticao(() =>
          pb.collection('contas_pagar').getFullList<ContaPagarExistente>({
            fields: 'id,empresa_id,fornecedor_id,numero_documento,parcela,status',
            filter: `empresa_id = '${empId}' && status != 'Cancelado'`,
            batch: 500,
          }),
        )
        existentesBanco.push(...lista)
      }
      const chavesTitulo = new Set<string>()
      const chavesDocumento = new Set<string>()
      existentesBanco.forEach((t) => {
        const doc = `${t.empresa_id}|${t.fornecedor_id}|${chaveDocumento(t.numero_documento)}`
        chavesDocumento.add(doc)
        chavesTitulo.add(`${doc}|${numeroParcela(t.parcela)}`)
      })

      const vistosNoArquivo = new Set<string>()
      const resultado: Linha[] = registros.map((r, i) => {
        const empresaCnpj = normalizarCpfCnpj(r.empresa_cnpj)
        const fornecedorCnpj = normalizarCpfCnpj(r.fornecedor_cnpj)
        const emp = empresaPorCnpj.get(empresaCnpj)
        const fornecedorId = fornecedorPorCnpj.get(fornecedorCnpj) || ''
        const plano = planoPorCodigo.get((r.plano_codigo || '').trim())
        const valor = Number(String(r.valor || '').replace(',', '.'))
        const base: Linha = {
          linha: i + 2,
          empresa_cnpj: empresaCnpj,
          empresa_id: emp?.id || '',
          empresa_nome: emp?.nome || '',
          fornecedor_cnpj: fornecedorCnpj,
          fornecedor_nome: (r.fornecedor_nome || '').slice(0, 60),
          fornecedor_id: fornecedorId,
          numero_documento: (r.numero_documento || '').trim(),
          parcela: (r.parcela || '1').trim(),
          data_emissao: (r.data_emissao || '').trim(),
          data_vencimento: (r.data_vencimento || '').trim(),
          valor,
          plano_codigo: (r.plano_codigo || '').trim(),
          plano_conta_id: plano?.id || '',
          descricao: (r.descricao || '').trim(),
          observacao: (r.observacao || '').trim(),
          situacao: fornecedorId ? 'novo' : 'novo_fornecedor',
          motivo: '',
        }

        const erro = (motivo: string): Linha => ({ ...base, situacao: 'erro', motivo })
        if (!emp) return erro('Empresa do CNPJ não encontrada entre as suas empresas')
        if (!fornecedorCnpj || !validarCNPJ(fornecedorCnpj))
          return erro('CNPJ do fornecedor inválido')
        if (!fornecedorId && !base.fornecedor_nome) return erro('Fornecedor novo sem nome')
        if (!base.numero_documento) return erro('Documento vazio')
        if (!dataValida(base.data_emissao)) return erro('Data de emissão inválida')
        if (!dataValida(base.data_vencimento)) return erro('Data de vencimento inválida')
        if (!Number.isFinite(valor) || valor <= 0) return erro('Valor inválido')
        if (!plano) return erro(`Plano de contas ${base.plano_codigo} não encontrado`)
        if (plano.natureza !== 'Analítica')
          return erro(`Plano ${base.plano_codigo} não é analítico`)

        const chaveArquivo = `${emp.id}|${fornecedorCnpj}|${chaveDocumento(base.numero_documento)}|${numeroParcela(base.parcela)}`
        if (vistosNoArquivo.has(chaveArquivo)) return erro('Título repetido no arquivo')
        vistosNoArquivo.add(chaveArquivo)

        if (fornecedorId) {
          const doc = `${emp.id}|${fornecedorId}|${chaveDocumento(base.numero_documento)}`
          if (chavesTitulo.has(`${doc}|${numeroParcela(base.parcela)}`)) {
            return { ...base, situacao: 'existe', motivo: 'Já existe no Trevvo (será pulado)' }
          }
          if (chavesDocumento.has(doc)) {
            return erro('Documento já tem títulos no Trevvo (nota lançada?): conferir à mão')
          }
        } else {
          base.motivo = 'Fornecedor será cadastrado'
        }
        return base
      })
      setLinhas(resultado)
    } catch (err) {
      setErroLeitura(err instanceof Error ? err.message : 'Não foi possível ler o arquivo.')
    } finally {
      setLendo(false)
    }
  }

  async function importar() {
    if (aGravar.length === 0) return
    setImportando(true)
    setProgresso(0)
    const atualizadas = [...linhas]
    const fornecedorCriado = new Map<string, string>()
    let feitos = 0
    for (let i = 0; i < atualizadas.length; i++) {
      const l = atualizadas[i]
      if (l.situacao !== 'novo' && l.situacao !== 'novo_fornecedor') continue
      try {
        let fornecedorId = l.fornecedor_id || fornecedorCriado.get(l.fornecedor_cnpj) || ''
        if (!fornecedorId) {
          const novo = await comRepeticao(() =>
            salvarFornecedor({
              tipo_pessoa: 'Jurídica',
              cpf_cnpj: l.fornecedor_cnpj,
              razao_social: l.fornecedor_nome,
              indicador_ie: '9',
              inscricao_estadual: '',
              codigo_pais: '1058',
              pais: 'Brasil',
              ativo: true,
              observacoes:
                'Cadastrado pela importação de contas a pagar do Uniplus. Completar IE e endereço pela primeira NF-e.',
            }),
          )
          fornecedorId = novo.id
          fornecedorCriado.set(l.fornecedor_cnpj, fornecedorId)
        }
        await comRepeticao(() =>
          salvarContaPagar({
            empresa_id: l.empresa_id,
            fornecedor_id: fornecedorId,
            numero_documento: l.numero_documento,
            parcela: l.parcela,
            descricao: l.descricao || `Documento ${l.numero_documento}/${l.parcela}`,
            data_emissao: l.data_emissao,
            data_competencia: l.data_emissao,
            data_vencimento: l.data_vencimento,
            plano_conta_id: l.plano_conta_id,
            valor_original: l.valor,
            saldo: l.valor,
            status: 'Em aberto',
            origem: 'Outro',
            observacao: l.observacao,
          }),
        )
        atualizadas[i] = { ...l, fornecedor_id: fornecedorId, resultado: 'gravado' }
      } catch (err) {
        atualizadas[i] = {
          ...l,
          resultado: 'falhou',
          erroGravacao: err instanceof Error ? err.message : 'Erro ao gravar',
        }
      }
      feitos++
      setProgresso(Math.round((feitos / aGravar.length) * 100))
      setLinhas([...atualizadas])
    }
    setImportando(false)
    setConcluido(true)
  }

  function baixarResultado() {
    const cab = [
      'linha',
      'fornecedor_cnpj',
      'fornecedor_nome',
      'numero_documento',
      'parcela',
      'data_vencimento',
      'valor',
      'situacao',
      'resultado',
    ]
    const corpo = linhas.map((l) =>
      [
        l.linha,
        l.fornecedor_cnpj,
        l.fornecedor_nome,
        l.numero_documento,
        l.parcela,
        l.data_vencimento,
        l.valor.toFixed(2).replace('.', ','),
        l.motivo || l.situacao,
        l.resultado === 'gravado'
          ? 'Gravado'
          : l.resultado === 'falhou'
            ? `Falhou: ${l.erroGravacao || ''}`
            : '',
      ]
        .map((v) => String(v).replace(/;/g, ','))
        .join(';'),
    )
    const blob = new Blob(['﻿' + [cab.join(';'), ...corpo].join('\n')], {
      type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `resultado-importacao-contas-pagar-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-w-5xl notranslate" translate="no">
        <DialogHeader>
          <DialogTitle>Importar contas a pagar (Uniplus)</DialogTitle>
          <DialogDescription>
            CSV separado por ponto e vírgula. A empresa e o fornecedor são achados pelo CNPJ,
            títulos que já existem são pulados e nada é gravado antes de você conferir a prévia.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={aoEscolherArquivo}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={lendo || importando}
              onClick={() => inputRef.current?.click()}
            >
              {lendo ? (
                <Loader2 size={14} className="mr-1.5 animate-spin" />
              ) : (
                <FileUp size={14} className="mr-1.5" />
              )}
              Escolher arquivo
            </Button>
            {nomeArquivo && <span className="text-slate-600">{nomeArquivo}</span>}
          </div>

          {erroLeitura && <p className="text-red-600">{erroLeitura}</p>}

          {linhas.length > 0 && (
            <>
              <div className="flex flex-wrap gap-4">
                <span>
                  Títulos no arquivo: <strong>{linhas.length}</strong> ({moeda(totalArquivo)})
                </span>
                <span className="text-emerald-700">
                  A gravar: <strong>{aGravar.length}</strong> ({moeda(totalAGravar)})
                </span>
                <span>
                  Já existem: <strong>{existentes.length}</strong>
                </span>
                <span className={comErro.length ? 'text-red-600' : ''}>
                  Com erro: <strong>{comErro.length}</strong>
                </span>
                {fornecedoresNovos.size > 0 && (
                  <span className="text-amber-700">
                    Fornecedores a cadastrar: <strong>{fornecedoresNovos.size}</strong>
                  </span>
                )}
                {concluido && (
                  <span>
                    Gravados: <strong>{gravados.length}</strong>
                    {falhas.length > 0 && (
                      <span className="text-red-600"> · Falharam: {falhas.length}</span>
                    )}
                  </span>
                )}
              </div>

              {importando && <Progress value={progresso} />}

              <div className="max-h-96 overflow-auto rounded border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left">
                    <tr>
                      <th className="p-2">Linha</th>
                      <th className="p-2">Empresa</th>
                      <th className="p-2">Fornecedor</th>
                      <th className="p-2">Documento</th>
                      <th className="p-2">Emissão</th>
                      <th className="p-2">Vencimento</th>
                      <th className="p-2 text-right">Valor</th>
                      <th className="p-2">Plano</th>
                      <th className="p-2">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhas.map((l) => (
                      <tr key={l.linha} className="border-t border-slate-100">
                        <td className="p-2">{l.linha}</td>
                        <td className="p-2">{l.empresa_nome || l.empresa_cnpj}</td>
                        <td className="p-2">{l.fornecedor_nome || l.fornecedor_cnpj}</td>
                        <td className="p-2 font-mono">
                          {l.numero_documento}/{l.parcela}
                        </td>
                        <td className="p-2">{dataBr(l.data_emissao)}</td>
                        <td className="p-2">{dataBr(l.data_vencimento)}</td>
                        <td className="p-2 text-right">{moeda(l.valor || 0)}</td>
                        <td className="p-2">{l.plano_codigo}</td>
                        <td
                          className={
                            'p-2 ' +
                            (l.situacao === 'erro' || l.resultado === 'falhou'
                              ? 'text-red-600'
                              : l.situacao === 'existe'
                                ? 'text-slate-500'
                                : l.situacao === 'novo_fornecedor'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700')
                          }
                        >
                          {l.resultado === 'gravado'
                            ? 'Gravado'
                            : l.resultado === 'falhou'
                              ? `Falhou: ${l.erroGravacao}`
                              : l.situacao === 'novo'
                                ? 'Novo'
                                : l.motivo}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          {linhas.length > 0 && (
            <Button variant="outline" onClick={baixarResultado} disabled={importando}>
              <Download size={14} className="mr-1.5" />
              Baixar {concluido ? 'resultado' : 'prévia'}
            </Button>
          )}
          <Button variant="outline" onClick={fechar} disabled={importando}>
            {concluido ? 'Fechar' : 'Cancelar'}
          </Button>
          {!concluido && (
            <Button onClick={importar} disabled={importando || aGravar.length === 0}>
              {importando ? (
                <Loader2 size={14} className="mr-1.5 animate-spin" />
              ) : (
                <Upload size={14} className="mr-1.5" />
              )}
              Importar {aGravar.length} títulos
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
