const { externalHandler } = require("../lib/externalOrderIngress");
const express = require("express");
const router = express.Router();

const restauranteController = require("../controllers/restauranteController");
const authRestaurante = require("../middlewares/authRestaurante");
const varejo = require("../controllers/varejoController");
const cancelamentoVarejo = require("../controllers/varejoCancelamentoController");
const { fiscalRouter, fiscalUpload } = require("./varejoFiscalRoutes");
const { getBusinessSegment } = require("../utils/businessSegment");
const mgvRouter = require("./varejoMgvRoutes");
const rateLimitPublico = require("../middlewares/rateLimitPublico");
const { requirePlanFeature } = require("../middlewares/requirePlanFeature");

const {
  criarPedido,
  buscarClientePorTelefone,
  criarOuAtualizarCliente,
  listarPedidosDoCliente,
} = require("../controllers/pedidoController");

const uploadLogo = require("../middlewares/uploadLogo");

// auth
router.post(
  "/public-cadastro",
  rateLimitPublico({ prefix: "cadastro-restaurante", max: 10 }),
  restauranteController.publicRegister
);
router.post("/register", restauranteController.register);
router.post("/login", restauranteController.loginRestaurant);
router.post("/refresh", restauranteController.refreshSession);

// recipient
router.post("/:id/recipient", restauranteController.criarRecipientManual);

// teste
router.post("/teste", restauranteController.teste);

// perfil
router.get("/me", varejo.allowTerminal, authRestaurante, restauranteController.perfil);
router.get("/licenca/local", authRestaurante, require("../controllers/licencaLocalController"));
router.post("/varejo/ativar", varejo.activate);
router.get("/varejo/configuracoes",authRestaurante,varejo.requireRetailAdmin,async(req,res,next)=>{
  try {res.json(await require("../services/varejoCadastroFiscal").configuration(req.restauranteId));}catch(error){next(error);}
});
router.put("/varejo/configuracoes",authRestaurante,varejo.requireRetailAdmin,async(req,res,next)=>{
  try {res.json(await require("../services/varejoCadastroFiscal").saveConfiguration(req.restauranteId,req.body));}
  catch(error){if(error.status)return res.status(error.status).json({mensagem:error.message});next(error);}
});
router.get("/varejo/produtos", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.listProducts);
router.post("/varejo/produtos", authRestaurante, varejo.requireRetailAdmin, varejo.saveProduct);
router.post("/varejo/produtos/nfe/prever", authRestaurante, varejo.requireRetailAdmin, varejo.nfePreview);
router.post("/varejo/produtos/nfe/importar", authRestaurante, varejo.requireRetailAdmin, varejo.nfeConfirm);
router.put("/varejo/produtos/:id", authRestaurante, varejo.requireRetailAdmin, varejo.saveProduct);
router.get("/varejo/caixa", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.cashStatus);
router.get("/varejo/caixas", authRestaurante, varejo.requireRetailAdmin, varejo.cashOverview);
router.get("/varejo/caixa/movimentos", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.cashHistory);
router.post("/varejo/caixa/vincular", authRestaurante, varejo.requireRetailAdmin, varejo.registerDesk);
router.post("/varejo/caixa/substituir", authRestaurante, varejo.requireRetailAdmin, varejo.replaceDesk);
router.patch("/varejo/caixa/politica", authRestaurante, varejo.requireRetailAdmin, varejo.cashPolicy);
router.post("/varejo/caixa/abrir", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.cashAction("abrir"));
const varejoPin = rateLimitPublico({ prefix: "varejo-pin-caixa", max: 8, windowMs: 60000 });
router.post("/varejo/caixa/movimento", varejo.allowTerminal, authRestaurante, varejo.requireRetail,
  (req, res, next) => req.body?.pin ? varejoPin(req, res, next) : next(), varejo.cashAction("movimento"));
router.post("/varejo/caixa/fechar", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.cashAction("fechar"));
router.post("/varejo/vendas", varejo.allowTerminal, authRestaurante, varejo.requireRetail,
  (req, res, next) => req.body?.descontoCentavos ? varejoPin(req, res, next) : next(), varejo.saveSale);
router.get("/varejo/vendas", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.findSale);
router.post("/varejo/vendas/devolver", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejoPin, varejo.refund);
router.get("/varejo/vendas-suspensas", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.suspended);
router.post("/varejo/vendas-suspensas", varejo.allowTerminal, authRestaurante, varejo.requireRetail, varejo.suspend);
router.post("/varejo/estoque", authRestaurante, varejo.requireRetailAdmin, varejo.saveStock);
router.get("/varejo/estoque/:id/movimentos", authRestaurante, varejo.requireRetailAdmin, varejo.inventoryHistory);
router.post("/varejo/estoque/conferir", authRestaurante, varejo.requireRetailAdmin, varejo.countOrLoss);
router.post("/varejo/recebimentos", authRestaurante, varejo.requireRetailAdmin, varejo.receiveStock);
router.post("/varejo/recebimentos/nfe/prever", authRestaurante, varejo.requireRetailAdmin, varejo.nfeReceivePreview);
router.post("/varejo/recebimentos/nfe", authRestaurante, varejo.requireRetailAdmin, fiscalUpload, varejo.nfeReceive);
const pdvFiscal = require("../services/varejoSmartDFeNative");
const fiscalFiles = require("../services/varejoFiscal");
const requirePdvFiscalSale = async (req,res,next) => {
  try {
    const store=req.restauranteId;
    const device=req.get("X-MV-Terminal");
    const sale=await require("../models/Pedido").findOne({_id:req.params.vendaId,restaurante:store,origem:"varejo",statusPagamento:"pago"}).lean();
    const desk=await require("../services/varejoCaixaService").findDesk(store,device);
    const session=sale?.caixaSessaoId && await require("../models/CaixaSessao").findOne({_id:sale.caixaSessaoId,restauranteId:store}).lean();
    const actor=req.operadorVarejo?.id || store;
    if(!sale || !desk || session?.varejoCaixaId!==desk._id || (req.role!=="restaurante" && sale.operadorCaixaId!==actor))
      return res.status(403).json({mensagem:"Venda fiscal indisponível neste caixa."});
    req.pdvFiscalSale=sale; req.pdvFiscalDevice=device;
    next();
  } catch(error){if(error.status)return res.status(error.status).json({mensagem:error.message});next(error);}
};
const pdvFiscalAction=(handler)=>async(req,res,next)=>{
  try{await handler(req,res);}catch(error){if(error.status)return res.status(error.status).json({mensagem:error.message});next(error);}
};
const pdvFiscalAccess=[varejo.allowTerminal,authRestaurante,varejo.requireRetail,requirePdvFiscalSale];
router.post("/varejo/pdv/fiscal/:vendaId/preparar",...pdvFiscalAccess,pdvFiscalAction(async(req,res)=>{
  const configuration=await require("../services/varejoCadastroFiscal").configuration(req.restauranteId);
  const payment=req.pdvFiscalSale.pagamento||{};
  if(req.body.action==="emitir" && (!payment.emitirNfce || !configuration.emitirNfceAutomaticamente || payment.ambienteNfce!==configuration.ambiente))
    return res.status(409).json({mensagem:"Emissão automática desabilitada ou ambiente fiscal alterado. Consulte a administração."});
  res.json(await pdvFiscal.prepare(req.restauranteId,req.params.vendaId,"varejo",{action:req.body.action,terminal:req.pdvFiscalDevice}));
}));
router.post("/varejo/pdv/fiscal/:vendaId/resultado",...pdvFiscalAccess,pdvFiscalAction(async(req,res)=>{
  res.json(await pdvFiscal.finish(req.restauranteId,req.params.vendaId,"varejo",{...req.body,terminal:req.pdvFiscalDevice}));
}));
router.get("/varejo/pdv/fiscal/:vendaId/xml/:documentId",...pdvFiscalAccess,pdvFiscalAction(async(req,res)=>{
  const document=await require("../models/VarejoFiscalDocumento").findOne({_id:req.params.documentId,restauranteId:req.restauranteId,vendaId:req.params.vendaId,provedor:"native",status:{$in:["autorizada","contingencia"]}}).lean();
  if(!document)return res.status(404).json({mensagem:"XML fiscal indisponível."});
  const file=await fiscalFiles.downloadXml(req.restauranteId,document._id);
  res.set("Cache-Control","no-store").type("application/xml").send(file.bytes);
}));
router.use("/varejo/fiscal", authRestaurante, varejo.requireRetailAdmin, fiscalRouter);
router.use("/fiscal", authRestaurante, (req, res, next) => {
  if (req.role !== "restaurante" || getBusinessSegment(req.restaurante?.segmento) !== "restaurante") {
    return res.status(403).json({ mensagem: "Acesso reservado à administração do Restaurante." });
  }
  req.fiscalOrigin = "balcao";
  next();
}, fiscalRouter);
router.use("/varejo/balancas-etiquetadoras", authRestaurante, varejo.requireRetailAdmin, mgvRouter);
router.get("/varejo/fornecedores", authRestaurante, varejo.requireRetailAdmin, varejo.listSuppliers);
router.post("/varejo/fornecedores", authRestaurante, varejo.requireRetailAdmin, varejo.saveSupplier);
router.put("/varejo/fornecedores/:id", authRestaurante, varejo.requireRetailAdmin, varejo.saveSupplier);
router.get("/varejo/financeiro", authRestaurante, varejo.requireRetailAdmin, varejo.finance);
router.get("/varejo/usuarios", authRestaurante, varejo.requireRetailAdmin, varejo.listUsers);
router.post("/varejo/usuarios", authRestaurante, varejo.requireRetailAdmin, varejo.saveUser);
router.patch("/varejo/usuarios/:id", authRestaurante, varejo.requireRetailAdmin, varejo.setUserActive);
router.get("/varejo/autorizadores", authRestaurante, varejo.requireRetailAdmin, cancelamentoVarejo.listApprovers);
router.post("/varejo/autorizadores", authRestaurante, varejo.requireRetailAdmin, cancelamentoVarejo.saveApprover);
router.patch("/varejo/autorizadores/:id", authRestaurante, varejo.requireRetailAdmin, cancelamentoVarejo.updateApprover);
router.post("/varejo/itens/cancelar", varejo.allowTerminal, authRestaurante, varejo.requireRetail,
  rateLimitPublico({ prefix: "varejo-pin-cancelamento", max: 8, windowMs: 60000 }), cancelamentoVarejo.authorizeItemCancellation);
router.get("/cobranca/resumo", authRestaurante, restauranteController.resumoCobranca);
router.post("/cobranca/pix", authRestaurante, restauranteController.gerarPixMensalidade);
router.get("/cobranca/:restauranteId/resumo", restauranteController.resumoCobranca);
router.post("/cobranca/:restauranteId/pix", restauranteController.gerarPixMensalidade);

// configuracoes (✅ precisa vir ANTES do /:slug)
router.put("/configuracoes", authRestaurante, restauranteController.atualizarConfiguracoes);
router.patch("/configuracoes/senha", authRestaurante, restauranteController.trocarSenhaConfiguracoes);
router.put("/configuracoes/senha", authRestaurante, restauranteController.trocarSenhaConfiguracoes);
router.post("/configuracoes/senha", authRestaurante, restauranteController.trocarSenhaConfiguracoes);
router.patch("/senha", authRestaurante, restauranteController.trocarSenhaConfiguracoes);
router.put("/senha", authRestaurante, restauranteController.trocarSenhaConfiguracoes);

// publico por mesa
router.get("/mesa/:qrCodeIdentifier", restauranteController.getDadosPublicosByMesa);

// ✅ publico por ID (para o checkout pegar pagamentoCartaoAtivo atualizado)
router.get("/publico/:id", restauranteController.publicoById);

// horario (✅ precisa vir ANTES do /:slug)
router.get("/horario/:id", restauranteController.horarioPublico);

// dados leves para prévia WhatsApp/OpenGraph
router.get("/og/:slug", rateLimitPublico({ prefix: "og-restaurante", max: 120 }), restauranteController.ogRestaurante);

// pagamento cartão
router.patch("/pagamento-cartao", authRestaurante, requirePlanFeature("onlinePayments"), restauranteController.togglePagamentoCartao);

// pedido publico
router.post("/pedido", rateLimitPublico({ prefix: "checkout-restaurantes", max: 25 }), externalHandler(criarPedido));

// cliente
router.get("/cliente/:telefone", buscarClientePorTelefone);
router.post("/cliente", criarOuAtualizarCliente);
router.get("/pedidos/:telefone", listarPedidosDoCliente);

// upload logo
router.post(
  "/logo",
  authRestaurante,
  uploadLogo.single("logo"),
  restauranteController.uploadLogo
);

// publico por slug (✅ DEIXA POR ÚLTIMO MESMO)
router.get("/:slug", restauranteController.restauranteSlug);

module.exports = router;
