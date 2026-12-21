const stores = new Map();

function simulator(key) {
  if (!stores.has(key)) stores.set(key, { items: new Map(), version: 10 });
  const state = stores.get(key);
  return async (method, body) => {
    switch (method) {
      case 'ExportaItem':
        return [...state.items.values()];
      case 'ExportaDetalhesBalancas':
        return [1, 2, 3].map(Codigo => {
          const sent = state.targets?.includes(Codigo);
          const received = sent && (Codigo === 1 || (Codigo === 2 && Date.now() - state.sentAt >= 8000));
          return {
            Codigo, Ativa: true, Modelo: 'Prix · simulação', DeptoCodigo: 1,
            Observacao: ['Hortifruti', 'Embalagem', 'Balcão'][Codigo - 1],
            EstadoAtual: received ? 1 : sent && Codigo === 3 ? 3 : 2,
            NumeroCargaPrograma: state.version,
            NumeroCargaBalanca: received ? state.version : 10,
          };
        });
      case 'IniciaImportacao':
        return { Codigo: String(state.version + 1) };
      case 'ImportaItem':
        state.pending = body.itens;
        return null;
      case 'SolicitaCargaNaBalanca':
        state.targets = body.solicitacaoCarga.Balancas;
        return null;
      case 'FinalizaImportacao':
        for (const item of state.pending) state.items.set(item.Codigo, item);
        state.version++;
        state.sentAt = Date.now();
        return null;
      case 'CancelaImportacao':
        state.pending = [];
        return null;
      default:
        throw new Error('Método ausente no simulador do MGV6.');
    }
  };
}

module.exports = { simulator };
