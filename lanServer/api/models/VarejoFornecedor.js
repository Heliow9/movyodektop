const { defineModel } = require('../lib/mysqlModelFactory');

module.exports = defineModel('VarejoFornecedor', {
  table: 'varejo_fornecedores',
  fields: {
    restauranteId: { type: 'VARCHAR(24)', kind: 'id' },
    nome: { type: 'VARCHAR(150)' },
    documento: { type: 'VARCHAR(20)' },
    telefone: { type: 'VARCHAR(25)' },
  },
  indexes: ['CREATE UNIQUE INDEX uq_varejo_fornecedor_nome ON varejo_fornecedores (restauranteId, nome)'],
});
