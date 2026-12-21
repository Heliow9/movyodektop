const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('RestauranteSmartDfeConfig', {
  table: 'restaurante_smartdfe_config',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    emitente: { type: 'LONGTEXT', kind: 'json', json: true },
    serie: { type: 'INT', kind: 'number' },
    credencial: { type: 'LONGTEXT', kind: 'json', json: true },
  },
  indexes: ['CREATE UNIQUE INDEX uq_restaurante_smartdfe_loja ON restaurante_smartdfe_config (restauranteId)'],
});
