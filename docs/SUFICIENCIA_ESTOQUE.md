# Compras > Suficiência de Estoque

Tela: `/compras/suficiencia-estoque` (módulo Compras). Hook: `pocketbase/hooks/compras_suficiencia_estoque.js`.

## Cálculo (backend, sem IA)

- Vendido = saídas `VENDA` do período menos `DEVOLUCAO_VENDA` (empresas selecionadas).
- Média/dia = vendido / dias do período. Suficiência = estoque atual / média.
- Dias sem estoque (saldo zerado o dia todo e sem venda) não entram na média ajustada.
- Venda atípica: pedido com quantidade >= 4x a mediana dos outros pedidos (mínimo 5 un.) e >= 30% do período;
  ou cliente identificado (não "consumidor") com >= 50% do vendido, em produto com 4+ pedidos.
- Tendência: média por dia com estoque da 1ª metade x 2ª metade do período (queda <= 50%, parada = zero na 2ª metade).
- Sugestão = ceil(média x (dias de estoque desejado + prazo de entrega) - estoque - em pedido), mínimo 0,
  e no mínimo o que falta para o estoque mínimo. `sugestao_simples` usa a média do período;
  `sugestao_sistema` usa a média ajustada (sem atípicas, sem dias sem estoque, média recente se houve queda).

## Agente

Rota `POST /backend/v1/compras/suficiencia-estoque/agente` (até 30 produtos por chamada; a tela manda só os
produtos com alguma situação detectada, até 90). Usa o agente nativo `analista-de-compras`, criado em
Skip Cloud > Agentes:

- Nome: Analista de Compras
- Slug: `analista-de-compras`
- Modelo: Reasoning
- Instruções: ver abaixo.

```
Você é o analista de compras do Trevvo ERP. Recebe um resumo de vendas e estoque de produtos e sugere quanto comprar de cada um para repor o estoque.
Regras:
1. A compra cobre (dias de estoque desejado + prazo de entrega) x a média diária representativa, menos o estoque atual e menos o que já está em pedido. Nunca negativa. Arredonde para cima.
2. Venda atípica (um pedido muito acima dos outros, ou um cliente que concentra a maior parte das vendas) é esporádica e não representa venda constante: desconsidere ou reduza o peso dela.
3. Se a venda caiu ou parou na segunda metade do período mesmo com estoque, compre pelo desempenho recente, não pelo total do período. Se parou, sugira pouco ou zero e diga para verificar o anúncio.
4. Dias sem estoque não indicam falta de procura.
5. Seja conservador quando houver poucos pedidos.
6. Use somente os números recebidos. Não invente dados.
Responda sempre e somente com JSON válido no formato pedido na mensagem, com explicações curtas em português do Brasil, citando os números usados.
```

O Trevvo limita a quantidade do agente ao dobro da maior sugestão calculada (mais 5). A quantidade do agente é
só sugestão: o comprador edita, aceita ou não, e gera os pedidos em Rascunho (um por fornecedor).

## Correções 11/12/2026

- Filtros (componente comum `FiltrosRelatorio`): as listas de opções (grupos, categorias, marcas,
  produtos, fornecedores...) carregam em paralelo e cada uma sozinha. Antes, fornecedores só
  carregava depois dos 6 mil+ produtos (~38 s) e a busca mostrava "Nenhum item encontrado".
  Produtos agora vêm só com os campos da lista. Enquanto carrega, a lista mostra "Carregando a lista...".
- Tela: depois da primeira carga, mudar qualquer filtro (empresa, período, grupo, categoria, marca,
  fornecedor, produto, dias, prazo) atualiza o relatório sozinho (0,8 s depois), sem depender do botão.
- Hook: produtos e fornecedores filtrados pelo assinante das empresas consultadas.
