const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoCaixa', {
  table: 'varejo_caixas',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    dispositivoHash: { type: 'CHAR(64)' },
    numero: { type: 'INT', kind: 'number' },
  },
  indexes: [
    'CREATE UNIQUE INDEX uq_varejo_caixa_dispositivo ON varejo_caixas (restauranteId, dispositivoHash)',
    'CREATE UNIQUE INDEX uq_varejo_caixa_numero ON varejo_caixas (restauranteId, numero)',
  ],
});
