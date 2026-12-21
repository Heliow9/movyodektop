const { createCipheriv, createHash, randomBytes } = require('node:crypto');
const { createSecureContext } = require('node:tls');
const Cert = require('../models/VarejoFiscalCertificado');
const { inStoreTransaction } = require('./varejoService');

const fail = (status, message) => Object.assign(new Error(message), { status });

async function status(store) {
  const row = await Cert.findOne({ restauranteId: store }).select('nome atualizadoEm').lean();
  return row ? { cadastrado: true, nome: row.nome, atualizadoEm: row.atualizadoEm } : { cadastrado: false };
}

async function save(store, file, password) {
  if (!file?.buffer?.length || !/\.(pfx|p12)$/i.test(file.originalname) || typeof password !== 'string' ||
      Buffer.byteLength(password, 'utf8') > 256 || !password) {
    throw fail(400, 'Selecione um certificado A1 (.pfx ou .p12) e informe a senha.');
  }
  if (!process.env.JWT_SECRET) throw fail(503, 'O armazenamento protegido precisa ser configurado no servidor.');
  try { createSecureContext({ pfx: file.buffer, passphrase: password }); }
  catch { throw fail(400, 'Não foi possível abrir o certificado. Confira o arquivo e a senha.'); }
  const key = createHash('sha256').update('mv-fiscal-a1-v1\0').update(process.env.JWT_SECRET).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(store));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ pfx: file.buffer.toString('base64'), senha: password })), cipher.final()]);
  return inStoreTransaction(store, async () => {
    const previous = await Cert.findOne({ restauranteId: store }).select('nome').lean();
    const nome = file.originalname.replace(/^.*[\\/]/, '').slice(0, 140);
    const atualizadoEm = new Date();
    const fields = { nome, atualizadoEm, envelope: { versao: 1, iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'), dados: ciphertext.toString('base64') } };
    if (previous) await Cert.findByIdAndUpdate(previous._id, { $set: fields });
    else await Cert.create({ restauranteId: store, ...fields });
    return { cadastrado: true, nome, atualizadoEm };
  });
}

module.exports = { status, save };
