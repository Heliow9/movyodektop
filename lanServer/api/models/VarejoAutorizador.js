const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoAutorizador', {
  table: 'varejo_autorizadores',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    usuario: { type: 'VARCHAR(48)' },
    nome: { type: 'VARCHAR(120)' },
    perfil: { type: 'VARCHAR(16)' },
    pinHash: { type: 'VARCHAR(100)' },
    pinLookup: { type: 'CHAR(64)' },
    ativo: { type: 'TINYINT(1)', kind: 'boolean' },
  },
  defaults: { ativo: true },
  indexes: [
    'CREATE UNIQUE INDEX uq_varejo_autorizador_usuario ON varejo_autorizadores (restauranteId, usuario)',
    'CREATE UNIQUE INDEX uq_varejo_autorizador_pin ON varejo_autorizadores (restauranteId, pinLookup)',
  ],
});
