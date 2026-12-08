# Integração Amazon (SP-API)

Parte 1: conexão da conta de vendedor por empresa (Login with Amazon), no mesmo padrão da Shopee.
Somente leitura na Amazon.

## Segredos (Skip Cloud)

| Segredo                    | Valor                                                                 |
| -------------------------- | --------------------------------------------------------------------- |
| `AMAZON_LWA_CLIENT_ID`     | Client identifier (LWA) do app no Solution Provider Portal            |
| `AMAZON_LWA_CLIENT_SECRET` | Client secret (LWA) do app (secreto; nunca gravar em arquivo)         |
| `AMAZON_APP_ID`            | Application ID do app (`amzn1.sp.solution...`)                        |
| `AMAZON_APP_BETA`          | opcional: `1` enquanto o app está em rascunho (manda `version=beta`)  |
| `AMAZON_REDIRECT_URI`      | opcional: se vazio, `https://{host}/backend/v1/amazon/oauth/callback` |

No app, cadastre em OAuth Login URI / Redirect URI: `https://trevvo.sholver.com.br/backend/v1/amazon/oauth/callback`.

## Fluxo

1. Configurações > Integração Amazon > **Conectar à Amazon** (administrador, empresa ativa).
2. O Trevvo abre `sellercentral.amazon.com.br/apps/authorize/consent` com `state` de uso único.
3. A Amazon chama o callback com `spapi_oauth_code`, `selling_partner_id` e `state`.
4. O backend troca o code em `https://api.amazon.com/auth/o2/token` e grava em `amazon_contas`
   (regras = null). O access token (1h) é renovado na hora do uso com o refresh_token.
5. **Testar conexão** lê `/sellers/v1/marketplaceParticipations` (Amazon Brasil `A2Q3Y263D00KWC`).

## Próximas partes

- Saúde dos anúncios e vínculos pelo SKU (Listings Items / Reports).
- Taxas e valor recebido reais por pedido (Finances API v2024-06-19 `listTransactions`, que inclui vendas diferidas). Preço e recebido vêm das mesmas vendas, no preço mais recente; valor digitado à mão fica enquanto o preço não mudar (`pocketbase/hooks/precos_canal_auto.js`).
- Pedidos, NF-e e estoque direto, depois das funções restritas (PII).
