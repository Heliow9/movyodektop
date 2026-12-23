const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('node:crypto');
const Config = require('../models/RestauranteSmartDfeConfig');
const Restaurante = require('../models/Restaurante');
const { inStoreTransaction } = require('./varejoService');
const { smartIssuer } = require('./restauranteSmartDfe');

const fail = (status, message) => Object.assign(new Error(message), { status });
const find = store => Config.findOne({ restauranteId: store }).lean();

const { supportedRegimes } = require("./restauranteNativeTaxes");
function nativeRegimeWarning(regime, crt) {
  const selected = regime || (String(crt) === '4' ? 'mei' : 'simples');
  if (!supportedRegimes.has(selected)) {
    return 'O XML fiscal deste regime ainda precisa de homologação dos grupos tributários.';
  }
  return null;
}


function storageKey() {
  const secret = process.env.MV_FISCAL_SMARTDFE_STORAGE_KEY || process.env.JWT_SECRET;
  if (!secret) throw fail(503, 'Configure a chave de armazenamento do SmartDFe no servidor.');
  return createHash('sha256').update('mv-smartdfe-token-v1\0').update(secret).digest();
}

function encrypt(store, token) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', storageKey(), iv);
  cipher.setAAD(Buffer.from(store));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return { versao:1, iv:iv.toString('base64'), tag:cipher.getAuthTag().toString('base64'), dados:data.toString('base64') };
}

function decrypt(store, envelope) {
  try {
    if (envelope.versao !== 1) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', storageKey(), Buffer.from(envelope.iv, 'base64'));
    decipher.setAAD(Buffer.from(store));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(envelope.dados,'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw fail(503, 'Cadastre novamente o token SmartDFe. O servidor não conseguiu abrir a credencial guardada.');
  }
}

function describe(row) {
  return {
    ambiente:row?.emitente?.ambiente || 'homologacao', emitirNfceAutomaticamente:row?.emitente?.emitirNfceAutomaticamente === true, tokenCadastrado:Boolean(row?.credencial),
    serie:row?.serie ?? '', emitente:row?.emitente ?? {},
  };
}

async function status(store) {
  const row = await find(store);
  if (row?.emitente) return describe(row);
  const company = await Restaurante.findById(store)
    .select('cnpj nome enderecoRua enderecoNumero enderecoBairro enderecoCidade enderecoEstado enderecoCep').lean();
  if (!company) return describe(row);
  return { ...describe(row), emitente: {
    cnpj: String(company.cnpj ?? '').replace(/\D/g, ''),
    razaoSocial: company.nome,
    logradouro: company.enderecoRua,
    numero: company.enderecoNumero,
    bairro: company.enderecoBairro,
    municipio: company.enderecoCidade,
    uf: String(company.enderecoEstado ?? '').trim().toUpperCase(),
    cep: String(company.enderecoCep ?? '').replace(/\D/g, ''),
  } };
}

async function save(store, input) {
  if (input?.token != null && typeof input.token !== 'string') throw fail(400, 'Informe um token SmartDFe válido.');
  const token = (input?.token || '').trim();
  if (token && (token.length < 12 || token.length > 512 || /[^\x21-\x7e]/.test(token))) {
    throw fail(400, 'Confira o token de homologação SmartDFe.');
  }
  const credencial = token ? encrypt(store, token) : null;
  return inStoreTransaction(store, async () => {
    const old = await find(store);
    const series = input?.serie ?? (credencial ? null : old?.serie);
    const regime = String(input?.emitente?.regime || old?.emitente?.regime || 'simples');
    const { regimeCodes, fiscalValues } = require('./varejoCadastroFiscal');
    fiscalValues({ regime });
    const { crt, tpRegimeIBSCBS } = regimeCodes(regime);
    const { serie, ufCode, ...issuer } = smartIssuer({ ...input?.emitente, crt:1 }, series, {native:input?.native === true});
    const ambiente = input?.ambiente || old?.emitente?.ambiente || 'homologacao';
    if (!['homologacao','producao'].includes(ambiente)) throw fail(400,'Ambiente fiscal inválido.');
    const emitirNfceAutomaticamente = input?.emitirNfceAutomaticamente === undefined ? old?.emitente?.emitirNfceAutomaticamente === true : input.emitirNfceAutomaticamente === true;
    if (emitirNfceAutomaticamente && nativeRegimeWarning(regime, crt)) throw fail(400, nativeRegimeWarning(regime, crt));
    const emitente = { ...issuer, regime, crt, tpRegimeIBSCBS, ambiente, emitirNfceAutomaticamente };
    if (!input?.native && old?.credencial && !credencial && ((old.serie ?? null) !== serie || old.emitente.cnpj !== emitente.cnpj)) {
      throw fail(400, 'Informe o token vinculado à nova empresa ou série de homologação.');
    }
    const fields = { serie, emitente, credencial: credencial || old?.credencial || null };
    if (old) await Config.findByIdAndUpdate(old._id, { $set: fields });
    else await Config.create({ restauranteId: store, ...fields });
    return describe(fields);
  });
}

async function load(store) {
  const row = await find(store);
  if (!row) return null;
  const issuer = smartIssuer(row.emitente, row.serie);
  return { issuer, token:row.credencial ? decrypt(store, row.credencial) : null };
}

module.exports = { status, save, load, nativeRegimeWarning };
