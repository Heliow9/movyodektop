const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoCargaBalanca', {
  table: 'varejo_cargas_balanca',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    origem: { type: 'CHAR(64)' },
    produtos: { type: 'LONGTEXT', kind: 'json', json: true },
    balancas: { type: 'LONGTEXT', kind: 'json', json: true },
    mensagem: { type: 'TEXT' },
  },
  indexes: ['CREATE INDEX idx_carga_balanca_loja ON varejo_cargas_balanca (restauranteId, origem, created_at)'],
});
