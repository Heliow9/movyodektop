const { defineModel } = require('../lib/mysqlModelFactory');

const code = { type: 'VARCHAR(24)', kind: 'id' };
module.exports = defineModel('VarejoFiscalDocumento', {
  table: 'varejo_fiscal_documentos',
  fields: {
    restauranteId: code, vendaId: code,
    tipo: { type: 'VARCHAR(12)' },
    ambiente: { type: 'VARCHAR(16)' },
    provedor: { type: 'VARCHAR(12)' },
    status: { type: 'VARCHAR(24)' },
    competencia: { type: 'CHAR(7)' },
    chave: { type: 'CHAR(44)' },
    referencia: { type: 'VARCHAR(64)' },
    emitente: { type: 'VARCHAR(150)' },
    numero: { type: 'VARCHAR(20)' },
    valor: { type: 'DECIMAL(12,2)', kind: 'number' },
    xmlBase64: { type: 'LONGTEXT' },
    danfeBase64: { type: 'LONGTEXT' },
    payload: { type: 'LONGTEXT', kind: 'json', json: true },
    mensagem: { type: 'TEXT' },
    envioAte: { type: 'DATETIME', kind: 'date' },
  },
  indexes: [
    'CREATE INDEX idx_fiscal_varejo_mes ON varejo_fiscal_documentos (restauranteId, competencia)',
    'CREATE UNIQUE INDEX uq_fiscal_varejo_ref ON varejo_fiscal_documentos (restauranteId, referencia)',
  ],
});
