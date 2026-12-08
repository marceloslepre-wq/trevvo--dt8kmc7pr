import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import ListaSeparacao from '@/components/vendas/ListaSeparacao'

/**
 * Vendas e PDV > Separação de pedidos.
 * Lista de separação dos pedidos de marketplace / site da empresa ativa (antes ficava em
 * Configurações > Integração Tray).
 */
export default function SeparacaoPedidosPage() {
  const navigate = useNavigate()
  const { empresaAtiva } = useEmpresaAtiva()
  const empresaId = empresaAtiva?.id || ''

  return (
    <div className="space-y-4 p-4 md:p-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-slate-900">
            Separação de pedidos
          </h1>
          <p className="text-xs md:text-sm text-slate-500 mt-0.5">
            Pedidos dos marketplaces e do site: o que separar, somado por produto ou por pedido.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-xs gap-1.5"
          onClick={() => navigate('/movel/envio')}
        >
          <Smartphone size={14} />
          <span>Separação e envio (celular)</span>
        </Button>
      </div>

      {empresaId ? (
        <ListaSeparacao key={`separacao-${empresaId}`} empresaId={empresaId} />
      ) : (
        <p className="text-sm text-slate-500">Selecione uma empresa no topo da tela.</p>
      )}
    </div>
  )
}
