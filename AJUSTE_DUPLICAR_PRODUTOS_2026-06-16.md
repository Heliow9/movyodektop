# Correção — Duplicar produtos

## Problema
Ao clicar em **Duplicar produto**, a rota anterior alterava o produto existente, acrescentando “cópia” ao nome, em vez de criar um novo registro.

## Correção aplicada no Desktop Movyo
- A duplicação agora utiliza a rota normal de cadastro `POST /api/produtos`.
- O `_id`, metadados e datas do produto original são removidos antes do envio.
- Categoria, receita e restaurante são normalizados para seus respectivos IDs.
- Sabores, bordas, adicionais, complementos e extras são clonados profundamente.
- O produto original permanece intacto.
- O novo registro recebe o sufixo `- Cópia`.
- O botão fica temporariamente bloqueado e exibe progresso para impedir duplicações por clique duplo.
- Após a criação, a lista é atualizada e o novo produto é destacado.

## API
A correção não depende da rota problemática `/api/produtos/duplicar/:id`. A rota continua podendo ser revisada depois na API para uso por outros clientes.
