# Ajuste global de notificações — 16/06/2026

## Problema corrigido

Os componentes `Alert` do Material UI também recebem a classe `MuiPaper-root`. O estilo premium global do desktop aplicava uma imagem de fundo branca a todos os `Paper`, inclusive aos Alerts preenchidos. Como o texto das notificações preenchidas permanecia branco, várias mensagens ficavam praticamente invisíveis.

Também existiam notificações sem posição explícita, com duração muito curta e com `z-index` semelhante ao menu lateral, fila flutuante e modais.

## Alterações realizadas

- Alerts e conteúdos de Snackbar foram excluídos do estilo genérico de `Paper`.
- Criado `src/styles/notifications.css`, importado por último no renderer.
- `z-index` global das notificações elevado para `30000`.
- Cores de sucesso, erro, aviso e informação receberam contraste explícito.
- Texto, ícones e botão de fechar agora sempre herdam uma cor legível.
- Mensagens longas quebram linha sem ultrapassar a janela.
- Posição segura nas bordas e comportamento responsivo adicionados.
- Entrada suave adicionada, respeitando `prefers-reduced-motion`.
- Durações muito curtas foram aumentadas para aproximadamente 4,2 a 5 segundos.
- Notificações operacionais sem posição definida foram movidas para o canto superior direito.
- Erros do login foram movidos para o topo central e permanecem por 8 segundos.

## Telas revisadas

Login, Home, Produtos, Fretes, Garçons, Motoristas, Estoque, Configurações, Mesas, fila flutuante, balcão, comanda, modal de produto, dashboard e atualizador automático.
