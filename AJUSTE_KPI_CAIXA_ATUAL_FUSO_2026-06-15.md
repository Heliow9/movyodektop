# Ajuste: KPIs do caixa atual

- Pedidos e faturamento usam somente pedidos cujo `caixaSessaoId` é igual ao ID do caixa aberto.
- Removidos fallbacks por data operacional, data civil e horário de abertura.
- Valores da API e lista local só são conciliados quando ambos pertencem à sessão atual.
- O cronômetro recebe datas corrigidas pela API com o fuso operacional do Brasil.
