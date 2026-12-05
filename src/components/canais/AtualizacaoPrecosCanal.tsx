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

type Marketplace = 'mercadolivre'

interface Resumo {
  anuncios_lidos?: number
  produtos_gravados?: number
  novos?: number
  alterados?: number
  sem_produto?: number
  skus_sem_produto?: { sku: string; anuncio: string }[]
  erros?: number
}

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

const NOME: Record<Marketplace, string> = { mercadolivre: 'Mercado Livre' }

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
  listar: 'Listando anúncios',
  precos: 'Lendo preço, tarifa e frete',
  gravar: 'Gravando no Trevvo',
}

export const AtualizacaoPrecosCanal: React.FC<{
  empresaId: string
  marketplace: Marketplace
}> = ({ empresaId, marketplace }) => {
  const [auto, setAuto] = useState<Automacao | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [verSkus, setVerSkus] = useState(false)

  const chamar = useCallback(
    async (acao: 'estado' | 'salvar' | 'executar_agora', ativo?: boolean) => {
      const r = await pb.send<{ sucesso: boolean; automacao: Automacao; mensagem?: string }>(
        '/backend/v1/precos-canal/automacao',
        {
          method: 'POST',
          body: { empresa_id: empresaId, marketplace, acao, ativo },
          requestKey: null,
        },
      )
      setAuto(r.automacao)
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
          Todo dia a partir das 6h o Trevvo lê no {nome} o preço de venda atual, a tarifa e o frete
          cobrado de cada anúncio ativo ou pausado e grava o preço e o valor recebido no canal{' '}
          {nome}, usados em{' '}
          <Link to="/relatorios/margem-canais" className="text-blue-600 hover:underline">
            Margem por Canal
          </Link>
          . O produto é achado pelo vínculo do anúncio ou pelo SKU igual à Referência. Quando um
          produto tem mais de um anúncio, vale o ativo de menor valor recebido. Nada é alterado no{' '}
          {nome}.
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
              Última atualização: {dataHora(auto.terminado_em)}. {resumo.anuncios_lidos || 0}{' '}
              anúncios lidos, {resumo.produtos_gravados || 0} produtos gravados (
              {resumo.alterados || 0} com valor diferente do anterior, {resumo.novos || 0} novos no
              canal).
              {resumo.erros ? ` ${resumo.erros} leituras com falha.` : ''}
            </p>
            {(resumo.sem_produto || 0) > 0 && (
              <p className="text-amber-700">
                {resumo.sem_produto} anúncios/variações sem produto no Trevvo (SKU sem Referência
                igual e sem vínculo).{' '}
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
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default AtualizacaoPrecosCanal
