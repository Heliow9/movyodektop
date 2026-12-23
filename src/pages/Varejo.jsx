import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from "@mui/material";
import PointOfSaleOutlined from "@mui/icons-material/PointOfSaleOutlined";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import PrintOutlined from "@mui/icons-material/PrintOutlined";
import QrCodeScannerOutlined from "@mui/icons-material/QrCodeScannerOutlined";
import brandMark from "../assets/brand-mark.png";
import { api } from "../services/api";
import VarejoAdmin, { amountOf, errorMessage, paymentName } from "./VarejoAdmin";
import VarejoCancelarItem from "./VarejoCancelarItem";
import VarejoProdutos, { catalogText } from "./VarejoProdutos";
import { cashEndpoint, CashActions, CashClock, CashDialog, CashOverview, retailDeviceId } from "./VarejoCaixa";
import { printRetailReceipt, SalesLookup, SuspendedSales } from "./VarejoPos";
import { RetailBuying, RetailInventory } from "./VarejoCompras";
import VarejoFiscal, {smartDFeCall} from "./VarejoFiscal";
import {printSaleFiscal} from "../services/fiscalReceipt";
import VarejoConfiguracoes, {configEndpoint} from "./VarejoConfiguracoes";
import VarejoCargaBalancas from "./VarejoCargaBalancas";
import VarejoBalanca, { readScale, scaleSettings } from "./VarejoBalanca";
import VarejoImpressoras from "./VarejoImpressoras";
import { readReceiptPrinter, saveReceiptPrinter } from "../services/retailReceiptPrinter";
import { readWeightBarcode } from "../utils/retailBarcode.mjs";
import "./Varejo.css";

const endpoint = "/api/restaurantes/varejo/produtos";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const quantity = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const formatMoney = (cents) => money.format(cents / 100);
const priceInCents = (product) => Math.round(product.preco * 100);
const tenderMethods = Object.entries(paymentName).filter(([method]) => method !== "misto");
const adminMenu = { products: "Produtos", stock: "Estoque", inventory: "Inventário", purchases: "Compras", scales: "Balanças", finance: "Financeiro", fiscal: "Fiscal", users: "Usuários", settings: "Configurações" };

function ProductSearch({ mode, initialQuery, products, onClose, onSelect }) {
  const [search, setSearch] = useState(initialQuery);
  const filtered = products.filter((product) =>
    (mode !== "weight" || product.unidadeVenda === "kg") &&
    catalogText([product.nome, product.sku, product.codigoBarras, product.codigoBalanca].join(" ")).includes(catalogText(search.trim()))
  );
  return <Dialog open onClose={onClose} fullWidth maxWidth="md" disableRestoreFocus aria-labelledby="varejo-busca-titulo">
    <DialogTitle id="varejo-busca-titulo">{mode === "weight" ? "Produtos por peso" : mode === "price" ? "Consultar preço" : "Buscar produto"}</DialogTitle>
    <DialogContent dividers>
      <TextField autoFocus fullWidth size="small" label="Nome, SKU, código de barras ou PLU" value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (mode !== "price" && event.key === "Enter" && filtered.length === 1 && filtered[0].quantidadeBase > 0) {
            event.preventDefault();
            onSelect(filtered[0]);
          }
        }} />
      <div className="mv-retail-list mv-retail-product-search">
        {!filtered.length && <p>Nenhum produto encontrado.</p>}
        {filtered.map((product) => {
          const weighted = product.unidadeVenda === "kg";
          return <div key={product.id}>
            <span><strong>{product.nome}</strong>
              {(product.sku || product.codigoBarras || product.codigoBalanca) &&
                <small>{[product.sku && `SKU ${product.sku}`, product.codigoBarras, product.codigoBalanca && `PLU ${product.codigoBalanca}`].filter(Boolean).join(" · ")}</small>}
            </span>
            <span><strong>{money.format(product.preco)} / {product.unidadeVenda}</strong>
              <small>Estoque {quantity.format(product.quantidadeBase / (weighted ? 1000 : 1))} {product.unidadeVenda}</small>
            </span>
            {mode !== "price" && <Button variant="outlined" disabled={product.quantidadeBase <= 0}
              aria-label={`Selecionar ${product.nome}`} onClick={() => onSelect(product)}>
              {product.quantidadeBase <= 0 ? "Sem estoque" : weighted ? "Pesar" : "Adicionar"}
            </Button>}
          </div>;
        })}
      </div>
      <Button onClick={onClose}>Fechar</Button>
    </DialogContent>
  </Dialog>;
}

function readPending(key) {
  try { return JSON.parse(sessionStorage.getItem(key) || "null"); }
  catch { return null; }
}

export default function Varejo({ empresa, onLogout }) {
  const pendingKey = `mv:varejo:venda:${empresa.restauranteId}:${empresa.operadorId || "master"}`;
  const partialKey = `${pendingKey}:parcial`;
  const [restoredPartial] = useState(() => readPending(partialKey));
  const [section, setSection] = useState(()=>empresa.perfil==="administrador" ? ({"#/produtos":"products","#/configuracoes":"settings","#/compras":"purchases","#/fiscal":"fiscal"}[window.location.hash]||"pdv") : "pdv");
  const [products, setProducts] = useState([]);
  const [items, setItems] = useState(() => restoredPartial?.items || []);
  const [query, setQuery] = useState("");
  const [units, setUnits] = useState("1");
  const [error, setError] = useState("");
  const [saleError, setSaleError] = useState("");
  const [weightedProduct, setWeightedProduct] = useState(null);
  const [scaleOpen, setScaleOpen] = useState(false);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [scaleReading, setScaleReading] = useState(false);
  const [weight, setWeight] = useState("");
  const [searchDialog, setSearchDialog] = useState(null);
  const [cancelItem, setCancelItem] = useState(null);
  const [pending, setPending] = useState(() => readPending(pendingKey));
  const [completed, setCompleted] = useState(null);
  const [fiscalResult,setFiscalResult]=useState(null);
  const [fiscalBusy,setFiscalBusy]=useState(false);
  const [payment, setPayment] = useState("dinheiro");
  const [received, setReceived] = useState("");
  const [parts, setParts] = useState(() => restoredPartial?.parts || []);
  const [undoPayment, setUndoPayment] = useState(false);
  const [discount, setDiscount] = useState(() => restoredPartial?.discount || "");
  const [discountPin, setDiscountPin] = useState("");
  const [draftId, setDraftId] = useState(() => restoredPartial?.draftId || null);
  const [exchange, setExchange] = useState(() => restoredPartial?.exchange || null);
  const suspendKey = `${pendingKey}:suspensa`;
  const refundKey = `${pendingKey}:devolucao`;
  const [saleTool, setSaleTool] = useState(() => readPending(suspendKey) ? "suspensas" : readPending(refundKey) ? "consulta" : "");
  const [terminalId] = useState(retailDeviceId);
  const [printer, setPrinter] = useState(() => readReceiptPrinter(empresa.restauranteId, terminalId));
  const [cash, setCash] = useState(null);
  const [cashError, setCashError] = useState("");
  const [cashRevision, setCashRevision] = useState(0);
  const cashOperationKey = `${pendingKey}:caixa:${terminalId}`;
  const [cashAction, setCashAction] = useState(() => readPending(cashOperationKey)?.action || "");
  const [registering, setRegistering] = useState(false);
  const cashOpen = Boolean(cash?.aberto && cash.mesmoOperador && !cashError);
  const master = empresa.perfil === "administrador";
  const [companyConfig,setCompanyConfig]=useState(null);
  useEffect(()=>{
    if(!master)return;
    api.get(configEndpoint).then(({data})=>setCompanyConfig(data)).catch(()=>{});
  },[master,empresa.restauranteId]);

  const terminalHeaders = { "X-MV-Terminal": terminalId };
  const [closing, setClosing] = useState(false);
  const checkoutLock = useRef(false);
  const receiptLines = useRef(null);
  const previousLineCount = useRef(items.length);

  useLayoutEffect(() => {
    const panel = receiptLines.current;
    if (panel && items.length > previousLineCount.current) panel.scrollTop = panel.scrollHeight;
    previousLineCount.current = items.length;
  }, [items.length]);

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data }) => setProducts(data))
      .catch((error) => { if (!controller.signal.aborted) setError(errorMessage(error)); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const readCash = () => {
      const started = Date.now();
      api.get(cashEndpoint, { signal: controller.signal, headers: { "X-MV-Terminal": terminalId } })
        .then(({ data }) => {
          if (controller.signal.aborted) return;
          setCash({ ...data, offset: Date.parse(data.horaServidor) - (started + Date.now()) / 2 });
          setCashError("");
        })
        .catch((err) => { if (!controller.signal.aborted) setCashError(errorMessage(err)); });
    };
    readCash();
    const interval = setInterval(readCash, 15000);
    return () => { controller.abort(); clearInterval(interval); };
  }, [cashRevision, terminalId]);

  function refreshCash() { setCashRevision((current) => current + 1); }

  async function registerDesk() {
    if (registering || cash?.terminal) return;
    setRegistering(true);
    try {
      await api.post(`${cashEndpoint}/vincular`, { assumirTurnoAnterior: cash?.turnoAnteriorAberto },
        { headers: terminalHeaders });
      refreshCash();
    } catch (err) { setError(errorMessage(err)); }
    finally { setRegistering(false); }
  }

  const grossTotal = items.reduce((sum, item) => sum + item.total, 0);
  const discountCents = discount ? amountOf(discount, 2) : 0;
  const discountValid = Number.isFinite(discountCents) && (discountCents === 0 || discountCents < grossTotal);
  const total = grossTotal - (discountValid ? discountCents : 0);
  const paid = parts.reduce((sum, part) => sum + part.centavos, 0);
  const balance = total - paid;
  const receivedCents = received ? Number(received) : payment && payment !== "dinheiro" ? balance : NaN;
  const amountValid = Number.isSafeInteger(receivedCents) && receivedCents > 0 &&
    (payment === "dinheiro" || receivedCents <= balance);
  const change = payment === "dinheiro" && amountValid ? Math.max(0, receivedCents - balance) : 0;
  const displayTotal = pending?.totalCentavos ?? total;
  const grams = amountOf(weight, 3);
  const locked = Boolean(pending || completed || closing || parts.length);
  const paymentAllowed = Boolean(pending || (cashOpen && items.length && !weightedProduct && !completed));
  const weightPrice = weightedProduct ? Math.round(priceInCents(weightedProduct) * grams / 1000) : 0;

  useEffect(() => {
    if (section !== "pdv") return undefined;
    const onShortcut = (event) => {
      if (cancelItem || cashAction || saleTool || scaleOpen || printerOpen || undoPayment || event.altKey || event.ctrlKey || event.metaKey || event.repeat || !["F1", "F2", "F3", "F4"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "F3" && paymentAllowed && !searchDialog) {
        document.getElementById(pending ? "mv-finalizar-venda" : "mv-forma-pagamento")?.focus();
      }
      if (locked) return;
      if (event.key === "F1") setSearchDialog({ mode: "all", initialQuery: "" });
      if (event.key === "F4") setSearchDialog({ mode: "price", initialQuery: "" });
      if (event.key === "F2") {
        if (weightedProduct && !searchDialog) document.getElementById("mv-peso")?.focus();
        else setSearchDialog({ mode: "weight", initialQuery: "" });
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [cancelItem, cashAction, locked, paymentAllowed, pending, printerOpen, saleTool, scaleOpen, searchDialog, section, undoPayment, weightedProduct]);

  function addProduct(product, productGrams = 0, requestedUnits = Number(units)) {
    if (locked) return;
    setSaleError("");
    if (product.unidadeVenda === "kg" && !productGrams) {
      setWeightedProduct(product);
      setWeight("");
      return;
    }
    const count = productGrams ? 1 : requestedUnits;
    if (!Number.isSafeInteger(count) || count < 1 || count > 1000000) return setSaleError("Informe uma quantidade inteira válida.");
    const existingQuantity = items.filter(item=>item.product.id===product.id).reduce((sum,item)=>sum+(item.grams||item.units||1),0);
    if(existingQuantity+(productGrams||count)>product.quantidadeBase)return setSaleError("Quantidade superior ao estoque disponível.");
    setItems((current) => [...current, {
      idLinha: crypto.randomUUID(),
      product,
      grams: productGrams, units: count,
      total: productGrams ? Math.round(priceInCents(product) * productGrams / 1000) : priceInCents(product)*count,
    }]);
    setQuery("");
    setUnits("1");
    if (productGrams) setWeightedProduct(null);
    document.getElementById("mv-scan")?.focus();
  }

  function scan(event) {
    event.preventDefault();
    if (locked) return;
    const multiplier=query.trim().match(/^(\d+)\s*\*\s*(.+)$/);
    const code=multiplier ? multiplier[2].trim() : query.trim();
    const count=multiplier ? Number(multiplier[1]) : Number(units);
    if(!Number.isSafeInteger(count)||count<1||count>1000000)return setSaleError("Informe uma quantidade inteira válida.");
    if(multiplier)setUnits(String(count));
    const found = products.find((product) => product.codigoBarras && product.codigoBarras === code);
    if (found) return addProduct(found,0,count);
    const label = readWeightBarcode(code);
    const weighted = label?.grams > 0 && products.find((product) => product.unidadeVenda === "kg" && product.codigoBalanca === label.plu);
    if (weighted) return addProduct(weighted, label.grams);
    const sku = code && products.find((product) => product.sku && product.sku.toUpperCase() === code.toUpperCase());
    if (sku) return addProduct(sku,0,count);
    setSearchDialog({ mode: "all", initialQuery: code });
  }

  function onStockUpdate(data) {
    setProducts((current) => current.map((product) => product.id === data.produtoId
      ? { ...product, quantidadeBase: data.quantidadeBase, ...(data.custo !== undefined && { custo: data.custo }) } : product));
  }

  function saveParts(nextParts) {
    if (nextParts.length) {
      sessionStorage.setItem(partialKey, JSON.stringify({ items, parts: nextParts, discount, draftId, exchange }));
    } else {
      sessionStorage.removeItem(partialKey);
    }
    setParts(nextParts);
  }

  async function issueFiscal(sale,operation="emitir",automatic=false) {
    setFiscalBusy(true);
    setFiscalResult({status:"processando",mensagem:"Emitindo NFC-e..."});
    const fiscalBase=`/api/restaurantes/varejo/pdv/fiscal/${sale.id}`;
    const headers=terminalHeaders;
    let result;
    try {
      const {data:prepared}=await api.post(fiscalBase+"/preparar",{action:operation},{headers});
      if(prepared.done)result=prepared.done;
      else{
        let response=null, communicationError=null;
        try{response=await smartDFeCall({command:prepared.command,uuid:prepared.uuid,xml:prepared.xml,chave:prepared.chave});}
        catch(error){communicationError=error.message;}
        const {data}=await api.post(fiscalBase+"/resultado",{documentId:prepared.documentId,uuid:prepared.uuid,response},{headers,timeout:90000});
        result={...data,diagnostic:{uuid:prepared.uuid,ambiente:data.ambiente,retorno:response,erroComunicacao:communicationError}};
      }
      setFiscalResult(result);
      if(["autorizada","contingencia"].includes(result.status) && (!automatic || !prepared.done)){
        try{
          await printSaleFiscal(sale.id,result.id,terminalId,printer);
          setFiscalResult({...result,mensagem:result.mensagem+" DANFE enviado à impressão."});
        }catch(error){setFiscalResult({...result,mensagem:result.mensagem+" Impressão: "+errorMessage(error),printError:true});}
      }
    }catch(error){setFiscalResult({status:"pendente",mensagem:errorMessage(error),diagnostic:{erro:errorMessage(error)}});}
    finally{setFiscalBusy(false);}
  }
  async function registerPayment() {
    if (checkoutLock.current || completed || (!pending && (!cashOpen || !items.length || weightedProduct))) return;
    if (!pending && !discountValid) return setSaleError("Confira o desconto da venda.");
    if (!pending && (!payment || !amountValid || balance <= 0)) return;
    if (!pending && receivedCents < balance) {
      saveParts([...parts, { forma: payment, centavos: receivedCents }]);
      setReceived("");
      setPayment("");
      setSaleError("");
      requestAnimationFrame(() => document.getElementById("mv-forma-pagamento")?.focus());
      return;
    }
    let payload = pending;
    if (!payload) {
      const totals = new Map();
      for (const { forma, centavos } of [...parts, { forma: payment, centavos: balance }]) {
        totals.set(forma, (totals.get(forma) || 0) + centavos);
      }
      const split = totals.size > 1;
      payload = {
        idOperacao: crypto.randomUUID(), formaPagamento: split ? "misto" : payment, totalCentavos: total,
        turnoId: cash.turno.id, recebidoCentavos: totals.has("dinheiro") ? totals.get("dinheiro") + change : total,
        descontoCentavos: discountCents,
        ...(split && { pagamentos: Array.from(totals, ([forma, centavos]) => ({ forma, centavos })) }),
        ...(draftId && { suspensaId: draftId }),
        ...(exchange && { trocaId: exchange.id }),
        itens: items.map((item) => ({ produtoId: item.product.id, quantidadeBase: item.grams || item.units || 1 })),
      };
    }
    checkoutLock.current = true;
    setClosing(true);
    setSaleError("");
    setPending(payload);
    sessionStorage.setItem(pendingKey, JSON.stringify(payload));
    try {
      const { data } = await api.post("/api/restaurantes/varejo/vendas", { ...payload, pinDesconto: discountPin },
        { headers: { ...terminalHeaders, "X-Movyo-Operation-Id": payload.idOperacao } });
      setCompleted(data);
      setDiscountPin("");
      setPending(null);
      sessionStorage.removeItem(pendingKey);
      saveParts([]);
      api.get(endpoint).then(({ data }) => setProducts(data)).catch(() => {});
      if(data.emitirNfce)await issueFiscal(data,"emitir",true);
    } catch (error) {
      const code = error.response?.data?.code;
      const status = error.response?.status;
      if ([400, 404].includes(status) || ["CAIXA_FECHADO", "CAIXA_OUTRO_OPERADOR", "CAIXA_NAO_VINCULADO", "ESTOQUE_INSUFICIENTE", "PRECO_ALTERADO",
        "PIN_VAREJO_INVALIDO", "VENDA_SUSPENSA_INDISPONIVEL", "TROCA_INDISPONIVEL"].includes(code)) {
        setPending(null);
        sessionStorage.removeItem(pendingKey);
      }
      setSaleError(errorMessage(error));
    } finally {
      setClosing(false);
      checkoutLock.current = false;
    }
  }

  function clearSale() {
    setItems([]);
    setReceived("");
    setCompleted(null);
    setFiscalResult(null);
    setUnits("1");
    setDraftId(null);
    setExchange(null);
    setDiscount("");
    setDiscountPin("");
    saveParts([]);
    setPayment("dinheiro");
  }

  function resumeSale(draft) {
    const resumed = draft.itens.map(({ produtoId, quantidadeBase }) => {
      const product = products.find((item) => item.id === produtoId);
      if (!product) return null;
      const grams = product.unidadeVenda === "kg" ? quantidadeBase : 0;
      return { idLinha: crypto.randomUUID(), product, grams, units: grams ? 1 : quantidadeBase,
        total: grams ? Math.round(priceInCents(product) * grams / 1000) : priceInCents(product)*quantidadeBase };
    });
    if (!resumed.every(Boolean)) {
      setSaleError("A venda contém um produto que saiu do catálogo.");
      setSaleTool("");
      return;
    }
    setItems(resumed);
    setDraftId(draft._id);
    setSaleTool("");
  }

  function onCatalogSaved(data) {
    setProducts((current) => [...current.filter((item) => item.id !== data.id), {...current.find(item=>item.id===data.id),...data}]
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
  }

  const cashStatus = cashError ? "Servidor local indisponível" : !cash ? "Consultando servidor local" :
    !cash.terminal ? "Terminal sem caixa" : cash.aberto ? "Caixa aberto" : "Caixa fechado";
  const actions = !cashError && <CashActions cash={cash} master={master} onRegister={registerDesk}
    onAction={setCashAction} canClose={!items.length && !pending && !weightedProduct} />;

  return <div className="mv-retail">
    <header className="mv-retail-header">
      <img src={brandMark} alt="" />
      <div><strong>MV Sistemas Varejo</strong><span>{companyConfig?.nomeFantasia || empresa.nome}</span>{master&&companyConfig?.licenca?.expiresAt&&<small className="mv-retail-header-license">Licença válida até {new Date(companyConfig.licenca.expiresAt).toLocaleDateString("pt-BR")}</small>}</div>
      <div className="mv-retail-pdv-status">
        <div><strong>{cash?.terminal?.nome || "Terminal"}</strong><span>{cashStatus}</span></div>
        {cash?.operador && <div><strong>{cash.operador}</strong><span>Operador</span></div>}
        <CashClock cash={cash} />
      </div>
      <Button color="inherit" onClick={onLogout}>Sair</Button>
    </header>
    <nav aria-label="Varejo" className="mv-retail-nav">
      <Button startIcon={<PointOfSaleOutlined />} aria-current={section === "pdv" ? "page" : undefined} onClick={() => {setError(""); setSection("pdv");}}>PDV</Button>
      <Button aria-current={section === "cash" ? "page" : undefined} onClick={() => {setError(""); setSection("cash");}}>Caixa</Button>
      {master && Object.entries(adminMenu).map(([key, label]) =>
        <Button key={key} startIcon={key === "products" ? <Inventory2Outlined /> : undefined}
          aria-current={section === key ? "page" : undefined} onClick={() => {setError(""); setSection(key);}}>{label}</Button>)}
    </nav>
    <main className="mv-retail-main">
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {cashError && ["pdv", "cash"].includes(section) && <Alert severity="warning" sx={{ mb: 2 }}>{cashError}</Alert>}
      {section === "cash" ? <CashOverview cash={cash} master={master} header={<span>{cashStatus}</span>}
        actions={actions} revision={cashRevision} terminalId={terminalId} onChange={refreshCash} /> :
      section === "purchases" ? <RetailBuying storeId={empresa.restauranteId} products={products} onStockUpdate={onStockUpdate} onCatalogImported={()=>api.get(endpoint).then(({data})=>setProducts(data)).catch(err=>setError(errorMessage(err)))} /> :
      section === "inventory" ? <RetailInventory storeId={empresa.restauranteId} products={products} onStockUpdate={onStockUpdate} /> :
      section === "fiscal" ? <VarejoFiscal printer={printer} companyConfig={companyConfig} onOpenProducts={()=>setSection("products")} onOpenSettings={()=>setSection("settings")} /> :
      section === "settings" ? <VarejoConfiguracoes empresa={empresa} config={companyConfig} onSaved={setCompanyConfig} onPrinter={()=>setPrinterOpen(true)} onScale={()=>setScaleOpen(true)} /> :
      section === "scales" ? <VarejoCargaBalancas /> :
      section === "products" ? <VarejoProdutos products={products} companyConfig={companyConfig} onOpenSettings={()=>setSection("settings")} onSaved={onCatalogSaved} onImported={() =>
        api.get(endpoint).then(({ data }) => setProducts(data)).catch((err) => setError(errorMessage(err)))} /> :
      section !== "pdv" ? <VarejoAdmin section={section} products={products} onStockUpdate={onStockUpdate} /> : <div className="mv-retail-pdv">
        <section>
          <h1>Venda no caixa</h1>
          <div className="mv-retail-shortcuts" aria-label="Atalhos do caixa">
            <Button variant="outlined" onClick={() => setSearchDialog({ mode: "all", initialQuery: "" })} disabled={locked}><kbd>F1</kbd> Buscar itens</Button>
            <Button variant="outlined" onClick={() => setSearchDialog({ mode: "weight", initialQuery: "" })} disabled={locked}><kbd>F2</kbd> Pesagem</Button>
            <Button variant="outlined" onClick={() => setScaleOpen(true)}>Configurar balança</Button>
            <Button variant="outlined" startIcon={<PrintOutlined />} onClick={() => setPrinterOpen(true)}>Configurar impressora</Button>
            <Button variant="outlined" disabled={!paymentAllowed} onClick={() =>
              document.getElementById(pending ? "mv-finalizar-venda" : "mv-forma-pagamento")?.focus()}><kbd>F3</kbd> Pagamento</Button>
            <Button variant="outlined" disabled={locked} onClick={() => setSearchDialog({ mode: "price", initialQuery: "" })}><kbd>F4</kbd> Consultar preço</Button>
            <Button variant="outlined" disabled={locked || Boolean(weightedProduct || draftId || exchange)} onClick={() => setSaleTool("suspensas")}>Vendas suspensas</Button>
            <Button variant="outlined" onClick={() => setSaleTool("consulta")}>Consultar venda</Button>
            {cash?.terminal && actions}
          </div>
          {!cash?.terminal && actions}
          {draftId && !completed && <Alert severity="info" sx={{ mb: 2 }}
            action={!locked && <Button onClick={() => { clearSale(); setSaleTool("suspensas"); }}>Voltar às suspensas</Button>}>
            Venda retomada. Os preços são conferidos pelo servidor ao finalizar.
          </Alert>}
          {exchange && <Alert severity="info" sx={{ mb: 2 }}
            action={!locked && <Button onClick={() => setExchange(null)}>Desvincular</Button>}>
            Troca da venda {exchange.numero}. Devolução de {money.format(exchange.valor)} já registrada.
          </Alert>}
          {searchDialog && <ProductSearch key={searchDialog.mode} {...searchDialog} products={products}
            onClose={() => { setSearchDialog(null); requestAnimationFrame(() => document.getElementById("mv-scan")?.focus()); }}
            onSelect={(product) => {
              setSearchDialog(null);
              addProduct(product);
              requestAnimationFrame(() => document.getElementById(product.unidadeVenda === "kg" ? "mv-peso" : "mv-scan")?.focus());
            }} />}
          {!cashError && cash?.aberto && !cash.mesmoOperador && !pending &&
            <Alert severity="warning" sx={{ mb: 2 }}>Turno aberto por {cash.turno.operador}. Entre com esse operador ou peça ao Master para encerrar o turno.</Alert>}
          <form className="mv-retail-scan" onSubmit={scan}>
            <TextField label="Qtd." size="small" fullWidth inputProps={{inputMode:"numeric"}} disabled={locked} value={units} onChange={e=>setUnits(e.target.value.replace(/\D/g,""))} />
            <TextField id="mv-scan" label="Código de barras ou nome" autoFocus fullWidth size="small" disabled={locked} value={query} onChange={(event) => {setQuery(event.target.value); setSaleError("");}} />
            <Button variant="outlined" startIcon={<QrCodeScannerOutlined />} disabled={locked}
              onClick={() => setSearchDialog({ mode: "all", initialQuery: query.trim() })}>Buscar produto</Button>
          </form>
          {saleError && <Alert severity="warning" sx={{ mt: 2 }}>{saleError}</Alert>}
          {weightedProduct && <section className="mv-retail-card mv-retail-weight">
            <h2>Venda por peso</h2>
            <strong>{weightedProduct.nome}</strong>
            <form className="mv-retail-fields" onSubmit={(event) => {event.preventDefault(); if (grams) addProduct(weightedProduct, grams);}}>
              <TextField id="mv-peso" label="Peso líquido (kg)" size="small" autoFocus value={weight} disabled={scaleReading} onChange={(event) => setWeight(event.target.value)} />
              <Button type="button" disabled={scaleReading || locked || !window.electron?.lerPesoBalanca} onClick={async () => {
                setScaleReading(true);
                setSaleError("");
                try { setWeight(await readScale(scaleSettings())); }
                catch (err) { setSaleError(errorMessage(err)); }
                finally { setScaleReading(false); }
              }}>{scaleReading ? "Lendo peso…" : "Ler balança"}</Button>
              <span>Preço por kg<strong>{money.format(weightedProduct.preco)}</strong></span>
              <span>Subtotal<strong>{formatMoney(weightPrice)}</strong></span>
              <div className="mv-retail-form-actions"><Button variant="contained" type="submit" disabled={!grams || locked || scaleReading}>Adicionar à venda</Button>
                <Button disabled={scaleReading} onClick={() => setWeightedProduct(null)}>Cancelar</Button></div>
            </form>
          </section>}
          <h2>Produtos rápidos</h2>
          <div className="mv-retail-quick">
            {products.slice(0, 8).map((product) =>
              <Button key={product.id} variant="outlined" onClick={() => addProduct(product)} disabled={locked}>
                {product.nome}<small>{money.format(product.preco)} / {product.unidadeVenda}</small>
              </Button>
            )}
          </div>
        </section>
        <section className="mv-retail-card mv-retail-receipt">
          <header className="mv-retail-receipt-header">
            <h2>Itens da venda</h2>
            <span>{items.length} {items.length === 1 ? "linha" : "linhas"}</span>
          </header>
          <div className="mv-retail-receipt-columns" aria-hidden="true"><span>Item</span><span>Descrição</span><span>Valor</span></div>
          <div className="mv-retail-receipt-lines" ref={receiptLines} tabIndex={0} aria-label="Lista de itens da venda">
            {items.map((item, index) => <div className="mv-retail-receipt-line" key={item.idLinha}>
              <span className="mv-retail-line-number">{String(index + 1).padStart(2, "0")}</span>
              <span><strong>{item.product.nome}</strong><small>{item.grams ? `${quantity.format(item.grams / 1000)} kg × ${money.format(item.product.preco)}/kg` : `${item.units||1} un. × ${money.format(item.product.preco)}`}</small></span>
              <div className="mv-retail-line-value"><strong>{formatMoney(item.total)}</strong>
                {!locked && <Button size="small" color="error" aria-label={`Cancelar item ${index + 1} - ${item.product.nome}`}
                  onClick={() => setCancelItem(item)}>Cancelar</Button>}
              </div>
            </div>)}
            {!items.length && !pending && !completed && <p>Nenhum item adicionado.</p>}
          </div>
          <div className="mv-retail-total"><span>Total da venda</span><strong>{completed ? money.format(completed.total) : formatMoney(displayTotal)}</strong></div>
          {completed ? <>
            <Alert severity="success">Venda {completed.numero} registrada · {paymentName[completed.pagamento]} · Troco {money.format(completed.troco)}</Alert>
            {fiscalResult && <Alert severity={fiscalResult.status==="autorizada"&&!fiscalResult.printError?"success":fiscalResult.status==="processando"?"info":"warning"}>{fiscalResult.mensagem}</Alert>}
            <div className="mv-retail-cash-actions">
              {!completed.emitirNfce && <Button variant="outlined" onClick={() => printRetailReceipt(empresa, completed, printer, cash?.terminal?.nome).catch((err) => setSaleError(errorMessage(err)))}>Imprimir comprovante</Button>}
              {completed.emitirNfce && ["rejeitada","pendente"].includes(fiscalResult?.status) && <Button disabled={fiscalBusy} onClick={()=>issueFiscal(completed)}>Tentar emissão</Button>}
              {completed.emitirNfce && fiscalResult?.status==="pendente" && <Button disabled={fiscalBusy} onClick={()=>issueFiscal(completed,"consultar")}>Consultar NFC-e</Button>}
              {fiscalResult?.id && ["autorizada","contingencia"].includes(fiscalResult.status) && <Button disabled={fiscalBusy} onClick={()=>printSaleFiscal(completed.id,fiscalResult.id,terminalId,printer).catch(err=>setSaleError(errorMessage(err)))}>Reimprimir DANFE</Button>}
              {fiscalResult?.diagnostic && !["autorizada","contingencia"].includes(fiscalResult.status) && <Button onClick={()=>{
                const url=URL.createObjectURL(new Blob([JSON.stringify(fiscalResult.diagnostic,null,2)],{type:"application/json"}));
                const a=document.createElement("a");a.href=url;a.download=`NFCe-${completed.numero}-erro.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
              }}>Salvar JSON</Button>}
              <Button variant="contained" disabled={fiscalBusy||closing} onClick={clearSale}>Nova venda</Button>
            </div>
          </> : <>
            {!pending && <>
              <TextField fullWidth size="small" sx={{ mb: 1.5 }} label="Desconto em reais" value={discount}
                disabled={parts.length > 0} inputProps={{ inputMode: "decimal" }} onChange={(event) => setDiscount(event.target.value)} />
              {discountCents > 0 && <TextField fullWidth size="small" type="password" sx={{ mb: 1.5 }}
                label="PIN para autorizar desconto" value={discountPin} inputProps={{ inputMode: "numeric", maxLength: 8 }}
                onChange={(event) => setDiscountPin(event.target.value)} />}
              {parts.length > 0 && <div className="mv-retail-tenders">
                <div className="mv-retail-list-heading">
                  <strong>Pagamentos lançados</strong>
                  <Button size="small" onClick={() => setUndoPayment(true)}>Desfazer último</Button>
                </div>
                <ul>{parts.map(({ forma, centavos }, index) => <li key={index}>
                  <span>{paymentName[forma]}</span><strong>{formatMoney(centavos)}</strong>
                </li>)}</ul>
                <div className="mv-retail-total" role="status"><span>Saldo a pagar</span><strong>{formatMoney(balance)}</strong></div>
              </div>}
              <TextField id="mv-forma-pagamento" fullWidth select size="small" label={parts.length ? "Próxima forma de pagamento" : "Forma de pagamento"}
                value={payment} onChange={(event) => { setPayment(event.target.value); setReceived(""); setSaleError(""); }}>
                {tenderMethods.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
              </TextField>
              {payment && total > 0 && <>
                <TextField fullWidth size="small" sx={{ mt: 1.5 }} label={payment === "dinheiro" ? "Valor recebido em dinheiro" : "Valor recebido"}
                  value={received ? formatMoney(Number(received)) : ""}
                  placeholder={formatMoney(payment === "dinheiro" ? 0 : balance)}
                  inputProps={{ inputMode: "numeric" }} error={Boolean(received) && !amountValid}
                  helperText={received && !amountValid ? "O valor ultrapassa o saldo a pagar." :
                    payment !== "dinheiro" ? "Registre após confirmar o recebimento no banco ou cartão." : undefined}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, "").replace(/^0+/, "");
                    if (digits.length <= 11) setReceived(digits);
                    setSaleError("");
                  }}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.repeat) registerPayment(); }} />
                {change > 0 && <div className="mv-retail-total"><span>Troco</span><strong>{formatMoney(change)}</strong></div>}
              </>}
            </>}
            {Boolean(pending?.descontoCentavos) && <TextField fullWidth size="small" type="password" label="PIN para autorizar desconto"
              value={discountPin} inputProps={{ inputMode: "numeric", maxLength: 8 }} onChange={(e) => setDiscountPin(e.target.value)} />}
            <Button id="mv-finalizar-venda" variant="contained"
              disabled={closing || (!pending && (!paymentAllowed || !payment || !amountValid || !discountValid))}
              onClick={registerPayment}>{pending ? "Confirmar venda pendente" : amountValid && receivedCents < balance
                ? "Registrar pagamento parcial" : "Registrar pagamento e finalizar"}</Button>
          </>}
        </section>
        {cancelItem && <VarejoCancelarItem item={cancelItem} onClose={() => setCancelItem(null)} onConfirmed={(id) => {
          setItems((current) => current.filter((item) => item.idLinha !== id));
          setCancelItem(null);
        }} />}
      </div>}
      {scaleOpen && <VarejoBalanca onClose={() => setScaleOpen(false)} />}
      {printerOpen && <VarejoImpressoras empresa={empresa} caixa={cash?.terminal?.nome} settings={printer}
        onClose={() => setPrinterOpen(false)} onSave={(settings) => {
          saveReceiptPrinter(empresa.restauranteId, terminalId, settings);
          setPrinter(settings);
          setPrinterOpen(false);
        }} />}
      {undoPayment && <Dialog open onClose={() => setUndoPayment(false)}>
        <DialogTitle>Desfazer o último lançamento?</DialogTitle>
        <DialogContent>Se o valor já foi recebido, devolva ou estorne o pagamento antes de continuar.</DialogContent>
        <DialogActions>
          <Button onClick={() => setUndoPayment(false)}>Voltar</Button>
          <Button color="error" onClick={() => {
            saveParts(parts.slice(0, -1));
            setUndoPayment(false);
            setSaleError("");
            setReceived("");
          }}>Desfazer lançamento</Button>
        </DialogActions>
      </Dialog>}
      {saleTool === "suspensas" && <SuspendedSales items={items} suspendKey={suspendKey} onResume={resumeSale}
        onSuspended={() => { clearSale(); setSaleTool(""); }} onClose={() => setSaleTool("")} />}
      {saleTool === "consulta" && <SalesLookup empresa={empresa} cash={cash} printer={printer} headers={terminalHeaders}
        available={cashOpen && !pending && !closing} canExchange={!items.length && !weightedProduct && !pending}
        onExchange={(result) => { clearSale(); setExchange(result); setSaleTool(""); setSection("pdv"); }}
        refundKey={refundKey} onUpdated={() => {
          refreshCash();
          api.get(endpoint).then(({ data }) => setProducts(data)).catch((err) => setSaleError(errorMessage(err)));
        }} onClose={() => setSaleTool("")} />}
      {cashAction && (cash || readPending(cashOperationKey)) &&
        <CashDialog key={cashAction} action={cashAction} cash={cash} headers={terminalHeaders}
          storageKey={cashOperationKey} onChange={refreshCash} onClose={() => {
            setCashAction("");
            requestAnimationFrame(() => document.getElementById("mv-scan")?.focus());
          }} />}
    </main>
  </div>;
}
