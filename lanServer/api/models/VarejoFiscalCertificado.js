const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoFiscalCertificado', {
  table: 'varejo_fiscal_certificados',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    nome: { type: 'VARCHAR(140)' },
    envelope: { type: 'LONGTEXT', kind: 'json', json: true },
    atualizadoEm: { type: 'DATETIME', kind: 'date' },
  },
  indexes: ['CREATE UNIQUE INDEX uq_varejo_fiscal_cert_loja ON varejo_fiscal_certificados (restauranteId)'],
});
