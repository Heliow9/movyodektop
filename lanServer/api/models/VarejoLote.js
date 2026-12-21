const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoLote', {
  table: 'varejo_lotes',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    produtoId: { type: 'VARCHAR(24)', kind: 'id' },
    fornecedorId: { type: 'VARCHAR(24)', kind: 'id' },
    referencia: { type: 'VARCHAR(100)' },
    code: { type: 'VARCHAR(80)' },
    validade: { type: 'VARCHAR(10)' },
    saldo: { type: 'INT', kind: 'number' },
  },
  indexes: ['CREATE INDEX idx_varejo_lotes_produto ON varejo_lotes (restauranteId, produtoId, validade)'],
});
