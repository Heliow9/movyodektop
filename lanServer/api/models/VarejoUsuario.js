const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoUsuario', {
  table: 'varejo_usuarios',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    nome: { type: 'VARCHAR(120)' },
    email: { type: 'VARCHAR(190)' },
    senha: { type: 'VARCHAR(100)' },
    ativo: { type: 'TINYINT(1)', kind: 'boolean' },
  },
  defaults: { ativo: true },
  indexes: ['CREATE UNIQUE INDEX uq_varejo_usuarios_email ON varejo_usuarios (email)'],
});
