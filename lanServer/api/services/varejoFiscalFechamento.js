const { zipSync } = require('fflate');
const { pool } = require('../db/mysql');
const { inStoreTransaction } = require('./varejoService');
const { checkMonth } = require('./varejoFiscal');

const limit = 20000;
const maxArchive = 40 * 1024 * 1024;
const fail = (message) => Object.assign(new Error(message), { status: 413 });

function csvCell(value) {
  const original = value instanceof Date ? value.toISOString() : String(value ?? '');
  const text = typeof value !== 'number' && /^\s*[=+\-@\t\r\n]/.test(original) ? "'" + original : original;
  return '"' + text.replaceAll('"', '""') + '"';
}

function csv(headers, rows) {
  return Buffer.from('\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n', 'utf8');
}

async function rows(sql, params) {
  const [values] = await pool.execute(sql + ` LIMIT ${limit + 1}`, params);
  if (values.length > limit) throw fail('O período excede o volume disponível para exportação pelo painel.');
  return values;
}

function amount(number) {
  return Number(number || 0).toFixed(2).replace('.', ',');
}

async function collect(store, month) {
  checkMonth(month);
  return inStoreTransaction(store, async () => {
    const query = [store, month];
    const sales = await rows(`SELECT id, numeroPedido, dataOperacional, recebidoPorNome, formaPagamento,
      totalBruto, descontoValor, COALESCE(NULLIF(total,0),valorPago,0) AS total FROM pedidos
      WHERE restaurante=? AND LEFT(dataOperacional,7)=? AND origem='varejo' AND statusPagamento='pago'
      ORDER BY dataOperacional,id`, query);
    const cash = await rows(`SELECT c.id,c.dataOperacional,c.operadorNome,c.saldoInicial,c.totalEsperadoDinheiro,
      c.saldoFinalInformado,c.status,v.numero FROM caixa_sessoes c
      LEFT JOIN varejo_caixas v ON v.id=c.varejoCaixaId
      WHERE c.restauranteId=? AND LEFT(c.dataOperacional,7)=? ORDER BY c.dataOperacional,c.id`, query);
    const movements = await rows(`SELECT c.id AS turno,v.numero,m.tipo,m.formaPagamento,m.valor,m.data,m.descricao
      FROM caixa_movimentos m JOIN caixa_sessoes c ON c.id=m.caixaSessaoId
      LEFT JOIN varejo_caixas v ON v.id=c.varejoCaixaId
      WHERE m.restauranteId=? AND LEFT(c.dataOperacional,7)=? ORDER BY m.data,m.id`, query);
    const documents = await rows(`SELECT id,vendaId,tipo,ambiente,status,competencia,chave,numero,valor,emitente,
      COALESCE(OCTET_LENGTH(xmlBase64),0) AS xmlLength FROM varejo_fiscal_documentos
      WHERE restauranteId=? AND (competencia=? OR vendaId IN (
        SELECT id FROM pedidos WHERE restaurante=? AND origem='varejo' AND LEFT(dataOperacional,7)=?)
      ) ORDER BY created_at,id`, [...query, ...query]);
    if (documents.filter((doc) => doc.competencia === month).reduce((sum, doc) => sum + Number(doc.xmlLength), 0) > maxArchive) {
      throw fail('O arquivo mensal excede 40 MB. Baixe os XMLs pelo painel fiscal.');
    }
    const files = await rows(`SELECT id,xmlBase64 FROM varejo_fiscal_documentos
      WHERE restauranteId=? AND competencia=? AND xmlBase64 IS NOT NULL ORDER BY id`, query);
    return { sales, cash, movements, documents, files };
  });
}

async function closingZip(store, month) {
  const { sales, cash, movements, documents, files } = await collect(store, month);
  const stored = new Map(files.map((row) => [row.id, row.xmlBase64]));
  const fiscalBySale = new Map(documents.filter((row) => row.ambiente === 'homologacao').map((row) => [row.vendaId, row.status]));
  const inMonth = documents.filter((row) => row.competencia === month);
  const totalOf = (values) => values.reduce((sum, value) => sum + Math.round(Number(value || 0) * 100), 0) / 100;
  const moneyRows = [...new Set(movements.filter((row) => ['venda', 'estorno'].includes(row.tipo)).map((row) => row.formaPagamento))];
  const zip = {
    'resumo.csv': csv(['Indicador', 'Total'], [
      ['Quantidade de vendas', sales.length],
      ['Valor das vendas', amount(totalOf(sales.map((row) => row.total)))],
      ['Estornos registrados no caixa', amount(totalOf(movements.filter((row) => row.tipo === 'estorno').map((row) => row.valor)))],
      ['Vendas sem NFC-e autorizada em homologação', sales.filter((row) => fiscalBySale.get(row.id) !== 'autorizada').length],
      ...moneyRows.map((method) => [`Recebimento líquido - ${method}`, amount(totalOf(movements.filter((row) =>
        row.formaPagamento === method && ['venda', 'estorno'].includes(row.tipo))
        .map((row) => (row.tipo === 'estorno' ? -1 : 1) * Number(row.valor))))]),
    ]),
    'vendas.csv': csv(['Venda', 'Data operacional', 'Operador', 'Pagamento', 'Bruto', 'Desconto', 'Total', 'NFC-e homologação'],
      sales.map((sale) => [sale.numeroPedido, sale.dataOperacional, sale.recebidoPorNome, sale.formaPagamento,
        amount(sale.totalBruto ?? sale.total), amount(sale.descontoValor), amount(sale.total), fiscalBySale.get(sale.id) || 'sem emissão'])),
    'caixas.csv': csv(['Caixa', 'Turno', 'Data operacional', 'Operador', 'Status', 'Fundo inicial', 'Esperado', 'Contado', 'Diferença'],
      cash.map((row) => [row.numero, row.id, row.dataOperacional, row.operadorNome, row.status, amount(row.saldoInicial),
        amount(row.totalEsperadoDinheiro), row.status === 'fechado' ? amount(row.saldoFinalInformado) : '',
        row.status === 'fechado' ? amount(Number(row.saldoFinalInformado) - Number(row.totalEsperadoDinheiro)) : ''])),
    'movimentos-caixa.csv': csv(['Data', 'Caixa', 'Turno', 'Tipo', 'Pagamento', 'Valor', 'Descrição'],
      movements.map((row) => [row.data, row.numero, row.turno, row.tipo, row.formaPagamento, amount(row.valor), row.descricao])),
    'documentos.csv': csv(['Competência', 'Tipo', 'Ambiente', 'Número', 'Chave', 'Emitente', 'Valor', 'Status', 'XML arquivado'],
      inMonth.map((row) => [row.competencia, row.tipo, row.ambiente, row.numero, row.chave, row.emitente,
        amount(row.valor), row.status, row.xmlLength ? 'Sim' : 'Não'])),
    'leia-me.txt': Buffer.from(`MV Sistemas Varejo | ${month}\r\nVendas e caixas por data operacional. XMLs por mês de emissão.\r\nHomologação e simulação são ambientes de teste.\r\nPacote para conferência. Não gera escrituração ou apuração de tributos.\r\n`),
  };
  for (const doc of inMonth) {
    if (!stored.has(doc.id) || !/^\d{44}$/.test(doc.chave)) continue;
    const folder = doc.tipo === 'saida' ? 'xml/homologacao/saidas' :
      doc.ambiente === 'homologacao' ? 'xml/homologacao/entradas' : 'xml/entradas';
    zip[`${folder}/${doc.chave}.xml`] = Buffer.from(stored.get(doc.id), 'base64');
  }
  return Buffer.from(zipSync(zip, { level: 3 }));
}

module.exports = { closingZip };
