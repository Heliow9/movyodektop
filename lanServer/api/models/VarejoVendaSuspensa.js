const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoVendaSuspensa', {
  table: 'varejo_vendas_suspensas',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    operadorId: { type: 'VARCHAR(24)', kind: 'id' },
    operadorNome: { type: 'VARCHAR(120)' },
    status: { type: 'VARCHAR(16)' },
    referencia: { type: 'VARCHAR(100)' },
    itens: { type: 'LONGTEXT', kind: 'json', json: true },
    vendaId: { type: 'VARCHAR(24)', kind: 'id' },
  },
  indexes: ['CREATE INDEX idx_varejo_suspensas_loja ON varejo_vendas_suspensas (restauranteId, status, created_at)'],
});
