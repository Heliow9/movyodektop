# Ajuste de UX — atualização suave dos KPIs e colunas

## Problema corrigido
Ao alterar o status de um pedido (por exemplo, escolher **Saída**), a Home ativava um `loading` global. Esse estado ocultava simultaneamente todos os cards das colunas e exibia spinners, causando a sensação de recarregamento completo da tela.

## Alteração aplicada
- Removido o `loading` global durante a mudança de status.
- Mantida a atualização otimista já existente: o pedido muda de coluna imediatamente.
- As demais colunas e cards permanecem visíveis durante a confirmação da API.
- Removidos dois renders globais desnecessários (`setLoading(true/false)`) em cada alteração.
- As chaves dos KPIs passaram a usar o título estável em vez do índice.

## Resultado esperado
- KPIs atualizam sem piscar.
- Colunas não somem nem exibem spinner ao mover/finalizar pedido.
- Menor quantidade de renderizações globais.
- Experiência mais rápida e contínua.
