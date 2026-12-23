const express = require('express');
const multer = require('multer');
const fiscal = require('../services/varejoFiscal');
const { closingZip } = require('../services/varejoFiscalFechamento');
const cert = require('../services/varejoFiscalCertificado');
const smartConfig = require('../services/restauranteSmartDfeConfig');
const native = require('../services/varejoSmartDFeNative');

const fiscalRouter = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 512 * 1024, parts: 3,
} }).single('xml');
const uploadCertificate = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: 1024 * 1024, files: 1, fields: 1, fieldSize: 256, parts: 3,
} }).single('certificado');
function fiscalUpload(req, res, next) {
  upload(req, res, (err) => err ? res.status(400).json({ mensagem: 'Envie um XML de até 5 MB.' }) : next());
}

function action(handler) {
  return async (req, res) => {
    try {
      await handler(req, res, req.restauranteId);
    } catch (err) {
      if (!err.status) throw err;
      res.status(err.status).json({ mensagem: err.message });
    }
  };
}

function requireSmartDfeRestaurant(req, res, next) {
  if (req.fiscalOrigin !== 'balcao') return res.status(404).json({ mensagem: 'Configuração disponível no Fiscal do Restaurante.' });
  if (!req.secure && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    return res.status(403).json({ mensagem: 'Use HTTPS para configurar a credencial SmartDFe.' });
  }
  res.set('Cache-Control', 'no-store');
  next();
}

fiscalRouter.get('/', action(async (req, res, store) => res.json(await fiscal.fiscalDashboard(store, String(req.query.mes || ''), req.fiscalOrigin))));
fiscalRouter.get('/smartdfe', requireSmartDfeRestaurant, action(async (_req, res, store) => res.json(await smartConfig.status(store))));
fiscalRouter.put('/smartdfe', requireSmartDfeRestaurant, action(async (req, res, store) => res.json(await smartConfig.save(store, req.body))));
fiscalRouter.get('/certificado', action(async (_req, res, store) => res.set('Cache-Control', 'no-store').json(await cert.status(store))));
fiscalRouter.post('/certificado', (req, res, next) => {
  if (!req.secure && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    return res.status(403).json({ mensagem: 'Use HTTPS para enviar o certificado ao servidor.' });
  }
  uploadCertificate(req, res, (err) => err ? res.status(400).json({ mensagem: 'Envie um certificado A1 de até 1 MB.' }) : next());
}, action(async (req, res, store) => res.set('Cache-Control', 'no-store').json(await cert.save(store, req.file, req.body?.senha))));
fiscalRouter.get('/produtos', action(async (req, res, store) => res.json(await fiscal.catalogFiscal(store, req.fiscalOrigin))));
fiscalRouter.put('/produtos/:id', action(async (req, res, store) => res.json(await fiscal.setProductTax(store, req.params.id, req.body, req.fiscalOrigin))));
fiscalRouter.post('/nfce/:vendaId/nativo/preparar', action(async (req,res,store) =>
  res.json(await native.prepare(store,req.params.vendaId,req.fiscalOrigin,req.body))));
fiscalRouter.post('/nfce/:vendaId/nativo/resultado', action(async (req,res,store) =>
  res.json(await native.finish(store,req.params.vendaId,req.fiscalOrigin,req.body))));
fiscalRouter.post('/nfce/:vendaId/emitir', action(async (req, res, store) => res.json(await fiscal.issue(store, req.params.vendaId, 'emitir', {}, req.fiscalOrigin))));
fiscalRouter.post('/nfce/:vendaId/consultar', action(async (req, res, store) => res.json(await fiscal.issue(store, req.params.vendaId, 'consultar', {}, req.fiscalOrigin))));
fiscalRouter.post('/xml', fiscalUpload, action(async (req, res, store) => res.json(await fiscal.archiveIncoming(store, req.file?.buffer))));
fiscalRouter.get('/xml/:id', action(async (req, res, store) => {
  const { bytes, name } = await fiscal.downloadXml(store, req.params.id);
  res.set('Cache-Control', 'no-store').attachment(name).type('application/xml').send(bytes);
}));
fiscalRouter.get('/danfe/:id', action(async (req, res, store) => {
  const { bytes, name } = await fiscal.downloadDanfe(store, req.params.id);
  res.set('Cache-Control', 'no-store').attachment(name).type('application/pdf').send(bytes);
}));
fiscalRouter.get('/fechamento/:mes', action(async (req, res, store) => {
  if (req.fiscalOrigin === 'balcao') return res.status(404).json({ mensagem: 'Fechamento fiscal mensal indisponível neste segmento.' });
  const archive = await closingZip(store, req.params.mes);
  res.set('Cache-Control', 'no-store').attachment(`MV-fechamento-${req.params.mes}.zip`).type('application/zip').send(archive);
}));

module.exports = { fiscalRouter, fiscalUpload };
