// src/pages/Home.jsx
import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Box,
  Typography,
  Switch,
  FormControlLabel,
  Chip,
  Tooltip,
  IconButton,
  Grid,
  Snackbar,
  Alert,
  CircularProgress,
  Paper,
  Avatar,
  Button,
  ButtonBase,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
  Stack,
  Fade,
  Menu,
  MenuItem,
  TextField,
  ListItemIcon,
  ListItemText,
} from "@mui/material";

import AccessTimeIcon from "@mui/icons-material/AccessTime";
import PrintIcon from "@mui/icons-material/Print";
import LogoutIcon from "@mui/icons-material/Logout";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import QrCode2Icon from "@mui/icons-material/QrCode2";
import SettingsIcon from "@mui/icons-material/Settings";
import PointOfSaleIcon from "@mui/icons-material/PointOfSale";
import PaidIcon from "@mui/icons-material/Paid";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import HelpOutlineRoundedIcon from "@mui/icons-material/HelpOutlineRounded";
import KeyboardRoundedIcon from "@mui/icons-material/KeyboardRounded";
import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import RestaurantOutlinedIcon from "@mui/icons-material/RestaurantOutlined";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";

import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { useDrop, useDrag } from "react-dnd";
import { Howl } from "howler";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import QRCode from "react-qr-code";

import { usePedidos } from "../contexts/PedidosContext";
import { enqueuePrint } from "../services/printQueue";
import { getAutomaticPrintJobs } from "../services/printProfiles";
import { enviarParaImpressao, enviarParaImpressaoCozinha } from "../utils/enviarImpressao";
import useHorarioFuncionamento from "../hooks/useHorarioFuncionamento";
import { fetchMe, fetchPedidos, fetchCaixaAtual, fetchEntregadores } from "../services/api";
import { clearDesktopStoreSession } from "../services/operationalConnection";
import { createSocket } from "../services/sockets";
import { verificarStatusBot, ligarBot, desligarBot, obterQrBot } from "../services/bot";
import { resolveLogoUrl } from "../utils/resolveAssetUrl";
import { useCatalogImage } from "../components/CatalogImage";
import { readOrderSnapshot, saveOrderSnapshot } from "../utils/offlineOrderCache.mjs";
import { getPedidoCreatedMs, getPedidoTimerStartMs } from "../utils/dateTime";

// ✅ NOVO: modal do balcão separado
import PedidoBalcaoModal from "../components/PedidoBalcaoModal";
import LicenseStatusCard from "../components/LicenseStatusCard";
import OperationHealthBar from "../components/OperationHealthBar";
import { getLicenseInfo, normalizeRestaurantData } from "../utils/licenseInfo";
import { clearLicenseCache } from "../utils/offlineLicense";
import { hasPlanFeature, saveStoredPlan } from "../utils/planRules";
import OrderMilestoneCelebration from "../components/OrderMilestoneCelebration";
import { getOrderSequenceMilestone } from "../utils/orderMilestones.mjs";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:10000";
const ITEM_TYPE = "PEDIDO";

/* =========================================================
   HELPERS (mantidos só do painel)
========================================================= */

const fmtMMSS = (seconds) => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}
function fmtDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (hh > 0) return `${hh}h ${String(mm).padStart(2, "0")}m ${String(ss).padStart(2, "0")}s`;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}
function getPedidoEtaInfo(pedido, tempoMedioEntregaMin, nowMs) {
  const timerStartMs = getPedidoTimerStartMs(pedido);
  const tMin = Math.max(1, Math.round(Number(tempoMedioEntregaMin || 45)));
  const slaMs = tMin * 60 * 1000;

  if (!Number.isFinite(timerStartMs)) {
    return {
      hasEta: false,
      createdMs: NaN,
      timerStartMs: NaN,
      etaMs: NaN,
      elapsedSec: 0,
      remainingSec: 0,
      progress: 0,
      level: "ok",
    };
  }

  const currentMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const elapsedMs = Math.max(0, currentMs - timerStartMs);
  const etaMs = timerStartMs + slaMs;
  const remainingMs = etaMs - currentMs;

  const progressRaw = elapsedMs / slaMs;
  const progress = clamp01(progressRaw);
  const level = progressRaw >= 1 ? "late" : progressRaw >= 0.5 ? "warn" : "ok";

  return {
    hasEta: true,
    createdMs: getPedidoCreatedMs(pedido),
    timerStartMs,
    etaMs,
    elapsedSec: Math.floor(elapsedMs / 1000),
    remainingSec: Math.floor(remainingMs / 1000),
    progress,
    level,
    progressRaw,
  };
}

function safeText(v) {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean")
    return String(v);
  if (typeof v === "object")
    return String(v.nome || v.title || v.label || v.descricao || "");
  return "";
}
function round2(v) {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}
function toNumberBRL(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? round2(v) : 0;

  let str = String(v)
    .trim()
    .replace(/R\$/gi, "")
    .replace(/\s/g, "")
    .replace(/[^0-9,.-]/g, "");

  if (!str) return 0;

  const hasComma = str.includes(",");
  const hasDot = str.includes(".");

  if (hasComma) {
    str = str.replace(/\./g, "").replace(",", ".");
  } else if (hasDot) {
    const parts = str.split(".");
    const last = parts[parts.length - 1];
    str = last.length === 3 && parts.length > 1 ? parts.join("") : str;
  }

  const n = Number(str);
  return Number.isFinite(n) ? round2(n) : 0;
}
function normKey(v) {
  return safeText(v)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function normalizarStatusOperacao(p) {
  const origem = normKey(p?.origem || p?.tipo || p?.tipoPedido);
  const status = normKey(p?.status || p?.situacao);
  const statusPagamento = normKey(p?.statusPagamento || p?.pagamento?.status || p?.paymentStatus);

  if (["cancelado", "cancelada", "canceled", "cancelled"].includes(status)) return "cancelado";
  if (["entregue", "concluido", "concluida", "finalizado", "finalizada", "delivered"].includes(status)) return "entregue";
  if (["em_entrega", "em entrega", "em_rota", "em rota", "rota", "saiu_entrega", "saiu para entrega", "aguardando_resposta"].includes(status)) return "em_entrega";
  if (["em_producao", "em producao", "em_produção", "em produção", "producao", "produção", "preparo", "em_preparo", "em preparo", "preparando", "cozinha"].includes(status)) return "em_producao";

  const pago = ["pago", "paid", "approved", "aprovado"].includes(status) || ["pago", "paid", "approved", "aprovado"].includes(statusPagamento);
  if (pago && ["balcao", "balcão", "salao", "salão", "mesa", "garcom", "garçom"].includes(origem)) return "em_producao";
  if (pago) return "pago";

  if (["aguardando", "recebido", "recebida", "novo", "novo_pedido", "pendente", "aguardando_resposta"].includes(status)) return "pago";
  return status || "pago";
}
function getPedidoTimestamp(p) {
  const ms = getPedidoCreatedMs(p);
  return Number.isFinite(ms) ? ms : 0;
}

function numeroPedidoRank(p) {
  const raw = safeText(p?.numeroPedido || p?.numero || p?.codigo || p?.code);
  const matches = raw.match(/\d+/g);
  if (!matches?.length) return 0;
  const n = Number(matches.join(""));
  return Number.isFinite(n) ? n : 0;
}
function sortPedidosNewest(lista) {
  return [...(Array.isArray(lista) ? lista : [])].sort((a, b) => {
    const tb = getPedidoTimestamp(b);
    const ta = getPedidoTimestamp(a);
    if (tb !== ta) return tb - ta;
    return numeroPedidoRank(b) - numeroPedidoRank(a);
  });
}
function formatBRL(v) {
  const n = Number(v || 0);
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function formatHoraBR(v) {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
function formatDateKeyLocal(v = new Date()) {
  const d = v instanceof Date ? v : new Date(v);
  if (!d || Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function getPedidoCaixaId(p) {
  const cx = p?.caixaSessaoId || p?.caixa_sessao_id || p?.caixaId || p?.caixa?.id || p?.caixa?._id || "";
  return typeof cx === "object" ? String(cx?._id || cx?.id || "") : String(cx || "");
}
function getPedidoDataOperacional(p) {
  return String(p?.dataOperacional || p?.data_operacional || p?.caixa?.dataOperacional || "").slice(0, 10);
}
function getCaixaId(cx) {
  return String(cx?._id || cx?.id || "");
}
function isStatusCancelado(p) {
  return ["cancelado", "cancelada", "canceled"].includes(String(p?.status || "").toLowerCase());
}
function isVendaConfirmada(p) {
  const status = String(p?.status || "").toLowerCase();
  const statusPagamento = String(p?.statusPagamento || p?.pagamento?.status || "").toLowerCase();
  if (isStatusCancelado(p)) return false;
  return (
    statusPagamento === "pago" ||
    ["pago", "em_producao", "em_entrega", "entregue", "concluido", "finalizado"].includes(status)
  );
}
function getItemTotal(it) {
  const qtd = Math.max(1, toNumberBRL(it?.quantidade ?? it?.qtd ?? it?.quantity ?? 1));
  const unit = toNumberBRL(it?.precoUnitario ?? it?.preco ?? it?.valorUnitario ?? it?.valor ?? it?.price ?? 0);
  const total = toNumberBRL(it?.precoTotal ?? it?.total ?? it?.valorTotal ?? it?.subtotal);
  if (total > 0) return round2(total);
  return round2(unit * qtd);
}

function getItemUnit(it) {
  const qtd = Math.max(1, toNumberBRL(it?.quantidade ?? it?.qtd ?? it?.quantity ?? 1));
  const unit = toNumberBRL(it?.precoUnitario ?? it?.preco ?? it?.valorUnitario ?? it?.valor ?? it?.price);
  if (unit > 0) return round2(unit);
  return round2(getItemTotal(it) / qtd);
}
function getPedidoTotal(pedido) {
  const direto = toNumberBRL(
    pedido?.valorTotal ??
      pedido?.total ??
      pedido?.valor ??
      pedido?.subtotal ??
      pedido?.totalPedido ??
      pedido?.totalGeral
  );
  if (direto > 0) return direto;
  const itens = Array.isArray(pedido?.itens) ? pedido.itens : [];
  return round2(itens.reduce((acc, it) => acc + getItemTotal(it), 0));
}

function isItemCozinhaHome(it) {
  const explicit = it?.imprimeNaCozinha ?? it?.imprimir;
  if (explicit === true || explicit === 1 || explicit === "1" || String(explicit).toLowerCase() === "true") return true;

  const cozinhaStatus = it?.cozinha?.status;
  if (cozinhaStatus && !["entregue_mesa", "entregue_cliente", "cancelado"].includes(String(cozinhaStatus).toLowerCase())) return true;

  const cat = String(it?.categoriaType || it?.categoriaTipo || it?.categoria?.tipo || "").toLowerCase();
  if (cat === "cozinha") return true;

  const naoCozinha = ["bebida", "bebidas", "drink", "drinks", "refrigerante", "refri", "agua", "água", "suco", "sobremesa_pronta"];
  const nome = String(it?.nome || "").toLowerCase();
  if (naoCozinha.some((k) => cat.includes(k) || nome.includes(k))) return false;

  return false;
}

function pedidoTemItensCozinha(pedido) {
  const itens = Array.isArray(pedido?.itens) ? pedido.itens : [];
  return itens.some(isItemCozinhaHome);
}
function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}
function pedidoCode(pedido) {
  const num = pedido?.numeroPedido || pedido?.numero;
  if (num != null) return String(num);
  const id = pedido?._id || pedido?.id || "";
  return id ? String(id).slice(-6) : "—";
}
function getPedidoOrigem(pedido) {
  return String(pedido?.origem || pedido?.tipo || "").trim().toLowerCase();
}

function isPedidoIfood(pedido) {
  return getPedidoOrigem(pedido) === "ifood" || String(pedido?.marketplace || "").toLowerCase() === "ifood";
}

function getIfoodDeliveryProvider(pedido) {
  return String(pedido?.deliveryProvider || pedido?.externalPayload?.order?.delivery?.deliveredBy || "").trim().toUpperCase();
}

function isPedidoVitrine(pedido) {
  const origem = getPedidoOrigem(pedido);
  return ["vitrine", "delivery", "site", "web"].includes(origem);
}

function getFormaPagamentoLabel(pedido) {
  const raw =
    pedido?.formaPagamento ||
    pedido?.metodoPagamento ||
    pedido?.pagamento?.forma ||
    pedido?.pagamento?.tipo ||
    "";
  const v = String(raw || "").trim().toLowerCase();
  const map = {
    pix: "PIX",
    dinheiro: "Dinheiro",
    cash: "Dinheiro",
    cartao: "Cartão",
    cartão: "Cartão",
    credito: "Cartão crédito",
    crédito: "Cartão crédito",
    debito: "Cartão débito",
    débito: "Cartão débito",
    misto: "Misto",
  };
  return map[v] || (raw ? String(raw) : "Não informado");
}

function getVendedorNome(pedido) {
  return (
    pedido?.vendedorNome ||
    pedido?.nomeVendedor ||
    pedido?.garcomNome ||
    pedido?.nomeGarcom ||
    pedido?.usuarioNome ||
    pedido?.criadoPorNome ||
    pedido?.vendedor?.nome ||
    pedido?.garcom?.nome ||
    pedido?.usuario?.nome ||
    ""
  );
}

function authHeaders() {
  const token =
    localStorage.getItem("_token") || localStorage.getItem("tokenRestaurante") || "";
  const t = String(token || "").trim();
  if (!t) return {};
  const bearer = t.startsWith("Bearer ") ? t : `Bearer ${t}`;
  return { Authorization: bearer };
}

function getListFromResponse(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.entregadores)) return data.entregadores;
  if (Array.isArray(data?.result)) return data.result;
  return [];
}

function getEntregadorId(value) {
  const raw = value?.entregador || value?.entregadorId || value?.motoristaId || value?.motoboyId || value;
  if (!raw) return "";
  if (typeof raw === "object") return String(raw._id || raw.id || raw.entregadorId || "");
  return String(raw);
}

function getEntregadorNome(pedido, fallback = "") {
  const raw = pedido?.entregador || pedido?.entregadorId;
  if (raw && typeof raw === "object") return raw.nome || raw.name || raw.email || fallback;
  return pedido?.entregadorNome || fallback;
}

function formatPedidoServidor(p) {
  // ✅ IMPORTANTE: origem/numeroPedido/mesaNumero agora entram no frontend
  const numeroPedido = p?.numeroPedido || p?.numero || "";
  const mesaNumero =
    p?.mesaNumero || p?.numeroMesa || p?.mesa?.numero || p?.mesa?.nome || "";
  const statusNormalizado = normalizarStatusOperacao(p);
  const valorTotalNormalizado = getPedidoTotal(p);

  return {
    ...p,
    id: p._id || p.id,
    origem: p?.origem || "",
    numeroPedido,
    mesaNumero,

    nome: `Pedido #${numeroPedido || p?._id?.slice?.(-4) || p?.id?.slice?.(-4) || ""}`,
    statusOriginal: p?.status || "",
    status: statusNormalizado,
    statusPagamento: p.statusPagamento || "",
    caixaSessaoId: p.caixaSessaoId || p.caixa_sessao_id || p.caixaId || p.caixa?.id || p.caixa?._id || "",
    dataOperacional: p.dataOperacional || p.data_operacional || p.caixa?.dataOperacional || "",
    cliente: p.nomeCliente || "Cliente",
    telefone: p.telefoneCliente || "",
    formaPagamento: p.formaPagamento || p.metodoPagamento || p?.pagamento?.forma || "",
    vendedorNome:
      p.vendedorNome ||
      p.nomeVendedor ||
      p.garcomNome ||
      p.nomeGarcom ||
      p.usuarioNome ||
      p.criadoPorNome ||
      p?.vendedor?.nome ||
      p?.garcom?.nome ||
      p?.usuario?.nome ||
      "",
    entregador: p.entregador || p.entregadorId || null,
    entregadorNome: getEntregadorNome(p),
    enderecoCliente: p.enderecoCliente || "",
    residenciaNumero: p.residenciaNumero || "",
    residenciaBairro: p.residenciaBairro || "",
    residenciaReferencia: p.residenciaReferencia || "",
    itens: (p.itens || []).map((i) => ({
      nome: i.nome || i.titulo || i.title || i.descricao || "Item",
      quantidade: Number(i.quantidade ?? i.qtd ?? i.quantity ?? 1) || 1,
      precoUnitario: getItemUnit(i),
      precoTotal: getItemTotal(i),
      saboresSelecionados: i.saboresSelecionados || [],
      bordaSelecionada: i.bordaSelecionada || null,
      adicionalSelecionado: i.adicionalSelecionado || null,
      complementosSelecionados: i.complementosSelecionados || [],
      tiposExtrasSelecionados: i.tiposExtrasSelecionados || {},
      observacao: i.observacao || "",
      imagem: i.imagem || "",
      produtoId: i.produtoId || i.produto || i._id || "",
      categoriaType: i.categoriaType || i.categoriaTipo || "",
      categoriaNome: i.categoriaNome || i.categoria?.nome || "",
      categoria: i.categoria || null,
      setorImpressao: i.setorImpressao || i.printSector || i.produto?.setorImpressao || "auto",
      imprimeNaCozinha: i.imprimeNaCozinha ?? i.imprimir ?? false,
      cozinha: i.cozinha || null,
    })),
    total: valorTotalNormalizado,
    valorTotal: valorTotalNormalizado,
    criadoEm: p?.criadoEm || p?.createdAt || p?.created_at || p?.dataCriacao,
    updatedAt: p?.updatedAt || p?.updated_at,
  };
}

/* -----------------------------------------------------------
KPI CARD
----------------------------------------------------------- */
const KpiCard = ({ title, value, subtitle = "Atualizado agora", accent = "#087246", icon = null, onClick }) => (
  <Paper
    elevation={3}
    sx={{
      position: "relative",
      borderRadius: 2.75,
      px: { xs: 1.35, sm: 1.55 },
      py: { xs: 1.15, sm: 1.25 },
      overflow: "hidden",
      background: "rgba(255,255,255,0.96)",
      border: "1px solid rgba(148,163,184,0.35)",
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      cursor: onClick ? "pointer" : "default",
      transition: "transform .18s ease, box-shadow .18s ease, border-color .18s ease",
      "&:hover": onClick ? {
        transform: "translateY(-2px)",
        boxShadow: "0 14px 34px rgba(15,23,42,0.14)",
        borderColor: `${accent}55`,
      } : undefined,
      gap: 0.35,
      minHeight: { xs: 82, sm: 88 },
      width: "100%",
      minWidth: 0,
      maxWidth: "100%",
      boxSizing: "border-box",
    }}
    onClick={onClick}
  >
    <Box
      sx={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: 2,
        background: `linear-gradient(90deg, ${accent}, transparent)`,
      }}
    />
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
      <Typography
        variant="caption"
        sx={{
          fontSize: "clamp(0.58rem, 0.72vw, 0.68rem)",
          textTransform: "uppercase",
          letterSpacing: 0.4,
          color: "#6b7280",
          fontWeight: 700,
        }}
      >
        {title}
      </Typography>
      {icon && <Box sx={{ color: accent, display: "flex", opacity: .92 }}>{icon}</Box>}
    </Box>
    <Typography
      sx={{
        fontSize: "clamp(1.08rem, 1.8vw, 1.42rem)",
        fontWeight: 900,
        color: "#0f172a",
        lineHeight: 1.1,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
      title={String(value ?? "")}
    >
      {value}
    </Typography>
    <Typography
      variant="caption"
      sx={{
        color: "#9ca3af",
        mt: 0.05,
        fontSize: "clamp(0.64rem, 0.82vw, 0.74rem)",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        maxWidth: "100%",
      }}
      title={String(subtitle || "")}
    >
      {subtitle}
    </Typography>
  </Paper>
);

/* -----------------------------------------------------------
Pedido Card / Colunas
----------------------------------------------------------- */
const ETAPAS_PEDIDOS = {
  pago: { titulo: "Recebidos", icone: InboxOutlinedIcon, cor: "#9a5b0b", fundo: "#fff6e5", vazio: "Aguardando novos pedidos" },
  em_producao: { titulo: "Produção", icone: RestaurantOutlinedIcon, cor: "#174e8c", fundo: "#eaf3ff", vazio: "Nenhum pedido em preparo" },
  em_entrega: { titulo: "Entrega", icone: LocalShippingOutlinedIcon, cor: "#087246", fundo: "#e7f6ee", vazio: "Nenhum pedido para entrega" },
};

const PedidoCard = ({
  pedido,
  status,
  onAvancar,
  finalizarEntrega,
  onImprimir,
  onImprimirCozinha,
  onOpenDetails,
  onEscolherAvanco,
  onCancelar,
  onContextMenuPedido,
  tempoMedioEntregaMin = 45,
  nowMs,
}) => {
  const [{ isDragging }, dragRef] = useDrag(
    () => ({
      type: ITEM_TYPE,
      item: { id: pedido.id, fromStatus: status },
      collect: (monitor) => ({ isDragging: monitor.isDragging() }),
    }),
    [pedido, status]
  );

  const eta = useMemo(
    () => getPedidoEtaInfo(pedido, tempoMedioEntregaMin, nowMs),
    [pedido, tempoMedioEntregaMin, nowMs]
  );

  const etaUi = useMemo(() => {
    if (!eta?.hasEta) {
      return {
        border: "1px solid rgba(148,163,184,0.35)",
        chipBg: "rgba(2,6,23,0.06)",
        chipColor: "#0f172a",
        label: "—",
      };
    }

    const elapsed = fmtDuration(eta.elapsedSec);

    if (eta.level === "late") {
      return {
        border: "1px solid rgba(239,68,68,0.55)",
        chipBg: "rgba(239,68,68,0.18)",
        chipColor: "#991b1b",
        label: `${elapsed}`,
      };
    }

    if (eta.level === "warn") {
      return {
        border: "1px solid rgba(245,158,11,0.55)",
        chipBg: "rgba(245,158,11,0.20)",
        chipColor: "#92400e",
        label: `${elapsed}`,
      };
    }

    return {
      border: "1px solid rgba(148,163,184,0.35)",
      chipBg: "rgba(2,6,23,0.06)",
      chipColor: "#0f172a",
      label: `${elapsed}`,
    };
  }, [eta]);

  const handleOpen = () => onOpenDetails?.(pedido);
  const statusOriginal = normKey(pedido?.statusOriginal || pedido?.status);
  const entregaAceita = status === "em_entrega" && (statusOriginal === "em_rota" || !!pedido?.aceitoEm);
  const aguardandoEntregador = status === "em_entrega" && statusOriginal === "aguardando_resposta";
  const entregadorNome = getEntregadorNome(pedido);
  const pedidoIfood = isPedidoIfood(pedido);
  const ifoodDeliveryProvider = getIfoodDeliveryProvider(pedido);
  const ifoodReady = !!pedido?.ifoodReadyAt || normKey(pedido?.externalStatus).includes("ready");
  const ofertaExpiraEm = pedido?.ofertaEntrega?.expiraEm
    ? new Date(pedido.ofertaEntrega.expiraEm).getTime()
    : 0;
  const ofertaSegundosRestantes = aguardandoEntregador && ofertaExpiraEm
    ? Math.max(0, Math.ceil((ofertaExpiraEm - Number(nowMs || Date.now())) / 1000))
    : null;

  const podeEnviarEntrega = isPedidoVitrine(pedido);
  const prontoIfood = pedidoIfood &&
    (ifoodDeliveryProvider === "IFOOD" || String(pedido?.externalOrderType || "DELIVERY").toUpperCase() !== "DELIVERY");
  const labelAvancar = status === "pago" ? "Iniciar produção"
    : prontoIfood ? (ifoodReady ? "Pronto informado" : "Marcar pronto")
      : podeEnviarEntrega ? "Enviar para entrega" : "Concluir preparo";
  const entregaIntegrada = pedidoIfood && ifoodDeliveryProvider === "IFOOD";
  const nomeCliente = pedido.cliente || pedido.nome || "Cliente";

  return (
    <Paper
      ref={dragRef}
      component="article"
      elevation={0}
      onClick={handleOpen}
      onContextMenu={(event) => {
        if (!onContextMenuPedido) return;
        event.preventDefault();
        event.stopPropagation();
        onContextMenuPedido(event, pedido);
      }}
      sx={{
        borderRadius: 2.5,
        p: 1.5,
        backgroundColor: "#fff",
        border: "1px solid #dce6ec",
        borderLeftWidth: 3,
        borderLeftColor: eta.level === "late" ? "#b91c1c" : ETAPAS_PEDIDOS[status].cor,
        boxShadow: isDragging ? "0 0 0 2px #2563eb" : "0 2px 6px rgba(15,23,42,0.05)",
        opacity: isDragging ? 0.7 : 1,
        cursor: "pointer",
        "&:hover": {
          borderColor: "#7fa3b8",
          borderLeftColor: eta.level === "late" ? "#b91c1c" : ETAPAS_PEDIDOS[status].cor,
        },
      }}
    >
      <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={1.25} mb={0.75}>
        <Box sx={{ minWidth: 0 }}>
          <ButtonBase
            aria-label={`Abrir detalhes de ${pedido.nome || "pedido"} de ${nomeCliente}`}
            onClick={(event) => { event.stopPropagation(); handleOpen(); }}
            sx={{ display: "block", maxWidth: "100%", textAlign: "left", borderRadius: 0.5,
              "&.Mui-focusVisible": { outline: "2px solid #087246", outlineOffset: 2 } }}
          >
            <Typography component="span" display="block" noWrap title={nomeCliente} sx={{ fontWeight: 800, color: "#102a43" }}>
              {nomeCliente}
            </Typography>
          </ButtonBase>
          {pedido.nome && pedido.nome !== nomeCliente && (
            <Typography variant="caption" display="block" sx={{ color: "#506579", fontWeight: 700 }} noWrap>
              {pedido.nome}
            </Typography>
          )}
          <Typography variant="caption" sx={{ color: "#506579", display: "block", mt: 0.25 }} noWrap>
            {getFormaPagamentoLabel(pedido)}{getVendedorNome(pedido) ? ` • ${getVendedorNome(pedido)}` : ""}
          </Typography>
          {pedidoIfood && (
            <Stack direction="row" spacing={0.6} sx={{ mt: 0.55, flexWrap: "wrap" }}>
              <Chip size="small" label="iFood" sx={{ height: 20, bgcolor: "#ea1d2c", color: "white", fontWeight: 950, fontSize: "0.68rem" }} />
              <Chip
                size="small"
                label={ifoodDeliveryProvider === "IFOOD" ? "Entrega iFood" : ifoodDeliveryProvider === "MERCHANT" ? "Entrega da loja" : String(pedido?.externalOrderType || "Pedido iFood")}
                sx={{ height: 20, bgcolor: "rgba(234,29,44,.09)", color: "#b91c1c", fontWeight: 850, fontSize: "0.65rem" }}
              />
              {ifoodReady && <Chip size="small" label="Pronto avisado" color="success" sx={{ height: 20, fontWeight: 850, fontSize: "0.65rem" }} />}
              {String(pedido?.externalOrderTiming || "").toUpperCase() === "SCHEDULED" && <Chip size="small" label={`Agendado${pedido?.scheduledTo ? ` ${new Date(pedido.scheduledTo).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}`} color="warning" sx={{ height: 20, fontWeight: 850, fontSize: "0.65rem" }} />}
              {pedido?.ifoodCancellationStatus === "solicitado" && <Chip size="small" label="Cancelamento em análise" color="warning" sx={{ height: 20, fontWeight: 850, fontSize: "0.65rem" }} />}
            </Stack>
          )}
        </Box>

        <Box
          textAlign="right"
          sx={{
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 0.6,
          }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 800, color: "#102a43", lineHeight: 1.25, whiteSpace: "nowrap" }}>
            {formatBRL(pedido.total || 0)}
          </Typography>

          <Chip
            size="small"
            icon={<AccessTimeIcon sx={{ fontSize: 14 }} />}
            label={eta.level === "late" ? `Atrasado · ${etaUi.label}` : etaUi.label}
            title="Tempo decorrido do pedido"
            sx={{
              height: 20,
              fontSize: "0.7rem",
              borderRadius: 999,
              bgcolor: etaUi.chipBg,
              color: etaUi.chipColor,
              fontWeight: 900,
              border: etaUi.border,
            }}
          />

        </Box>
      </Box>

      {status === "em_entrega" && (
        <Box sx={{ mb: 0.7, display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
            <Chip
              size="small"
              icon={entregaAceita ? <CheckCircleIcon sx={{ fontSize: 14 }} /> : undefined}
              label={entregaIntegrada ? "Entrega pelo iFood" : entregaAceita ? "Motorista confirmou" : aguardandoEntregador ? `Aguardando aceite${ofertaSegundosRestantes != null ? ` · ${ofertaSegundosRestantes}s` : ""}` : "Sem motorista"}
              onClick={(e) => e.stopPropagation()}
              sx={{
                height: 20,
                fontSize: "0.68rem",
                borderRadius: 999,
                bgcolor: entregaAceita ? "rgba(34,197,94,0.14)" : "rgba(249,115,22,0.14)",
                color: entregaAceita ? "#15803d" : "#9a3412",
                fontWeight: 900,
              }}
            />
          {entregadorNome && <Typography variant="caption" sx={{ color: "#506579" }}>{entregadorNome}</Typography>}
        </Box>
      )}

      {pedido.enderecoCliente && (
        <Typography
          variant="caption"
          sx={{ color: "#6b7280", display: "block", mb: 0.6 }}
          noWrap
          title={pedido.enderecoCliente}
        >
          {pedido.enderecoCliente}
        </Typography>
      )}

      {(pedido.itens || []).length > 0 && (
        <Box sx={{ mt: 0.75, px: 1, py: 0.85, bgcolor: "#f3f6f9", borderRadius: 1.5, display: "flex", flexDirection: "column", gap: 0.35 }}>
          {pedido.itens.slice(0, 4).map((i, idx) => {
            const lineTotal = getItemTotal(i);
            return (
              <Box key={idx} sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                <Typography
                  variant="caption"
                  sx={{ color: "#334e68", fontWeight: 650, minWidth: 0 }}
                  noWrap
                  title={i.nome}
                >
                  {Math.max(1, Number(i.quantidade || 1))}x {i.nome}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ color: "#334e68", fontWeight: 700, whiteSpace: "nowrap" }}
                >
                  {formatBRL(lineTotal)}
                </Typography>
              </Box>
            );
          })}

          {pedido.itens.length > 4 && (
            <Button size="small" onClick={(event) => { event.stopPropagation(); handleOpen(); }}
              sx={{ alignSelf: "flex-start", p: 0, textTransform: "none", color: "#174e8c" }}>
              Ver todos os {pedido.itens.length} itens
            </Button>
          )}
        </Box>
      )}

      <Box mt={1.25} display="flex" gap={0.75} alignItems="center" flexWrap="wrap"
        sx={{ "& .MuiButton-root": { minHeight: 32, textTransform: "none", fontWeight: 700 } }}>
        <Box display="flex" gap={0.5} sx={{ flexWrap: "wrap", alignItems: "center" }}>
          {onImprimir && (
            <Tooltip title="Imprimir pedido">
              <IconButton size="small" aria-label="Imprimir pedido" onClick={(event) => {
                event.stopPropagation();
                onImprimir(pedido);
              }}>
                <PrintIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          {status === "em_producao" && onImprimirCozinha && (
            <Tooltip title="Imprimir para a cozinha">
              <IconButton size="small" aria-label="Imprimir para a cozinha" onClick={(event) => {
                event.stopPropagation();
                onImprimirCozinha(pedido);
              }}>
                <RestaurantOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          {status === "em_entrega" && onContextMenuPedido && !entregaIntegrada && (
            <Tooltip title="Escolher motorista">
              <IconButton size="small" aria-label="Escolher motorista" onClick={(event) => {
                event.stopPropagation();
                onContextMenuPedido(event, pedido);
              }}>
                <AssignmentIndIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          {status === "pago" && onCancelar && (
            <Button size="small" color="error" onClick={(event) => {
              event.stopPropagation();
              onCancelar(pedido);
            }}>
              Recusar
            </Button>
          )}
        </Box>

        {onAvancar && status !== "em_entrega" && (
          <Button
            size="small"
            variant="contained"
            disableElevation
            disabled={status === "em_producao" && prontoIfood && ifoodReady}
            endIcon={<ArrowForwardRoundedIcon />}
            sx={{ ml: "auto", bgcolor: ETAPAS_PEDIDOS[status].cor }}
            onClick={(event) => {
              event.stopPropagation();
              if (status === "em_producao" && !prontoIfood && !podeEnviarEntrega && onEscolherAvanco) {
                onEscolherAvanco(pedido);
              } else {
                onAvancar(pedido);
              }
            }}
          >
            {labelAvancar}
          </Button>
        )}
        {finalizarEntrega && status === "em_entrega" && !entregaIntegrada && (
          <Button size="small" variant="contained" color="success" disableElevation
            endIcon={<CheckCircleIcon />} sx={{ ml: "auto" }}
            onClick={(event) => {
              event.stopPropagation();
              finalizarEntrega(pedido);
            }}>
            Finalizar entrega
          </Button>
        )}
      </Box>
    </Paper>
  );
};

const ColunaPedidos = ({
  status,
  pedidos,
  onDrop,
  onAvancar,
  finalizarEntrega,
  disableDrop,
  loading,
  onImprimir,
  onImprimirCozinha,
  onOpenDetails,
  onEscolherAvanco,
  onContextMenuPedido,
  onCancelar,
  tempoMedioEntregaMin,
  nowMs,
  somenteAtrasados,
}) => {
  const [{ isOver, canDrop }, dropRef] = useDrop(
    () => ({
      accept: ITEM_TYPE,
      canDrop: (item) => !disableDrop && item.fromStatus !== status,
      drop: (item) => {
        if (!disableDrop && item?.id) onDrop(item.id, status);
      },
      collect: (monitor) => ({ isOver: monitor.isOver(), canDrop: monitor.canDrop() }),
    }),
    [status, disableDrop, onDrop]
  );

  const highlight = isOver && canDrop;
  const { titulo, icone: Icone, cor, fundo, vazio } = ETAPAS_PEDIDOS[status];

  return (
    <Paper
      ref={dropRef}
      component="section"
      aria-labelledby={`fila-${status}`}
      elevation={0}
      sx={{
        borderRadius: 3,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        border: "1px solid #d8e3eb",
        borderTop: `4px solid ${cor}`,
        outline: highlight ? `2px solid ${cor}` : undefined,
        backgroundColor: highlight ? fundo : "#edf2f6",
        minWidth: 0,
      }}
    >
      <Box
        sx={{
          px: 1.5,
          py: 1.2,
          bgcolor: fundo,
          borderBottom: "1px solid #dbe5eb",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1} sx={{ color: cor }}>
          <Icone fontSize="small" aria-hidden="true" />
          <Typography id={`fila-${status}`} component="h2" variant="subtitle1" fontWeight={800}>
            {titulo}
          </Typography>
        </Stack>

        <Chip
          size="small"
          label={`${pedidos.length} pedido${pedidos.length !== 1 ? "s" : ""}`}
          sx={{
            borderRadius: 999,
            fontSize: "0.7rem",
            bgcolor: "#fff",
            color: cor,
            fontWeight: 800,
          }}
        />
      </Box>

      <Box
        sx={{
          p: 1.15,
          display: "flex",
          flexDirection: "column",
          gap: 1,
          minHeight: { xs: 0, lg: 240 },
          overflowY: { xs: "visible", lg: "auto" },
          maxHeight: { xs: "none", lg: "clamp(340px, calc(100dvh - 340px), 920px)" },
          "&::-webkit-scrollbar": { width: 9 },
          "&::-webkit-scrollbar-thumb": { background: "#9aafbe", borderRadius: 999, border: "2px solid #edf2f6" },
        }}
      >
        {loading && (
          <Box sx={{ py: 2, display: "flex", justifyContent: "center" }}>
            <CircularProgress size={22} />
          </Box>
        )}

        {!loading && pedidos.length === 0 && (
          <Stack alignItems="center" spacing={1} sx={{
            px: 1.5, py: 3.5, textAlign: "center", color: "#506579",
            border: "1px dashed #bdcdd8", borderRadius: 2,
          }}>
            <Icone aria-hidden="true" sx={{ color: cor }} />
            <Typography variant="body2">{somenteAtrasados ? "Nenhum pedido atrasado nesta etapa" : vazio}</Typography>
          </Stack>
        )}

        {!loading &&
          pedidos.map((p) => (
            <PedidoCard
              key={p.id}
              pedido={p}
              status={status}
              onAvancar={onAvancar}
              finalizarEntrega={finalizarEntrega}
              onImprimir={onImprimir}
              onImprimirCozinha={onImprimirCozinha}
              onOpenDetails={onOpenDetails}
              onEscolherAvanco={onEscolherAvanco}
              onContextMenuPedido={onContextMenuPedido}
              onCancelar={onCancelar}
              tempoMedioEntregaMin={tempoMedioEntregaMin}
              nowMs={nowMs}
            />
          ))}
      </Box>
    </Paper>
  );
};

function OrderJourney({ status }) {
  const steps = [
    { id: "pago", label: "Recebido" },
    { id: "em_producao", label: "Produção" },
    { id: "em_entrega", label: "Saída" },
    { id: "entregue", label: "Concluído" },
  ];
  const current = Math.max(0, steps.findIndex((step) => step.id === status));

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 1.35,
        mb: 1.2,
        borderRadius: 3,
        bgcolor: "rgba(255,255,255,.92)",
        border: "1px solid rgba(148,163,184,.28)",
      }}
    >
      <Typography sx={{ color: "#64748b", fontSize: 10.8, fontWeight: 850, mb: 1 }}>JORNADA DO PEDIDO</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 0.5 }}>
        {steps.map((step, index) => {
          const completed = index <= current;
          const active = index === current;
          return (
            <Box key={step.id} sx={{ position: "relative", textAlign: "center" }}>
              {index < steps.length - 1 && (
                <Box
                  sx={{
                    position: "absolute",
                    height: 3,
                    top: 13,
                    left: "50%",
                    right: "-50%",
                    bgcolor: index < current ? "#22c55e" : "#e2e8f0",
                  }}
                />
              )}
              <Box
                sx={{
                  position: "relative",
                  zIndex: 1,
                  width: 28,
                  height: 28,
                  mx: "auto",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  bgcolor: completed ? active ? "#2563eb" : "#22c55e" : "#e8edf4",
                  color: completed ? "#fff" : "#94a3b8",
                  boxShadow: active ? "0 0 0 5px rgba(37,99,235,.1)" : "none",
                }}
              >
                {completed && !active ? <CheckCircleIcon sx={{ fontSize: 17 }} /> : index + 1}
              </Box>
              <Typography sx={{ mt: 0.7, color: active ? "#1d4ed8" : completed ? "#166534" : "#94a3b8", fontSize: 10.5, fontWeight: active ? 950 : 800 }}>
                {step.label}
              </Typography>
            </Box>
          );
        })}
      </Box>
    </Paper>
  );
}

/* -----------------------------------------------------------
Modal detalhes
----------------------------------------------------------- */
function ModalDetalhesPedido({
  open,
  onClose,
  pedido,
  onImprimir,
  onImprimirCozinha,
  onAvancar,
  onFinalizar,
  onAtualizarRastreio,
  tempoMedioEntregaMin = 45,
  nowMs,
}) {
  if (!pedido) return null;

  const statusLabelMap = {
    pago: "Recebido",
    em_producao: "Em produção",
    em_entrega: "Em entrega",
    entregue: "Entregue",
  };

  const statusColorMap = {
    pago: "#0f766e",
    em_producao: "#2563eb",
    em_entrega: "#ea580c",
    entregue: "#16a34a",
  };

  const total = Number(pedido?.total || 0);
  const pedidoIfood = isPedidoIfood(pedido);
  const ifoodDeliveryProvider = getIfoodDeliveryProvider(pedido);

  const eta = useMemo(
    () => getPedidoEtaInfo(pedido, tempoMedioEntregaMin, nowMs),
    [pedido, tempoMedioEntregaMin, nowMs]
  );

  const etaUi = useMemo(() => {
    if (!eta?.hasEta) {
      return {
        border: "1px solid rgba(148,163,184,0.35)",
        chipBg: "rgba(2,6,23,0.06)",
        chipColor: "#0f172a",
        label: "—",
        sub: "",
      };
    }

    const elapsed = fmtDuration(eta.elapsedSec);
    const absRem = fmtMMSS(Math.abs(eta.remainingSec));
    const sub = eta.remainingSec >= 0 ? `resta ${absRem}` : `atraso ${absRem}`;

    if (eta.level === "late") {
      return {
        border: "1px solid rgba(239,68,68,0.55)",
        chipBg: "rgba(239,68,68,0.18)",
        chipColor: "#991b1b",
        label: `${elapsed}`,
        sub,
      };
    }

    if (eta.level === "warn") {
      return {
        border: "1px solid rgba(245,158,11,0.55)",
        chipBg: "rgba(245,158,11,0.20)",
        chipColor: "#92400e",
        label: `${elapsed}`,
        sub,
      };
    }

    return {
      border: "1px solid rgba(148,163,184,0.35)",
      chipBg: "rgba(2,6,23,0.06)",
      chipColor: "#0f172a",
      label: `${elapsed}`,
      sub,
    };
  }, [eta]);

  const btnIconFixSx = {
    fontWeight: 950,
    borderRadius: 2.2,
    textTransform: "none",
    px: 1.4,
    minHeight: 40,
    "& .MuiButton-startIcon": { mr: 0.9, ml: -0.2 },
    "& .MuiSvgIcon-root": { fontSize: 18 },
  };

  const closeIfBackdropOk = (_, reason) => {
    if (reason === "backdropClick") return;
    onClose?.();
  };

  const podeEnviarEntrega = isPedidoVitrine(pedido);

  const labelAvancar = useMemo(() => {
    if (pedido?.status === "pago") return "Enviar p/ produção";
    if (pedido?.status === "em_producao") return podeEnviarEntrega ? "Enviar p/ entrega" : "Escolher saída";
    return "Avançar";
  }, [pedido?.status, podeEnviarEntrega]);

  return (
    <Dialog
      open={open}
      onClose={closeIfBackdropOk}
      fullWidth
      maxWidth="sm"
      scroll="paper"
      PaperProps={{
        sx: { borderRadius: 3, overflow: "hidden", maxHeight: "78vh" },
      }}
    >
      <DialogTitle
        sx={{
          py: 1.4,
          px: 1.8,
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 1,
          bgcolor: "rgba(255,255,255,0.98)",
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography fontWeight={950} sx={{ lineHeight: 1.1 }} noWrap>
            {pedido?.nome || `Pedido #${pedidoCode(pedido)}`}
          </Typography>

          <Box sx={{ display: "flex", gap: 0.8, flexWrap: "wrap", mt: 0.9, alignItems: "center" }}>
            <Chip
              size="small"
              icon={<AccessTimeIcon sx={{ fontSize: 14 }} />}
              label={etaUi.label}
              onClick={(e) => e.stopPropagation()}
              sx={{
                height: 20,
                fontSize: "0.7rem",
                borderRadius: 999,
                bgcolor: etaUi.chipBg,
                color: etaUi.chipColor,
                fontWeight: 900,
                border: etaUi.border,
              }}
            />

            {pedidoIfood && <Chip size="small" label="iFood" sx={{ borderRadius: 999, height: 24, fontWeight: 950, bgcolor: "#ea1d2c", color: "#fff" }} />}
            {pedidoIfood && <Chip size="small" label={ifoodDeliveryProvider === "IFOOD" ? "Entrega integrada iFood" : ifoodDeliveryProvider === "MERCHANT" ? "Entrega própria" : pedido?.externalOrderType || "Canal iFood"} sx={{ borderRadius: 999, height: 24, fontWeight: 900, bgcolor: "rgba(234,29,44,.09)", color: "#b91c1c" }} />}

            {eta?.hasEta && etaUi.sub ? (
              <Typography
                variant="caption"
                sx={{ color: etaUi.chipColor, fontWeight: 900, whiteSpace: "nowrap" }}
              >
                {etaUi.sub}
              </Typography>
            ) : null}

            <Chip
              size="small"
              label={`Total: ${formatBRL(total)}`}
              sx={{
                borderRadius: 999,
                fontWeight: 900,
                bgcolor: "rgba(2,6,23,0.06)",
                height: 24,
              }}
            />

            <Chip
              size="small"
              label={`Pagamento: ${getFormaPagamentoLabel(pedido)}`}
              sx={{
                borderRadius: 999,
                fontWeight: 900,
                bgcolor: "rgba(34,197,94,0.12)",
                color: "#166534",
                height: 24,
              }}
            />

            {getVendedorNome(pedido) ? (
              <Chip
                size="small"
                label={`Vendedor: ${getVendedorNome(pedido)}`}
                sx={{
                  borderRadius: 999,
                  fontWeight: 900,
                  bgcolor: "rgba(59,130,246,0.10)",
                  color: "#1d4ed8",
                  height: 24,
                }}
              />
            ) : null}

            <Chip
              size="small"
              label={statusLabelMap[pedido?.status] || String(pedido?.status || "—")}
              sx={{
                borderRadius: 999,
                height: 24,
                fontWeight: 900,
                bgcolor: `${statusColorMap[pedido?.status] || "#6b7280"}15`,
                color: statusColorMap[pedido?.status] || "#374151",
              }}
            />

            {!!pedido?.telefone && (
              <Chip
                size="small"
                label={onlyDigits(pedido.telefone)}
                sx={{
                  borderRadius: 999,
                  fontWeight: 900,
                  bgcolor: "rgba(2,6,23,0.06)",
                  height: 24,
                }}
              />
            )}
          </Box>
        </Box>

        <IconButton onClick={onClose} size="small" sx={{ mt: -0.2 }}>
          ✕
        </IconButton>
      </DialogTitle>

      <Divider />

      <DialogContent
        dividers
        sx={{
          px: 1.6,
          py: 1.5,
          bgcolor: "rgba(2,6,23,0.02)",
        }}
      >
        <OrderJourney status={pedido?.status} />

        {pedidoIfood && (
          <Alert severity={ifoodDeliveryProvider === "IFOOD" ? "info" : "warning"} sx={{ mb: 1.2, borderRadius: 3 }}>
            <Typography sx={{ fontWeight: 950, fontSize: 13 }}>
              {ifoodDeliveryProvider === "IFOOD" ? "Entrega feita pelo iFood" : ifoodDeliveryProvider === "MERCHANT" ? "Entrega feita pelo restaurante" : "Pedido recebido pelo iFood"}
            </Typography>
            <Typography sx={{ fontSize: 12, mt: 0.3 }}>
              {ifoodDeliveryProvider === "IFOOD"
                ? "Ao finalizar o preparo, informe que está pronto e aguarde o entregador iFood. Não acione motorista MOVYO."
                : "Escolha um motorista MOVYO. Quando ele aceitar, o despacho será sincronizado com o iFood."}
            </Typography>
            {String(pedido?.externalOrderTiming || "").toUpperCase() === "SCHEDULED" && pedido?.scheduledTo && (
              <Typography sx={{ fontSize: 12, mt: 0.5, fontWeight: 900 }}>Agendado para {new Date(pedido.scheduledTo).toLocaleString("pt-BR")}</Typography>
            )}
            {(pedido?.pickupCode || pedido?.deliveryLocalizer || pedido?.deliveryObservations || pedido?.ifoodDriver?.name || pedido?.ifoodDriver?.driverName) && (
              <Stack spacing={0.25} sx={{ mt: 0.8 }}>
                {pedido?.pickupCode && <Typography sx={{ fontSize: 12 }}><strong>Código de coleta:</strong> {pedido.pickupCode}</Typography>}
                {pedido?.deliveryLocalizer && <Typography sx={{ fontSize: 12 }}><strong>Localizador:</strong> {pedido.deliveryLocalizer}</Typography>}
                {pedido?.deliveryObservations && <Typography sx={{ fontSize: 12 }}><strong>Observações de entrega:</strong> {pedido.deliveryObservations}</Typography>}
                {(pedido?.ifoodDriver?.name || pedido?.ifoodDriver?.driverName) && <Typography sx={{ fontSize: 12 }}><strong>Entregador iFood:</strong> {pedido.ifoodDriver.name || pedido.ifoodDriver.driverName}</Typography>}
              </Stack>
            )}
          </Alert>
        )}

        <Paper
          variant="outlined"
          sx={{
            borderRadius: 3,
            p: 1.4,
            mb: 1.2,
            bgcolor: "rgba(255,255,255,0.92)",
            border: "1px solid rgba(148,163,184,0.35)",
          }}
        >
          <Typography fontWeight={950} sx={{ mb: 0.6 }}>
            Cliente
          </Typography>

          <Typography fontWeight={900} sx={{ color: "#0f172a", lineHeight: 1.15 }}>
            {pedido?.cliente || "—"}
          </Typography>

          <Typography
            variant="caption"
            sx={{
              color: "#64748b",
              mt: 0.35,
              display: "block",
              whiteSpace: "normal",
              wordBreak: "break-word",
              lineHeight: 1.35,
            }}
          >
            {[
              pedido?.enderecoCliente,
              pedido?.residenciaNumero ? `Nº ${pedido?.residenciaNumero}` : "",
              pedido?.residenciaBairro ? `Bairro ${pedido?.residenciaBairro}` : "",
              pedido?.residenciaReferencia ? `Ref: ${pedido?.residenciaReferencia}` : "",
            ]
              .filter(Boolean)
              .join(" • ") || "—"}
          </Typography>
        </Paper>

        {(pedido?.ofertaEntrega || pedido?.comprovanteEntrega || pedido?.ocorrenciasEntrega?.length > 0) && (
          <Paper
            variant="outlined"
            sx={{ borderRadius: 2, p: 1.4, mb: 1.2, bgcolor: "#f8fafc", border: "1px solid #cbd5e1" }}
          >
            <Typography fontWeight={950} sx={{ mb: 0.8 }}>Operacao da entrega</Typography>
            {pedido?.ofertaEntrega && (
              <Typography variant="body2" sx={{ color: "#475569", mb: 0.4 }}>
                Oferta: {String(pedido.ofertaEntrega.status || "-").replace(/_/g, " ")}
                {pedido.ofertaEntrega.segundosResposta != null ? ` - resposta em ${pedido.ofertaEntrega.segundosResposta}s` : ""}
                {pedido.ofertaEntrega.motivo ? ` - ${String(pedido.ofertaEntrega.motivo).replace(/_/g, " ")}` : ""}
              </Typography>
            )}
            {pedido?.comprovanteEntrega?.status === "validado" && (
              <Box sx={{ mt: 0.7 }}>
                <Typography variant="body2" sx={{ color: "#15803d", fontWeight: 800, mb: 0.6 }}>
                  Comprovante: {String(pedido.comprovanteEntrega.tipo || "validado").replace(/_/g, " ")}
                </Typography>
                {pedido.comprovanteEntrega.fotoUrl && (
                  <Box
                    component="img"
                    src={`${API_URL}${pedido.comprovanteEntrega.fotoUrl}`}
                    alt="Comprovante fotografico da entrega"
                    sx={{ display: "block", width: "100%", maxWidth: 360, aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 1, border: "1px solid #cbd5e1" }}
                  />
                )}
                {pedido.comprovanteEntrega.assinatura?.paths?.length > 0 && (
                  <Box
                    component="svg"
                    viewBox={`0 0 ${pedido.comprovanteEntrega.assinatura.width || 320} ${pedido.comprovanteEntrega.assinatura.height || 180}`}
                    sx={{ display: "block", width: "100%", maxWidth: 360, height: 180, bgcolor: "#fff", border: "1px solid #cbd5e1" }}
                  >
                    {pedido.comprovanteEntrega.assinatura.paths.map((path, index) => (
                      <polyline
                        key={index}
                        points={(path || []).map((point) => `${point.x},${point.y}`).join(" ")}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                  </Box>
                )}
              </Box>
            )}
            {(pedido?.ocorrenciasEntrega || []).map((item, index) => (
              <Typography key={index} variant="body2" sx={{ color: "#b45309" }}>
                Ocorrencia: {String(item?.tipo || "outro").replace(/_/g, " ")}{item?.descricao ? ` - ${item.descricao}` : ""}
              </Typography>
            ))}
          </Paper>
        )}

        <Paper
          variant="outlined"
          sx={{
            borderRadius: 3,
            p: 1.4,
            bgcolor: "rgba(255,255,255,0.92)",
            border: "1px solid rgba(148,163,184,0.35)",
          }}
        >
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}>
            <Typography fontWeight={950}>Itens</Typography>
            <Chip
              size="small"
              label={pedido?.itens?.length || 0}
              sx={{ borderRadius: 999, fontWeight: 950, bgcolor: "rgba(2,6,23,0.06)" }}
            />
          </Box>

          <Stack spacing={1}>
            {(pedido?.itens || []).map((it, idx) => {
              const qtd = Math.max(1, Number(it?.quantidade || 1));
              const lineTotal = getItemTotal(it);

              return (
                <Paper
                  key={idx}
                  variant="outlined"
                  sx={{
                    borderRadius: 2.6,
                    p: 1.2,
                    border: "1px solid rgba(148,163,184,0.35)",
                    bgcolor: "#fff",
                  }}
                >
                  <Box sx={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 1.2 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography fontWeight={950} sx={{ lineHeight: 1.15, whiteSpace: "normal" }}>
                        {qtd}x {it?.nome || "Item"}
                      </Typography>

                      {!!safeText(it?.observacao) && (
                        <Box
                          sx={{
                            mt: 0.55,
                            px: 1,
                            py: 0.7,
                            borderRadius: 2,
                            bgcolor: "#fff7ed",
                            border: "1px solid #fed7aa",
                          }}
                        >
                          <Typography
                            variant="caption"
                            sx={{
                              color: "#7c2d12",
                              fontWeight: 900,
                              whiteSpace: "normal",
                              wordBreak: "break-word",
                            }}
                          >
                            Obs: {safeText(it.observacao)}
                          </Typography>
                        </Box>
                      )}
                    </Box>

                    <Typography fontWeight={950} sx={{ whiteSpace: "nowrap", color: "#0f172a" }}>
                      {formatBRL(lineTotal)}
                    </Typography>
                  </Box>
                </Paper>
              );
            })}
          </Stack>
        </Paper>
      </DialogContent>

      <DialogActions
        sx={{
          px: 1.6,
          py: 1.3,
          bgcolor: "rgba(255,255,255,0.98)",
          borderTop: "1px solid rgba(148,163,184,0.35)",
          gap: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
        }}
      >
        <Button onClick={onClose} variant="outlined" sx={{ ...btnIconFixSx, px: 1.2 }}>
          Fechar
        </Button>

        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1}
          sx={{ alignItems: "stretch", width: { xs: "100%", sm: "auto" } }}
        >
          {!!onImprimirCozinha && (
            <Button
              onClick={() => onImprimirCozinha(pedido)}
              variant="outlined"
              startIcon={<PrintIcon />}
              sx={btnIconFixSx}
              fullWidth
            >
              Imprimir cozinha
            </Button>
          )}

          {!!onImprimir && (
            <Button
              onClick={() => onImprimir(pedido)}
              variant="outlined"
              startIcon={<PrintIcon />}
              sx={btnIconFixSx}
              fullWidth
            >
              Imprimir balcão
            </Button>
          )}

          {!!onAtualizarRastreio && pedidoIfood && ifoodDeliveryProvider === "IFOOD" && pedido?.status === "em_entrega" && (
            <Button onClick={() => onAtualizarRastreio(pedido)} variant="outlined" fullWidth>
              Atualizar rastreio iFood
            </Button>
          )}

          {!!onAvancar && pedido?.status !== "entregue" && (
            <Button
              onClick={() => onAvancar(pedido)}
              variant="contained"
              sx={{
                ...btnIconFixSx,
                background: "#2563eb",
                "&:hover": { background: "#1d4ed8" },
              }}
              fullWidth
            >
              {labelAvancar}
            </Button>
          )}

          {!!onFinalizar && pedido?.status === "em_entrega" && !(pedidoIfood && ifoodDeliveryProvider === "IFOOD") && (
            <Button
              onClick={() => onFinalizar(pedido)}
              variant="contained"
              color="success"
              sx={{ ...btnIconFixSx }}
              fullWidth
            >
              Finalizar
            </Button>
          )}
        </Stack>
      </DialogActions>
    </Dialog>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const { pedidos, setPedidos } = usePedidos();

  const [stats, setStats] = useState([
    { title: "Pedidos Hoje", value: 0, accent: "#087246" },
    { title: "Motoqueiros Online", value: 0, accent: "#6366f1" },
    { title: "Concluídos Hoje", value: 0, accent: "#22c55e" },
    { title: "Total de Ontem", value: 0, accent: "#f97316" },
  ]);

  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [homeResumoOpen, setHomeResumoOpen] = useState(() => localStorage.getItem("homeResumoOpen") !== "false");

  const [botAtivado, setBotAtivado] = useState(false);
  const [botConectado, setBotConectado] = useState(false);
  const [botEstado, setBotEstado] = useState("close");
  const [botTemQr, setBotTemQr] = useState(false);
  const [botQrOpen, setBotQrOpen] = useState(false);
  const [botQr, setBotQr] = useState("");
  const [botQrLoading, setBotQrLoading] = useState(false);
  const [botQrMessage, setBotQrMessage] = useState("");
  const [ifoodCancel, setIfoodCancel] = useState({ open: false, pedido: null, reasons: [], reasonCode: "", loading: false });

  const [nomeRestaurante, setNomeRestaurante] = useState("");
  const [restauranteId, setRestauranteId] = useState("");
  const [caixaAberto, setCaixaAberto] = useState(false);
  const [caixaAtual, setCaixaAtual] = useState(null);
  const [logoUrl, setLogoUrl] = useState("");
  const logoLocal = useCatalogImage(restauranteId, logoUrl);
  const [restauranteDados, setRestauranteDados] = useState({});

  const [autoImprimir, setAutoImprimir] = useState(() => localStorage.getItem("autoImprimir") === "true");
  const [pedidoDetalheOpen, setPedidoDetalheOpen] = useState(false);
  const [pedidoDetalhe, setPedidoDetalhe] = useState(null);

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [somenteAtrasados, setSomenteAtrasados] = useState(false);
  const [tempoMedioEntregaMin, setTempoMedioEntregaMin] = useState(45);
  const [maxPedidosPorEntregador, setMaxPedidosPorEntregador] = useState(3);
  const [entregadores, setEntregadores] = useState([]);
  const [entregadoresOnline, setEntregadoresOnline] = useState([]);
  const [assignMenu, setAssignMenu] = useState({ anchorPosition: null, pedido: null });

  // ✅ agora só controlamos open/close aqui (o resto está no componente separado)
  const [modalBalcaoOpen, setModalBalcaoOpen] = useState(false);
  const [avancoDialogOpen, setAvancoDialogOpen] = useState(false);
  const [pedidoAvanco, setPedidoAvanco] = useState(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [celebratedMilestone, setCelebratedMilestone] = useState(null);
  const closeMilestoneCelebration = useCallback(() => setCelebratedMilestone(null), []);

  const triggerOrderMilestoneCelebration = useCallback((pedido, restauranteIdOverride = "") => {
    const sequence = getOrderSequenceMilestone(pedido);
    if (!sequence) return false;

    const rid = String(restauranteIdOverride || restauranteIdRef.current || "").trim();
    if (!rid) return false;
    const storageKey = `movyo:order-sequence-milestone:${rid}:${sequence.prefix}:${sequence.number}`;
    if (localStorage.getItem(storageKey) === "shown") return false;

    localStorage.setItem(storageKey, "shown");
    setCelebratedMilestone(sequence.number);
    window.electron?.notificarComemoracao?.({ milestone: sequence.number });
    return true;
  }, []);

  useEffect(() => {
    const executarAtalho = (action) => {
      const target = document.activeElement;
      const typing = target?.matches?.("input, textarea, select, [contenteditable='true']");
      if (typing) return;
      if (action === "novo-pedido") {
        if (caixaAberto) setModalBalcaoOpen(true);
        else {
          setSnackbar({ open: true, message: "Abra o caixa antes de criar um pedido de balcão.", severity: "warning" });
          navigate("/caixa");
        }
      } else if (action === "caixa") {
        navigate("/caixa");
      } else if (action === "impressao") {
        navigate("/configuracoes", { state: { tab: 4 } });
      } else if (action === "diagnostico") {
        navigate("/diagnostico");
      }
    };
    const unsubscribe = window.electron?.onAtalhoOperacao?.(executarAtalho);
    return () => unsubscribe?.();
  }, [caixaAberto, navigate]);

  useEffect(() => {
    const onKeyDown = (event) => {
      const target = event.target;
      const typing = target?.matches?.("input, textarea, select, [contenteditable='true']");
      if (typing) return;

      const key = String(event.key || "").toLowerCase();
      if (event.altKey && key === "n") {
        event.preventDefault();
        if (caixaAberto) setModalBalcaoOpen(true);
        else {
          setSnackbar({ open: true, message: "Abra o caixa antes de criar um pedido de balcão.", severity: "warning" });
          navigate("/caixa");
        }
      } else if (event.altKey && key === "c") {
        event.preventDefault();
        navigate("/caixa");
      } else if (event.altKey && key === "i") {
        event.preventDefault();
        navigate("/configuracoes", { state: { tab: 4 } });
      } else if (event.altKey && key === "d") {
        event.preventDefault();
        navigate("/diagnostico");
      } else if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (event.key === "Escape" && shortcutsOpen) {
        setShortcutsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [caixaAberto, navigate, shortcutsOpen]);

  const licenseInfo = useMemo(
    () => getLicenseInfo(restauranteDados, new Date(nowTick)),
    [restauranteDados, nowTick]
  );
  const canWhatsappBot = useMemo(() => hasPlanFeature(restauranteDados, "whatsappBot"), [restauranteDados]);
  const canDeliveryManagement = useMemo(() => hasPlanFeature(restauranteDados, "deliveryManagement"), [restauranteDados]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const handleImprimirCozinha = useCallback(
    async (pedido) => {
      try {
        setSnackbar({ open: true, message: "Enviando via da cozinha...", severity: "info" });
        await enviarParaImpressaoCozinha(pedido, {
          restauranteId,
          nomeRestaurante,
          logoUrl,
          destinationId: "cozinha",
          forceReprint: true,
        });
        setSnackbar({ open: true, message: "Via da cozinha confirmada pela impressora.", severity: "success" });
      } catch (error) {
        setSnackbar({ open: true, message: error?.message || "Falha ao imprimir a via da cozinha.", severity: "error" });
      }
    },
    [restauranteId, nomeRestaurante, logoUrl]
  );

  const abrirDetalhesPedido = useCallback((p) => {
    setPedidoDetalhe(p);
    setPedidoDetalheOpen(true);
  }, []);

  const fecharDetalhesPedido = useCallback(() => {
    setPedidoDetalheOpen(false);
    setTimeout(() => setPedidoDetalhe(null), 150);
  }, []);

  const autoImprimirRef = useRef(autoImprimir);
  const autoPrintPedidosRef = useRef(new Set());
  useEffect(() => {
    autoImprimirRef.current = autoImprimir;
  }, [autoImprimir]);

  const deveAutoImprimirPedido = useCallback((pedido) => {
    if (!autoImprimirRef.current || !pedido?.id) return false;
    if (autoPrintPedidosRef.current.has(pedido.id)) return false;

    const origem = String(pedido.origem || "").toLowerCase();
    const status = String(pedido.status || "").toLowerCase();
    const statusPagamento = String(pedido.statusPagamento || "").toLowerCase();

    // Balcão/garçom normalmente chega quitado como em_producao + statusPagamento=pago.
    const pago = statusPagamento === "pago" || status === "pago" || status === "em_producao";
    return (origem === "balcao" && pago) || (origem === "ifood" && ["pago", "pendente", "em_producao"].includes(status));
  }, []);

  const executarAutoPrintBalcao = useCallback((pedido) => {
    if (window.__MOVYO_GLOBAL_AUTO_PRINT__) return;
    if (!deveAutoImprimirPedido(pedido)) return;
    autoPrintPedidosRef.current.add(pedido.id);
    enviarParaImpressao(pedido, {
      restauranteId,
      nomeRestaurante,
      logoUrl,
      tipoImpressao: "balcao",
    });
  }, [deveAutoImprimirPedido, restauranteId, nomeRestaurante, logoUrl]);

  const pedidosRef = useRef(pedidos);
  useEffect(() => {
    pedidosRef.current = pedidos;
  }, [pedidos]);

  // Mantém o KPI "Concluídos Hoje" responsivo quando um pedido recebe baixa.
  // O pedido entregue sai das colunas, então incrementamos o KPI localmente e
  // evitamos contar duas vezes caso o socket/API confirme o mesmo status depois.
  const concluidosHojeContadosRef = useRef(new Set());
  const incrementarConcluidoHoje = useCallback((pedidoOuId) => {
    const id = typeof pedidoOuId === "string" ? pedidoOuId : (pedidoOuId?.id || pedidoOuId?._id);
    if (!id || concluidosHojeContadosRef.current.has(id)) return;
    concluidosHojeContadosRef.current.add(id);
    setStats((prev) => prev.map((item) =>
      item.title === "Concluídos Hoje"
        ? { ...item, value: Number(item.value || 0) + 1 }
        : item
    ));
  }, []);

  const restauranteIdRef = useRef(restauranteId);
  useEffect(() => {
    restauranteIdRef.current = restauranteId;
  }, [restauranteId]);

  useEffect(() => {
    let alive = true;
    const carregarCaixa = async () => {
      if (!restauranteId) { setCaixaAberto(false); setCaixaAtual(null); return; }
      try {
        const res = await fetchCaixaAtual(restauranteId);
        const caixa = res.data?.caixa || null;
        const aberto = !!res.data?.aberto || caixa?.status === "aberto";
        if (alive) {
          setCaixaAberto(aberto);
          setCaixaAtual(aberto ? caixa : null);
        }
      } catch {
        if (alive) { setCaixaAberto(false); setCaixaAtual(null); }
      }
    };
    carregarCaixa();
    const t = setInterval(carregarCaixa, 15000);
    return () => { alive = false; clearInterval(t); };
  }, [restauranteId]);

  const notifySound = useRef(null);
  useEffect(() => {
    notifySound.current = new Howl({ src: ["/sons/notificacao.mp3"], volume: 1.0 });
    return () => notifySound.current?.unload();
  }, []);

  const horarioFuncionamento = useHorarioFuncionamento(async () => {
    try {
      const token = localStorage.getItem("_token");
      const response = await fetchMe(token);
      const dias = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
      const hoje = new Date();
      const diaAtual = dias[hoje.getDay()];
      return response.data?.horariosFuncionamento?.[diaAtual];
    } catch (e) {
      console.warn("Erro ao buscar horário:", e);
      return null;
    }
  });

  const pedidosRecebidos = useMemo(() => pedidos.filter((p) => normalizarStatusOperacao(p) === "pago"), [pedidos]);
  const pedidosProducao = useMemo(() => pedidos.filter((p) => normalizarStatusOperacao(p) === "em_producao"), [pedidos]);
  const pedidosEntrega = useMemo(() => pedidos.filter((p) => normalizarStatusOperacao(p) === "em_entrega"), [pedidos]);
  const idsAtrasados = useMemo(() => new Set(
    [...pedidosRecebidos, ...pedidosProducao, ...pedidosEntrega]
      .filter((pedido) => getPedidoEtaInfo(pedido, tempoMedioEntregaMin, nowTick).level === "late")
      .map((pedido) => pedido.id)
  ), [pedidosRecebidos, pedidosProducao, pedidosEntrega, tempoMedioEntregaMin, nowTick]);
  const filtrarFila = (lista) => somenteAtrasados ? lista.filter((pedido) => idsAtrasados.has(pedido.id)) : lista;
  const onlineEntregadorIds = useMemo(
    () => new Set(entregadoresOnline.map((e) => String(e.id || e._id || e.entregadorId || ""))),
    [entregadoresOnline]
  );
  const entregasAtivasPorEntregador = useMemo(() => {
    const map = new Map();
    pedidos.forEach((p) => {
      const st = normKey(p?.statusOriginal || p?.status);
      if (!["aguardando_resposta", "em_rota", "em_entrega"].includes(st)) return;
      const id = getEntregadorId(p);
      if (!id) return;
      map.set(id, (map.get(id) || 0) + 1);
    });
    return map;
  }, [pedidos]);
  const entregadoresMenu = useMemo(() => {
    return [...entregadores].sort((a, b) => {
      const aId = String(a?._id || a?.id || "");
      const bId = String(b?._id || b?.id || "");
      const aOnline = onlineEntregadorIds.has(aId) ? 1 : 0;
      const bOnline = onlineEntregadorIds.has(bId) ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      return String(a?.nome || "").localeCompare(String(b?.nome || ""), "pt-BR");
    });
  }, [entregadores, onlineEntregadorIds]);

  const moverPedido = useCallback(
    async (id, novoStatus) => {
      let pedidoAntes = null;
      setPedidos((prev) => {
        pedidoAntes = prev.find((p) => p.id === id) || null;
        if (novoStatus === "entregue") return prev.filter((p) => p.id !== id);
        return prev.map((p) => (p.id === id ? { ...p, status: novoStatus } : p));
      });

      try {
        const { data } = await axios.put(
          `${API_URL}/api/pedidos/status/${id}`,
          { novoStatus },
          { headers: authHeaders() }
        );

        const pedidoAtualizado = data?.pedido;
        let pedidoAtualizadoFormatado = pedidoAntes ? { ...pedidoAntes, status: novoStatus } : null;
        if (pedidoAtualizado) {
          const formatado = formatPedidoServidor(pedidoAtualizado);
          pedidoAtualizadoFormatado = formatado;
          setPedidos((prev) => {
            const atualizadoId = formatado.id;
            const existe = prev.some((p) => p.id === atualizadoId);
            if (pedidoAtualizado.status === "entregue")
              return prev.filter((p) => p.id !== atualizadoId);
            if (existe) return sortPedidosNewest(prev.map((p) => (p.id === atualizadoId ? formatado : p)));
            return sortPedidosNewest([formatado, ...prev]);
          });
        }

        if (novoStatus === "entregue" || pedidoAtualizado?.status === "entregue") {
          setPedidoDetalheOpen(false);
          setPedidoDetalhe(null);
        } else if (pedidoAtualizadoFormatado) {
          setPedidoDetalhe((prev) =>
            prev && String(prev.id) === String(id) ? pedidoAtualizadoFormatado : prev
          );
        }

        if (novoStatus === "entregue" || pedidoAtualizado?.status === "entregue") {
          incrementarConcluidoHoje(pedidoAtualizado || id);
        }

        const ifoodConfirmado = ["confirm", "confirm_and_start_preparation"].includes(data?.ifood?.action);
        const ifoodJaConfirmado = data?.ifood?.alreadyProcessed || data?.ifood?.confirmacao?.alreadyProcessed;

        if (data?.estoque?.ok === false) {
          setSnackbar({
            open: true,
            message: `Pedido atualizado, mas o estoque precisa de atenção: ${data.estoque.erro || "não foi possível baixar os insumos."}`,
            severity: "warning",
          });
        } else {
          setSnackbar({
            open: true,
            message: ifoodConfirmado
              ? (ifoodJaConfirmado ? "Preparo iniciado. O iFood já estava confirmado." : "Pedido confirmado e preparo iniciado no iFood.")
              : "Status atualizado com sucesso!",
            severity: "success",
          });
        }
        return pedidoAtualizadoFormatado || true;
      } catch (err) {
        console.error("Erro ao atualizar status:", err?.response?.status, err?.response?.data || err.message);
        if (pedidoAntes) {
          setPedidos((prev) => {
            const existe = prev.some((p) => p.id === id);
            if (!existe) return sortPedidosNewest([pedidoAntes, ...prev]);
            return prev.map((p) => (p.id === id ? pedidoAntes : p));
          });
        }
        const apiMessage = err?.response?.data?.erro || err?.response?.data?.message || err?.response?.data?.detalhes;
        setSnackbar({ open: true, message: apiMessage || "Erro ao atualizar status. Tente novamente.", severity: "error" });
        return false;
      }
    },
    [setPedidos, incrementarConcluidoHoje]
  );

  const enviarPedidoQuitadoParaProducao = useCallback(
    async (pedidoFromServer) => {
      const p = pedidoFromServer;
      if (!p?._id) return;

      await moverPedido(p._id, "em_producao");

      const ja = pedidosRef.current.some((x) => x.id === p._id);
      if (!ja) {
        const formatado = formatPedidoServidor({ ...p, status: "em_producao" });
        setPedidos((prev) => [formatado, ...prev]);
      }

      setSnackbar({
        open: true,
        message: `✅ Pedido #${pedidoCode(p)} ${p.pagamento?.contaReceberId ? "lançado a receber" : "quitado"} e enviado para produção!`,
        severity: "success",
      });
    },
    [moverPedido, setPedidos]
  );

  const atualizarEstatisticas = useCallback((todosPedidos) => {
    const lista = Array.isArray(todosPedidos) ? todosPedidos : [];

    const recebidos = lista.filter((p) => normalizarStatusOperacao(p) === "pago").length;
    const producao = lista.filter((p) => normalizarStatusOperacao(p) === "em_producao").length;
    const entrega = lista.filter((p) => normalizarStatusOperacao(p) === "em_entrega").length;

    const caixaId = getCaixaId(caixaAtual);

    // KPI financeiro/quantitativo é do CAIXA ATUAL, não do dia civil.
    // Não usamos dataOperacional nem horário de abertura como fallback: isso
    // misturava um caixa já fechado com outro aberto no mesmo dia.
    const pedidosDoCaixaAtual = caixaId
      ? lista.filter((p) => !isStatusCancelado(p) && getPedidoCaixaId(p) === caixaId)
      : [];

    const pedidosCalculados = pedidosDoCaixaAtual.length;
    const pedidosInformados = Number(
      caixaAtual?.totalPedidos ?? caixaAtual?.pedidos ?? caixaAtual?.resumo?.pedidos
    );
    const pedidosHoje = caixaId
      ? (Number.isFinite(pedidosInformados)
          ? Math.max(0, pedidosInformados, pedidosCalculados)
          : pedidosCalculados)
      : 0;

    const faturamentoCalculado = pedidosDoCaixaAtual
      .filter(isVendaConfirmada)
      .reduce((acc, p) => acc + getPedidoTotal(p), 0);
    const faturamentoInformado = Number(
      caixaAtual?.totalVendas ?? caixaAtual?.resumo?.totalVendas
    );
    const faturamentoHoje = caixaId
      ? (Number.isFinite(faturamentoInformado)
          ? Math.max(0, faturamentoInformado, faturamentoCalculado)
          : faturamentoCalculado)
      : 0;

    const operadorNome = caixaAtual?.operadorNome || caixaAtual?.operador?.nome || caixaAtual?.operador?.apelido || "Sem operador";
    const horaAbertura = formatHoraBR(caixaAtual?.abertoEm || caixaAtual?.createdAt || caixaAtual?.aberturaEm);

    setStats([
      {
        title: "Caixa Atual",
        value: caixaAtual ? "Aberto" : "Fechado",
        subtitle: caixaAtual ? `${operadorNome} • ${horaAbertura}` : "Abra o caixa para vender",
        accent: caixaAtual ? "#22c55e" : "#ef4444",
        icon: <PointOfSaleIcon fontSize="small" />,
        onClick: () => navigate("/caixa"),
      },
      { title: "Faturamento Caixa", value: formatBRL(faturamentoHoje), subtitle: "Caixa atual", accent: "#16a34a", icon: <PaidIcon fontSize="small" /> },
      { title: "Pedidos do Caixa", value: pedidosHoje, subtitle: "Caixa atual", accent: "#7c3aed", icon: <ReceiptLongIcon fontSize="small" /> },
      { title: "Recebidos", value: recebidos, subtitle: "Aguardando", accent: "#087246" },
      { title: "Produção", value: producao, subtitle: "Em preparo", accent: "#2563eb" },
      { title: "Entrega", value: entrega, subtitle: "Em rota", accent: "#f97316" },
    ]);
  }, [caixaAtual, navigate]);

  const atualizarEstatisticasRef = useRef(atualizarEstatisticas);
  useEffect(() => {
    atualizarEstatisticasRef.current = atualizarEstatisticas;
  }, [atualizarEstatisticas]);

  // Mantém KPIs da Home sincronizados com o estado real das colunas,
  // inclusive quando pedidos chegam pelo socket.io ou por atualização de balcão do app garçom.
  useEffect(() => {
    atualizarEstatisticas(pedidos);
  }, [pedidos, atualizarEstatisticas]);


  const abrirEscolhaAvanco = useCallback((pedido) => {
    setPedidoAvanco(pedido);
    setAvancoDialogOpen(true);
  }, []);

  const fecharEscolhaAvanco = useCallback(() => {
    setAvancoDialogOpen(false);
    setTimeout(() => setPedidoAvanco(null), 150);
  }, []);

  const confirmarSaidaPedido = useCallback(async (destino) => {
    const pedido = pedidoAvanco;
    setAvancoDialogOpen(false);
    setPedidoAvanco(null);

    if (pedido?.id && (destino === "em_entrega" || destino === "entregue")) {
      await moverPedido(pedido.id, destino);
    }
  }, [pedidoAvanco, moverPedido]);

  const avancarPedido = useCallback(
    async (pedido, destinoManual = null) => {
      if (pedido.status === "pago") {
        await moverPedido(pedido.id, "em_producao");
        return;
      }

      if (pedido.status === "em_producao") {
        if (isPedidoIfood(pedido)) {
          const provider = getIfoodDeliveryProvider(pedido);
          const orderType = String(pedido?.externalOrderType || "DELIVERY").toUpperCase();
          if (provider === "IFOOD" || orderType !== "DELIVERY") {
            try {
              const { data } = await axios.post(
                `${API_URL}/api/ifood/pedidos/${pedido.id}/ready`,
                {},
                { headers: authHeaders() }
              );
              const atualizado = formatPedidoServidor(data?.pedido || { ...pedido, ifoodReadyAt: new Date().toISOString(), externalStatus: "READY_TO_PICKUP" });
              setPedidos((prev) => prev.map((item) => (item.id === atualizado.id ? atualizado : item)));
              setSnackbar({ open: true, message: provider === "IFOOD" ? "iFood avisado: pedido pronto. Aguarde o entregador iFood." : "Cliente avisado: pedido pronto para retirada.", severity: "success" });
              fecharDetalhesPedido();
            } catch (err) {
              setSnackbar({ open: true, message: err?.response?.data?.message || "Não foi possível informar pedido pronto ao iFood.", severity: "error" });
            }
            return;
          }
        }
        if (destinoManual === "em_entrega" || destinoManual === "entregue") {
          await moverPedido(pedido.id, destinoManual);
          return;
        }

        if (isPedidoVitrine(pedido)) {
          await moverPedido(pedido.id, "em_entrega");
          return;
        }

        abrirEscolhaAvanco(pedido);
        return;
      }
    },
    [moverPedido, abrirEscolhaAvanco, fecharDetalhesPedido]
  );

  const cancelarPedidoRecebido = useCallback(async (pedido) => {
    if (isPedidoIfood(pedido)) {
      setIfoodCancel({ open: true, pedido, reasons: [], reasonCode: "", loading: true });
      try {
        const { data } = await axios.get(`${API_URL}/api/ifood/pedidos/${pedido.id}/cancellation-reasons`, { headers: authHeaders() });
        const reasons = Array.isArray(data?.reasons) ? data.reasons : [];
        setIfoodCancel((prev) => ({ ...prev, reasons, reasonCode: String(reasons[0]?.code || reasons[0]?.id || ""), loading: false }));
      } catch (err) {
        setIfoodCancel((prev) => ({ ...prev, loading: false }));
        setSnackbar({ open: true, message: err?.response?.data?.message || "Não foi possível carregar os motivos de cancelamento do iFood.", severity: "error" });
      }
      return;
    }
    const motivo = window.prompt("Motivo para nao aceitar/cancelar o pedido:", "Pedido recusado pelo restaurante") || "";
    if (!pedido?.id) return;
    try {
      const { data } = await axios.post(
        `${API_URL}/api/pedidos/${pedido.id}/cancelar`,
        { motivo, tipoCancelamento: "recusa_restaurante" },
        { headers: authHeaders() }
      );
      setPedidos((prev) => prev.filter((p) => p.id !== pedido.id));
      const estornoStatus = data?.estorno?.status || data?.pedido?.estornoStatus || "nao_aplicavel";
      setSnackbar({
        open: true,
        message: estornoStatus === "concluido" ? "Pedido cancelado e estorno solicitado com sucesso." : "Pedido cancelado. Verifique o status do estorno no relatorio.",
        severity: estornoStatus === "erro" ? "warning" : "success",
      });
    } catch (err) {
      setSnackbar({ open: true, message: err?.response?.data?.message || "Nao foi possivel cancelar o pedido.", severity: "error" });
    }
  }, [setPedidos]);

  const confirmarCancelamentoIfood = useCallback(async () => {
    const pedido = ifoodCancel.pedido;
    if (!pedido?.id || !ifoodCancel.reasonCode) return;
    setIfoodCancel((prev) => ({ ...prev, loading: true }));
    try {
      const selected = ifoodCancel.reasons.find((reason) => String(reason.code || reason.id) === String(ifoodCancel.reasonCode));
      const { data } = await axios.post(
        `${API_URL}/api/pedidos/${pedido.id}/cancelar`,
        {
          motivo: selected?.description || selected?.descricao || "Cancelamento solicitado pelo restaurante",
          tipoCancelamento: "recusa_restaurante",
          ifoodReasonCode: String(ifoodCancel.reasonCode),
        },
        { headers: authHeaders() }
      );
      if (data?.cancelamentoPendente) {
        const atualizado = formatPedidoServidor(data?.pedido || pedido);
        setPedidos((prev) => prev.map((item) => (item.id === atualizado.id ? atualizado : item)));
      } else {
        setPedidos((prev) => prev.filter((item) => item.id !== pedido.id));
      }
      setIfoodCancel({ open: false, pedido: null, reasons: [], reasonCode: "", loading: false });
      setSnackbar({ open: true, message: data?.message || "Cancelamento solicitado ao iFood.", severity: "success" });
    } catch (err) {
      setIfoodCancel((prev) => ({ ...prev, loading: false }));
      setSnackbar({ open: true, message: err?.response?.data?.message || "Não foi possível solicitar o cancelamento ao iFood.", severity: "error" });
    }
  }, [ifoodCancel, setPedidos]);

  const atualizarRastreioIfood = useCallback(async (pedido) => {
    if (!pedido?.id) return;
    try {
      const { data } = await axios.get(`${API_URL}/api/ifood/pedidos/${pedido.id}/tracking`, { headers: authHeaders() });
      const atualizado = { ...pedido, ifoodTracking: data?.tracking || {} };
      setPedidos((prev) => prev.map((item) => (String(item.id) === String(pedido.id) ? atualizado : item)));
      setPedidoDetalhe((prev) => prev && String(prev.id) === String(pedido.id) ? atualizado : prev);
      setSnackbar({ open: true, severity: "success", message: "Rastreio iFood atualizado." });
    } catch (error) {
      setSnackbar({ open: true, severity: "error", message: error?.response?.data?.message || "Não foi possível atualizar o rastreio iFood." });
    }
  }, [setPedidos]);

  const finalizarEntrega = useCallback(
    async (pedido) => {
      const ok = await moverPedido(pedido.id, "entregue");
      if (ok) setPedidos((prev) => prev.filter((p) => p.id !== pedido.id));
    },
    [moverPedido, setPedidos]
  );

  const abrirMenuEntregador = useCallback((event, pedido) => {
    if (isPedidoIfood(pedido) && getIfoodDeliveryProvider(pedido) === "IFOOD") {
      setSnackbar({ open: true, message: "Este pedido usa entrega integrada. O entregador será acionado pelo iFood.", severity: "info" });
      return;
    }
    if (!canDeliveryManagement) {
      setSnackbar({ open: true, message: "Gestao completa das entregas esta disponivel no plano Premium.", severity: "warning" });
      return;
    }
    setAssignMenu({
      anchorPosition: event.detail === 0 && event.type === "click"
        ? { top: event.currentTarget.getBoundingClientRect().bottom, left: event.currentTarget.getBoundingClientRect().left }
        : { top: event.clientY, left: event.clientX },
      pedido,
    });
  }, [canDeliveryManagement]);

  const fecharMenuEntregador = useCallback(() => {
    setAssignMenu({ anchorPosition: null, pedido: null });
  }, []);

  const encaminharParaEntregador = useCallback(async (entregador) => {
    const pedido = assignMenu.pedido;
    const entregadorId = String(entregador?._id || entregador?.id || "");
    if (!pedido?.id || !entregadorId) return;

    try {
      const { data } = await axios.post(
        `${API_URL}/api/pedidos/enviar/${pedido.id}/${entregadorId}`,
        {},
        { headers: authHeaders() }
      );

      const pedidoAtualizado = data?.pedido;
      if (pedidoAtualizado) {
        const formatado = formatPedidoServidor(pedidoAtualizado);
        setPedidos((prev) => sortPedidosNewest(prev.map((p) => (p.id === formatado.id ? formatado : p))));
      }

      setSnackbar({
        open: true,
        message: `Entrega enviada para ${entregador.nome || "motorista"}. Prazo: ${Number(data?.timeoutSegundos || 120)} segundos.`,
        severity: "success",
      });
      fecharMenuEntregador();
    } catch (err) {
      setSnackbar({
        open: true,
        message: err?.response?.data?.erro || err?.response?.data?.message || "Nao foi possivel encaminhar a entrega.",
        severity: err?.response?.status === 409 ? "warning" : "error",
      });
    }
  }, [assignMenu.pedido, fecharMenuEntregador, setPedidos]);

  const handleImprimir = useCallback(
    async (pedido) => {
      try {
        setSnackbar({ open: true, message: "Enviando impressão...", severity: "info" });
        await enviarParaImpressao(pedido, {
          restauranteId,
          nomeRestaurante,
          logoUrl,
          destinationId: "cliente",
          forceReprint: true,
        });
        if(pedido.pagamento?.contaReceberId){
          const extrato=getAutomaticPrintJobs(pedido,{restauranteId,nomeRestaurante,logoUrl,forcePrint:true}).find(job=>job.destinationId==="extrato_mensalista");
          if(extrato) await enqueuePrint(extrato.pedido,{...extrato.options,forceReprint:true},"reimpressao-mensalista");
        }
        setSnackbar({ open: true, message: "Impressão confirmada pelo serviço.", severity: "success" });
      } catch (error) {
        setSnackbar({ open: true, message: error?.message || "Falha ao imprimir.", severity: "error" });
      }
    },
    [restauranteId, nomeRestaurante, logoUrl]
  );

  useEffect(() => {
    (async () => {
      const session = (await window.electron?.obterSessao?.()) ??
        (import.meta.env.DEV && window.location.hostname === "127.0.0.1"
          ? { restauranteId: localStorage.getItem("_id") } : null);
      if (!session?.restauranteId) return;
      let allowWhatsapp = false;

      setRestauranteId(session.restauranteId);
      setNomeRestaurante(session.nome);
      const logoSalva = readOrderSnapshot(session.restauranteId, "logo");
      setLogoUrl(logoSalva ? logoSalva.items[0] || "" : resolveLogoUrl({}, session.logoUrl || session.logoSlug));

      try {
        const token = localStorage.getItem("_token");
        const me = await fetchMe(token);
        const restauranteMe = normalizeRestaurantData(me?.data);

        setRestauranteDados(restauranteMe);
        saveStoredPlan(restauranteMe);
        allowWhatsapp = hasPlanFeature(restauranteMe, "whatsappBot");
        setNomeRestaurante(restauranteMe?.nome || restauranteMe?.nomeFantasia || session.nome || "");

        const url = resolveLogoUrl(me?.data, session.logoUrl || session.logoSlug || "");
        setLogoUrl(url);
        saveOrderSnapshot(session.restauranteId, "logo", [url]);

        const t = Number(restauranteMe?.tempoMedioEntregaMin);
        setTempoMedioEntregaMin(Number.isFinite(t) ? Math.max(1, Math.round(t)) : 45);
        const maxEntregas = Number(restauranteMe?.maxPedidosPorEntregador ?? restauranteMe?.pedidosPorEntregador);
        setMaxPedidosPorEntregador(Number.isFinite(maxEntregas) ? Math.max(1, Math.round(maxEntregas)) : 3);
      } catch (e) {
        console.warn("Não consegui carregar me/logo/config:", e?.message);
      }

      try {
        const entregadoresRes = await fetchEntregadores(session.restauranteId);
        setEntregadores(
          getListFromResponse(entregadoresRes?.data ?? entregadoresRes).filter(
            (e) => e?.status !== false && String(e?.statusConta || "ativo").toLowerCase() !== "bloqueado"
          )
        );
      } catch (e) {
        console.warn("Nao consegui carregar entregadores:", e?.message || e);
        setEntregadores([]);
      }

      if (allowWhatsapp) {
        const st = await verificarStatusBot(session.restauranteId);
        if (typeof st.ligado === "boolean") setBotAtivado(st.ligado);
        if (typeof st.conectado === "boolean") setBotConectado(st.conectado);
        setBotEstado(String(st.estado || (st.conectado ? "open" : "close")));
        setBotTemQr(!!st.temQr);
      } else {
        setBotAtivado(false);
        setBotConectado(false);
        setBotEstado("blocked-by-plan");
        setBotTemQr(false);
      }

      try {
        const res = await fetchPedidos(session.restauranteId, { limit: 120, skipCount: 1 });

        const raw = res?.data ?? res;

        const lista = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.pedidos)
            ? raw.pedidos
            : Array.isArray(raw?.data)
              ? raw.data
              : Array.isArray(raw?.result)
                ? raw.result
                : [];

        window.electron?.log?.({ type: "fetchPedidos.raw", raw });

        const pedidosFormatados = lista.map(formatPedidoServidor);
        const pedidosOrdenados = sortPedidosNewest(pedidosFormatados);
        setPedidos(pedidosOrdenados);
        atualizarEstatisticasRef.current(lista);
        const marcoPendente = pedidosOrdenados[0];
        if (marcoPendente) triggerOrderMilestoneCelebration(marcoPendente, session.restauranteId);
      } catch (e) {
        console.error("Erro ao buscar pedidos:", e);
      }
    })();
  }, [setPedidos, triggerOrderMilestoneCelebration]);

  useEffect(() => {
    if (!restauranteId) return;
    const s = createSocket();
    let refreshTimer = null;
    let pollTimer = null;
    let pedidosRequestEmAndamento = false;

    const recarregarPedidosServidor = async () => {
      if (pedidosRequestEmAndamento) return;
      pedidosRequestEmAndamento = true;
      try {
        const res = await fetchPedidos(restauranteId, { limit: 120, skipCount: 1 });
        const raw = res?.data ?? res;
        const lista = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.pedidos)
            ? raw.pedidos
            : Array.isArray(raw?.data)
              ? raw.data
              : Array.isArray(raw?.result)
                ? raw.result
                : [];
        setPedidos(sortPedidosNewest(lista.map(formatPedidoServidor)));
        // O resumo financeiro é recalculado pela API a partir do caixa aberto.
        // Atualiza junto com os pedidos para não deixar os cartões em zero até o próximo polling.
        await recarregarCaixaAtual();
      } catch (e) {
        console.warn("Falha ao recarregar pedidos após socket:", e?.message || e);
      } finally {
        pedidosRequestEmAndamento = false;
      }
    };

    const recarregarCaixaAtual = async () => {
      try {
        const res = await fetchCaixaAtual(restauranteId);
        const caixa = res.data?.caixa || null;
        const aberto = !!res.data?.aberto || caixa?.status === "aberto";
        setCaixaAberto(aberto);
        setCaixaAtual(aberto ? caixa : null);
      } catch (e) {
        console.warn("Falha ao recarregar caixa após socket:", e?.message || e);
      }
    };

    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        recarregarPedidosServidor();
      }, 350);
    };

    const upsertPedidoSocket = (payload, tocar = false) => {
      const pedidoPayload = payload?.pedido || payload;
      const id = pedidoPayload?._id || pedidoPayload?.id || pedidoPayload?.pedidoId;
      if (!id) {
        scheduleRefresh();
        return;
      }

      const formatado = formatPedidoServidor({ ...pedidoPayload, _id: id });
      executarAutoPrintBalcao(formatado);
      triggerOrderMilestoneCelebration(pedidoPayload, restauranteId);

      setPedidos((prev) => {
        const statusNormalizadoSocket = normalizarStatusOperacao(pedidoPayload);
        if (["entregue", "cancelado"].includes(statusNormalizadoSocket)) {
          if (statusNormalizadoSocket === "entregue") incrementarConcluidoHoje(pedidoPayload);
          return prev.filter((p) => p.id !== id);
        }
        const existe = prev.some((p) => p.id === id);
        return sortPedidosNewest(existe ? prev.map((p) => (p.id === id ? formatado : p)) : [formatado, ...prev]);
      });

      setPedidoDetalhe((prev) => {
        if (!prev || String(prev.id) !== String(id)) return prev;
        const statusNormalizadoSocket = normalizarStatusOperacao(pedidoPayload);
        if (["entregue", "cancelado"].includes(statusNormalizadoSocket)) {
          setPedidoDetalheOpen(false);
          return null;
        }
        return formatado;
      });

      if (tocar) {
        notifySound.current?.play();
        window.electron?.notificarPedido?.({
          pedidoId: id,
          cliente: pedidoPayload.nomeCliente || pedidoPayload.cliente || "Cliente",
        });
      }

      // Garante consistência caso o evento venha parcial do app garçom/API.
      scheduleRefresh();
    };

    s.on("connect", () => {
      s.emit("joinRestaurante", { restauranteId });
      recarregarPedidosServidor();
    });

    s.on("novoPedido", (pedidoNovo) => upsertPedidoSocket(pedidoNovo, true));
    s.on("pedidoAtualizado", (pedidoAtualizado) => upsertPedidoSocket(pedidoAtualizado, false));
    s.on("pedidoEnviado", (pedidoAtualizado) => upsertPedidoSocket(pedidoAtualizado, false));
    s.on("pedidoAceito", (payload) => {
      upsertPedidoSocket(payload, false);
      const seconds = payload?.segundosResposta ?? payload?.ofertaEntrega?.segundosResposta;
      setSnackbar({
        open: true,
        message: `Entrega aceita pelo motorista${seconds != null ? ` em ${seconds} segundos` : ""}.`,
        severity: "success",
      });
    });
    s.on("pedidoRecusado", (payload = {}) => {
      upsertPedidoSocket(payload, false);
      const seconds = payload?.segundosResposta ?? payload?.ofertaEntrega?.segundosResposta;
      const reason = String(payload?.motivo || payload?.ofertaEntrega?.motivo || "recusado pelo motorista").replace(/_/g, " ");
      setSnackbar({
        open: true,
        message: `Entrega recusada${seconds != null ? ` apos ${seconds} segundos` : ""}: ${reason}.`,
        severity: "warning",
      });
    });
    s.on("pedidoOfertaExpirada", (payload = {}) => {
      upsertPedidoSocket(payload, false);
      const seconds = payload?.segundosResposta ?? payload?.ofertaEntrega?.segundosResposta ?? 120;
      setSnackbar({
        open: true,
        message: `Motorista nao respondeu em ${seconds} segundos. A entrega voltou para atribuicao.`,
        severity: "warning",
      });
    });
    // Alias de APIs anteriores. O evento novo acima ja mostra a mensagem detalhada.
    s.on("pedidoNaoAceito", (payload) => upsertPedidoSocket(payload, false));
    s.on("entregaOcorrencia", (payload = {}) => {
      upsertPedidoSocket(payload, false);
      const type = String(payload?.ocorrencia?.tipo || "ocorrencia").replace(/_/g, " ");
      setSnackbar({ open: true, message: `Motorista informou: ${type}.`, severity: "warning" });
    });
    s.on("entregaConcluida", (payload = {}) => {
      upsertPedidoSocket(payload, false);
      const proof = payload?.comprovante?.tipo || payload?.pedido?.comprovanteEntrega?.tipo || "comprovante";
      setSnackbar({ open: true, message: `Entrega concluida com ${String(proof).replace(/_/g, " ")}.`, severity: "success" });
    });
    s.on("pedidoEnvioErro", (payload = {}) => {
      setSnackbar({ open: true, message: payload.message || "Nao foi possivel enviar a entrega ao motorista.", severity: "warning" });
    });
    s.on("deliverersOnline", (lista = []) => {
      setEntregadoresOnline(Array.isArray(lista) ? lista : []);
    });

    // Eventos usados por mesa/balcão/garçom em versões diferentes da API.
    [
      "pedidoCriado",
      "pedidoRecebido",
      "pedidoVitrineCriado",
      "vitrinePedidoCriado",
      "deliveryPedidoCriado",
      "pedidoPago",
      "balcaoPedidoCriado",
      "pedidoBalcaoCriado",
      "balcaoPedidoAtualizado",
      "mesaPedidoAtualizado",
      "comandaAtualizada",
      "caixaAtualizado",
    ].forEach((ev) => s.on(ev, scheduleRefresh));

    // Fallback leve: se o socket do pedido do garçom não chegar, a Home ainda atualiza sozinha.
    pollTimer = setInterval(recarregarPedidosServidor, 15000);

    s.on("connect_error", (err) => console.error("❌ Erro na conexão do socket:", err.message));

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      if (pollTimer) clearInterval(pollTimer);
      s.disconnect();
    };
  }, [restauranteId, setPedidos, executarAutoPrintBalcao, incrementarConcluidoHoje, triggerOrderMilestoneCelebration]);

  const refreshStatus = useCallback(async () => {
    if (!restauranteIdRef.current) return;
    if (!canWhatsappBot) {
      setBotAtivado(false);
      setBotConectado(false);
      setBotEstado("blocked-by-plan");
      setBotTemQr(false);
      return;
    }
    const st = await verificarStatusBot(restauranteIdRef.current);
    if (typeof st.ligado === "boolean") setBotAtivado(st.ligado);
    if (typeof st.conectado === "boolean") setBotConectado(st.conectado);
    setBotEstado(String(st.estado || (st.conectado ? "open" : "close")));
    setBotTemQr(!!st.temQr);
  }, [canWhatsappBot]);

  const handleToggleBot = useCallback(
    async (event) => {
      const ligar = event.target.checked;
      if (!canWhatsappBot) {
        setSnackbar({ open: true, message: "Robo no WhatsApp esta disponivel no plano Profissional.", severity: "warning" });
        setBotAtivado(false);
        return;
      }
      setBotAtivado(ligar);

      try {
        if (ligar) {
          await ligarBot(restauranteIdRef.current);
          setSnackbar({ open: true, message: "Bot ativado com sucesso!", severity: "success" });
        } else {
          await desligarBot(restauranteIdRef.current);
          setSnackbar({ open: true, message: "Bot desativado.", severity: "info" });
        }

        setTimeout(() => refreshStatus(), 1500);
      } catch (err) {
        console.error("Erro ao alternar o bot:", err);
        setSnackbar({ open: true, message: "Erro ao alternar o bot. Tente novamente.", severity: "error" });
        setBotAtivado(!ligar);
      }
    },
    [canWhatsappBot, refreshStatus]
  );

  const abrirQrBot = useCallback(async () => {
    const id = restauranteIdRef.current;
    if (!id) return;
    if (!canWhatsappBot) {
      setSnackbar({ open: true, message: "Robo no WhatsApp esta disponivel no plano Profissional.", severity: "warning" });
      return;
    }
    setBotQrOpen(true);
    setBotQrLoading(true);
    setBotQrMessage(botConectado ? "WhatsApp já conectado." : "Iniciando uma sessão segura do WhatsApp...");
    try {
      if (!botConectado) {
        await ligarBot(id);
        setBotAtivado(true);
      }
      const data = await obterQrBot(id);
      const qr = data?.qr || data?.qrCode || data?.qrCodeBase64 || "";
      setBotQr(qr);
      setBotQrMessage(qr ? "QR Code pronto. Escaneie pelo celular responsável pelo atendimento." : "O bot está preparando o QR Code. Esta tela atualiza automaticamente.");
      setTimeout(() => refreshStatus(), 1500);
    } catch (err) {
      console.error("Erro ao abrir QR do bot:", err);
      setSnackbar({ open: true, message: "Não foi possível abrir o QR do bot.", severity: "error" });
    } finally {
      setBotQrLoading(false);
    }
  }, [canWhatsappBot, refreshStatus, botConectado]);

  useEffect(() => {
    if (!botQrOpen || !canWhatsappBot || botConectado || !restauranteId) return;
    let active = true;
    const pollQr = async () => {
      try {
        const data = await obterQrBot(restauranteId);
        if (!active) return;
        const qr = data?.qr || data?.qrCode || data?.qrCodeBase64 || "";
        if (qr) {
          setBotQr(qr);
          setBotQrMessage("QR Code pronto. Escaneie pelo celular responsável pelo atendimento.");
        }
        await refreshStatus();
      } catch (_) {
        if (active) setBotQrMessage("Ainda estamos aguardando o WhatsApp gerar o QR Code. Tentando novamente...");
      }
    };
    const interval = setInterval(pollQr, 3000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [botQrOpen, canWhatsappBot, botConectado, restauranteId, refreshStatus]);

  useEffect(() => {
    if (!botQrOpen || !botConectado) return;
    setBotQr("");
    setBotQrMessage("");
    setBotQrOpen(false);
    setSnackbar({
      open: true,
      message: "WhatsApp conectado com sucesso. O bot já pode atender seus clientes.",
      severity: "success",
    });
  }, [botQrOpen, botConectado]);

  const handleToggleAutoImprimir = useCallback(() => {
    setAutoImprimir((prev) => {
      const v = !prev;
      localStorage.setItem("autoImprimir", String(v));
      autoImprimirRef.current = v;
      window.dispatchEvent(new Event("movyo:auto-print-changed"));
      return v;
    });
  }, []);

  useEffect(() => {
    if (!restauranteId) return;
    if (!canWhatsappBot) return;
    if (botConectado) return;
    const interval = setInterval(() => refreshStatus(), 5000);
    return () => clearInterval(interval);
  }, [restauranteId, botConectado, canWhatsappBot, refreshStatus]);

  /* CALBACK BALCÃO *******************/
  const handleBalcaoNotify = useCallback((message, severity = "success") => {
    setSnackbar({ open: true, message: String(message || ""), severity });
  }, []);

  /* =========================
  RENDER
  ========================= */
  return (
    <Box
      sx={{
        minHeight: "100vh",
        width: "100%",
        boxSizing: "border-box",
        overflowX: "hidden",
        py: 2.5,
        px: 2,
        backgroundColor: "#050816",
        backgroundImage: `
          radial-gradient(circle at top left, rgba(8,114,70,0.35), transparent 60%),
          radial-gradient(circle at bottom right, rgba(7,50,89,0.30), transparent 60%)
        `,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <OrderMilestoneCelebration
        milestone={celebratedMilestone}
        open={!!celebratedMilestone}
        onClose={closeMilestoneCelebration}
      />
      <Fade in={logoutLoading} timeout={250} unmountOnExit>
        <Box
          sx={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 2,
            background: "rgba(5, 8, 22, 0.76)",
            backdropFilter: "blur(12px)",
            color: "#fff",
          }}
        >
          <CircularProgress size={44} sx={{ color: "#073259" }} />
          <Typography sx={{ fontWeight: 950, fontSize: 18 }}>Saindo do painel...</Typography>
          <Typography sx={{ opacity: .82, fontSize: 13 }}>Limpando a sessão e voltando para o login.</Typography>
        </Box>
      </Fade>

      <Box sx={{ width: "100%", maxWidth: 1600, display: "flex", flexDirection: "column", gap: 1.45, minWidth: 0 }}>
        {/* HEADER */}
        <Paper
          elevation={10}
          sx={{
            p: 1.8,
            borderRadius: 3,
            background: "linear-gradient(120deg, rgba(255,255,255,0.98), rgba(249,250,251,0.98))",
            border: "1px solid rgba(148,163,184,0.35)",
          }}
        >
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "minmax(320px, 1fr) auto" },
              gap: { xs: 1.4, md: 2 },
              alignItems: "center",
              minWidth: 0,
            }}
          >
            <Box sx={{ minWidth: 0, display: "flex", alignItems: "center", gap: 1.4 }}>
              <Tooltip title="Abrir configurações">
                <Avatar
                  src={logoLocal || ""}
                  alt={nomeRestaurante || "Restaurante"}
                  onClick={() => navigate("/configuracoes")}
                  sx={{
                    width: 46,
                    height: 46,
                    cursor: "pointer",
                    border: "1px solid rgba(148,163,184,0.45)",
                    boxShadow: "0 10px 30px rgba(0,0,0,0.12)",
                    bgcolor: "#fff",
                    flexShrink: 0,
                  }}
                  imgProps={{ style: { objectFit: "cover" } }}
                >
                  {(nomeRestaurante || "R").slice(0, 1).toUpperCase()}
                </Avatar>
              </Tooltip>

              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 950,
                    color: "#0A2A4A",
                    letterSpacing: 0.2,
                    lineHeight: 1.1,
                    whiteSpace: "normal",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  Operação em tempo real
                </Typography>

                {nomeRestaurante && (
                  <Typography
                    variant="body2"
                    sx={{
                      opacity: 0.75,
                      mt: 0.35,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={nomeRestaurante}
                  >
                    Restaurante: <strong>{nomeRestaurante}</strong>
                  </Typography>
                )}
              </Box>
            </Box>

            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: { xs: "flex-start", md: "flex-end" },
                gap: 1.2,
                flexWrap: "wrap",
                maxWidth: { md: 720 },
              }}
            >
              <FormControlLabel
                control={<Switch checked={botAtivado && canWhatsappBot} onChange={handleToggleBot} disabled={!canWhatsappBot} />}
                label={canWhatsappBot ? "Bot" : "Bot Pro"}
                sx={{ m: 0 }}
              />
              <FormControlLabel
                control={<Switch checked={autoImprimir} onChange={handleToggleAutoImprimir} />}
                label="Auto Print"
                sx={{ m: 0 }}
              />

              <Button
                variant="contained"
                disabled={!caixaAberto}
                title={!caixaAberto ? "Abra o caixa para lançar pedido balcão" : ""}
                onClick={() => setModalBalcaoOpen(true)}
                sx={{
                  borderRadius: 2.5,
                  textTransform: "none",
                  fontWeight: 950,
                  px: 1.8,
                  boxShadow: "0 12px 30px rgba(0,0,0,0.12)",
                }}
              >
                + Pedido balcão
              </Button>

              <Stack
                direction="row"
                spacing={0.8}
                alignItems="center"
                sx={{
                  px: 0.6,
                  py: 0.35,
                  borderRadius: 999,
                  bgcolor: "rgba(2,6,23,0.045)",
                  border: "1px solid rgba(148,163,184,0.28)",
                }}
              >
                <Chip
                  size="small"
                  icon={<AccessTimeIcon />}
                  label={horarioFuncionamento || "—"}
                  sx={{
                    borderRadius: 20,
                    bgcolor: String(horarioFuncionamento || "").toLowerCase().includes("aberto") ? "#22c55e" : "#e5e7eb",
                    color: String(horarioFuncionamento || "").toLowerCase().includes("aberto") ? "white" : "#111827",
                    fontWeight: 900,
                  }}
                />

                <Chip
                  size="small"
                  icon={<WhatsAppIcon />}
                  label={botConectado ? "Bot ativo" : botAtivado ? (botTemQr ? "Bot aguardando QR" : String(botEstado).toLowerCase() === "connecting" ? "Bot reconectando" : "Bot reconectando") : "Bot desligado"}
                  color={!canWhatsappBot ? "default" : botConectado ? "success" : botAtivado ? "warning" : "default"}
                  onClick={() => !botConectado && abrirQrBot()}
                  clickable={canWhatsappBot && !botConectado}
                  sx={{ borderRadius: 20, fontWeight: 900 }}
                />

                {canWhatsappBot && !botConectado && botAtivado ? (
                  <Tooltip title="Abrir QR Code do WhatsApp">
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<QrCode2Icon />}
                      onClick={abrirQrBot}
                      sx={{
                        borderRadius: 999,
                        textTransform: "none",
                        fontWeight: 950,
                        minHeight: 28,
                        px: 1.2,
                      }}
                    >
                      QR
                    </Button>
                  </Tooltip>
                ) : null}
              </Stack>

              <Tooltip title="Atalhos de teclado (?)">
                <IconButton onClick={() => setShortcutsOpen(true)}>
                  <KeyboardRoundedIcon fontSize="medium" />
                </IconButton>
              </Tooltip>

              <Tooltip title="Configurações">
                <IconButton onClick={() => navigate("/configuracoes")}>
                  <SettingsIcon fontSize="medium" />
                </IconButton>
              </Tooltip>

              <Tooltip title="Impressão">
                <IconButton onClick={() => navigate("/configuracoes", { state: { tab: 4 } })}>
                  <PrintIcon fontSize="medium" />
                </IconButton>
              </Tooltip>

              <Tooltip title="Sair">
                <IconButton disabled={logoutLoading} onClick={async () => {
                    setLogoutLoading(true);
                    clearLicenseCache();
                    clearDesktopStoreSession();
                    try {
                      await window.electron?.limparSessao?.();
                    } catch (err) {
                      console.warn("Falha ao limpar sessão do Electron:", err?.message || err);
                    }

                    [
                      "_token",
                      "_refreshToken",
                      "_id",
                      "tokenRestaurante",
                      "token",
                      "restauranteToken",
                      "restauranteId",
                      "idRestaurante",
                      "usuario",
                      "restaurante",
                    ].forEach((key) => localStorage.removeItem(key));

                    sessionStorage.clear();
                    sessionStorage.setItem("movyoTransitionMessage", "Encerrando sessão com segurança...");
                    window.location.hash = "#/login";
                    window.location.reload();
                  }}>
                  <LogoutIcon fontSize="medium" color="error" />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        </Paper>

        <LicenseStatusCard info={licenseInfo} />
        <OperationHealthBar caixaAberto={caixaAberto} autoPrintEnabled={autoImprimir} />

        {/* KPIs */}
        <Box sx={{ display: "none", justifyContent: "flex-end", mt: -0.4 }}>
          <Button
            size="small"
            variant="text"
            endIcon={homeResumoOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            onClick={() => {
              const next = !homeResumoOpen;
              setHomeResumoOpen(next);
              localStorage.setItem("homeResumoOpen", String(next));
            }}
            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
          >
            {homeResumoOpen ? "Ocultar resumo" : "Mostrar resumo"}
          </Button>
        </Box>

        {false && homeResumoOpen && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                sm: "repeat(2, minmax(0, 1fr))",
                md: "repeat(3, minmax(0, 1fr))",
                lg: "repeat(auto-fit, minmax(170px, 1fr))",
              },
              gap: { xs: 1.15, md: 1.35 },
              alignItems: "stretch",
              width: "100%",
              maxWidth: "100%",
              overflow: "visible",
              transition: "all 180ms ease",
            }}
          >
            {stats.map((s) => (
              <KpiCard key={s.title} title={s.title} value={s.value} subtitle={s.subtitle} accent={s.accent} icon={s.icon} onClick={s.onClick} />
            ))}
          </Box>
        )}

        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.25 }}>
          <Typography component="h2" variant="h6" fontWeight={800} color="white">Fila de pedidos</Typography>
          <Stack direction="row" spacing={0.75} aria-label="Filtrar fila de pedidos">
            <Button size="small" variant={somenteAtrasados ? "outlined" : "contained"}
              aria-pressed={!somenteAtrasados} onClick={() => setSomenteAtrasados(false)}
              sx={{ textTransform: "none", color: "#fff", borderColor: "#7898ab", fontWeight: 700 }}>
              Todos
            </Button>
            <Button size="small" variant={somenteAtrasados ? "contained" : "outlined"}
              color={idsAtrasados.size ? "error" : "primary"}
              aria-pressed={somenteAtrasados} onClick={() => setSomenteAtrasados(true)}
              sx={{ textTransform: "none", color: "#fff", borderColor: "#7898ab", fontWeight: 700 }}>
              Atrasados ({idsAtrasados.size})
            </Button>
          </Stack>
        </Box>
        <DndProvider backend={HTML5Backend}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "repeat(3, minmax(0, 1fr))" }, gap: 1.5, minWidth: 0 }}>
            <ColunaPedidos
              status="pago"
              pedidos={filtrarFila(pedidosRecebidos)}
              somenteAtrasados={somenteAtrasados}
              onDrop={moverPedido}
              onAvancar={avancarPedido}
              disableDrop
              loading={false}
              onImprimir={handleImprimir}
              onImprimirCozinha={handleImprimirCozinha}
              onOpenDetails={abrirDetalhesPedido}
              onEscolherAvanco={abrirEscolhaAvanco}
              onCancelar={cancelarPedidoRecebido}
              tempoMedioEntregaMin={tempoMedioEntregaMin}
              nowMs={nowTick}
            />

            <ColunaPedidos
              status="em_producao"
              pedidos={filtrarFila(pedidosProducao)}
              somenteAtrasados={somenteAtrasados}
              onDrop={moverPedido}
              onAvancar={avancarPedido}
              disableDrop={false}
              loading={false}
              onImprimir={handleImprimir}
              onImprimirCozinha={handleImprimirCozinha}
              onOpenDetails={abrirDetalhesPedido}
              onEscolherAvanco={abrirEscolhaAvanco}
              tempoMedioEntregaMin={tempoMedioEntregaMin}
              nowMs={nowTick}
            />

            <ColunaPedidos
              status="em_entrega"
              pedidos={filtrarFila(pedidosEntrega)}
              somenteAtrasados={somenteAtrasados}
              onDrop={moverPedido}
              onAvancar={avancarPedido}
              finalizarEntrega={finalizarEntrega}
              disableDrop
              loading={false}
              onImprimir={handleImprimir}
              onImprimirCozinha={handleImprimirCozinha}
              onOpenDetails={abrirDetalhesPedido}
              onEscolherAvanco={abrirEscolhaAvanco}
              onContextMenuPedido={abrirMenuEntregador}
              tempoMedioEntregaMin={tempoMedioEntregaMin}
              nowMs={nowTick}
            />
          </Box>
        </DndProvider>
      </Box>

      {/* ✅ MODAL BALCÃO (separado) */}
      <Menu
        open={Boolean(assignMenu.anchorPosition)}
        onClose={fecharMenuEntregador}
        anchorReference="anchorPosition"
        anchorPosition={assignMenu.anchorPosition || undefined}
        PaperProps={{
          sx: {
            minWidth: 310,
            borderRadius: 2.4,
            border: "1px solid rgba(148,163,184,0.35)",
            boxShadow: "0 24px 70px rgba(15,23,42,0.20)",
          },
        }}
      >
        <Box sx={{ px: 1.6, py: 1.2 }}>
          <Typography fontWeight={950} sx={{ color: "#0f172a" }}>
            Encaminhar entrega
          </Typography>
          <Typography variant="caption" sx={{ color: "#64748b", display: "block" }}>
            Pedido #{pedidoCode(assignMenu.pedido)} - limite {maxPedidosPorEntregador} por motorista
          </Typography>
        </Box>
        <Divider />

        {entregadoresMenu.length === 0 ? (
          <MenuItem disabled>
            <ListItemText primary="Nenhum entregador cadastrado" secondary="Cadastre motoristas na area Motoristas." />
          </MenuItem>
        ) : entregadoresMenu.map((entregador) => {
          const entregadorId = String(entregador?._id || entregador?.id || "");
          const online = onlineEntregadorIds.has(entregadorId);
          const ativas = entregasAtivasPorEntregador.get(entregadorId) || 0;
          const lotado = ativas >= maxPedidosPorEntregador;
          const disabled = !online || lotado;

          return (
            <MenuItem
              key={entregadorId}
              disabled={disabled}
              onClick={() => encaminharParaEntregador(entregador)}
              sx={{ alignItems: "flex-start", gap: 1, py: 1.1 }}
            >
              <ListItemIcon sx={{ minWidth: 34, mt: 0.25, color: online ? "#16a34a" : "#94a3b8" }}>
                <AssignmentIndIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText
                primary={entregador?.nome || entregador?.email || "Motorista"}
                secondary={`${online ? "Online" : "Offline"} - ${ativas}/${maxPedidosPorEntregador} entregas ativas${lotado ? " - limite atingido" : ""}`}
                primaryTypographyProps={{ fontWeight: 900, color: disabled ? "#94a3b8" : "#0f172a" }}
                secondaryTypographyProps={{ color: lotado ? "#b91c1c" : online ? "#15803d" : "#64748b", fontWeight: 700 }}
              />
            </MenuItem>
          );
        })}
      </Menu>

      <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 950 }}>
          Atalhos da operação
          <IconButton aria-label="Fechar atalhos" onClick={() => setShortcutsOpen(false)} sx={{ position: "absolute", right: 10, top: 10 }}>
            <HelpOutlineRoundedIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Typography sx={{ color: "#64748b", fontSize: 12, mb: 1.5 }}>
            Use os atalhos fora dos campos de texto para trabalhar com menos cliques.
          </Typography>
          <Stack gap={1}>
            {[
              ["Alt + N", "Novo pedido de balcão"],
              ["Alt + C", "Abrir Caixa"],
              ["Alt + I", "Configuração de impressão"],
              ["Alt + D", "Central de Saúde"],
              ["?", "Mostrar esta ajuda"],
              ["Esc", "Fechar esta ajuda"],
            ].map(([shortcut, description]) => (
              <Stack key={shortcut} direction="row" justifyContent="space-between" alignItems="center" gap={2} sx={{ p: 1.2, borderRadius: 2.5, bgcolor: "#f8fafc" }}>
                <Typography sx={{ color: "#526076", fontSize: 12.5, fontWeight: 800 }}>{description}</Typography>
                <Chip label={shortcut} variant="outlined" sx={{ fontFamily: "monospace", fontWeight: 950 }} />
              </Stack>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => navigate("/guia")}>Abrir Guia rápido</Button>
          <Button variant="contained" onClick={() => setShortcutsOpen(false)}>Entendi</Button>
        </DialogActions>
      </Dialog>

      <PedidoBalcaoModal
        open={modalBalcaoOpen}
        onClose={() => setModalBalcaoOpen(false)}
        restauranteId={restauranteId}
        nomeRestaurante={nomeRestaurante}
        logoUrl={logoUrl}
        onPedidoQuitado={enviarPedidoQuitadoParaProducao}
        onNotify={handleBalcaoNotify}
      />




      <Dialog open={botQrOpen} onClose={() => setBotQrOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 950, display: "flex", alignItems: "center", gap: 1 }}>
          <WhatsAppIcon sx={{ color: "#16a34a" }} /> Conectar WhatsApp do bot
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.2} alignItems="center" sx={{ py: 1 }}>
            <Alert severity={botConectado ? "success" : "info"} sx={{ width: "100%", borderRadius: 3, fontWeight: 750 }}>
              {botQrMessage || "Preparando conexão com o WhatsApp..."}
            </Alert>

            {!botConectado && (
              <Paper elevation={0} sx={{ width: "100%", p: 1.5, borderRadius: 3, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.2} justifyContent="center">
                  {["Abra o WhatsApp no celular", "Acesse Aparelhos conectados", "Toque em Conectar aparelho e escaneie"].map((step, index) => (
                    <Box key={step} sx={{ flex: 1, display: "flex", gap: 0.8, alignItems: "flex-start" }}>
                      <Avatar sx={{ width: 24, height: 24, bgcolor: "#16a34a", fontSize: 12, fontWeight: 950 }}>{index + 1}</Avatar>
                      <Typography sx={{ fontSize: 12, color: "#475569", fontWeight: 750 }}>{step}</Typography>
                    </Box>
                  ))}
                </Stack>
              </Paper>
            )}

            {botConectado ? (
              <Box sx={{ width: 170, height: 170, borderRadius: "50%", bgcolor: "rgba(22,163,74,.10)", color: "#16a34a", display: "grid", placeItems: "center" }}>
                <CheckCircleIcon sx={{ fontSize: 92 }} />
              </Box>
            ) : botQr ? (
              <Box sx={{ bgcolor: "#fff", p: 2, borderRadius: 4, border: "1px solid #e2e8f0", boxShadow: "0 18px 45px rgba(15,23,42,.12)" }}>
                {String(botQr).startsWith("data:image") ? (
                  <Box component="img" src={botQr} alt="QR Code WhatsApp" sx={{ width: 260, height: 260, display: "block", objectFit: "contain" }} />
                ) : (
                  <QRCode value={botQr} size={260} />
                )}
              </Box>
            ) : (
              <Box sx={{ width: 260, height: 260, borderRadius: 4, bgcolor: "#f8fafc", border: "1px dashed #cbd5e1", display: "grid", placeItems: "center", textAlign: "center", p: 3 }}>
                <Stack alignItems="center" spacing={1.2}>
                  <CircularProgress size={36} />
                  <Typography variant="body2" sx={{ color: "#64748b", fontWeight: 750 }}>Gerando QR Code automaticamente...</Typography>
                </Stack>
              </Box>
            )}
            {!botConectado && <Typography variant="caption" sx={{ color: "#94a3b8", textAlign: "center" }}>A tela reconhece a conexão automaticamente. Não é necessário clicar várias vezes em atualizar.</Typography>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBotQrOpen(false)}>Fechar</Button>
          {!botConectado && <Button variant="contained" startIcon={<QrCode2Icon />} onClick={abrirQrBot} disabled={botQrLoading}>Gerar novo QR</Button>}
        </DialogActions>
      </Dialog>

      <Dialog open={ifoodCancel.open} onClose={() => !ifoodCancel.loading && setIfoodCancel({ open: false, pedido: null, reasons: [], reasonCode: "", loading: false })} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 950, color: "#b91c1c" }}>Cancelar pedido iFood</DialogTitle>
        <DialogContent dividers>
          <Alert severity="warning" sx={{ mb: 2, borderRadius: 2.5 }}>
            O pedido só será removido depois que o iFood confirmar o cancelamento.
          </Alert>
          <TextField
            select
            fullWidth
            label="Motivo aceito pelo iFood"
            value={ifoodCancel.reasonCode}
            onChange={(event) => setIfoodCancel((prev) => ({ ...prev, reasonCode: event.target.value }))}
            disabled={ifoodCancel.loading}
            helperText="Selecione o motivo que corresponde ao ocorrido. Cancelamentos excessivos podem gerar penalidades."
          >
            {ifoodCancel.reasons.map((reason) => (
              <MenuItem key={String(reason.code || reason.id)} value={String(reason.code || reason.id)}>
                {reason.code || reason.id} — {reason.description || reason.descricao || reason.name}
              </MenuItem>
            ))}
          </TextField>
          {ifoodCancel.loading && <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}><CircularProgress size={24} /></Box>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIfoodCancel({ open: false, pedido: null, reasons: [], reasonCode: "", loading: false })} disabled={ifoodCancel.loading}>Voltar</Button>
          <Button variant="contained" color="error" onClick={confirmarCancelamentoIfood} disabled={ifoodCancel.loading || !ifoodCancel.reasonCode}>Solicitar cancelamento</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={avancoDialogOpen} onClose={fecharEscolhaAvanco} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 950 }}>Para onde enviar o pedido?</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ color: "#475569", mb: 1.5 }}>
            Pedido {pedidoAvanco?.nome || pedidoAvanco?.numeroPedido || ""}. Escolha conforme o fluxo real do cliente.
          </Typography>
          <Stack spacing={1}>
            <Button
              variant="contained"
              onClick={() => confirmarSaidaPedido("em_entrega")}
              sx={{ borderRadius: 2, textTransform: "none", fontWeight: 950 }}
            >
              Enviar para entrega
            </Button>
            <Button
              variant="outlined"
              color="success"
              onClick={() => confirmarSaidaPedido("entregue")}
              sx={{ borderRadius: 2, textTransform: "none", fontWeight: 950 }}
            >
              Cliente recebeu no balcão
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={fecharEscolhaAvanco}>Cancelar</Button>
        </DialogActions>
      </Dialog>

      {/* SNACKBAR */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={4500}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Alert
          severity={snackbar.severity}
          variant="filled"
          onClose={() => setSnackbar({ ...snackbar, open: false })}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>

      <ModalDetalhesPedido
        open={pedidoDetalheOpen}
        onClose={fecharDetalhesPedido}
        pedido={pedidoDetalhe}
        onImprimir={handleImprimir}
        onImprimirCozinha={handleImprimirCozinha}
        onAvancar={avancarPedido}
        onFinalizar={finalizarEntrega}
        onAtualizarRastreio={atualizarRastreioIfood}
        tempoMedioEntregaMin={tempoMedioEntregaMin}
        nowMs={nowTick}
      />
    </Box>
  );
}
