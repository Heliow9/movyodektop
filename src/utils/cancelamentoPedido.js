const money = (value) =>
  Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function cancellationFeedback(data = {}, subject = "Pedido") {
  const estorno = data?.estorno || {};
  const status = String(estorno.status || data?.pedido?.estornoStatus || "nao_aplicavel").toLowerCase();
  const meio = String(estorno.meio || "").toLowerCase();
  const viaPix = meio === "pix";
  const valor = Number(estorno.valor || data?.pedido?.estornoValor || 0);

  if (status === "erro") {
    return {
      severity: "warning",
      title: viaPix ? "Falha no estorno via PIX" : "Cancelamento exige atencao",
      message: `${subject} cancelado, mas ${viaPix ? "o estorno via PIX falhou" : "o estorno automatico falhou"}: ${
        estorno.erro || estorno.mensagem || "verifique o Mercado Pago"
      }.`,
    };
  }

  if (status === "concluido" || status === "parcial") {
    return {
      severity: "success",
      title: viaPix ? "Estorno via PIX concluido" : "Estorno concluido",
      message: `${subject} cancelado com sucesso. ${
        viaPix ? "O estorno via PIX" : "O estorno"
      } de ${money(valor)} foi concluido.`,
    };
  }

  if (status === "manual") {
    return {
      severity: "warning",
      title: "Estorno manual necessario",
      message: `${subject} cancelado. Registre a devolucao ao cliente manualmente.`,
    };
  }

  return {
    severity: "success",
    title: `${subject} cancelado`,
    message: estorno.mensagem || `${subject} cancelado com sucesso. Nao havia estorno online aplicavel.`,
  };
}

export function cancellationError(error, fallback = "Nao foi possivel cancelar.") {
  return (
    error?.response?.data?.message ||
    error?.response?.data?.mensagem ||
    error?.response?.data?.erro ||
    error?.message ||
    fallback
  );
}
