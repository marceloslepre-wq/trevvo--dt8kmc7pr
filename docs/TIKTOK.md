# TikTok Shop

Integração direta com o TikTok Shop pelo app **Trevvo ERP** da Mill Serviços (Sholver), criado no
TikTok Shop Partner Center como **serviço personalizado** (autorizado por link, não listado na loja
de apps), categoria Gerenciamento de eCommerce / Planejamento de recursos empresarial, mercado
Brasil, vendedores locais.

## Configuração

| Segredo (Skip Cloud) | Conteúdo                                                 |
| -------------------- | -------------------------------------------------------- |
| `TIKTOK_APP_KEY`     | Chave do aplicativo (Partner Center > app > Credenciais) |
| `TIKTOK_APP_SECRET`  | Segredo do aplicativo                                    |
| `TIKTOK_SERVICE_ID`  | Opcional. Id do serviço; padrão = id do Trevvo ERP       |

URL de redirecionamento cadastrada no app (host do backend, não o do site):

```
https://erp-de-gestao-comercial-24560.shrd03.internal.goskip.dev/backend/v1/tiktok/oauth/callback
```

## Fluxo

1. Configurações > Integração TikTok Shop > **Conectar ao TikTok Shop** (só administrador).
2. O Trevvo abre `services.tiktokshop.com/open/authorize?service_id=...&state=...`; o vendedor entra
   com a conta de proprietário da loja e autoriza.
3. O TikTok chama o callback com `code` e `state`; o backend troca o `code` pelos tokens em
   `auth.tiktok-shops.com/api/v2/token/get` e grava em `tiktok_contas` (fechada ao navegador).
4. **Testar conexão** chama `GET /authorization/202309/shops` (assinado) e grava a loja (id, nome,
   código, cipher, região).

O access token é renovado sozinho quando falta menos de 1 hora (`/api/v2/token/refresh`).
Somente leitura nesta etapa. Pedidos, estoque e preço continuam pela Tray.
