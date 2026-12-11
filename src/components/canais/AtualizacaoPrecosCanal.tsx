import React, { useCallback, useEffect, useState } from 'react'
import { Loader2, Play, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'

/**
 * Atualização automática do preço e do valor recebido do canal (pocketbase/hooks/
 * precos_canal_auto.js): todo dia a partir das 6h (Brasília) o servidor lê os anúncios no
 * marketplace e grava em produtos_precos_canal, que alimenta Relatórios > Margem por Canal.
 * Só leitura no marketplace.
 */

type Marketplace = 'mercadolivre' | 'amazon' | 'tiktok'

interface Resumo {
  anuncios_lidos?: number
  produtos_gravados?: number
  novos?: number
  alterados?: number
  sem_produto?: number
  skus_sem_produto?: { sku: string; anuncio: string }[]
  erros?: number
  pedidos_lidos?: number
  pedidos_usados?: number
  skus_com_venda?: number
  mantidos_preco_digitado?: number
  limpos?: number
  erros_por_tipo?: Record<string, number>
  repetidos?: number
  /** Versão do código que fez a rodada (para conferir se o Skip recarregou o hook). */
  versao?: string
  diferencas?: {
    codigo: string
    nome: string
    anuncio: string
    preco_antes: number
    preco: number
    recebido_antes: number
    recebido: number
    origem_antes: string
  }[]
}

const brl = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

interface Automacao {
  ativo: boolean
  executar_agora?: boolean
  status: string
  ultimo_dia: string
  iniciado_em: string
  terminado_em: string
  mensagem?: string
  resumo?: Resumo | null
  progresso?: { fase: string; feitos: number; total: number } | null
}

const NOME: Record<Marketplace, string> = {
  mercadolivre: 'Mercado Livre',
  amazon: 'Amazon',
  tiktok: 'TikTok Shop',
}

const msgErro = (err: unknown) => {
  const e = err as { response?: { mensagem?: string; message?: string }; message?: string }
  return e?.response?.mensagem || e?.response?.message || e?.message || 'Erro desconhecido.'
}

const dataHora = (iso: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(d.getTime())
    ? ''
    : d.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
}

const corStatus: Record<string, string> = {
  Concluída: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Erro: 'bg-red-50 text-red-700 border-red-200',
  Executando: 'bg-blue-50 text-blue-700 border-blue-200',
}

const FASE: Record<string, string> = {
  listar: 'Listando anúncios e extratos',
  transacoes: 'Lendo os extratos do TikTok',
  pedidos: 'Lendo os itens dos pedidos',
  calcular: 'Calculando',
  precos: 'Lendo preço, tarifa e frete',
  repetir: 'Lendo de novo os anúncios que falharam',
  limpar: 'Conferindo SKUs repetidos',
  gravar: 'Gravando no Trevvo',
}

export const AtualizacaoPrecosCanal: React.FC<{
  empresaId: string
  marketplace: Marketplace
}> = ({ empresaId, marketplace }) => {
  const [auto, setAuto] = useState<Automacao | null>(null)
  const [versaoHook, setVersaoHook] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [verSkus, setVerSkus] = useState(false)

  const chamar = useCallback(
    async (acao: 'estado' | 'salvar' | 'executar_agora', ativo?: boolean) => {
      const r = await pb.send<{
        sucesso: boolean
        automacao: Automacao
        mensagem?: string
        versao_hook?: string
      }>('/backend/v1/precos-canal/automacao', {
        method: 'POST',
        body: { empresa_id: empresaId, marketplace, acao, ativo },
        requestKey: null,
      })
      setAuto(r.automacao)
      if (r.versao_hook) setVersaoHook(r.versao_hook)
      return r
    },
    [empresaId, marketplace],
  )

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      await chamar('estado')
    } catch (err) {
      toast({
        title: 'Não foi possível ler a atualização automática',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [chamar])

  useEffect(() => {
    carregar()
  }, [carregar])

  // Enquanto roda, atualiza o andamento a cada 20 s.
  useEffect(() => {
    if (auto?.status !== 'Executando' && !auto?.executar_agora) return
    const t = setInterval(() => {
      chamar('estado').catch(() => undefined)
    }, 20000)
    return () => clearInterval(t)
  }, [auto?.status, auto?.executar_agora, chamar])

  const alternar = async (ativo: boolean) => {
    setSalvando(true)
    try {
      await chamar('salvar', ativo)
      toast({
        title: ativo ? 'Atualização automática ligada' : 'Atualização automática desligada',
        description: ativo ? 'Roda todo dia a partir das 6h (horário de Brasília).' : undefined,
      })
    } catch (err) {
      toast({ title: 'Não foi possível salvar', description: msgErro(err), variant: 'destructive' })
    } finally {
      setSalvando(false)
    }
  }

  const executarAgora = async () => {
    setSalvando(true)
    try {
      const r = await chamar('executar_agora')
      toast({
        title: r.mensagem || 'Atualização pedida',
        description: r.mensagem ? undefined : 'Começa em até 2 minutos e leva cerca de 1 hora.',
      })
    } catch (err) {
      toast({
        title: 'Não foi possível iniciar',
        description: msgErro(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const resumo = auto?.resumo
  const nome = NOME[marketplace]

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          Atualização automática de preço e valor recebido
          {auto?.status && (
            <Badge variant="outline" className={corStatus[auto.status] || ''}>
              {auto.status}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          {marketplace === 'tiktok' ? (
            <>
              Todo dia a partir das 6h o Trevvo lê os extratos do TikTok Shop dos últimos 30 dias
              (API de Finanças) e grava no canal TikTok o preço vendido e o valor liquidado por
              unidade (mediana dos pedidos, já sem comissão, taxas e frete), usados em{' '}
              <Link to="/relatorios/margem-canais" className="text-blue-600 hover:underline">
                Margem por Canal
              </Link>
              . Só entram pedidos já liquidados, de um único SKU e sem reembolso. O produto vem do
              vínculo do anúncio ou do SKU igual à Referência. SKU sem venda no período fica como
              está. Nada é alterado no TikTok.
            </>
          ) : marketplace === 'amazon' ? (
            <>
              Todo dia a partir das 6h o Trevvo lê as vendas da Amazon dos últimos 30 dias (API de
              Finanças) e grava no canal Amazon o preço vendido e o valor recebido por unidade
              (mediana dos pedidos, com tarifas, envio e promoções), usados em{' '}
              <Link to="/relatorios/margem-canais" className="text-blue-600 hover:underline">
                Margem por Canal
              </Link>
              . É a mesma conta da importação do relatório de transações. Só entram os SKUs com
              vínculo ao produto; SKU sem venda no período fica como está. Nada é alterado na
              Amazon.
            </>
          ) : (
            <>
              Todo dia a partir das 6h o Trevvo lê no {nome} o preço de venda atual, a tarifa e o
              frete cobrado de cada anúncio ativo ou pausado e grava o preço e o valor recebido no
              canal {nome}, usados em{' '}
              <Link to="/relatorios/margem-canais" className="text-blue-600 hover:underline">
                Margem por Canal
              </Link>
              . O produto é achado pelo vínculo do anúncio ou pelo SKU igual à Referência. Quando um
              produto tem mais de um anúncio, vale o ativo de menor valor recebido. Nada é alterado
              no {nome}.
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <Switch
              checked={!!auto?.ativo}
              disabled={salvando || carregando}
              onCheckedChange={(v) => alternar(v)}
            />
            Atualizar todo dia
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={executarAgora}
            disabled={salvando || auto?.status === 'Executando' || !!auto?.executar_agora}
          >
            {salvando ? (
              <Loader2 className="h-4 w-4 mr-1 animate-spin" />
            ) : (
              <Play className="h-4 w-4 mr-1" />
            )}
            Executar agora
          </Button>
          <Button size="sm" variant="ghost" onClick={carregar} disabled={carregando}>
            <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {auto?.executar_agora && auto.status !== 'Executando' && (
          <p className="text-slate-600">Aguardando início (até 2 minutos).</p>
        )}
        {auto?.status === 'Executando' && auto.progresso && (
          <p className="text-slate-600">
            {FASE[auto.progresso.fase] || 'Em andamento'}
            {auto.progresso.fase === 'precos' && auto.progresso.total > 0
              ? `: ${auto.progresso.feitos} de ${auto.progresso.total} anúncios`
              : ''}
            . Iniciada {dataHora(auto.iniciado_em)}.
          </p>
        )}
        {auto?.status === 'Erro' && auto.mensagem && (
          <p className="text-red-700">{auto.mensagem}</p>
        )}
        {auto?.status === 'Concluída' && resumo && (
          <div className="space-y-1 text-slate-700">
            <p>
              Última atualização: {dataHora(auto.terminado_em)}.{' '}
              {marketplace !== 'mercadolivre'
                ? `${resumo.pedidos_lidos || 0} pedidos lidos (${resumo.pedidos_usados || 0} usados no cálculo), ${resumo.skus_com_venda || 0} SKUs com venda,`
                : `${resumo.anuncios_lidos || 0} anúncios lidos,`}{' '}
              {resumo.produtos_gravados || 0} produtos gravados ({resumo.alterados || 0} com valor
              diferente do anterior, {resumo.novos || 0} novos no canal).
              {resumo.repetidos ? ` ${resumo.repetidos} anúncios lidos de novo.` : ''}
              {resumo.erros
                ? ` ${resumo.erros} leituras com falha (${Object.entries(
                    resumo.erros_por_tipo || {},
                  )
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(', ')}).`
                : ''}
              {resumo.mantidos_preco_digitado
                ? ` ${resumo.mantidos_preco_digitado} com preço digitado mantido (sem venda no preço novo).`
                : ''}
              {resumo.limpos ? ` ${resumo.limpos} zerados (SKU de outro produto).` : ''}
            </p>
            <p className="text-[11px] text-slate-400">
              Rodada feita pela versão {resumo.versao || 'antiga (antes de 11/12)'}
              {versaoHook ? ` · servidor agora: ${versaoHook}` : ''}
            </p>
            {(resumo.sem_produto || 0) > 0 && (
              <p className="text-amber-700">
                {marketplace !== 'mercadolivre'
                  ? `${resumo.sem_produto} SKUs com venda sem vínculo a produto do Trevvo.`
                  : `${resumo.sem_produto} anúncios/variações sem produto no Trevvo (SKU sem Referência igual e sem vínculo).`}{' '}
                <button type="button" className="underline" onClick={() => setVerSkus((v) => !v)}>
                  {verSkus ? 'Esconder' : 'Ver SKUs'}
                </button>
              </p>
            )}
            {verSkus && (
              <div className="max-h-48 overflow-auto rounded border bg-slate-50 p-2 text-xs font-mono">
                {(resumo.skus_sem_produto || []).map((s) => (
                  <div key={s.sku}>
                    {s.sku} → {s.anuncio}
                  </div>
                ))}
              </div>
            )}
            {(resumo.diferencas || []).length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-slate-600">
                  Maiores mudanças no valor recebido ({(resumo.diferencas || []).length})
                </summary>
                <table className="mt-1 w-full">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="p-1">Produto</th>
                      <th className="p-1 text-right">Preço antes → agora</th>
                      <th className="p-1 text-right">Recebido antes → agora</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(resumo.diferencas || []).map((d, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-1">
                          {d.codigo} {d.nome}
                          <span className="text-slate-400"> {d.anuncio}</span>
                        </td>
                        <td className="p-1 text-right whitespace-nowrap">
                          {brl(d.preco_antes)} → {brl(d.preco)}
                        </td>
                        <td className="p-1 text-right whitespace-nowrap">
                          {brl(d.recebido_antes)} → {brl(d.recebido)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default AtualizacaoPrecosCanal
