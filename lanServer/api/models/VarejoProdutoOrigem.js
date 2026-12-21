const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoProdutoOrigem', {
  table: 'varejo_produto_origens',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    produtoId: { type: 'VARCHAR(24)', kind: 'id' },
    documento: { type: 'CHAR(14)' },
    codigo: { type: 'VARCHAR(60) COLLATE utf8mb4_bin' },
    chaveNfe: { type: 'CHAR(44)' },
    ncm: { type: 'VARCHAR(8)' },
    fiscalEntrada: { type: 'LONGTEXT', kind: 'json', json: true },
  },
  indexes: ['CREATE UNIQUE INDEX uq_varejo_produto_fornecedor ON varejo_produto_origens (restauranteId, documento, codigo)'],
});
