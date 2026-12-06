import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'

/**
 * Política de privacidade pública do Trevvo ERP (rotas /privacidade e /privacy, sem login).
 * Exigida nas análises de segurança e privacidade dos marketplaces (TikTok Shop, Amazon, Shopee).
 * Conteúdo estático em pt-BR e inglês; ?lang=en ou a rota /privacy abrem em inglês.
 */

type Secao = { titulo: string; paragrafos: string[] }

const ATUALIZADA_EM = '06/12/2026'
const ATUALIZADA_EM_EN = 'December 6, 2026'
const CONTATO = 'contato.sholver@gmail.com'

const SECOES_PT: Secao[] = [
  {
    titulo: '1. Quem somos',
    paragrafos: [
      'O Trevvo ERP é um sistema de gestão empresarial em nuvem desenvolvido e operado pela Mill Serviços Ltda (marca Sholver), empresa brasileira. Esta política explica quais dados pessoais o Trevvo trata, para quê, com quem são compartilhados e quais são os seus direitos, de acordo com a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018).',
      'Para os dados de cadastro dos usuários do sistema, a Mill é a controladora. Para os dados que cada empresa cliente registra no Trevvo (clientes, vendas, notas fiscais, pedidos de marketplaces), a empresa cliente é a controladora e a Mill atua como operadora, tratando os dados apenas conforme as instruções do cliente e para prestar o serviço.',
    ],
  },
  {
    titulo: '2. Dados que tratamos',
    paragrafos: [
      'Dados dos usuários: nome, e-mail, perfil de acesso, registros de login e de ações no sistema.',
      'Dados das empresas clientes: razão social, CNPJ, endereços, dados fiscais, produtos, estoque, compras, vendas, financeiro e documentos fiscais. Esses registros podem conter dados pessoais dos clientes finais da empresa (como nome, CPF, endereço e telefone) quando necessários para a venda ou para a emissão de nota fiscal.',
      'Dados de marketplaces e plataformas (Mercado Livre, Amazon, Shopee, TikTok Shop, Tray): quando a empresa cliente autoriza a conexão, o Trevvo lê anúncios, preços, tarifas, repasses, saúde da conta e pedidos da própria loja. O Trevvo não solicita aos marketplaces dados pessoais de compradores além do que a plataforma entrega mascarado para fins de pedido e conciliação.',
    ],
  },
  {
    titulo: '3. Para que usamos os dados',
    paragrafos: [
      'Os dados são usados apenas para prestar o serviço contratado: controle de estoque e vendas, emissão de documentos fiscais, conciliação financeira, cálculo de margem por canal de venda e monitoramento dos anúncios da empresa cliente. Também usamos os dados dos usuários para autenticação, segurança e suporte.',
      'Não vendemos dados pessoais, não os usamos para publicidade e não criamos perfis de compradores.',
    ],
  },
  {
    titulo: '4. Compartilhamento',
    paragrafos: [
      'Os dados não são compartilhados com terceiros, exceto: (a) com a infraestrutura de hospedagem em nuvem contratada pela Mill, que guarda os dados em nome da Mill; (b) com os marketplaces e plataformas que a própria empresa cliente conectou, apenas nas operações que ela autorizou; (c) com órgãos públicos quando a lei exigir, como a SEFAZ na emissão de notas fiscais.',
      'Os dados ficam armazenados em servidores da hospedagem em nuvem (Skip Cloud, sobre a Amazon Web Services) na região do Norte da Virgínia, nos Estados Unidos. Essa transferência internacional é feita para prestar o serviço contratado, com criptografia em trânsito e em repouso, isolamento entre projetos e as demais garantias desta política, conforme os artigos 33 a 36 da LGPD.',
    ],
  },
  {
    titulo: '5. Segurança',
    paragrafos: [
      'Todo o tráfego usa HTTPS (TLS). Cada empresa cliente só acessa os próprios dados, por regras de acesso no banco de dados. Os tokens de acesso dos marketplaces ficam apenas no servidor e nunca são enviados ao navegador. Cada usuário tem login próprio, com senha forte e verificação em duas etapas. A Mill mantém uma política de segurança da informação e um plano de resposta a incidentes, revisados a cada 6 meses.',
    ],
  },
  {
    titulo: '6. Retenção e exclusão',
    paragrafos: [
      'Quando uma empresa desconecta um marketplace, os tokens de acesso daquela conta são apagados na hora. Ao fim do contrato, os dados da empresa cliente são excluídos em até 30 dias, exceto os registros que a legislação fiscal brasileira obriga a guardar pelo prazo legal.',
    ],
  },
  {
    titulo: '7. Seus direitos',
    paragrafos: [
      'Pela LGPD, o titular pode pedir confirmação do tratamento, acesso, correção, anonimização, portabilidade ou exclusão dos seus dados, além de informações sobre compartilhamento. Se você é cliente final de uma empresa que usa o Trevvo, fale primeiro com essa empresa, que é a controladora dos seus dados; a Mill ajuda a empresa a atender o pedido. Marketplaces e vendedores também podem pedir a exclusão, atualização ou entrega de dados pelo contato abaixo.',
    ],
  },
  {
    titulo: '8. Incidentes',
    paragrafos: [
      'Em caso de incidente de segurança que envolva dados pessoais, a Mill avisa as empresas clientes e os marketplaces afetados em até 24 horas da detecção e faz as comunicações à ANPD e aos titulares exigidas pela LGPD.',
    ],
  },
  {
    titulo: '9. Contato e encarregado (DPO)',
    paragrafos: [
      `Encarregado pelo tratamento de dados pessoais da Mill Serviços Ltda: ${CONTATO}.`,
      'Esta política é revisada pelo menos a cada 6 meses. Mudanças relevantes são avisadas aos clientes no próprio sistema.',
    ],
  },
]

const SECOES_EN: Secao[] = [
  {
    titulo: '1. Who we are',
    paragrafos: [
      'Trevvo ERP is a cloud business management system developed and operated by Mill Serviços Ltda (Sholver brand), a Brazilian company. This policy explains what personal data Trevvo processes, why, with whom it is shared and what your rights are, under Brazil’s General Data Protection Law (LGPD, Law 13,709/2018).',
      'For system users’ account data, Mill is the controller. For data each customer company records in Trevvo (its customers, sales, invoices, marketplace orders), the customer company is the controller and Mill acts as processor, handling the data only on the customer’s instructions and to provide the service.',
    ],
  },
  {
    titulo: '2. Data we process',
    paragrafos: [
      'User data: name, email, access profile, login and activity logs.',
      'Customer company data: company name, tax ID, addresses, tax settings, products, stock, purchases, sales, finance and tax documents. These records may contain personal data of the company’s end customers (such as name, tax ID, address and phone) when required for a sale or an invoice.',
      'Marketplace and platform data (Mercado Livre, Amazon, Shopee, TikTok Shop, Tray): when the customer company authorizes a connection, Trevvo reads that shop’s listings, prices, fees, settlements, account health and orders. Trevvo does not request buyer personal data from marketplaces beyond what the platform provides in masked form for order and reconciliation purposes.',
    ],
  },
  {
    titulo: '3. How we use data',
    paragrafos: [
      'Data is used only to provide the contracted service: stock and sales control, tax document issuance, financial reconciliation, margin per sales channel and monitoring of the customer company’s listings. User data is also used for authentication, security and support.',
      'We do not sell personal data, do not use it for advertising and do not build buyer profiles.',
    ],
  },
  {
    titulo: '4. Sharing',
    paragrafos: [
      'Data is not shared with third parties, except: (a) the cloud hosting provider contracted by Mill, which stores data on Mill’s behalf; (b) the marketplaces and platforms the customer company itself connected, only for the operations it authorized; (c) public authorities when required by law, such as the state tax authority when issuing invoices.',
      'Data is stored on our cloud hosting provider’s servers (Skip Cloud, running on Amazon Web Services) in the Northern Virginia region, United States. This international transfer is made to provide the contracted service, with encryption in transit and at rest, isolation between projects and the other safeguards in this policy, under articles 33 to 36 of the LGPD.',
    ],
  },
  {
    titulo: '5. Security',
    paragrafos: [
      'All traffic uses HTTPS (TLS). Each customer company can only access its own data, enforced by database access rules. Marketplace access tokens are stored server-side only and never sent to the browser. Every user has an individual login with a strong password and two-step verification. Mill maintains an information security policy and an incident response plan, reviewed every 6 months.',
    ],
  },
  {
    titulo: '6. Retention and deletion',
    paragrafos: [
      'When a company disconnects a marketplace, that account’s access tokens are deleted immediately. When the contract ends, the customer company’s data is deleted within 30 days, except records Brazilian tax law requires us to keep for the legal period.',
    ],
  },
  {
    titulo: '7. Your rights',
    paragrafos: [
      'Under the LGPD, data subjects may request confirmation of processing, access, correction, anonymization, portability or deletion of their data, and information about sharing. If you are an end customer of a company that uses Trevvo, contact that company first, as it is the controller of your data; Mill helps the company fulfil the request. Marketplaces and sellers may also request deletion, update or delivery of data through the contact below.',
    ],
  },
  {
    titulo: '8. Incidents',
    paragrafos: [
      'If a security incident involves personal data, Mill notifies the affected customer companies and marketplaces within 24 hours of detection and makes the notifications to the ANPD (Brazil’s data protection authority) and data subjects required by the LGPD.',
    ],
  },
  {
    titulo: '9. Contact and Data Protection Officer',
    paragrafos: [
      `Data Protection Officer (encarregado) of Mill Serviços Ltda: ${CONTATO}.`,
      'This policy is reviewed at least every 6 months. Relevant changes are announced to customers inside the system.',
    ],
  },
]

export default function PrivacidadePage() {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const ingles =
    params.get('lang') === 'en' || (location.pathname === '/privacy' && params.get('lang') !== 'pt')
  const secoes = ingles ? SECOES_EN : SECOES_PT

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-indigo-600" />
            <h1 className="text-2xl font-bold">
              {ingles ? 'Trevvo ERP Privacy Policy' : 'Política de Privacidade do Trevvo ERP'}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setParams({ lang: ingles ? 'pt' : 'en' })}
            className="rounded border border-slate-300 bg-white px-3 py-1 text-sm hover:bg-slate-100"
          >
            {ingles ? 'Português' : 'English'}
          </button>
        </div>
        <p className="mb-8 text-sm text-slate-500">
          {ingles
            ? `Mill Serviços Ltda (Sholver). Last updated: ${ATUALIZADA_EM_EN}.`
            : `Mill Serviços Ltda (Sholver). Última atualização: ${ATUALIZADA_EM}.`}
        </p>
        <div className="space-y-6">
          {secoes.map((s) => (
            <section key={s.titulo}>
              <h2 className="mb-2 text-lg font-semibold">{s.titulo}</h2>
              <div className="space-y-2 text-sm leading-relaxed">
                {s.paragrafos.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </section>
          ))}
        </div>
        <div className="mt-10 border-t border-slate-200 pt-4 text-sm">
          <Link to="/login" className="text-indigo-600 hover:underline">
            {ingles ? 'Go to Trevvo login' : 'Ir para o login do Trevvo'}
          </Link>
        </div>
      </div>
    </div>
  )
}
