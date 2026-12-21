const express = require('express');
const { createLocalOperationalEnrollment } = require('../lib/localOperationalEnrollment');

module.exports = function localOperationalEnrollmentRoutes(pool) {
  const router = express.Router();
  const enrollment = createLocalOperationalEnrollment({
    pool,
    configFile: process.env.MOVYO_LAN_SYNC_CONFIG,
    legacyConfig: process.env.MOVYO_OPERATION_SYNC_STORE ? JSON.parse(process.env.MOVYO_OPERATION_SYNC_STORE) : null,
    storeOrigin: () => process.env.MOVYO_TLS_HOST ? `https://${process.env.MOVYO_TLS_HOST}:${process.env.MOVYO_TLS_PORT || 17633}` : null,
  });
  const loopback = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  for (const [route, provision] of [['/vincular', true], ['/sessao', false]]) {
    router.post(route, async (req, res, next) => {
      if ((provision || !req.socket.encrypted) && !loopback(req)) return res.sendStatus(403);
      const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
      if (!token) return res.sendStatus(401);
      try {
        const result = provision ? await enrollment.provision(token, req.body.restaurantId, req.body.reactivate === true) :
          { session: await enrollment.session(token, req.body.restaurantId) };
        res.set('Cache-Control', 'no-store').json(result);
        if (result.restart) setTimeout(() => process.exit(0), 500);
      } catch (error) {
        if (error.status) return res.status(error.status).json({ code: error.code, mensagem: error.message });
        return next(error);
      }
    });
  }
  return router;
};
