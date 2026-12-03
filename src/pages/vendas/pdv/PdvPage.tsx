import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useEmpresaAtiva } from '@/contexts/EmpresaContext'
import { useAuth } from '@/contexts/AuthContext'
import { usePermissoes } from '@/contexts/PermissoesContext'
import { useToast } from '@/hooks/use-toast'

import { obterSessaoAbertaOperador, CaixaSessao } from '@/services/caixa'
import { resolverOperadorErpId } from '@/services/operadorErp'
import { listarTerminais, obterTerminalPorId, PdvTerminal } from '@/services/terminais'
import {
  obterOuCriarConfigVendasEmpresa,
  obterOuCriarConsumidorFinal,
  ConfigVendasEmpresa,
} from '@/services/configVendas'
import { listarFormasPagamento, FormaPagamento } from '@/services/formasPagamento'
import { listarContasFinanceiras, ContaFinanceira } from '@/services/contasFinanceiras'
import { listarTodasCondicoesAtivas, CondicaoPagamento } from '@/services/condicoesPagamento'
import {
  salvarVenda,
  finalizarVenda,
  obterVendaCompleta,
  SalvarVendaInput,
  Venda,
  VendaItem,
  VendaPagamento,
} from '@/services/vendas'
import { imprimirComprovanteNaoFiscal, DadosImpressaoVenda } from '@/services/vendasImpressao'
import { registrarAuditoria } from '@/services/auditoria'
import type { Produto } from '@/services/produtos'
import type { Cliente } from '@/services/clientes'
import type { Usuario } from '@/services/usuarios'

import {
  ItemCarrinhoPDV,
  VendaRascunhoPDV,
  salvarRascunhoPDV,
  obterRascunhoPDV,
  limparRascunhoPDV,
  carregarCatalogoProdutosPDV,
  interpretarEntradaPDV,
  consultarProdutoPorCodigoNoServidorPDV,
  atualizarProdutoNoCachePDV,
} from '@/services/pdv'

import { ModalAbrirCaixa } from '@/pages/vendas/caixa/ModalAbrirCaixa'
import { ModalFecharCaixa } from '@/pages/vendas/caixa/ModalFecharCaixa'
import { ModalSangria } from '@/pages/vendas/caixa/ModalSangria'
import { ModalSuprimento } from '@/pages/vendas/caixa/ModalSuprimento'
import { ModalPagamentoPDV } from './ModalPagamentoPDV'
import { ModalBuscaProdutoPDV } from './ModalBuscaProdutoPDV'
import { ModalClientePDV } from './ModalClientePDV'
import { ModalVendedorPDV } from './ModalVendedorPDV'
import {
  ModalQuantidadeItemPDV,
  ModalDescontoItemPDV,
  ModalDescontoTotalPDV,
  ModalCancelarItemPDV,
} from './ModaisOperacoesPDV'

import {
  Barcode,
  Search,
  ShoppingCart,
  User,
  UserCheck,
  Percent,
  XCircle,
  ArrowRightLeft,
  DollarSign,
  Maximize2,
  Minimize2,
  Clock,
  Wifi,
  WifiOff,
  AlertTriangle,
  RotateCcw,
  CheckCircle,
  Package,
  Receipt,
  Printer,
  RefreshCw,
  Send,
  Inbox,
} from 'lucide-react'
import { obterConfigFiscalEmpresa, ConfigEmissaoFiscal } from '@/services/configEmissaoFiscal'
import { emitirNFCeVenda, imprimirDanfeUrl } from '@/services/fiscalIntegracao'
import { salvarCliente } from '@/services/clientes'
import { EnviarDocumentoFiscal } from '@/components/fiscal/EnviarDocumentoFiscal'
import { AvisoProdutoInativo } from '@/components/AvisoProdutoInativo'
import { aplicarPrecosDaEmpresa } from '@/services/precosEmpresa'
import { obterClientePorId } from '@/services/clientes'
import { obterUsuario } from '@/services/usuarios'
import { precoPorQuantidade, temPrecoAtacado } from '@/services/precoAtacado'
import {
  enviarVendaParaCaixa,
  listarVendasPendentes,
  contarVendasPendentes,
  puxarVendaPendente,
  concluirVendaPendente,
  devolverVendaPendenteParaFila,
  descartarVendaPendente,
  VendaPendentePDV,
} from '@/services/pdvPendentes'

const MENSAGEM_BLOQUEIO_TROCA_EMPRESA = 'Feche o caixa (ou saia do PDV) para trocar de empresa'

export const PdvPage: React.FC = () => {
  const { empresaAtiva, empresas, selecionarEmpresa, definirBloqueioTrocaEmpresa } =
    useEmpresaAtiva()
  const { user } = useAuth()
  const { usuarioERP, pode } = usePermissoes()
  const usuario = usuarioERP || (user ? { id: user.id, nome: user.name || user.email } : null)
  const { toast } = useToast()
  const navigate = useNavigate()

  // Sessão de Caixa e Terminal
  const [sessaoCaixa, setSessaoCaixa] = useState<CaixaSessao | null>(null)
  const [terminais, setTerminais] = useState<PdvTerminal[]>([])
  const [terminalAtivo, setTerminalAtivo] = useState<PdvTerminal | null>(null)
  const [configVendas, setConfigVendas] = useState<ConfigVendasEmpresa | null>(null)
  const [configFiscal, setConfigFiscal] = useState<ConfigEmissaoFiscal | null>(null)
  const [formasPagamento, setFormasPagamento] = useState<FormaPagamento[]>([])
  const [contasFinanceiras, setContasFinanceiras] = useState<ContaFinanceira[]>([])
  const [condicoesPagamento, setCondicoesPagamento] = useState<CondicaoPagamento[]>([])

  // Modal de Aviso de Rejeição de NFC-e no PDV
  const [modalRejeicaoNfceAberto, setModalRejeicaoNfceAberto] = useState(false)
  const [dadosRejeicaoNfce, setDadosRejeicaoNfce] = useState<{
    vendaId: string
    numeroVenda: number
    motivo: string
    erroInterno?: boolean
  } | null>(null)
  const [reemitindoNfce, setReemitindoNfce] = useState(false)

  // Catálogo de produtos em memória
  const [produtosCatalogo, setProdutosCatalogo] = useState<Produto[]>([])
  const [carregandoCatalogo, setCarregandoCatalogo] = useState(false)

  // Status de rede
  const [online, setOnline] = useState(navigator.onLine)

  // Estado da Venda Atual
  const [itens, setItens] = useState<ItemCarrinhoPDV[]>([])
  const [descontoTotal, setDescontoTotal] = useState(0)
  // Frete de entrega a domicílio cobrado do cliente (soma no total; NFC-e sai como entrega)
  const [freteValor, setFreteValor] = useState(0)
  const [modalFreteAberto, setModalFreteAberto] = useState(false)
  const [freteDigitado, setFreteDigitado] = useState('')
  const [cliente, setCliente] = useState<Cliente | null>(null)
  const [cpfCnpjCupom, setCpfCnpjCupom] = useState('')
  // Cliente pediu NF-e modelo 55: finaliza no caixa (entra na gaveta) sem emitir NFC-e;
  // a NF-e sai depois pela própria venda, em Orçamentos e Pedidos > Emitir NF-e.
  const [querNfe55, setQuerNfe55] = useState(false)
  const [vendedor, setVendedor] = useState<Usuario | null>(null)
  // Venda enviada para o caixa por outro terminal e puxada para este PDV
  const [pendenteAtualId, setPendenteAtualId] = useState('')
  const [modalPendentesAberto, setModalPendentesAberto] = useState(false)
  const [listaPendentes, setListaPendentes] = useState<VendaPendentePDV[]>([])
  const [carregandoPendentes, setCarregandoPendentes] = useState(false)
  const [qtdPendentes, setQtdPendentes] = useState(0)
  const [enviandoParaCaixa, setEnviandoParaCaixa] = useState(false)
  // Vendedor da venda puxada (garante a comissão mesmo se o cadastro não carregar na tela)
  const vendedorPendenteRef = useRef('')

  // Leitura de Entrada
  const [entradaLeitor, setEntradaLeitor] = useState('')
  const inputLeitorRef = useRef<HTMLInputElement>(null)
  const [mensagemStatus, setMensagemStatus] = useState<string | null>(null)
  // Código lido que não achou produto ativo: o aviso procura cadastro inativo (Reativar)
  const [termoInativoPdv, setTermoInativoPdv] = useState('')
  const [tipoMensagemStatus, setTipoMensagemStatus] = useState<'info' | 'erro' | 'sucesso'>('info')

  // Relógio Topo
  const [horaAtual, setHoraAtual] = useState(new Date().toLocaleTimeString('pt-BR'))

  // Tela Cheia
  const [isFullScreen, setIsFullScreen] = useState(false)

  // Modais
  const [modalAbrirCaixaAberto, setModalAbrirCaixaAberto] = useState(false)
  const [modalFecharCaixaAberto, setModalFecharCaixaAberto] = useState(false)
  const [modalSangriaAberto, setModalSangriaAberto] = useState(false)
  const [modalSuprimentoAberto, setModalSuprimentoAberto] = useState(false)
  const [modalPagamentoAberto, setModalPagamentoAberto] = useState(false)
  const [modalBuscaProdutoAberto, setModalBuscaProdutoAberto] = useState(false)
  const [modalClienteAberto, setModalClienteAberto] = useState(false)
  const [modalVendedorAberto, setModalVendedorAberto] = useState(false)
  const [modalQtdItemAberto, setModalQtdItemAberto] = useState(false)
  const [modalDescontoItemAberto, setModalDescontoItemAberto] = useState(false)
  const [modalDescontoTotalAberto, setModalDescontoTotalAberto] = useState(false)
  const [modalCancelarItemAberto, setModalCancelarItemAberto] = useState(false)
  const [modalPerguntaRascunhoAberto, setModalPerguntaRascunhoAberto] = useState(false)
  const [rascunhoPendente, setRascunhoPendente] = useState<VendaRascunhoPDV | null>(null)

  // Modal de Envio do Cupom (NFC-e Autorizada): estado por venda concluída.
  const [dadosEnvioCupom, setDadosEnvioCupom] = useState<{
    numero: number
    serie: string
    chave: string
    valorTotal: number
    formasPagamentoTexto: string
    celularCliente: string
    emailCliente: string
    caminhoDanfe?: string
    focusBaseUrl?: string
    urlConsulta?: string
    urlImpressao?: string
  } | null>(null)
  const [modalEnvioCupomAberto, setModalEnvioCupomAberto] = useState(false)
  const [clienteParaSalvarContato, setClienteParaSalvarContato] = useState<Cliente | null>(null)
  const [clienteAtualizadoParaContato, setClienteAtualizadoParaContato] = useState<Cliente | null>(
    null,
  )
  // Esc dentro do modal de envio: fecha e devolve o foco ao campo de código
  useEffect(() => {
    if (!modalEnvioCupomAberto) return
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        fecharModalEnvioCupom()
      }
    }
    window.addEventListener('keydown', handleEsc, true)
    return () => window.removeEventListener('keydown', handleEsc, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalEnvioCupomAberto])

  // Lista com auto-scroll
  const itensFimRef = useRef<HTMLDivElement>(null)

  // Foco no campo de leitura sempre que possível
  const focarLeitor = useCallback(() => {
    setTimeout(() => {
      inputLeitorRef.current?.focus()
    }, 60)
  }, [])

  // Atualiza relógio
  useEffect(() => {
    const timer = setInterval(() => {
      setHoraAtual(new Date().toLocaleTimeString('pt-BR'))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Monitora online/offline
  useEffect(() => {
    const handleOnline = () => {
      setOnline(true)
      toast({
        title: 'Conexão restabelecida',
        description: 'Sistema PDV online.',
      })
    }
    const handleOffline = () => {
      setOnline(false)
      toast({
        title: 'Sem conexão com a internet',
        description: 'Vendas não poderão ser finalizadas até a conexão voltar.',
        variant: 'destructive',
      })
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [toast])

  // Carrega configurações iniciais
  const carregarDadosIniciais = useCallback(async () => {
    if (!empresaAtiva?.id) return

    try {
      // Sessão de caixa é gravada com o id do registro ERP (coleção usuarios),
      // não com o id do login (coleção users) — mesmo caso das v0.0.249/v0.0.251.
      const operadorErpId = usuarioERP?.id || (await resolverOperadorErpId()) || ''
      if (!operadorErpId) return

      const [sessao, terms, cfg, formas, contas, conds, cfgFiscal] = await Promise.all([
        obterSessaoAbertaOperador(empresaAtiva.id, operadorErpId),
        listarTerminais(empresaAtiva.id),
        obterOuCriarConfigVendasEmpresa(empresaAtiva.id),
        listarFormasPagamento(empresaAtiva.id),
        listarContasFinanceiras(empresaAtiva.id),
        listarTodasCondicoesAtivas('Vendas'),
        obterConfigFiscalEmpresa(empresaAtiva.id).catch(() => null),
      ])

      setSessaoCaixa(sessao)
      setTerminais(terms)
      setConfigVendas(cfg)
      setConfigFiscal(cfgFiscal)
      setFormasPagamento(formas)
      setContasFinanceiras(contas)
      setCondicoesPagamento(conds)

      if (sessao?.pdv_terminal_id) {
        const t = terms.find((term) => term.id === sessao.pdv_terminal_id) || null
        setTerminalAtivo(t)
      } else if (terms.length > 0) {
        setTerminalAtivo(terms[0])
      }

      if (!sessao) {
        setModalAbrirCaixaAberto(true)
      }
    } catch (err) {
      console.error('Erro ao carregar dados iniciais do PDV:', err)
    }
  }, [empresaAtiva?.id, usuarioERP?.id])

  useEffect(() => {
    carregarDadosIniciais()
  }, [carregarDadosIniciais])

  // Alinha a empresa ativa à empresa do terminal da sessão de caixa aberta do operador.
  // Se a empresa ativa não tem caixa aberto, procura nas empresas permitidas e troca para a do terminal.
  useEffect(() => {
    if (!empresaAtiva?.id || !usuarioERP?.id) return
    let cancelado = false
    const operadorErpId = usuarioERP.id
    const alinhar = async () => {
      try {
        const sessaoAtiva = await obterSessaoAbertaOperador(empresaAtiva.id, operadorErpId)
        if (sessaoAtiva || cancelado) return
        for (const emp of empresas) {
          if (emp.id === empresaAtiva.id) continue
          const s = await obterSessaoAbertaOperador(emp.id, operadorErpId).catch(() => null)
          if (!s || cancelado) continue
          let empresaDoTerminalId = s.empresa_id
          if (s.pdv_terminal_id) {
            const t = await obterTerminalPorId(s.pdv_terminal_id).catch(() => null)
            if (t?.empresa_id) empresaDoTerminalId = t.empresa_id
          }
          const destino = empresas.find((e) => e.id === empresaDoTerminalId)
          if (!destino || destino.id === empresaAtiva.id) return
          selecionarEmpresa(destino.id)
          toast({
            title: 'Empresa ajustada ao caixa aberto',
            description: `O caixa aberto pertence a ${destino.codigo} - ${destino.nome_fantasia || destino.razao_social}. A empresa ativa foi trocada para ela.`,
          })
          return
        }
      } catch (err) {
        console.error('Erro ao alinhar empresa ao caixa aberto do PDV:', err)
      }
    }
    alinhar()
    return () => {
      cancelado = true
    }
    // toast fica fora das dependências para não reexecutar a checagem a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaAtiva?.id, usuarioERP?.id, empresas, selecionarEmpresa])

  // Bloqueia o seletor de empresa do cabeçalho enquanto há caixa aberto ou itens na venda.
  useEffect(() => {
    const bloqueado = Boolean(sessaoCaixa) || itens.length > 0
    definirBloqueioTrocaEmpresa(bloqueado ? MENSAGEM_BLOQUEIO_TROCA_EMPRESA : null)
  }, [sessaoCaixa, itens.length, definirBloqueioTrocaEmpresa])

  // Ao sair do PDV, libera o seletor de empresa.
  useEffect(() => {
    return () => definirBloqueioTrocaEmpresa(null)
  }, [definirBloqueioTrocaEmpresa])

  // Carrega catálogo de produtos na inicialização e atualiza a cada 5 minutos
  const recarregarProdutos = useCallback(
    async (forcar = false) => {
      if (!empresaAtiva?.id) return
      setCarregandoCatalogo(true)
      try {
        const prods = await carregarCatalogoProdutosPDV(empresaAtiva.id, forcar)
        setProdutosCatalogo(prods)
      } catch (err) {
        console.error('Falha ao carregar produtos no PDV:', err)
      } finally {
        setCarregandoCatalogo(false)
      }
    },
    [empresaAtiva?.id],
  )

  useEffect(() => {
    recarregarProdutos(false)
    const interval = setInterval(
      () => {
        recarregarProdutos(true)
      },
      5 * 60 * 1000,
    )
    return () => clearInterval(interval)
  }, [recarregarProdutos])

  // Atualiza a lista de produtos sozinha quando o foco volta para a aba do PDV
  // (troca de aba/janela), no máximo a cada 5 minutos, sem interferir na digitação
  // nem tocar no carrinho/rascunho.
  const ultimaAtualizacaoFocoRef = useRef(0)
  useEffect(() => {
    const atualizarAoVoltarFoco = () => {
      if (document.visibilityState !== 'visible') return
      const agora = Date.now()
      if (agora - ultimaAtualizacaoFocoRef.current < 5 * 60 * 1000) return
      ultimaAtualizacaoFocoRef.current = agora
      recarregarProdutos(true)
    }
    document.addEventListener('visibilitychange', atualizarAoVoltarFoco)
    window.addEventListener('focus', atualizarAoVoltarFoco)
    return () => {
      document.removeEventListener('visibilitychange', atualizarAoVoltarFoco)
      window.removeEventListener('focus', atualizarAoVoltarFoco)
    }
  }, [recarregarProdutos])

  // Checa se há rascunho salvo no localStorage
  useEffect(() => {
    if (empresaAtiva?.id) {
      const rascunho = obterRascunhoPDV(empresaAtiva.id)
      if (rascunho && rascunho.itens.length > 0) {
        setRascunhoPendente(rascunho)
        setModalPerguntaRascunhoAberto(true)
      }
    }
  }, [empresaAtiva?.id])

  // Salva rascunho sempre que itens mudarem
  useEffect(() => {
    if (!empresaAtiva?.id) return
    if (itens.length > 0) {
      salvarRascunhoPDV({
        versao: 1,
        timestamp: Date.now(),
        empresa_id: empresaAtiva.id,
        terminal_id: terminalAtivo?.id,
        caixa_sessao_id: sessaoCaixa?.id,
        cliente_id: cliente?.id || '',
        cliente_nome: cliente?.nome_razao_social,
        cpf_cnpj_consumidor: cpfCnpjCupom,
        vendedor_id: vendedor?.id,
        vendedor_nome: vendedor?.nome,
        desconto_total_valor: descontoTotal,
        valor_frete: freteValor || undefined,
        itens,
        pendente_id: pendenteAtualId || undefined,
      })
    } else {
      limparRascunhoPDV()
    }
  }, [
    itens,
    pendenteAtualId,
    descontoTotal,
    freteValor,
    cliente,
    cpfCnpjCupom,
    vendedor,
    empresaAtiva?.id,
    terminalAtivo?.id,
    sessaoCaixa?.id,
  ])

  // Totais calculados
  const subtotalItens = useMemo(() => {
    return itens.reduce((acc, it) => acc + it.valor_total, 0)
  }, [itens])

  const totalVendaFinal = useMemo(() => {
    const tot = Math.max(0, subtotalItens - descontoTotal) + freteValor
    return Math.max(0, Number(tot.toFixed(2)))
  }, [subtotalItens, descontoTotal, freteValor])

  const totalQuantidadeGeral = useMemo(() => {
    return itens.reduce((acc, it) => acc + it.quantidade, 0)
  }, [itens])

  const ultimoItem = useMemo(() => {
    if (itens.length === 0) return null
    return itens[itens.length - 1]
  }, [itens])

  // Item escolhido para Alterar Qtd (F4) e Desconto Item (F6): clique na linha ou setas ↑ ↓.
  // Vazio = último item lançado (padrão); ao lançar um produto novo volta para o último.
  const [selecionadoTempId, setSelecionadoTempId] = useState('')
  const qtdItensAnteriorRef = useRef(0)
  useEffect(() => {
    if (itens.length > qtdItensAnteriorRef.current) setSelecionadoTempId('')
    qtdItensAnteriorRef.current = itens.length
  }, [itens.length])
  const itemSelecionado = useMemo(
    () => itens.find((it) => it.tempId === selecionadoTempId) || ultimoItem,
    [itens, selecionadoTempId, ultimoItem],
  )

  // Adicionar produto ao carrinho — exige sessão de caixa aberta antes de lançar itens
  const adicionarProdutoAoCarrinho = useCallback(
    (
      produto: Produto,
      quantidade: number,
      precoUnitarioCustom?: number,
      ehBalanca = false,
      pesoBalancaKg?: number,
    ) => {
      if (!sessaoCaixa) {
        setMensagemStatus('Abra o caixa antes de lançar itens na venda.')
        setTipoMensagemStatus('erro')
        setModalAbrirCaixaAberto(true)
        return
      }
      const precoVarejo =
        precoUnitarioCustom !== undefined
          ? precoUnitarioCustom
          : produto.preco_promocional && produto.preco_promocional > 0
            ? produto.preco_promocional
            : produto.preco_venda || 0
      // Preço de atacado quando a quantidade chega à mínima (não vale para etiqueta de balança)
      const usaAtacado = !ehBalanca && temPrecoAtacado(produto)
      const precoUnit = usaAtacado
        ? precoPorQuantidade(produto, quantidade, precoVarejo)
        : precoVarejo

      const totalItem = Number((precoUnit * quantidade).toFixed(2))

      const novoItem: ItemCarrinhoPDV = {
        tempId: Math.random().toString(36).substring(2, 9),
        item: itens.length + 1,
        produto_id: produto.id,
        codigo: produto.codigo,
        descricao: produto.descricao,
        unidade: produto.expand?.unidade_id?.sigla || 'UN',
        quantidade,
        preco_unitario: precoUnit,
        preco_tabela: precoUnit !== precoVarejo ? precoUnit : produto.preco_venda || precoUnit,
        ...(usaAtacado
          ? {
              preco_varejo: precoVarejo,
              preco_atacado: Number(produto.preco_atacado),
              qtd_minima_atacado: Number(produto.qtd_minima_atacado),
            }
          : {}),
        desconto_percentual: 0,
        desconto_valor: 0,
        acrescimo_valor: 0,
        valor_total: totalItem,
        foto: produto.foto ? pb.files.getURL(produto, produto.foto) : undefined,
        peso_liquido_kg:
          pesoBalancaKg ||
          (produto.peso_liquido_kg ? produto.peso_liquido_kg * quantidade : undefined),
        saldo_estoque: undefined,
        eh_balanca: false,
        ncm: produto.ncm,
        cest: produto.cest,
        cfop: produto.cfop_venda_interna || undefined,
      }

      setItens((prev) => [...prev, novoItem])
      setMensagemStatus(
        `Item adicionado: ${produto.descricao} (${quantidade} x R$ ${precoUnit.toFixed(2)})${
          precoUnit !== precoVarejo ? ' - preço de atacado' : ''
        }`,
      )
      setTipoMensagemStatus('sucesso')

      setTimeout(() => {
        itensFimRef.current?.scrollIntoView({ behavior: 'smooth' })
        focarLeitor()
      }, 50)
    },
    [itens.length, focarLeitor, sessaoCaixa],
  )

  // Produto reativado pelo aviso de inativo: aplica o preço da loja e põe no catálogo do PDV
  const incluirProdutoReativadoNoPdv = async (produto: Produto): Promise<Produto> => {
    let comPreco = produto
    try {
      const [p] = await aplicarPrecosDaEmpresa([produto], empresaAtiva?.id)
      if (p) comPreco = p
    } catch {
      /* usa o preço geral */
    }
    atualizarProdutoNoCachePDV(comPreco, empresaAtiva?.id)
    setProdutosCatalogo((prev) => [comPreco, ...prev.filter((x) => x.id !== comPreco.id)])
    return comPreco
  }

  // Leitura do campo principal (Enter) — busca na lista em memória e, se não achar,
  // consulta o servidor antes de reportar "não localizado" (cobrindo produto
  // criado/alterado depois da abertura do PDV).
  const handleProcessarLeitura = async (e: React.FormEvent) => {
    e.preventDefault()
    const entrada = entradaLeitor.trim()
    if (!entrada) return

    setEntradaLeitor('')
    setTermoInativoPdv('')

    const res = interpretarEntradaPDV(entrada, produtosCatalogo, configVendas)

    if (!res.sucesso || !res.produto) {
      // Extrai o código puro da entrada (remove "quantidade*" de "3*7891000000014").
      // Em erro de etiqueta de balança, consulta pelo código de produto da etiqueta.
      let termoConsulta = entrada
      if (entrada.includes('*')) {
        const partes = entrada.split('*')
        if (partes.length === 2) termoConsulta = partes[1].trim()
      }
      if (res.balanca?.ehEtiquetaBalanca) {
        termoConsulta = res.balanca.codigoProduto || ''
      }
      let produtoServidor: Produto | null = null
      if (termoConsulta) {
        setCarregandoCatalogo(true)
        produtoServidor = await consultarProdutoPorCodigoNoServidorPDV(
          termoConsulta,
          empresaAtiva?.id,
        )
        setCarregandoCatalogo(false)
      }
      if (produtoServidor) {
        atualizarProdutoNoCachePDV(produtoServidor, empresaAtiva?.id)
        setProdutosCatalogo((prev) => {
          const idx = prev.findIndex((p) => p.id === produtoServidor!.id)
          if (idx >= 0) {
            const copia = [...prev]
            copia[idx] = produtoServidor!
            return copia
          }
          return [produtoServidor!, ...prev]
        })
        const res2 = interpretarEntradaPDV(entrada, [produtoServidor], configVendas)
        if (res2.sucesso && res2.produto) {
          const ehBalanca2 = Boolean(res2.balanca?.ehEtiquetaBalanca)
          adicionarProdutoAoCarrinho(
            res2.produto,
            res2.quantidade,
            res2.precoUnitario,
            ehBalanca2,
            res2.balanca?.pesoKg,
          )
          return
        }
      }
      setMensagemStatus(res.mensagemErro || 'Código não identificado.')
      setTipoMensagemStatus('erro')
      if (termoConsulta) setTermoInativoPdv(termoConsulta)
      focarLeitor()
      return
    }

    const ehBalanca = Boolean(res.balanca?.ehEtiquetaBalanca)
    adicionarProdutoAoCarrinho(
      res.produto,
      res.quantidade,
      res.precoUnitario,
      ehBalanca,
      res.balanca?.pesoKg,
    )
  }

  // Atalhos de teclado globais
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Se qualquer modal estiver aberto, deixa o modal gerenciar seus atalhos
      const algumModalAberto =
        modalAbrirCaixaAberto ||
        modalSangriaAberto ||
        modalSuprimentoAberto ||
        modalPagamentoAberto ||
        modalBuscaProdutoAberto ||
        modalClienteAberto ||
        modalVendedorAberto ||
        modalQtdItemAberto ||
        modalDescontoItemAberto ||
        modalDescontoTotalAberto ||
        modalCancelarItemAberto ||
        modalPerguntaRascunhoAberto ||
        modalPendentesAberto ||
        modalFreteAberto

      if (algumModalAberto) {
        if (e.key === 'Escape') {
          focarLeitor()
        }
        return
      }

      switch (e.key) {
        case 'ArrowUp':
        case 'ArrowDown': {
          if (itens.length === 0) break
          e.preventDefault()
          const idxAtual = itemSelecionado
            ? itens.findIndex((it) => it.tempId === itemSelecionado.tempId)
            : itens.length - 1
          const passo = e.key === 'ArrowUp' ? -1 : 1
          const novoIdx = Math.min(itens.length - 1, Math.max(0, idxAtual + passo))
          setSelecionadoTempId(itens[novoIdx].tempId)
          break
        }
        case 'F2':
          e.preventDefault()
          setModalBuscaProdutoAberto(true)
          break
        case 'F3':
          e.preventDefault()
          setModalClienteAberto(true)
          break
        case 'F4':
          e.preventDefault()
          if (itens.length > 0) {
            setModalQtdItemAberto(true)
          } else {
            toast({
              title: 'Nenhum item na venda',
              description: 'Adicione itens antes de alterar quantidade.',
            })
          }
          break
        case 'F5':
          e.preventDefault()
          setModalVendedorAberto(true)
          break
        case 'F6':
          e.preventDefault()
          if (itens.length > 0) {
            setModalDescontoItemAberto(true)
          } else {
            toast({
              title: 'Nenhum item na venda',
              description: 'Adicione itens antes de dar desconto.',
            })
          }
          break
        case 'F7':
          e.preventDefault()
          if (itens.length > 0) {
            setModalDescontoTotalAberto(true)
          } else {
            toast({
              title: 'Nenhum item na venda',
              description: 'Adicione itens antes de dar desconto.',
            })
          }
          break
        case 'F8':
          e.preventDefault()
          if (itens.length > 0) {
            setModalCancelarItemAberto(true)
          } else {
            toast({
              title: 'Nenhum item na venda',
              description: 'Não há itens para cancelar.',
            })
          }
          break
        case 'F9':
          e.preventDefault()
          if (!sessaoCaixa) {
            setModalAbrirCaixaAberto(true)
          } else {
            setModalSangriaAberto(true)
          }
          break
        case 'F10':
          e.preventDefault()
          if (itens.length === 0) {
            toast({
              title: 'Venda vazia',
              description: 'Insira pelo menos um produto antes de finalizar.',
              variant: 'destructive',
            })
            return
          }
          if (!online) {
            toast({
              title: 'Sem conexão com a internet',
              description: 'O PDV está offline. Conecte-se para finalizar a venda.',
              variant: 'destructive',
            })
            return
          }
          if (!sessaoCaixa) {
            toast({
              title: 'Caixa Fechado',
              description: 'Abra o caixa do operador antes de finalizar a venda.',
              variant: 'destructive',
            })
            setModalAbrirCaixaAberto(true)
            return
          }
          setModalPagamentoAberto(true)
          break
        case 'F12':
          e.preventDefault()
          if (itens.length > 0) {
            handleCancelarVendaEmAndamento()
          }
          break
        case 'Escape':
          focarLeitor()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [
    modalAbrirCaixaAberto,
    modalSangriaAberto,
    modalSuprimentoAberto,
    modalPagamentoAberto,
    modalBuscaProdutoAberto,
    modalClienteAberto,
    modalVendedorAberto,
    modalQtdItemAberto,
    modalDescontoItemAberto,
    modalDescontoTotalAberto,
    modalCancelarItemAberto,
    modalPerguntaRascunhoAberto,
    modalPendentesAberto,
    modalFreteAberto,
    itens,
    itemSelecionado,
    online,
    sessaoCaixa,
    toast,
    focarLeitor,
  ])

  // Cancelar Venda Em Andamento (F12) com auditoria
  const handleCancelarVendaEmAndamento = async () => {
    if (!window.confirm('Deseja realmente cancelar toda a venda em andamento?')) {
      focarLeitor()
      return
    }

    if (empresaAtiva?.id) {
      try {
        await registrarAuditoria({
          tabela: 'vendas',
          registro_id: sessaoCaixa?.id || 'PDV',
          acao: 'CANCELAR_VENDA_PDV_EM_ANDAMENTO',
          empresa_id: empresaAtiva.id,
          valores_antes: {
            descricao: `Cancelamento de venda PDV em andamento com ${itens.length} itens no valor total de R$ ${totalVendaFinal.toFixed(2)}.`,
            itens: itens.map((it) => ({
              codigo: it.codigo,
              descricao: it.descricao,
              quantidade: it.quantidade,
              total: it.valor_total,
            })),
            totalVendaFinal,
          },
        })
      } catch (err) {
        console.warn('Erro ao registrar auditoria de cancelamento:', err)
      }
    }

    setItens([])
    setDescontoTotal(0)
    setFreteValor(0)
    setCliente(null)
    setCpfCnpjCupom('')
    limparRascunhoPDV()
    if (pendenteAtualId) {
      // Venda puxada de outro terminal: não some, volta para a fila do caixa
      try {
        await devolverVendaPendenteParaFila(pendenteAtualId)
      } catch (err) {
        console.warn('Não foi possível devolver a venda para a fila:', err)
      }
      setPendenteAtualId('')
      setVendedor(null)
      setMensagemStatus('Atendimento cancelado. A venda voltou para a fila do caixa.')
    } else {
      setMensagemStatus('Venda cancelada pelo operador.')
    }
    setTipoMensagemStatus('info')
    focarLeitor()
  }

  // ===== Enviar para o caixa / Puxar venda =====
  const terminalDaSessao = useMemo(
    () =>
      sessaoCaixa?.pdv_terminal_id
        ? terminais.find((t) => t.id === sessaoCaixa.pdv_terminal_id) || terminalAtivo
        : null,
    [sessaoCaixa?.pdv_terminal_id, terminais, terminalAtivo],
  )
  const semGaveta = Boolean(terminalDaSessao?.bloqueia_dinheiro)

  const formasPdv = useMemo(() => {
    if (!semGaveta) return formasPagamento
    return formasPagamento.filter(
      (f) =>
        !(
          f.tipo === 'Dinheiro' ||
          f.codigo_tpag === '01' ||
          (f.descricao || '').toLowerCase().includes('dinheiro')
        ),
    )
  }, [formasPagamento, semGaveta])

  const atualizarQtdPendentes = useCallback(async () => {
    if (!empresaAtiva?.id) return
    try {
      setQtdPendentes(await contarVendasPendentes(empresaAtiva.id))
    } catch {
      /* contador é só informativo */
    }
  }, [empresaAtiva?.id])

  useEffect(() => {
    atualizarQtdPendentes()
    const timer = window.setInterval(atualizarQtdPendentes, 20000)
    return () => window.clearInterval(timer)
  }, [atualizarQtdPendentes])

  async function carregarClienteVendedor(clienteId?: string, vendedorId?: string) {
    vendedorPendenteRef.current = vendedorId || ''
    if (clienteId) {
      try {
        setCliente(await obterClientePorId(clienteId))
      } catch (err) {
        console.warn('Cliente da venda enviada não encontrado:', err)
      }
    }
    if (vendedorId) {
      try {
        setVendedor(await obterUsuario(vendedorId))
      } catch (err) {
        console.warn('Vendedor da venda enviada não encontrado:', err)
      }
    }
  }

  const handleEnviarParaCaixa = async () => {
    if (!empresaAtiva?.id || itens.length === 0) return
    if (pendenteAtualId) {
      toast({
        title: 'Venda já veio de outro terminal',
        description: 'Finalize aqui ou cancele (F12) para ela voltar à fila.',
        variant: 'destructive',
      })
      return
    }
    const vendedorFinal = vendedor || (usuarioERP as Usuario | null)
    setEnviandoParaCaixa(true)
    try {
      await enviarVendaParaCaixa({
        assinante_id: usuarioERP?.assinante_id || '',
        empresa_id: empresaAtiva.id,
        dados: {
          versao: 1,
          timestamp: Date.now(),
          empresa_id: empresaAtiva.id,
          terminal_id: terminalDaSessao?.id,
          cliente_id: cliente?.id || '',
          cliente_nome: cliente?.nome_razao_social,
          cpf_cnpj_consumidor: cpfCnpjCupom,
          vendedor_id: vendedorFinal?.id,
          vendedor_nome: vendedorFinal?.nome,
          desconto_total_valor: descontoTotal,
          valor_frete: freteValor || undefined,
          itens,
        },
        valor_total: totalVendaFinal,
        cliente_nome: cliente?.nome_razao_social || '',
        vendedor_id: vendedorFinal?.id || '',
        vendedor_nome: vendedorFinal?.nome || '',
        terminal_origem_id: terminalDaSessao?.id || '',
        terminal_origem_nome: terminalDaSessao?.nome || '',
        operador_origem_id: usuarioERP?.id || '',
        operador_origem_nome: usuarioERP?.nome || '',
      })
      setItens([])
      setDescontoTotal(0)
      setFreteValor(0)
      setCliente(null)
      setCpfCnpjCupom('')
      setVendedor(null)
      limparRascunhoPDV()
      setMensagemStatus(
        `Venda de R$ ${totalVendaFinal.toFixed(2)} enviada para o caixa. Peça ao cliente para ir ao caixa.`,
      )
      setTipoMensagemStatus('sucesso')
      atualizarQtdPendentes()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar a venda para o caixa.'
      toast({ title: 'Não foi possível enviar', description: msg, variant: 'destructive' })
    } finally {
      setEnviandoParaCaixa(false)
      focarLeitor()
    }
  }

  const abrirListaPendentes = async () => {
    if (!empresaAtiva?.id) return
    setModalPendentesAberto(true)
    setCarregandoPendentes(true)
    try {
      setListaPendentes(await listarVendasPendentes(empresaAtiva.id))
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao listar vendas enviadas.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    } finally {
      setCarregandoPendentes(false)
    }
  }

  const handlePuxarVenda = async (p: VendaPendentePDV) => {
    if (itens.length > 0) {
      toast({
        title: 'Há uma venda em andamento',
        description: 'Finalize ou cancele a venda atual antes de puxar outra.',
        variant: 'destructive',
      })
      return
    }
    if (!sessaoCaixa) {
      setModalPendentesAberto(false)
      setModalAbrirCaixaAberto(true)
      return
    }
    try {
      const puxada = await puxarVendaPendente(p.id, {
        id: usuarioERP?.id,
        nome: usuarioERP?.nome,
      })
      const d = puxada.dados
      setItens(Array.isArray(d.itens) ? d.itens : [])
      setDescontoTotal(Number(d.desconto_total_valor) || 0)
      setFreteValor(Number(d.valor_frete) || 0)
      setCpfCnpjCupom(d.cpf_cnpj_consumidor || '')
      setCliente(null)
      setVendedor(null)
      setPendenteAtualId(puxada.id)
      await carregarClienteVendedor(d.cliente_id, d.vendedor_id || puxada.vendedor_id)
      setModalPendentesAberto(false)
      setMensagemStatus(
        `Venda de ${puxada.vendedor_nome || 'vendedor'} carregada. Confira e finalize (F10).`,
      )
      setTipoMensagemStatus('sucesso')
      atualizarQtdPendentes()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao puxar a venda.'
      toast({ title: 'Não foi possível puxar', description: msg, variant: 'destructive' })
    } finally {
      focarLeitor()
    }
  }

  const handleDescartarPendente = async (p: VendaPendentePDV) => {
    if (
      !window.confirm(
        `Descartar a venda de ${p.vendedor_nome || 'vendedor'} (R$ ${Number(p.valor_total || 0).toFixed(2)})? O cliente desistiu?`,
      )
    ) {
      return
    }
    try {
      await descartarVendaPendente(p.id)
      if (empresaAtiva?.id) {
        await registrarAuditoria({
          tabela: 'pdv_vendas_pendentes',
          registro_id: p.id,
          acao: 'DESCARTAR_VENDA_ENVIADA_CAIXA',
          empresa_id: empresaAtiva.id,
          valores_antes: {
            vendedor: p.vendedor_nome,
            total: p.valor_total,
            itens: p.qtd_itens,
          },
        }).catch(() => {})
      }
      setListaPendentes((lst) => lst.filter((x) => x.id !== p.id))
      atualizarQtdPendentes()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao descartar.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    }
  }

  // Cancelar Item Específico (F8) com auditoria
  const handleConfirmarCancelarItem = async (numeroItem: number, motivo: string) => {
    const itemAlvo = itens.find((it) => it.item === numeroItem)
    if (!itemAlvo) return

    if (empresaAtiva?.id) {
      try {
        await registrarAuditoria({
          tabela: 'vendas_itens',
          registro_id: sessaoCaixa?.id || 'PDV',
          acao: 'CANCELAR_ITEM_PDV',
          empresa_id: empresaAtiva.id,
          valores_antes: {
            descricao: `Item #${numeroItem} (${itemAlvo.descricao}, Qtd: ${itemAlvo.quantidade}, Total: R$ ${itemAlvo.valor_total.toFixed(2)}) cancelado no PDV. Motivo: ${motivo}`,
            item: itemAlvo as unknown as Record<string, unknown>,
          },
        })
      } catch (err) {
        console.warn('Erro ao registrar auditoria de item cancelado:', err)
      }
    }

    const novosItens = itens
      .filter((it) => it.item !== numeroItem)
      .map((it, idx) => ({ ...it, item: idx + 1 }))

    setItens(novosItens)
    setMensagemStatus(`Item #${numeroItem} cancelado: ${itemAlvo.descricao}`)
    setTipoMensagemStatus('erro')
    focarLeitor()
  }

  // Alterar Quantidade do Último Item (F4)
  const handleConfirmarQtdItem = (novaQtd: number) => {
    if (itens.length === 0) return
    const idxSel = itemSelecionado
      ? itens.findIndex((it) => it.tempId === itemSelecionado.tempId)
      : -1
    const ultimoIdx = idxSel >= 0 ? idxSel : itens.length - 1
    const atual = itens[ultimoIdx]
    // Atacado: recalcula o preço pela nova quantidade (volta ao varejo abaixo da mínima)
    const novoPreco =
      atual.preco_varejo !== undefined
        ? precoPorQuantidade(atual, novaQtd, atual.preco_varejo)
        : atual.preco_unitario
    const sub = novoPreco * novaQtd
    const desc = atual.desconto_valor
    const novoTot = Number(Math.max(0, sub - desc).toFixed(2))

    const atualizado: ItemCarrinhoPDV = {
      ...atual,
      quantidade: novaQtd,
      preco_unitario: novoPreco,
      preco_tabela: atual.preco_varejo !== undefined ? novoPreco : atual.preco_tabela,
      valor_total: novoTot,
    }

    const copia = [...itens]
    copia[ultimoIdx] = atualizado
    setItens(copia)
    setMensagemStatus(`Quantidade do item #${atual.item} alterada para ${novaQtd}`)
    setTipoMensagemStatus('sucesso')
    focarLeitor()
  }

  // Desconto no Item (F6)
  const handleConfirmarDescontoItem = (descontoValor: number, descontoPercentual: number) => {
    if (itens.length === 0) return
    const idxSel = itemSelecionado
      ? itens.findIndex((it) => it.tempId === itemSelecionado.tempId)
      : -1
    const ultimoIdx = idxSel >= 0 ? idxSel : itens.length - 1
    const atual = itens[ultimoIdx]
    const sub = atual.preco_unitario * atual.quantidade
    const novoTot = Number(Math.max(0, sub - descontoValor).toFixed(2))

    const atualizado: ItemCarrinhoPDV = {
      ...atual,
      desconto_valor: descontoValor,
      desconto_percentual: descontoPercentual,
      valor_total: novoTot,
    }

    const copia = [...itens]
    copia[ultimoIdx] = atualizado
    setItens(copia)
    setMensagemStatus(`Desconto de R$ ${descontoValor.toFixed(2)} aplicado no item #${atual.item}`)
    setTipoMensagemStatus('sucesso')
    focarLeitor()
  }

  // Desconto no Total (F7)
  const handleConfirmarDescontoTotal = (descontoValor: number) => {
    setDescontoTotal(descontoValor)
    setMensagemStatus(`Desconto total de R$ ${descontoValor.toFixed(2)} aplicado na venda`)
    setTipoMensagemStatus('sucesso')
    focarLeitor()
  }

  // Alternar Tela Cheia
  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement
        .requestFullscreen()
        .then(() => setIsFullScreen(true))
        .catch(() => {})
    } else {
      if (document.exitFullscreen) {
        document
          .exitFullscreen()
          .then(() => setIsFullScreen(false))
          .catch(() => {})
      }
    }
  }

  // Concluir Venda (F10 - Confirmação do Modal de Pagamentos)
  // Venda com frete = entrega a domicílio: a NFC-e exige cliente identificado com endereço
  function problemaClienteEntrega(): string | null {
    const c = cliente
    // Genérico = sem cliente ou o cadastro "Consumidor Final" sem documento (mesma regra da
    // NFC-e). O campo consumidor_final NÃO serve: é o indicador fiscal de toda pessoa física.
    const ehGenerico =
      !c ||
      ((c.nome_razao_social || '').trim().toLowerCase() === 'consumidor final' &&
        !(c.cpf_cnpj || '').replace(/\D/g, ''))
    if (ehGenerico) {
      return 'Venda com frete (entrega): identifique o cliente (F3) com cadastro e endereço.'
    }
    const doc = (cpfCnpjCupom || c.cpf_cnpj || '').replace(/\D/g, '')
    if (doc.length !== 11 && doc.length !== 14) {
      return 'Venda com frete (entrega): o cliente precisa ter CPF ou CNPJ no cadastro.'
    }
    const usaEntrega = Boolean((c.entrega_logradouro || '').trim())
    const end = usaEntrega
      ? {
          logradouro: c.entrega_logradouro,
          bairro: c.entrega_bairro,
          municipio: c.entrega_municipio,
          ibge: c.entrega_codigo_municipio_ibge,
          uf: c.entrega_uf,
        }
      : {
          logradouro: c.logradouro,
          bairro: c.bairro,
          municipio: c.municipio,
          ibge: c.codigo_municipio_ibge,
          uf: c.uf,
        }
    const falta: string[] = []
    if (!(end.logradouro || '').trim()) falta.push('rua')
    if (!(end.bairro || '').trim()) falta.push('bairro')
    if (!(end.municipio || '').trim()) falta.push('cidade')
    if ((end.ibge || '').replace(/\D/g, '').length !== 7) falta.push('código IBGE da cidade')
    if (!(end.uf || '').trim()) falta.push('UF')
    if (falta.length > 0) {
      return `Venda com frete (entrega): complete o endereço do cliente no cadastro (${falta.join(', ')}).`
    }
    const ufLoja = (empresaAtiva?.uf || '').toUpperCase()
    if (ufLoja && (end.uf || '').toUpperCase() !== ufLoja) {
      return 'Entrega em outro estado não sai em NFC-e: faça um Pedido com NF-e.'
    }
    return null
  }

  const handleFinalizarVenda = async (
    pagamentos: Array<{
      forma_pagamento_id: string
      valor: number
      parcelas?: number
      bandeira?: string
      nsu?: string
      codigo_autorizacao?: string
      conta_financeira_id?: string
      condicao_pagamento_id?: string
    }>,
    troco: number,
  ) => {
    if (freteValor > 0) {
      const faltaEntrega = problemaClienteEntrega()
      if (faltaEntrega) throw new Error(faltaEntrega)
    }
    if (!empresaAtiva?.id) return
    if (!sessaoCaixa?.id) {
      throw new Error('Não há sessão de caixa aberta para registrar os pagamentos.')
    }
    if (querNfe55 && (cliente?.cpf_cnpj || '').replace(/\D/g, '').length < 11) {
      throw new Error(
        'Para NF-e modelo 55, identifique o cliente (F3) com CPF/CNPJ e endereço no cadastro.',
      )
    }
    if (!online) {
      throw new Error('PDV desconectado. Aguarde a conexão retornar para finalizar.')
    }

    // 1. Cria a venda pelo serviço central salvarVenda com payload PLANO
    // Cliente: o escolhido no PDV; quando NÃO há cliente identificado, a venda usa o
    // registro genérico "Consumidor Final" (sem CPF) — NUNCA o cliente_padrao_id da
    // config de vendas, que pode ser qualquer cadastro (ex. TESTE PF SP) e acabava
    // saindo como destinatário da NFC-e.
    let clienteIdFinal = cliente?.id || ''
    if (!clienteIdFinal) {
      try {
        const consumidor = await obterOuCriarConsumidorFinal(usuarioERP?.assinante_id || undefined)
        clienteIdFinal = consumidor.id
        setConfigVendas((cfg) =>
          cfg && !cfg.cliente_padrao_id ? { ...cfg, cliente_padrao_id: consumidor.id } : cfg,
        )
      } catch (errCons) {
        console.warn('Não foi possível resolver o Consumidor Final do assinante:', errCons)
      }
    }
    if (!clienteIdFinal) {
      throw new Error('Cliente é obrigatório para registrar a venda.')
    }

    const inputSalvar: SalvarVendaInput = {
      empresa_id: empresaAtiva.id,
      tipo: 'PDV',
      cliente_id: clienteIdFinal,
      cpf_cnpj_consumidor: cpfCnpjCupom || undefined,
      vendedor_id:
        vendedor?.id || (pendenteAtualId ? vendedorPendenteRef.current : '') || undefined,
      operador_id: usuarioERP?.id || undefined,
      pdv_terminal_id: sessaoCaixa?.pdv_terminal_id || terminalAtivo?.id || undefined,
      caixa_sessao_id: sessaoCaixa?.id,
      valor_desconto_total: descontoTotal,
      valor_frete: freteValor || undefined,
      itens: itens.map((it) => ({
        produto_id: it.produto_id,
        item: it.item,
        descricao: it.descricao,
        unidade: it.unidade,
        quantidade: it.quantidade,
        preco_unitario: it.preco_unitario,
        preco_tabela: it.preco_tabela,
        desconto_percentual: it.desconto_percentual,
        desconto_valor: it.desconto_valor,
        acrescimo_valor: it.acrescimo_valor,
        valor_total: it.valor_total,
        ncm: it.ncm,
        cest: it.cest,
        cfop: it.cfop,
      })),
    }

    const vendaSalva = await salvarVenda(inputSalvar)

    // 2. Chama finalizarVenda que dispara o hook /backend/v1/vendas/finalizar (baixa estoque, financeiro, caixa)
    const vendaFinalizada = await finalizarVenda({
      venda_id: vendaSalva.id,
      pagamentos: pagamentos.map((p) => ({
        forma_pagamento_id: p.forma_pagamento_id,
        valor: p.valor,
        parcelas: p.parcelas,
        bandeira: p.bandeira,
        nsu: p.nsu,
        codigo_autorizacao: p.codigo_autorizacao,
        conta_financeira_id: p.conta_financeira_id,
        condicao_pagamento_id: p.condicao_pagamento_id,
      })),
    })

    // 3. Emissão Fiscal de NFC-e ou Comprovante Não Fiscal
    const podeEmitirNfce =
      configFiscal &&
      configFiscal.emite_documentos_fiscais &&
      configFiscal.emite_nfce &&
      configFiscal.emitir_nfce_automaticamente_no_pdv &&
      !querNfe55

    let nfceAutorizada = false
    let nfceDanfeUrl = ''
    // Guarda o retorno da emissão para o modal de envio do cupom (imutável durante o fluxo)
    const respNfceRef: {
      current: {
        numero?: number
        serie?: string
        chave?: string
        caminho_danfe?: string
        url_consulta?: string
        danfe_url?: string
      } | null
    } = { current: null }

    if (podeEmitirNfce) {
      if (!configFiscal.csc_configurado) {
        toast({
          title: 'Aviso Fiscal',
          description: 'CSC da NFC-e não configurado para esta loja.',
          variant: 'destructive',
        })
      } else {
        try {
          const respNfce = await emitirNFCeVenda({
            vendaId: vendaSalva.id,
          })

          if (respNfce.sucesso && respNfce.status === 'Autorizada') {
            nfceAutorizada = true
            nfceDanfeUrl = respNfce.danfe_url || ''
            respNfceRef.current = {
              numero: respNfce.numero,
              serie: respNfce.serie,
              chave: respNfce.chave,
              caminho_danfe: respNfce.danfe_url,
              url_consulta: respNfce.url_consulta,
              danfe_url: respNfce.danfe_url,
            }
            toast({
              title: respNfce.contingencia ? 'NFC-e Emitida em Contingência!' : 'NFC-e Autorizada!',
              description: `Nota nº ${respNfce.numero || ''} autorizada com sucesso na SEFAZ.`,
            })
          } else {
            // Rejeição da SEFAZ ou erro interno do ERP (o hook distingue em erro_interno)
            setDadosRejeicaoNfce({
              vendaId: vendaSalva.id,
              numeroVenda: vendaFinalizada.numero || 0,
              motivo: respNfce.message || 'Rejeição na SEFAZ',
              erroInterno: respNfce.erro_interno === true,
            })
            setModalRejeicaoNfceAberto(true)
          }
        } catch (errNfce: any) {
          console.error('Erro ao emitir NFC-e no PDV:', errNfce)
          const msg = errNfce?.data?.message || errNfce?.message || 'Falha na emissão da NFC-e.'
          setDadosRejeicaoNfce({
            vendaId: vendaSalva.id,
            numeroVenda: vendaFinalizada.numero || 0,
            motivo: msg,
            erroInterno: true,
          })
          setModalRejeicaoNfceAberto(true)
        }
      }
    }

    // 4. Impressão: Se NFC-e autorizada, imprime o DANFCe (danfe_url) em bobina 80mm;
    // Se não autorizada, imprime o comprovante não fiscal com observação "NFC-e pendente".
    try {
      if (nfceAutorizada && nfceDanfeUrl) {
        imprimirDanfeUrl(nfceDanfeUrl)
      } else {
        let vendaImpressao: Venda = vendaSalva
        let itensImpressao: VendaItem[] = []
        let pagamentosImpressao: VendaPagamento[] = []

        try {
          const completa = await obterVendaCompleta(vendaSalva.id)
          vendaImpressao = completa.venda
          itensImpressao = completa.itens
          pagamentosImpressao = completa.pagamentos
        } catch {
          vendaImpressao = {
            ...vendaSalva,
            status: 'Finalizada',
            valor_troco: vendaFinalizada.valor_troco ?? troco,
            valor_total: vendaFinalizada.valor_total ?? vendaSalva.valor_total,
          }
          itensImpressao = itens.map((it) => ({
            id: it.tempId,
            venda_id: vendaSalva.id,
            item: it.item,
            produto_id: it.produto_id,
            descricao: it.descricao,
            unidade: it.unidade,
            quantidade: it.quantidade,
            preco_unitario: it.preco_unitario,
            preco_tabela: it.preco_tabela,
            desconto_percentual: it.desconto_percentual,
            desconto_valor: it.desconto_valor,
            acrescimo_valor: it.acrescimo_valor,
            valor_total: it.valor_total,
            ativo: true,
          }))
          pagamentosImpressao = pagamentos.map((p, idx) => ({
            id: String(idx),
            venda_id: vendaSalva.id,
            forma_pagamento_id: p.forma_pagamento_id,
            valor: p.valor,
            parcelas: p.parcelas,
            bandeira: p.bandeira,
            nsu: p.nsu,
            codigo_autorizacao: p.codigo_autorizacao,
            conta_financeira_id: p.conta_financeira_id,
            ativo: true,
            expand: {
              forma_pagamento_id: formasPagamento.find((f) => f.id === p.forma_pagamento_id),
            },
          }))
        }

        const msgRodape = querNfe55
          ? `${configVendas?.mensagem_rodape_comprovante ? configVendas.mensagem_rodape_comprovante + ' | ' : ''}NF-e modelo 55 a emitir`
          : configFiscal?.emite_nfce
            ? `${configVendas?.mensagem_rodape_comprovante ? configVendas.mensagem_rodape_comprovante + ' | ' : ''}NFC-e pendente`
            : configVendas?.mensagem_rodape_comprovante || undefined

        const dadosImpressao: DadosImpressaoVenda = {
          venda: vendaImpressao,
          itens: itensImpressao,
          pagamentos: pagamentosImpressao,
          empresa: {
            razao_social: empresaAtiva.razao_social,
            nome_fantasia: empresaAtiva.nome_fantasia,
            cnpj: empresaAtiva.cnpj,
            telefone: empresaAtiva.telefone,
            email: empresaAtiva.email,
            logradouro: empresaAtiva.logradouro,
            numero: empresaAtiva.numero,
            bairro: empresaAtiva.bairro,
            cidade: empresaAtiva.municipio,
            uf: empresaAtiva.uf,
          },
          cliente: cliente
            ? {
                nome_razao_social: cliente.nome_razao_social,
                nome: cliente.nome_fantasia || cliente.nome_razao_social,
                cpf_cnpj: cliente.cpf_cnpj || cpfCnpjCupom,
                telefone: cliente.telefone,
                celular: cliente.celular,
                email: cliente.email,
                logradouro: cliente.logradouro,
                numero: cliente.numero,
                bairro: cliente.bairro,
                cidade: cliente.municipio,
                uf: cliente.uf,
              }
            : undefined,
          vendedorNome: vendedor?.nome || undefined,
          mensagemRodape: msgRodape,
        }

        imprimirComprovanteNaoFiscal(dadosImpressao)
      }
    } catch (errImp) {
      console.warn('Erro ao acionar impressão do cupom:', errImp)
    }

    // 4. Limpa estado e rascunho para a próxima venda
    if (pendenteAtualId) {
      try {
        await concluirVendaPendente(pendenteAtualId, vendaSalva.id)
      } catch (err) {
        console.warn('Não foi possível marcar a venda enviada como finalizada:', err)
      }
      setPendenteAtualId('')
      atualizarQtdPendentes()
    }
    setItens([])
    setDescontoTotal(0)
    setFreteValor(0)
    setCliente(null)
    setCpfCnpjCupom('')
    setVendedor(null)
    setQuerNfe55(false)
    limparRascunhoPDV()
    setModalPagamentoAberto(false)

    setMensagemStatus(
      querNfe55
        ? `Venda #${vendaFinalizada.numero} finalizada sem NFC-e. Emita a NF-e modelo 55 em Orçamentos e Pedidos > venda #${vendaFinalizada.numero} > Emitir NF-e. Troco: R$ ${troco.toFixed(2)}`
        : `Venda #${vendaFinalizada.numero} finalizada com sucesso! Troco: R$ ${troco.toFixed(2)}`,
    )
    setTipoMensagemStatus('sucesso')

    // Abre o modal de envio do cupom quando a NFC-e saiu autorizada
    if (nfceAutorizada && respNfceRef.current) {
      const info = respNfceRef.current
      const formasTexto = pagamentos
        .map((p) => {
          const f = formasPagamento.find((x) => x.id === p.forma_pagamento_id)
          return f?.descricao || 'Forma'
        })
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .join(' + ')
      setDadosEnvioCupom({
        numero: info.numero || vendaFinalizada.numero || 0,
        serie: info.serie || '',
        chave: info.chave || '',
        valorTotal: vendaFinalizada.valor_total ?? totalVendaFinal,
        formasPagamentoTexto: formasTexto || '—',
        celularCliente: cliente?.celular || '',
        emailCliente: cliente?.email || '',
        // danfe_url já sai do backend com a URL base da Focus composta
        caminhoDanfe: info.danfe_url || '',
        urlConsulta: info.url_consulta || '',
        urlImpressao: info.danfe_url || nfceDanfeUrl,
      })
      setClienteParaSalvarContato(
        cliente && cliente.id !== (configVendas?.cliente_padrao_id || '') ? cliente : null,
      )
      setClienteAtualizadoParaContato(null)
      setModalEnvioCupomAberto(true)
    } else {
      // Sem modal (sem NFC-e autorizada): foco volta ao campo de código imediatamente
      focarLeitor()
    }
  }

  /** Fecha o modal de envio do cupom e devolve o foco ao campo de código (F10 volta a funcionar) */
  const fecharModalEnvioCupom = () => {
    setModalEnvioCupomAberto(false)
    setDadosEnvioCupom(null)
    setClienteParaSalvarContato(null)
    setClienteAtualizadoParaContato(null)
    setTimeout(() => {
      inputLeitorRef.current?.focus()
    }, 80)
  }

  const tentarNfceNovamente = async (contingencia: boolean) => {
    if (!dadosRejeicaoNfce?.vendaId) return
    setReemitindoNfce(true)
    try {
      const resp = await emitirNFCeVenda({
        vendaId: dadosRejeicaoNfce.vendaId,
        contingencia,
      })
      if (resp.sucesso && resp.status === 'Autorizada') {
        toast({
          title: resp.contingencia ? 'NFC-e Emitida em Contingência!' : 'NFC-e Autorizada!',
          description: resp.contingencia
            ? 'A Focus vai transmitir a nota para a SEFAZ assim que ela voltar.'
            : `Nota autorizada com sucesso na SEFAZ.`,
        })
        if (resp.danfe_url) {
          imprimirDanfeUrl(resp.danfe_url)
        }
        setModalRejeicaoNfceAberto(false)
        setDadosRejeicaoNfce(null)
        focarLeitor()
      } else {
        setDadosRejeicaoNfce((prev) =>
          prev
            ? {
                ...prev,
                motivo: resp.message || 'Falha na reemissão',
                erroInterno: resp.erro_interno === true,
              }
            : null,
        )
        toast({
          title: resp.erro_interno ? 'Erro interno do ERP' : 'Tentativa Rejeitada',
          description: resp.message || 'Verifique o cadastro fiscal.',
          variant: 'destructive',
        })
      }
    } catch (errRetry: any) {
      const msg = errRetry?.data?.message || errRetry?.message || 'Falha na conexão.'
      setDadosRejeicaoNfce((prev) => (prev ? { ...prev, motivo: msg, erroInterno: true } : null))
      toast({
        title: 'Erro ao tentar de novo',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setReemitindoNfce(false)
    }
  }

  return (
    <div className="flex flex-col h-full w-full bg-slate-100 text-slate-800 font-sans select-none overflow-hidden">
      {/* 1) TOPO: EMPRESA, TERMINAL, OPERADOR, SESSÃO DE CAIXA E RELÓGIO */}
      <header className="h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between shrink-0 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="font-black text-xl tracking-wider text-blue-600">PDV</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700">
              {empresaAtiva?.nome_fantasia || empresaAtiva?.razao_social || 'Empresa'}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500 border-l border-slate-200 pl-4">
            <span title="Terminal Atual">
              Terminal:{' '}
              <strong className="text-slate-800">{terminalAtivo?.nome || 'PDV 01'}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span title="Operador">
              Operador: <strong className="text-slate-800">{usuario?.nome || 'Caixa'}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span title="Sessão de Caixa" className="flex items-center gap-1">
              Caixa:{' '}
              {sessaoCaixa ? (
                <>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-[11px]">
                    Aberto
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (itens.length > 0) {
                        toast({
                          title: 'Venda em andamento',
                          description: 'Finalize ou cancele a venda atual antes de fechar o caixa.',
                          variant: 'destructive',
                        })
                        return
                      }
                      setModalFecharCaixaAberto(true)
                    }}
                    className="inline-flex items-center px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 font-bold text-[11px] hover:bg-slate-100 cursor-pointer"
                  >
                    Fechar caixa
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setModalAbrirCaixaAberto(true)}
                  className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-700 font-bold text-[11px] hover:bg-amber-100 cursor-pointer"
                >
                  Abrir Caixa
                </button>
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {/* Status de Rede */}
          <div className="flex items-center gap-1.5 text-xs font-medium">
            {online ? (
              <span className="flex items-center gap-1 text-emerald-600">
                <Wifi size={14} /> Online
              </span>
            ) : (
              <span className="flex items-center gap-1 text-red-600 animate-pulse font-bold">
                <WifiOff size={14} /> Offline
              </span>
            )}
          </div>

          {/* Relógio */}
          <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1 rounded-md border border-slate-200 text-slate-800 font-mono text-sm font-bold shadow-inner">
            <Clock size={15} className="text-blue-600" />
            <span>{horaAtual}</span>
          </div>

          {/* Botão Tela Cheia */}
          <button
            type="button"
            onClick={toggleFullScreen}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
            title="Tela Cheia"
          >
            {isFullScreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>

          {/* Sair do PDV */}
          <button
            type="button"
            onClick={() => {
              if (itens.length > 0) {
                if (window.confirm('Existe uma venda em andamento. Deseja sair do PDV?')) {
                  navigate('/vendas/pedidos')
                }
              } else {
                navigate('/vendas/pedidos')
              }
            }}
            className="text-xs bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 rounded border border-slate-200 transition-colors"
          >
            Sair do PDV
          </button>
        </div>
      </header>

      {/* 2) CORPO PRINCIPAL DO PDV: ESQUERDA (ITENS) E DIREITA (TOTAL, CLIENTE, ATALHOS) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* ESQUERDA: LISTA DE ITENS + ÚLTIMO ITEM EM DESTAQUE — ocupa todo o resto, lista rola por dentro */}
        <section className="flex-1 min-w-0 flex flex-col border-r border-slate-200 bg-white overflow-hidden">
          {/* Cabeçalho da Lista */}
          <div className="grid grid-cols-12 px-5 py-2 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
            <span className="col-span-1 text-center">Item</span>
            <span className="col-span-6">Descrição</span>
            <span className="col-span-2 text-right">Qtd x Preço</span>
            <span className="col-span-1 text-right">Desc.</span>
            <span className="col-span-2 text-right">Total (R$)</span>
          </div>

          {/* Lista Rolável de Itens */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1 bg-slate-50">
            {itens.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-3">
                <ShoppingCart size={48} className="opacity-30 stroke-[1.5]" />
                <div className="text-center">
                  <p className="text-sm font-semibold text-slate-600">
                    Caixa Livre / Aguardando Itens
                  </p>
                  <p className="text-xs text-slate-500">
                    Passe o código de barras ou use F2 para buscar
                  </p>
                </div>
              </div>
            ) : (
              itens.map((it) => {
                const ehUltimo = itemSelecionado?.tempId === it.tempId
                return (
                  <div
                    key={it.tempId}
                    ref={ehUltimo ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                    onClick={() => {
                      setSelecionadoTempId(it.tempId)
                      focarLeitor()
                    }}
                    title="Clique para escolher este item (Alterar Qtd F4 / Desconto Item F6)"
                    className={`cursor-pointer grid grid-cols-12 items-center px-4 py-3 rounded-lg text-sm transition-colors ${
                      ehUltimo
                        ? 'bg-blue-50 border border-blue-300 shadow-sm text-slate-800 font-medium'
                        : 'bg-white border border-slate-200 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <span className="col-span-1 text-center font-mono font-bold text-slate-500 text-base">
                      {String(it.item).padStart(2, '0')}
                    </span>
                    <div className="col-span-6 min-w-0 pr-3">
                      <div className="truncate font-semibold text-slate-900 text-base leading-snug">
                        {it.descricao}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                        <span>Cód: #{it.codigo}</span>
                        {it.eh_balanca && (
                          <span className="text-emerald-700 font-bold bg-emerald-50 px-1 rounded">
                            Balança
                          </span>
                        )}
                        <span>UN: {it.unidade}</span>
                      </div>
                    </div>
                    <div className="col-span-2 text-right font-mono">
                      <span className="text-base font-bold text-slate-800">{it.quantidade}</span>
                      <span className="text-xs text-slate-500 block">
                        x R$ {it.preco_unitario.toFixed(2)}
                      </span>
                    </div>
                    <div className="col-span-1 text-right font-mono text-amber-600">
                      {it.desconto_valor > 0 ? `- R$ ${it.desconto_valor.toFixed(2)}` : '—'}
                    </div>
                    <div className="col-span-2 text-right font-mono font-bold text-lg text-emerald-600">
                      R$ {it.valor_total.toFixed(2)}
                    </div>
                  </div>
                )
              })
            )}
            <div ref={itensFimRef} />
          </div>

          {/* ÚLTIMO ITEM EM DESTAQUE (CARD INFERIOR COM FOTO) */}
          <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center gap-4 shrink-0 min-h-[90px]">
            {ultimoItem ? (
              <>
                <div className="w-16 h-16 rounded-lg bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                  {ultimoItem.foto ? (
                    <img
                      src={ultimoItem.foto}
                      alt={ultimoItem.descricao}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package size={28} className="text-slate-500" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-600 text-white uppercase">
                      Último Item ({ultimoItem.item})
                    </span>
                    <span className="text-xs text-slate-500 font-mono">#{ultimoItem.codigo}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-800 truncate mt-0.5">
                    {ultimoItem.descricao}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {ultimoItem.quantidade} {ultimoItem.unidade} x R${' '}
                    {ultimoItem.preco_unitario.toFixed(2)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[11px] text-slate-500 uppercase font-semibold block">
                    Subtotal
                  </span>
                  <div className="text-2xl font-black text-emerald-600 font-mono">
                    R$ {ultimoItem.valor_total.toFixed(2)}
                  </div>
                </div>
              </>
            ) : (
              <div className="w-full text-center text-xs text-slate-500 py-2">
                Nenhum item lançado até o momento.
              </div>
            )}
          </div>
        </section>

        {/* DIREITA: TOTAL, CLIENTE, VENDEDOR E PAINEL DE ATALHOS — flexível (min 340 / max 420) */}
        <section className="w-[32vw] min-w-[400px] max-w-[600px] flex flex-col bg-slate-100 p-4 gap-3 overflow-hidden shrink-0">
          {/* Quadro de Total Grande — fixo no topo da coluna, nunca cortado */}
          <div className="shrink-0 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-500 uppercase font-bold tracking-wider">
              <span>Total a Pagar</span>
              <span>
                {itens.length} {itens.length === 1 ? 'item' : 'itens'} (
                {totalQuantidadeGeral.toFixed(2)} un)
              </span>
            </div>

            <div className="my-2 text-right">
              <div className="text-5xl font-black text-emerald-700 tracking-tight font-mono">
                R${' '}
                {totalVendaFinal.toLocaleString('pt-BR', {
                  minimumFractionDigits: 2,
                })}
              </div>
              {descontoTotal > 0 && (
                <div className="text-xs text-amber-600 font-mono mt-1 font-semibold">
                  Subtotal: R$ {subtotalItens.toFixed(2)} | Desconto Geral: - R${' '}
                  {descontoTotal.toFixed(2)}
                </div>
              )}
              {freteValor > 0 && (
                <div className="text-xs text-blue-700 font-mono mt-1 font-semibold">
                  Inclui frete (entrega): R$ {freteValor.toFixed(2)}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-xs text-slate-600">
              <div
                onClick={() => setModalClienteAberto(true)}
                className="p-2 bg-slate-50 rounded-lg hover:bg-slate-100 cursor-pointer border border-slate-200 transition-colors"
                title="Clique ou pressione F3 para alterar o cliente"
              >
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-semibold uppercase">
                  <User size={12} className="text-blue-600" />
                  <span>Cliente (F3)</span>
                </div>
                <div className="truncate font-bold text-slate-800 mt-0.5">
                  {cliente?.nome_razao_social || 'Consumidor Final'}
                </div>
                {cpfCnpjCupom && (
                  <div className="text-[10px] text-blue-600 font-mono truncate">
                    CPF/CNPJ: {cpfCnpjCupom}
                  </div>
                )}
              </div>

              <div
                onClick={() => setModalVendedorAberto(true)}
                className="p-2 bg-slate-50 rounded-lg hover:bg-slate-100 cursor-pointer border border-slate-200 transition-colors"
                title="Clique ou pressione F5 para alterar o vendedor"
              >
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-semibold uppercase">
                  <UserCheck size={12} className="text-emerald-600" />
                  <span>Vendedor (F5)</span>
                </div>
                <div className="truncate font-bold text-slate-800 mt-0.5">
                  {vendedor?.nome || 'Balcão / Geral'}
                </div>
              </div>
            </div>
          </div>

          {/* CAMPO DE LEITURA PRINCIPAL (SEMPRE COM O FOCO) — nunca comprimido */}
          <div className="shrink-0 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
            <label className="text-xs font-bold text-blue-600 uppercase tracking-wide flex items-center justify-between mb-1.5">
              <span className="flex items-center gap-1.5">
                <Barcode size={16} />
                Código de Barras / Ref / Qtd*Cód
              </span>
              <span className="text-[10px] text-slate-500 font-normal">Ex: 3*7891000...</span>
            </label>
            <form onSubmit={handleProcessarLeitura} className="flex gap-2">
              <input
                ref={inputLeitorRef}
                type="text"
                value={entradaLeitor}
                onChange={(e) => setEntradaLeitor(e.target.value)}
                placeholder="Passe o leitor ou digite o código..."
                autoFocus
                className="flex-1 h-12 bg-white border-2 border-slate-300 focus:border-blue-500 rounded-lg px-3 text-lg font-mono font-bold text-slate-800 placeholder:text-slate-400 outline-none transition-all"
              />
              <button
                type="submit"
                className="h-12 px-5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-sm transition-colors shadow-md shadow-blue-600/20"
              >
                Enter
              </button>
            </form>

            {/* Mensagem de Feedback da Leitura */}
            {mensagemStatus && (
              <div
                className={`mt-2 p-2 rounded text-xs flex items-center gap-1.5 transition-all ${
                  tipoMensagemStatus === 'erro'
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : tipoMensagemStatus === 'sucesso'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tipoMensagemStatus === 'erro' ? (
                  <AlertTriangle size={14} className="shrink-0 text-red-500" />
                ) : (
                  <CheckCircle size={14} className="shrink-0 text-emerald-600" />
                )}
                <span className="truncate">{mensagemStatus}</span>
              </div>
            )}
            {termoInativoPdv && (
              <AvisoProdutoInativo
                termo={termoInativoPdv}
                className="mt-2"
                onReativado={async (p) => {
                  setTermoInativoPdv('')
                  const comPreco = await incluirProdutoReativadoNoPdv(p)
                  adicionarProdutoAoCarrinho(comPreco, 1)
                }}
              />
            )}
          </div>

          {/* BOTÕES GRANDES DE FINALIZAR E CANCELAR — logo abaixo do campo de código, sempre visíveis */}
          <div className="shrink-0 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleCancelarVendaEmAndamento}
              disabled={itens.length === 0}
              className="col-span-1 h-12 bg-white hover:bg-red-50 border border-red-300 text-red-600 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 transition-all"
            >
              <XCircle size={16} />
              <span>Cancelar (F12)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (itens.length === 0) {
                  toast({
                    title: 'Venda vazia',
                    description: 'Insira pelo menos um produto antes de finalizar.',
                    variant: 'destructive',
                  })
                  return
                }
                if (!sessaoCaixa) {
                  setModalAbrirCaixaAberto(true)
                  return
                }
                setModalPagamentoAberto(true)
              }}
              disabled={itens.length === 0 || !online}
              className="col-span-2 h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/30 disabled:bg-emerald-100 disabled:text-slate-400 transition-all"
            >
              <DollarSign size={18} />
              <span>FINALIZAR VENDA (F10)</span>
            </button>
            <label
              className="col-span-2 flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none"
              title="Finaliza no caixa sem emitir NFC-e. Depois emita a NF-e pela venda em Orçamentos e Pedidos."
            >
              <input
                type="checkbox"
                checked={querNfe55}
                onChange={(e) => setQuerNfe55(e.target.checked)}
              />
              Cliente quer NF-e modelo 55 (não emitir NFC-e)
            </label>
          </div>

          {/* VENDA ENVIADA PARA O CAIXA: o vendedor envia, o caixa com gaveta puxa e finaliza */}
          <div className="shrink-0 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleEnviarParaCaixa}
              disabled={itens.length === 0 || !online || enviandoParaCaixa || !!pendenteAtualId}
              title="Salva esta venda para o caixa com gaveta finalizar (ex.: pagamento em dinheiro)"
              className="h-10 bg-white hover:bg-blue-50 border border-blue-300 text-blue-700 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 transition-all"
            >
              <Send size={15} />
              <span>{enviandoParaCaixa ? 'Enviando...' : 'Enviar para o caixa'}</span>
            </button>
            <button
              type="button"
              onClick={abrirListaPendentes}
              disabled={!online}
              title="Vendas enviadas por outros terminais para finalizar aqui"
              className="h-10 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 transition-all"
            >
              <Inbox size={15} />
              <span>Vendas enviadas</span>
              {qtdPendentes > 0 && (
                <span className="ml-1 min-w-5 px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] leading-none">
                  {qtdPendentes}
                </span>
              )}
            </button>
          </div>

          {/* PAINEL DE ATALHOS DE TECLADO (VISÍVEIS NA TELA) — fica no fundo e rola por dentro se faltar altura */}
          <div className="flex-1 min-h-0 bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-col overflow-y-auto">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
              Atalhos de Operação (Teclado)
            </span>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setModalBuscaProdutoAberto(true)}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-left">Buscar Produto</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F2
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalClienteAberto(true)}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-left">Cliente</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F3
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalQtdItemAberto(true)}
                disabled={itens.length === 0}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <span className="font-semibold text-left">Alterar Qtd Item</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F4
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalVendedorAberto(true)}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-left">Vendedor</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F5
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalDescontoItemAberto(true)}
                disabled={itens.length === 0}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <span className="font-semibold text-left">Desconto Item</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F6
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalDescontoTotalAberto(true)}
                disabled={itens.length === 0}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <span className="font-semibold text-left">Desconto Total</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F7
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalCancelarItemAberto(true)}
                disabled={itens.length === 0}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <span className="font-semibold text-left text-red-600">Cancelar Item</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-red-50 text-red-600 border border-red-200 text-[10px]">
                  F8
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!sessaoCaixa) setModalAbrirCaixaAberto(true)
                  else setModalSangriaAberto(true)
                }}
                className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-left">Sangria / Supr.</span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                  F9
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFreteDigitado(freteValor > 0 ? freteValor.toFixed(2).replace('.', ',') : '')
                  setModalFreteAberto(true)
                }}
                disabled={itens.length === 0}
                className="col-span-2 flex items-center justify-between p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <span className="font-semibold text-left">
                  Frete / Entrega{freteValor > 0 ? `: R$ ${freteValor.toFixed(2)}` : ''}
                </span>
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px]">
                  entrega
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* MODAL FRETE / ENTREGA A DOMICÍLIO */}
      {modalFreteAberto && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const v = Number((freteDigitado || '0').replace(/\./g, '').replace(',', '.'))
              if (!isFinite(v) || v < 0) {
                toast({ title: 'Valor inválido', variant: 'destructive' })
                return
              }
              setFreteValor(Number(v.toFixed(2)))
              setModalFreteAberto(false)
              setMensagemStatus(
                v > 0
                  ? `Frete de R$ ${v.toFixed(2)} incluído (entrega a domicílio).`
                  : 'Frete removido.',
              )
              setTipoMensagemStatus('sucesso')
              focarLeitor()
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 text-slate-800 space-y-3 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-800">Frete / Entrega a domicílio</h3>
            <p className="text-xs text-slate-500">
              Valor cobrado do cliente pela entrega. Soma no total da venda e sai na NFC-e como
              entrega a domicílio. Deixe 0 para tirar o frete.
            </p>
            <input
              autoFocus
              inputMode="decimal"
              value={freteDigitado}
              onChange={(e) => setFreteDigitado(e.target.value.replace(/[^\d,.]/g, ''))}
              placeholder="0,00"
              className="w-full h-11 px-3 border border-slate-300 rounded-lg font-mono text-lg text-right"
            />
            {problemaClienteEntrega() && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                {problemaClienteEntrega()}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setModalFreteAberto(false)
                  focarLeitor()
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-bold"
              >
                Confirmar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL VENDAS ENVIADAS PARA O CAIXA */}
      {modalPendentesAberto && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-5 text-slate-800 space-y-3 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-200">
                  <Inbox size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    Vendas enviadas para o caixa
                  </h3>
                  <p className="text-xs text-slate-500">
                    Escolha a venda do cliente para conferir, receber e finalizar aqui.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={abrirListaPendentes}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                title="Atualizar"
              >
                <RefreshCw size={14} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto border border-slate-200 rounded-lg">
              {carregandoPendentes ? (
                <p className="p-4 text-xs text-slate-500">Carregando...</p>
              ) : listaPendentes.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">Nenhuma venda aguardando o caixa.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase">
                    <tr>
                      <th className="text-left p-2">Hora</th>
                      <th className="text-left p-2">Vendedor</th>
                      <th className="text-left p-2">Cliente</th>
                      <th className="text-right p-2">Itens</th>
                      <th className="text-right p-2">Total</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaPendentes.map((p) => (
                      <tr key={p.id} className="border-t border-slate-100">
                        <td className="p-2 whitespace-nowrap">
                          {new Date(p.created.replace(' ', 'T')).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="p-2">
                          <div className="font-semibold">{p.vendedor_nome || '-'}</div>
                          {p.terminal_origem_nome && (
                            <div className="text-[10px] text-slate-400">
                              {p.terminal_origem_nome}
                            </div>
                          )}
                        </td>
                        <td className="p-2">
                          {p.cliente_nome || 'Consumidor Final'}
                          {p.status === 'Puxada' && (
                            <div className="text-[10px] text-amber-700">
                              Em atendimento{p.puxada_por_nome ? ` por ${p.puxada_por_nome}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-2 text-right">{Number(p.qtd_itens || 0)}</td>
                        <td className="p-2 text-right font-bold whitespace-nowrap">
                          R$ {Number(p.valor_total || 0).toFixed(2)}
                        </td>
                        <td className="p-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handlePuxarVenda(p)}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-[11px] font-bold"
                          >
                            Puxar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDescartarPendente(p)}
                            className="ml-1 px-2 py-1.5 bg-white hover:bg-red-50 text-red-600 border border-red-200 rounded text-[11px]"
                            title="Cliente desistiu"
                          >
                            Descartar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setModalPendentesAberto(false)
                  focarLeitor()
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PERGUNTA DE RASCUNHO PENDENTE */}
      {modalPerguntaRascunhoAberto && rascunhoPendente && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 text-slate-800 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-blue-50 text-blue-600 rounded-xl border border-blue-200">
                <RotateCcw size={24} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  Venda em Andamento Recuperada
                </h3>
                <p className="text-xs text-slate-500">
                  Existe um rascunho com {rascunhoPendente.itens.length} itens salvo neste
                  navegador.
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              Deseja continuar atendendo a venda anterior ou prefere descartar e iniciar uma nova
              venda em branco?
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (rascunhoPendente.pendente_id) {
                    devolverVendaPendenteParaFila(rascunhoPendente.pendente_id).catch(() => {})
                  }
                  limparRascunhoPDV()
                  setRascunhoPendente(null)
                  setModalPerguntaRascunhoAberto(false)
                  focarLeitor()
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded text-xs font-semibold"
              >
                Descartar Rascunho
              </button>
              <button
                type="button"
                onClick={() => {
                  setItens(rascunhoPendente.itens)
                  setDescontoTotal(rascunhoPendente.desconto_total_valor || 0)
                  setFreteValor(rascunhoPendente.valor_frete || 0)
                  setCpfCnpjCupom(rascunhoPendente.cpf_cnpj_consumidor || '')
                  setPendenteAtualId(rascunhoPendente.pendente_id || '')
                  if (rascunhoPendente.pendente_id) {
                    carregarClienteVendedor(
                      rascunhoPendente.cliente_id,
                      rascunhoPendente.vendedor_id,
                    ).catch(() => {})
                  }
                  setModalPerguntaRascunhoAberto(false)
                  setMensagemStatus('Rascunho recuperado com sucesso.')
                  setTipoMensagemStatus('sucesso')
                  focarLeitor()
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-bold"
              >
                Continuar Venda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PAGAMENTO (F10) */}
      {modalPagamentoAberto && (
        <ModalPagamentoPDV
          aberto={modalPagamentoAberto}
          onOpenChange={(ab) => {
            setModalPagamentoAberto(ab)
            if (!ab) focarLeitor()
          }}
          totalVenda={totalVendaFinal}
          cliente={cliente}
          formas={formasPdv}
          aviso={
            semGaveta
              ? 'Terminal sem gaveta: dinheiro não aparece aqui. Para pagar em dinheiro, feche esta janela e use "Enviar para o caixa".'
              : undefined
          }
          contas={contasFinanceiras}
          condicoes={condicoesPagamento}
          contaPadraoCaixaId={terminalAtivo?.conta_financeira_id}
          empresaId={empresaAtiva?.id || ''}
          nomeRecebedorPix={empresaAtiva?.razao_social || empresaAtiva?.nome_fantasia || ''}
          cidadeRecebedorPix={empresaAtiva?.municipio || ''}
          onConfirmar={handleFinalizarVenda}
        />
      )}

      {/* MODAL BUSCA PRODUTO (F2) */}
      {modalBuscaProdutoAberto && (
        <ModalBuscaProdutoPDV
          aberto={modalBuscaProdutoAberto}
          onOpenChange={(ab) => {
            setModalBuscaProdutoAberto(ab)
            if (!ab) focarLeitor()
          }}
          produtos={produtosCatalogo}
          onSelecionar={(p, qtd) => {
            adicionarProdutoAoCarrinho(p, qtd)
          }}
          onProdutoReativado={incluirProdutoReativadoNoPdv}
        />
      )}

      {/* MODAL CLIENTE (F3) */}
      {modalClienteAberto && (
        <ModalClientePDV
          aberto={modalClienteAberto}
          onOpenChange={(ab) => {
            setModalClienteAberto(ab)
            if (!ab) focarLeitor()
          }}
          clienteAtual={cliente}
          cpfCnpjAtual={cpfCnpjCupom}
          onConfirmar={(c, cpf) => {
            setCliente(c)
            setCpfCnpjCupom(cpf)
            focarLeitor()
          }}
        />
      )}

      {/* MODAL VENDEDOR (F5) */}
      {modalVendedorAberto && (
        <ModalVendedorPDV
          aberto={modalVendedorAberto}
          onOpenChange={(ab) => {
            setModalVendedorAberto(ab)
            if (!ab) focarLeitor()
          }}
          vendedorAtualId={vendedor?.id}
          empresaId={empresaAtiva?.id || ''}
          onConfirmar={(v) => {
            setVendedor(v)
            focarLeitor()
          }}
        />
      )}

      {/* MODAL ALTERAR QTD ÚLTIMO ITEM (F4) */}
      {modalQtdItemAberto && itemSelecionado && (
        <ModalQuantidadeItemPDV
          aberto={modalQtdItemAberto}
          onOpenChange={(ab) => {
            setModalQtdItemAberto(ab)
            if (!ab) focarLeitor()
          }}
          itemDescricao={`${String(itemSelecionado.item).padStart(2, '0')} - ${itemSelecionado.descricao}`}
          quantidadeAtual={itemSelecionado.quantidade}
          onConfirmar={handleConfirmarQtdItem}
        />
      )}

      {/* MODAL DESCONTO ITEM (F6) */}
      {modalDescontoItemAberto && itemSelecionado && (
        <ModalDescontoItemPDV
          aberto={modalDescontoItemAberto}
          onOpenChange={(ab) => {
            setModalDescontoItemAberto(ab)
            if (!ab) focarLeitor()
          }}
          itemDescricao={`${String(itemSelecionado.item).padStart(2, '0')} - ${itemSelecionado.descricao}`}
          valorTotalItem={itemSelecionado.valor_total}
          precoUnitario={itemSelecionado.preco_unitario}
          quantidade={itemSelecionado.quantidade}
          onConfirmar={handleConfirmarDescontoItem}
        />
      )}

      {/* MODAL DESCONTO TOTAL (F7) */}
      {modalDescontoTotalAberto && (
        <ModalDescontoTotalPDV
          aberto={modalDescontoTotalAberto}
          onOpenChange={(ab) => {
            setModalDescontoTotalAberto(ab)
            if (!ab) focarLeitor()
          }}
          subtotalVenda={subtotalItens}
          descontoAtual={descontoTotal}
          onConfirmar={handleConfirmarDescontoTotal}
        />
      )}

      {/* MODAL CANCELAR ITEM (F8) */}
      {modalCancelarItemAberto && (
        <ModalCancelarItemPDV
          aberto={modalCancelarItemAberto}
          onOpenChange={(ab) => {
            setModalCancelarItemAberto(ab)
            if (!ab) focarLeitor()
          }}
          totalItens={itens.length}
          itemInicial={itemSelecionado?.item}
          onConfirmar={handleConfirmarCancelarItem}
        />
      )}

      {/* MODAL ENVIO DO CUPOM (NFC-e AUTORIZADA) */}
      {modalEnvioCupomAberto && dadosEnvioCupom && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 text-slate-800 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200">
                  <CheckCircle size={24} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">NFC-e Autorizada!</h3>
                  <p className="text-xs text-slate-500">
                    Envie o cupom ao cliente ou imprima de novo.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={fecharModalEnvioCupom}
                title="Fechar (Esc)"
                aria-label="Fechar"
                className="p-1.5 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl leading-none"
              >
                ×
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs grid grid-cols-2 gap-y-1.5">
              <span className="text-slate-500 font-semibold">Loja:</span>
              <span
                className="text-slate-800 font-bold truncate"
                title={empresaAtiva?.nome_fantasia || empresaAtiva?.razao_social || ''}
              >
                {empresaAtiva?.nome_fantasia || empresaAtiva?.razao_social || '—'}
              </span>
              <span className="text-slate-500 font-semibold">Total:</span>
              <span className="text-slate-800 font-bold font-mono">
                R${' '}
                {dadosEnvioCupom.valorTotal.toLocaleString('pt-BR', {
                  minimumFractionDigits: 2,
                })}
              </span>
              <span className="text-slate-500 font-semibold">Pagamento:</span>
              <span
                className="text-slate-800 font-bold truncate"
                title={dadosEnvioCupom.formasPagamentoTexto}
              >
                {dadosEnvioCupom.formasPagamentoTexto}
              </span>
              {dadosEnvioCupom.chave && (
                <>
                  <span className="text-slate-500 font-semibold">Chave:</span>
                  <span
                    className="text-slate-700 font-mono col-span-1 break-all text-[10px]"
                    title={dadosEnvioCupom.chave}
                  >
                    {dadosEnvioCupom.chave}
                  </span>
                </>
              )}
            </div>

            <EnviarDocumentoFiscal
              nomeLoja={empresaAtiva?.nome_fantasia || empresaAtiva?.razao_social || 'Loja'}
              numero={dadosEnvioCupom.numero}
              serie={dadosEnvioCupom.serie}
              chave={dadosEnvioCupom.chave}
              valor={dadosEnvioCupom.valorTotal}
              formaPagamento={dadosEnvioCupom.formasPagamentoTexto}
              caminhoDanfe={dadosEnvioCupom.caminhoDanfe}
              focusBaseUrl={dadosEnvioCupom.focusBaseUrl}
              urlConsulta={dadosEnvioCupom.urlConsulta}
              celularCliente={dadosEnvioCupom.celularCliente}
              emailCliente={dadosEnvioCupom.emailCliente}
              permitirSalvarNoCliente={Boolean(clienteParaSalvarContato)}
              onSalvarContato={async (celular, email) => {
                const alvo = clienteAtualizadoParaContato || clienteParaSalvarContato
                if (!alvo) return
                try {
                  const atualizado = await salvarCliente({
                    ...alvo,
                    celular,
                    email,
                  })
                  setClienteAtualizadoParaContato(atualizado)
                  toast({ title: 'Contato salvo no cadastro do cliente' })
                } catch (err) {
                  console.error('Erro ao salvar contato no cliente:', err)
                  toast({
                    title: 'Não foi possível salvar o contato',
                    description: err instanceof Error ? err.message : 'Erro ao salvar cliente.',
                    variant: 'destructive',
                  })
                }
              }}
              onImprimir={() => {
                if (dadosEnvioCupom.urlImpressao) {
                  imprimirDanfeUrl(dadosEnvioCupom.urlImpressao)
                }
              }}
            />

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={fecharModalEnvioCupom}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-bold"
              >
                Fechar e nova venda (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ABRIR CAIXA */}
      {modalAbrirCaixaAberto && empresaAtiva?.id && (
        <ModalAbrirCaixa
          open={modalAbrirCaixaAberto}
          onOpenChange={setModalAbrirCaixaAberto}
          empresaId={empresaAtiva.id}
          onSucesso={() => {
            setModalAbrirCaixaAberto(false)
            carregarDadosIniciais()
            focarLeitor()
          }}
        />
      )}

      {/* MODAL FECHAR CAIXA (direto do PDV) */}
      {modalFecharCaixaAberto && sessaoCaixa && empresaAtiva?.id && (
        <ModalFecharCaixa
          open={modalFecharCaixaAberto}
          onOpenChange={setModalFecharCaixaAberto}
          sessao={sessaoCaixa}
          empresaId={empresaAtiva.id}
          empresaNome={empresaAtiva.nome_fantasia || empresaAtiva.razao_social || ''}
          onSucesso={() => {
            setModalFecharCaixaAberto(false)
            setSessaoCaixa(null)
            carregarDadosIniciais()
          }}
        />
      )}

      {/* MODAL SANGRIA (F9) */}
      {modalSangriaAberto && sessaoCaixa && (
        <ModalSangria
          open={modalSangriaAberto}
          onOpenChange={setModalSangriaAberto}
          sessao={sessaoCaixa}
          empresaNome={empresaAtiva?.razao_social || ''}
          onSucesso={() => {
            setModalSangriaAberto(false)
            carregarDadosIniciais()
            focarLeitor()
          }}
        />
      )}

      {/* MODAL SUPRIMENTO */}
      {modalSuprimentoAberto && sessaoCaixa && (
        <ModalSuprimento
          open={modalSuprimentoAberto}
          onOpenChange={setModalSuprimentoAberto}
          sessao={sessaoCaixa}
          onSucesso={() => {
            setModalSuprimentoAberto(false)
            carregarDadosIniciais()
            focarLeitor()
          }}
        />
      )}

      {/* MODAL AVISO DE REJEIÇÃO NFC-E (PDV) */}
      {modalRejeicaoNfceAberto && dadosRejeicaoNfce && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-amber-300 rounded-xl max-w-lg w-full p-6 text-slate-800 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-3 bg-amber-50 text-amber-600 rounded-xl border border-amber-200 shrink-0">
                <AlertTriangle size={26} />
              </div>
              <div className="flex-1 min-w-0">
                {dadosRejeicaoNfce.erroInterno ? (
                  <>
                    <h3 className="text-base font-bold text-red-600">Erro interno do ERP</h3>
                    <p className="text-xs text-slate-600 mt-1">
                      A venda #{dadosRejeicaoNfce.numeroVenda} foi concluída com sucesso no caixa,
                      mas houve uma falha interna na emissão da nota (não chegou à SEFAZ).
                    </p>
                  </>
                ) : (
                  <>
                    <h3 className="text-base font-bold text-amber-600">
                      NFC-e Rejeitada pela SEFAZ
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      A venda #{dadosRejeicaoNfce.numeroVenda} foi concluída com sucesso no caixa,
                      mas a emissão da nota fiscal foi rejeitada pela SEFAZ.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 text-xs font-mono text-amber-700 break-words leading-relaxed max-h-36 overflow-y-auto">
              <span className="text-slate-500 font-sans block mb-1 font-bold">
                Motivo retornado:
              </span>
              {dadosRejeicaoNfce.motivo}
            </div>

            <p className="text-xs text-slate-500">
              Você pode tentar reenviar a mesma nota agora ou fechar este aviso para continuar
              atendendo os clientes. A venda ficará com status "Rejeitada" no monitor fiscal.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setModalRejeicaoNfceAberto(false)
                  setDadosRejeicaoNfce(null)
                  focarLeitor()
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold"
              >
                Seguir Vendendo (Fechar)
              </button>

              {!dadosRejeicaoNfce.erroInterno && (
                <button
                  type="button"
                  disabled={reemitindoNfce}
                  onClick={() => tentarNfceNovamente(true)}
                  title="Use quando a SEFAZ estiver fora do ar: a nota sai na hora e a Focus transmite depois."
                  className="px-4 py-2 bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 rounded-lg text-xs font-semibold disabled:opacity-50"
                >
                  Emitir em contingência
                </button>
              )}

              <button
                type="button"
                disabled={reemitindoNfce}
                onClick={() => tentarNfceNovamente(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={14} className={reemitindoNfce ? 'animate-spin' : ''} />
                <span>{reemitindoNfce ? 'Transmitindo...' : 'Tentar de novo'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
export default PdvPage
