import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Boxes, Loader2, Plus, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { SelectProduto } from '@/components/SelectProduto'
import {
  KitDoProduto,
  calcularDisponivelDoKit,
  converterProdutoEmKit,
  criarKitDoProduto,
  listarKitsDoProduto,
  sugerirDescricaoKit,
} from '@/services/kits'

const brl = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

interface KitsDoProdutoProps {
  produtoId: string
  descricao: string
  precoVenda: number
  podeCriar: boolean
}

/**
 * Aba "Kits" do produto base: lista os kits que usam este produto e cria novos kits
 * (produto próprio tipo Kit, código próprio = SKU dos anúncios, sem estoque próprio).
 */
export const KitsDoProduto: React.FC<KitsDoProdutoProps> = ({
  produtoId,
  descricao,
  precoVenda,
  podeCriar,
}) => {
  const { toast } = useToast()
  const navigate = useNavigate()
  const { empresas } = useEmpresaAtiva()
  const [kits, setKits] = useState<KitDoProduto[]>([])
  const [disponivel, setDisponivel] = useState<Record<string, Record<string, number>>>({})
  const [carregando, setCarregando] = useState(true)
  const [aberto, setAberto] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [convAberto, setConvAberto] = useState(false)
  const [convBase, setConvBase] = useState('')
  const [convQtd, setConvQtd] = useState('')
  const [form, setForm] = useState({
    quantidade: '',
    descricao: '',
    preco: '',
    gtin: '',
  })

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const lista = await listarKitsDoProduto(produtoId)
      setKits(lista)
      const ids = empresas.map((e) => e.id)
      const mapa: Record<string, Record<string, number>> = {}
      for (const k of lista) {
        const disp = await calcularDisponivelDoKit(k.kit.id, ids)
        mapa[k.kit.id] = Object.fromEntries(disp.map((d) => [d.empresa_id, d.disponivel]))
      }
      setDisponivel(mapa)
    } catch (err) {
      toast({
        title: 'Erro ao carregar os kits',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [produtoId, empresas, toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const abrirNovo = () => {
    setForm({ quantidade: '', descricao: '', preco: '', gtin: '' })
    setAberto(true)
  }

  const mudarQuantidade = (valor: string) => {
    const q = parseInt(valor, 10)
    setForm((f) => {
      const descricaoAntiga = sugerirDescricaoKit({ descricao }, parseInt(f.quantidade, 10) || 0)
      const descricaoFoiSugerida = !f.descricao || f.descricao === descricaoAntiga
      const precoAntigo = f.quantidade
        ? (precoVenda * (parseInt(f.quantidade, 10) || 0)).toFixed(2)
        : ''
      const precoFoiSugerido = !f.preco || f.preco === precoAntigo
      return {
        ...f,
        quantidade: valor,
        descricao:
          descricaoFoiSugerida && q > 0 ? sugerirDescricaoKit({ descricao }, q) : f.descricao,
        preco: precoFoiSugerido && q > 0 && precoVenda > 0 ? (precoVenda * q).toFixed(2) : f.preco,
      }
    })
  }

  const salvar = async () => {
    setSalvando(true)
    try {
      const kit = await criarKitDoProduto(produtoId, {
        quantidade: parseInt(form.quantidade, 10),
        descricao: form.descricao,
        preco_venda: Number(String(form.preco).replace(',', '.')),
        gtin: form.gtin,
      })
      toast({
        title: `Kit #${kit.codigo} criado`,
        description: 'Complete foto, medidas e descrição do site no cadastro do kit.',
      })
      setAberto(false)
      carregar()
    } catch (err) {
      toast({
        title: 'Não foi possível criar o kit',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const nomeEmpresa = (id: string) => {
    const e = empresas.find((x) => x.id === id)
    return e ? e.nome_fantasia || e.razao_social : 'loja'
  }

  const converter = async () => {
    setSalvando(true)
    try {
      const r = await converterProdutoEmKit(produtoId, convBase, parseInt(convQtd, 10))
      const movidos = r.saldosMovidos
        .map((m) => `${nomeEmpresa(m.empresa_id)}: ${m.kits} kit(s) = ${m.unidadesBase} un.`)
        .join('; ')
      toast({
        title: `Produto #${r.kit.codigo} agora é um kit`,
        description:
          (movidos
            ? `Saldo passado para o produto base: ${movidos}.`
            : 'Não havia saldo para mover.') +
          (r.fiscalAlterado.length > 0
            ? ` Fiscal copiado do produto base (${r.fiscalAlterado.join(', ')}).`
            : ''),
      })
      setConvAberto(false)
      // O tipo mudou: recarrega a página para mostrar as abas do kit
      navigate(0)
    } catch (err) {
      toast({
        title: 'Não foi possível converter',
        description: err instanceof Error ? err.message : '',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card>
      <CardContent className="pt-6 space-y-4 text-xs">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-semibold text-slate-900 text-sm">Kits deste produto</h3>
            <p className="text-slate-500 text-[11px] max-w-2xl">
              Cada kit é um produto com código próprio (use esse código como SKU nos anúncios),
              descrição e preço próprios. O kit não tem estoque: o disponível é calculado pelo saldo
              deste produto, e a venda do kit baixa este produto. Kit que já vem pronto do
              fornecedor é cadastrado como produto normal, não aqui.
            </p>
          </div>
          {podeCriar && (
            <Button
              type="button"
              size="sm"
              onClick={abrirNovo}
              className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white shrink-0"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Novo kit
            </Button>
          )}
        </div>

        {carregando ? (
          <div className="py-8 flex justify-center text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : kits.length === 0 ? (
          <div className="py-8 text-center text-slate-400 border border-dashed border-slate-200 rounded-lg">
            <Boxes className="h-8 w-8 text-slate-300 mx-auto mb-2" />
            <p className="font-medium text-slate-600">Nenhum kit deste produto</p>
          </div>
        ) : (
          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">Código (SKU)</th>
                  <th className="p-2.5">Descrição do kit</th>
                  <th className="p-2.5 text-center">Qtd. deste produto</th>
                  <th className="p-2.5 text-right">Preço</th>
                  {empresas.map((e) => (
                    <th key={e.id} className="p-2.5 text-center">
                      Disp. {e.nome_fantasia || e.razao_social}
                    </th>
                  ))}
                  <th className="p-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {kits.map((k) => (
                  <tr key={k.vinculoId} className="hover:bg-slate-50">
                    <td className="p-2.5 font-mono font-bold text-slate-700">#{k.kit.codigo}</td>
                    <td className="p-2.5 font-medium text-slate-900">
                      {k.kit.descricao}
                      {!k.kit.ativo && (
                        <Badge variant="outline" className="ml-2 text-[10px]">
                          Inativo
                        </Badge>
                      )}
                      {k.totalItens > 1 && (
                        <Badge variant="outline" className="ml-2 text-[10px]">
                          + {k.totalItens - 1} outro(s) item(ns)
                        </Badge>
                      )}
                    </td>
                    <td className="p-2.5 text-center font-bold text-blue-700">{k.quantidade}</td>
                    <td className="p-2.5 text-right">{brl(k.kit.preco_venda || 0)}</td>
                    {empresas.map((e) => (
                      <td key={e.id} className="p-2.5 text-center">
                        {disponivel[k.kit.id]?.[e.id] ?? 0}
                      </td>
                    ))}
                    <td className="p-2.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        onClick={() => navigate(`/cadastros/produtos/${k.kit.id}/editar`)}
                      >
                        <ExternalLink className="h-3.5 w-3.5 mr-1" /> Abrir
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {podeCriar && !carregando && kits.length === 0 && (
          <div className="border-t border-slate-100 pt-3 flex items-center justify-between gap-4">
            <p className="text-[11px] text-slate-500">
              Este produto é um kit montado pela loja (ex.: veio do Uniplus como &quot;KIT 03UN
              ...&quot;, com código e estoque próprios)? Converta em kit mantendo o mesmo código: o
              saldo dele passa para o produto base.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs shrink-0"
              onClick={() => {
                setConvBase('')
                setConvQtd('')
                setConvAberto(true)
              }}
            >
              Converter este produto em kit
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={convAberto} onOpenChange={(v) => !salvando && setConvAberto(v)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Converter em kit</DialogTitle>
            <DialogDescription>
              &quot;{descricao}&quot; vira um kit com o mesmo código, unidade KIT e sem estoque
              próprio. O saldo dele em cada loja vira saldo do produto base (ex.: 5 kits de 3 = 15
              un.), com ajuste no Kardex dos dois. O fiscal (NCM, CEST, origem, perfil e tributos)
              passa a ser o do produto base.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Produto base (o item avulso)</Label>
              <SelectProduto
                value={convBase}
                onChange={(pid) => setConvBase(pid)}
                filtroTipo="Produto"
              />
            </div>
            <div className="space-y-1">
              <Label>Quantas unidades do produto base o kit tem</Label>
              <Input
                type="number"
                min={2}
                step={1}
                value={convQtd}
                onChange={(e) => setConvQtd(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConvAberto(false)} disabled={salvando}>
              Cancelar
            </Button>
            <Button onClick={converter} disabled={salvando || !convBase || !convQtd}>
              {salvando && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              Converter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={aberto} onOpenChange={(v) => !salvando && setAberto(v)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Novo kit</DialogTitle>
            <DialogDescription>
              Cria um produto do tipo Kit com código novo, unidade KIT e o fiscal deste produto. Na
              nota ele sai como 1 kit com a descrição abaixo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Quantidade deste produto no kit</Label>
              <Input
                type="number"
                min={2}
                step={1}
                value={form.quantidade}
                onChange={(e) => mudarQuantidade(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1">
              <Label>Descrição do kit (sai na nota e no anúncio)</Label>
              <Input
                maxLength={120}
                value={form.descricao}
                onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Preço de venda do kit</Label>
                <Input
                  inputMode="decimal"
                  value={form.preco}
                  onChange={(e) => setForm((f) => ({ ...f, preco: e.target.value }))}
                />
                {precoVenda > 0 && (
                  <p className="text-[10px] text-slate-500">
                    Produto avulso: {brl(precoVenda)} cada
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label>EAN do kit (opcional)</Label>
                <Input
                  value={form.gtin}
                  onChange={(e) => setForm((f) => ({ ...f, gtin: e.target.value }))}
                  placeholder="Deixe vazio se não tiver"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Depois de criar, abra o kit para colocar foto, medidas da embalagem, descrição do site
              e preço por loja.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)} disabled={salvando}>
              Cancelar
            </Button>
            <Button onClick={salvar} disabled={salvando || !form.quantidade}>
              {salvando && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              Criar kit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
