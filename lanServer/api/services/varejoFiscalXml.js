const { SaxesParser } = require('saxes');

const namespace = 'http://www.portalfiscal.inf.br/nfe';
const fail = (message) => Object.assign(new Error(message), { status: 400 });

function validKey(chave, model = '55') {
  if (!/^\d{44}$/.test(chave) || chave.slice(20, 22) !== model) return false;
  const total = [...chave.slice(0, 43)].reverse().reduce((sum, digit, index) => sum + Number(digit) * (2 + index % 8), 0);
  return Number(chave[43]) === (total % 11 < 2 ? 0 : 11 - total % 11);
}

function inspectFiscalXml(bytes, model) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 5 * 1024 * 1024) throw fail('Selecione um XML de até 5 MB.');
  const head = bytes.subarray(0, 200).toString('latin1');
  const encoding = /encoding\s*=\s*["'](?:iso-8859-1|windows-1252)["']/i.test(head) ? 'windows-1252' : 'utf-8';
  let xml;
  try { xml = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw fail('A codificação do XML é inválida.'); }
  const paths = {
    'NFe/infNFe/ide/mod': 'model', 'NFe/infNFe/ide/dhEmi': 'date', 'NFe/infNFe/ide/dEmi': 'date',
    'NFe/infNFe/ide/tpAmb': 'environment', 'NFe/infNFe/ide/nNF': 'number', 'NFe/infNFe/emit/xNome': 'issuer',
    'NFe/infNFe/emit/CNPJ': 'issuerDocument', 'NFe/infNFe/total/ICMSTot/vNF': 'total', 'NFe/infNFe/total/vNFTot': 'totalWithTaxes',
    'protNFe/infProt/chNFe': 'protocolKey', 'protNFe/infProt/cStat': 'protocolStatus',
    'protNFe/infProt/tpAmb': 'protocolEnvironment', 'protNFe/infProt/nProt': 'protocolNumber',
  };
  const stack = [];
  const data = {};
  const parser = new SaxesParser({ xmlns: true });
  parser.on('doctype', () => { throw fail('O XML contém uma declaração incompatível.'); });
  parser.on('error', () => { throw fail('O XML fiscal está inválido.'); });
  parser.on('opentag', (tag) => {
    stack.push(tag.uri === namespace ? tag.local : '');
    if (stack.length > 64) throw fail('A estrutura do XML está inválida.');
    if (stack.join('/') === 'nfeProc/NFe/infNFe' || stack.join('/') === 'NFe/infNFe') {
      if (data.key) throw fail('Envie um XML por documento.');
      data.key = tag.attributes.Id?.value?.replace(/^NFe/, '');
    }
  });
  parser.on('text', (value) => {
    const path = paths[stack.join('/').replace(/^nfeProc\//, '')];
    if (path) data[path] = (data[path] || '') + value;
  });
  parser.on('closetag', () => stack.pop());
  parser.write(xml).close();
  const month = data.date?.trim().slice(0, 7);
  if (data.model?.trim() !== model || !validKey(data.key, model) || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) ||
      !['1', '2'].includes(data.environment?.trim()) || !/^\d+(?:\.\d{1,2})?$/.test(data.total?.trim())) {
    throw fail(`O arquivo precisa conter uma nota modelo ${model} com chave, ambiente, data e valor válidos.`);
  }
  if(data.totalWithTaxes!=null&&!/^\d+(?:\.\d{1,2})?$/.test(data.totalWithTaxes.trim())) throw fail('Valor total fiscal inválido.');
  const protocolKey = data.protocolKey?.trim();
  const authorized = ['100', '150'].includes(data.protocolStatus?.trim()) &&
    /^\d{15,17}$/.test(data.protocolNumber?.trim()) && data.protocolEnvironment?.trim() === data.environment.trim();
  if (protocolKey && protocolKey !== data.key) throw fail('O protocolo não corresponde à chave desta nota.');
  return { chave: data.key, competencia: month, numero: data.number?.trim() || '',
    emitente: data.issuer?.trim().slice(0, 150) || '', documento: data.issuerDocument?.trim(),
    valor: Number(model==='65' ? data.totalWithTaxes ?? data.total : data.total), valorSemNovosTributos:Number(data.total), test: data.environment.trim() === '2', autorizado: Boolean(authorized && protocolKey) };
}

module.exports = { validKey, inspectFiscalXml };
