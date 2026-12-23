const fail = (message) => Object.assign(new Error(message), { status: 400 });
const cents = value => Math.round(Number(value) * 100);
const methods = {
  dinheiro: 'dinheiro', pix: 'pix', pix_online: 'pix', mensalista:'credito_loja',
  'c.credito': 'credito', credito: 'credito', 'c.debito': 'debito', debito: 'debito',
};

function restaurantFiscalOrder(order) {
  const total = cents(Number(order.total) > 0 ? order.total : order.valorPago);
  const discount = cents(order.descontoValor || order.valorDesconto || 0);
  const gross = total + discount;
  if (!(total > 0) || !Number.isSafeInteger(discount) || discount < 0 || Number(order.taxaEntrega || 0) !== 0) {
    throw fail('Confira o total, os descontos e a taxa da venda de balcão antes de emitir.');
  }
  let running = 0;
  let allocated = 0;
  const itens = order.itens.map(item => {
    const quantity = Number(item.quantidade);
    const price = Number(item.precoUnitario ?? item.preco);
    const subtotal = cents(item.precoTotal ?? item.total);
    if (!item.produtoId || !(quantity > 0) || !(subtotal > 0) || cents(price * quantity) !== subtotal) {
      throw fail('Confira o vínculo com o produto e os valores de ' + item.nome + '.');
    }
    running += subtotal;
    const share = Math.round(discount * running / gross);
    const liquid = subtotal - (share - allocated);
    allocated = share;
    // The selected options are included in the registered price of the composite product.
    const names = [
      ...(item.saboresSelecionados || []),
      item.bordaSelecionada, item.adicionalSelecionado,
      ...(item.complementosSelecionados || []),
      ...Object.values(item.tiposExtrasSelecionados || {}).flat(),
    ].map(option => typeof option === 'string' ? option : option?.nome).filter(Boolean);
    const name = [item.nome, ...names].join(' - ').slice(0,120);
    return { produtoId: String(item.produtoId), nome: name, quantidade: quantity,
      unidadeVenda: 'un', preco: price, subtotal: subtotal / 100, totalLiquidoCentavos: liquid };
  });
  if (running !== gross) throw fail('Os valores dos itens não conferem com o total da venda.');

  const confirmed = (order.pagamentos || []).filter(p => p.status === 'confirmado' || (p.status === 'a_receber' && p.metodo === 'mensalista' && order.pagamento?.contaReceberId && p.contaReceberId === order.pagamento.contaReceberId));
  const applied = new Map();
  for (const { metodo, valor } of confirmed) {
    const normalized = String(metodo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const key = methods[normalized];
    if (!key || !(cents(valor) > 0)) throw fail('Confira a forma e o valor dos pagamentos confirmados da venda.');
    applied.set(key, (applied.get(key) || 0) + cents(valor));
  }
  const received = [...applied.values()].reduce((sum, amount) => sum + amount, 0);
  const change = received - total;
  if (change < 0 || (change > 0 && (applied.get('dinheiro') || 0) < change)) {
    throw fail('Os pagamentos e o troco não conferem com o total da venda.');
  }
  if (change) applied.set('dinheiro', applied.get('dinheiro') - change);
  // O adaptador recebe a parte líquida em dinheiro e soma o troco no campo próprio.
  const formas = [...applied].filter(([, amount]) => amount > 0).map(([forma, amount]) => ({ forma, valor: amount / 100 }));
  return { ...order, total: total / 100, itens, pagamento: { formas, troco: change / 100 } };
}

module.exports = { restaurantFiscalOrder };
