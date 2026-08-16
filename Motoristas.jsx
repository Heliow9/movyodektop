import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import BlockIcon from "@mui/icons-material/Block";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import MapIcon from "@mui/icons-material/Map";
import MyLocationIcon from "@mui/icons-material/MyLocation";
import RefreshIcon from "@mui/icons-material/Refresh";
import RouteIcon from "@mui/icons-material/Route";
import StorefrontIcon from "@mui/icons-material/Storefront";
import WifiIcon from "@mui/icons-material/Wifi";
import WifiOffIcon from "@mui/icons-material/WifiOff";
import { io } from "socket.io-client";
import { API_ORIGIN } from "../config";
import {
  atualizarEntregador,
  criarEntregador,
  excluirEntregador,
  fetchEntregadores,
  fetchMe,
} from "../services/api";
import { hasGoogleMapsKey, loadGoogleMaps } from "../utils/googleMapsLoader";

function getRestauranteId() {
  return (
    localStorage.getItem("_id") ||
    localStorage.getItem("restauranteId") ||
    localStorage.getItem("idRestaurante") ||
    ""
  );
}

function getToken() {
  return String(localStorage.getItem("_token") || localStorage.getItem("tokenRestaurante") || "").trim();
}

const emptyForm = { nome: "", email: "", cpf: "", senha: "" };

const getDriverKey = (driver = {}) => String(driver._id || driver.id || driver.entregadorId || driver.email || "");

const parseCoord = (value = {}) => {
  if (typeof value === "string") {
    try { return parseCoord(JSON.parse(value)); } catch (_) { return null; }
  }
  const loc = value?.localizacao || value?.location || value?.coords || value;
  const latitude = Number(loc?.latitude ?? loc?.lat);
  const longitude = Number(loc?.longitude ?? loc?.lng ?? loc?.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
};

const toRad = (value) => (value * Math.PI) / 180;
const distanciaKm = (a, b) => {
  if (!a || !b) return null;
  const R = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const km = R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Number.isFinite(km) ? km : null;
};

const formatDistance = (km) => {
  const n = Number(km);
  if (!Number.isFinite(n)) return "—";
  if (n < 1) return `${Math.round(n * 1000)} m`;
  return `${n.toFixed(2).replace(".", ",")} km`;
};

const formatLastUpdate = (value) => {
  if (!value) return "sem atualização";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "sem atualização";
  const diffMs = Date.now() - date.getTime();
  const min = Math.max(0, Math.floor(diffMs / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `${min} min atrás`;
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
};

const escapeHtml = (value = "") => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

function createMarkerIcon(google, type, active) {
  const isStore = type === "store";
  const size = isStore ? 54 : 48;
  const fillA = isStore ? "#ffd21f" : active ? "#22c55e" : "#cbd5e1";
  const fillB = isStore ? "#ff8a00" : active ? "#facc15" : "#f8fafc";
  const emoji = isStore ? "🏪" : "🏍️";
  const svg = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="${fillA}" offset="0"/>
          <stop stop-color="${fillB}" offset="1"/>
        </linearGradient>
        <filter id="s" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="7" stdDeviation="5" flood-color="#0f172a" flood-opacity="0.28"/>
        </filter>
      </defs>
      <path filter="url(#s)" d="M${size / 2} ${size - 5} C${size / 2} ${size - 5} ${size - 8} ${size / 2} ${size - 8} ${size / 2 - 8} A${size / 2 - 8} ${size / 2 - 8} 0 1 0 8 ${size / 2 - 8} C8 ${size / 2} ${size / 2} ${size - 5} ${size / 2} ${size - 5}Z" fill="url(#g)" stroke="white" stroke-width="4"/>
      <text x="50%" y="46%" text-anchor="middle" dominant-baseline="central" font-size="${isStore ? 22 : 20}">${emoji}</text>
    </svg>`;

  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new google.maps.Size(size, size),
    anchor: new google.maps.Point(size / 2, size - 5),
  };
}

export default function Motoristas() {
  const [restauranteId, setRestauranteId] = useState(getRestauranteId());
  const [restaurante, setRestaurante] = useState(null);
  const [motoristas, setMotoristas] = useState([]);
  const [onlineDrivers, setOnlineDrivers] = useState([]);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [socketStatus, setSocketStatus] = useState("conectando");
  const [loading, setLoading] = useState(true);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapError, setMapError] = useState("");
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [snackbar, setSnackbar] = useState({ open: false, severity: "success", message: "" });

  const mapNodeRef = useRef(null);
  const mapRef = useRef(null);
  const googleRef = useRef(null);
  const storeMarkerRef = useRef(null);
  const storeInfoRef = useRef(null);
  const driverMarkersRef = useRef(new Map());

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const sessao = await window.electron?.obterSessao?.();
        if (alive && sessao?.restauranteId) setRestauranteId(sessao.restauranteId);
      } catch (_) {}
    })();
    return () => { alive = false; };
  }, []);

  const carregarRestaurante = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const { data } = await fetchMe(token.startsWith("Bearer ") ? token : `Bearer ${token}`);
      const payload = data?.restaurante || data;
      setRestaurante(payload || null);
      if (payload?._id || payload?.id) setRestauranteId(String(payload._id || payload.id));
    } catch (err) {
      console.warn("Erro ao carregar dados da loja:", err?.message || err);
    }
  }, []);

  const carregar = useCallback(async () => {
    if (!restauranteId) return;
    try {
      setLoading(true);
      const { data } = await fetchEntregadores(restauranteId);
      setMotoristas(Array.isArray(data) ? data : data?.entregadores || []);
    } catch (err) {
      console.error("Erro ao carregar motoristas:", err);
      setSnackbar({ open: true, severity: "error", message: "Erro ao carregar motoristas." });
    } finally {
      setLoading(false);
    }
  }, [restauranteId]);

  useEffect(() => { carregarRestaurante(); }, [carregarRestaurante]);
  useEffect(() => { carregar(); }, [carregar]);

  useEffect(() => {
    if (!restauranteId) return undefined;
    const socket = io(API_ORIGIN, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 900,
      reconnectionDelayMax: 8000,
      timeout: 12000,
    });

    const join = () => socket.emit("joinRestaurante", { restauranteId });

    const normalizeOnlineList = (lista = []) => {
      if (!Array.isArray(lista)) return;
      setOnlineDrivers(lista.map((item) => ({ ...item, _id: item._id || item.id || item.entregadorId })));
    };

    const upsertLocation = (payload = {}) => {
      const key = getDriverKey(payload);
      if (!key) return;
      setOnlineDrivers((prev) => {
        const next = prev.filter((d) => getDriverKey(d) !== key);
        return [{ ...payload, _id: payload._id || payload.id || payload.entregadorId, status: payload.status ?? true }, ...next];
      });
    };

    socket.on("connect", () => {
      setSocketStatus("online");
      join();
    });
    socket.on("disconnect", () => setSocketStatus("offline"));
    socket.on("connect_error", () => setSocketStatus("erro"));
    socket.io.on("reconnect_attempt", () => setSocketStatus("conectando"));
    socket.io.on("reconnect", () => {
      setSocketStatus("online");
      join();
    });
    socket.on("deliverersOnline", normalizeOnlineList);
    socket.on("entregadoresOnline", normalizeOnlineList);
    socket.on("localizacaoAtualizada", upsertLocation);
    socket.on("delivererLocationUpdated", upsertLocation);
    socket.on("pedidoAceito", carregar);
    socket.on("pedidoAtualizado", carregar);

    return () => socket.disconnect();
  }, [restauranteId, carregar]);

  const lojaCoord = useMemo(() => parseCoord(restaurante?.localizacao), [restaurante]);

  const motoristasOperacao = useMemo(() => {
    const onlineMap = new Map();
    onlineDrivers.forEach((d) => {
      const key = getDriverKey(d);
      if (key) onlineMap.set(key, d);
    });

    const base = motoristas.map((m) => {
      const online = onlineMap.get(getDriverKey(m)) || onlineDrivers.find((d) => d.email && d.email === m.email);
      const loc = parseCoord(online) || parseCoord(m);
      const bloqueado = String(m.statusConta || "ativo").toLowerCase() === "bloqueado" || m.status === false;
      const kmLoja = lojaCoord && loc ? distanciaKm(lojaCoord, loc) : null;
      return {
        ...m,
        ...online,
        _id: m._id || online?._id || online?.id || online?.entregadorId,
        nome: m.nome || online?.nome,
        email: m.email || online?.email,
        cpf: m.cpf,
        localizacao: loc,
        online: Boolean(online && !bloqueado),
        bloqueado,
        kmLoja,
        atualizadoEm: online?.atualizadoEm || online?.updatedAt || m.updatedAt,
        pedidosAtivos: Number(online?.pedidosAtivos || 0),
      };
    });

    onlineDrivers.forEach((d) => {
      const key = getDriverKey(d);
      if (!key || base.some((m) => getDriverKey(m) === key || (d.email && m.email === d.email))) return;
      const loc = parseCoord(d);
      base.push({
        ...d,
        _id: d._id || d.id || d.entregadorId,
        localizacao: loc,
        online: true,
        bloqueado: false,
        kmLoja: lojaCoord && loc ? distanciaKm(lojaCoord, loc) : null,
        pedidosAtivos: Number(d.pedidosAtivos || 0),
      });
    });

    return base.sort((a, b) => Number(b.online) - Number(a.online) || String(a.nome || "").localeCompare(String(b.nome || "")));
  }, [motoristas, onlineDrivers, lojaCoord]);

  const selecionado = useMemo(() => {
    if (!selectedDriverId) return null;
    return motoristasOperacao.find((m) => getDriverKey(m) === selectedDriverId) || null;
  }, [motoristasOperacao, selectedDriverId]);

  const stats = useMemo(() => {
    const ativos = motoristasOperacao.filter((m) => !m.bloqueado).length;
    const online = motoristasOperacao.filter((m) => m.online).length;
    const comGps = motoristasOperacao.filter((m) => parseCoord(m)).length;
    const entregasAtivas = motoristasOperacao.reduce((sum, m) => sum + Number(m.pedidosAtivos || 0), 0);
    return { ativos, online, comGps, entregasAtivas };
  }, [motoristasOperacao]);

  useEffect(() => {
    let cancelled = false;
    if (!hasGoogleMapsKey() || !lojaCoord || !mapNodeRef.current || mapRef.current) return undefined;

    setMapLoading(true);
    setMapError("");

    loadGoogleMaps(["places", "geometry"])
      .then((google) => {
        if (cancelled || !mapNodeRef.current) return;
        googleRef.current = google;
        mapRef.current = new google.maps.Map(mapNodeRef.current, {
          center: { lat: lojaCoord.latitude, lng: lojaCoord.longitude },
          zoom: 14,
          clickableIcons: false,
          fullscreenControl: true,
          mapTypeControl: false,
          streetViewControl: false,
          zoomControl: true,
          gestureHandling: "greedy",
          styles: [
            { elementType: "geometry", stylers: [{ color: "#1f2937" }] },
            { elementType: "labels.text.stroke", stylers: [{ color: "#111827" }] },
            { elementType: "labels.text.fill", stylers: [{ color: "#f8fafc" }] },
            { featureType: "road", elementType: "geometry", stylers: [{ color: "#334155" }] },
            { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#f59e0b" }] },
            { featureType: "water", elementType: "geometry", stylers: [{ color: "#0f172a" }] },
            { featureType: "poi", stylers: [{ visibility: "off" }] },
          ],
        });
      })
      .catch((err) => {
        if (!cancelled) setMapError(err?.message || "Erro ao carregar Google Maps.");
      })
      .finally(() => {
        if (!cancelled) setMapLoading(false);
      });

    return () => {
      cancelled = true;
      driverMarkersRef.current.forEach(({ marker }) => marker?.setMap?.(null));
      driverMarkersRef.current = new Map();
      storeMarkerRef.current?.setMap?.(null);
      storeMarkerRef.current = null;
      storeInfoRef.current = null;
      mapRef.current = null;
    };
  }, [lojaCoord]);

  useEffect(() => {
    const google = googleRef.current;
    const map = mapRef.current;
    if (!google || !map || !lojaCoord) return;

    const storePosition = { lat: lojaCoord.latitude, lng: lojaCoord.longitude };
    const storeContent = `<strong>${escapeHtml(restaurante?.nome || "Loja")}</strong><br/>Ponto da loja`;

    if (!storeMarkerRef.current) {
      storeInfoRef.current = new google.maps.InfoWindow({ content: storeContent });
      storeMarkerRef.current = new google.maps.Marker({
        map,
        position: storePosition,
        title: restaurante?.nome || "Loja",
        icon: createMarkerIcon(google, "store", true),
      });
      storeMarkerRef.current.addListener("click", () => storeInfoRef.current.open({ map, anchor: storeMarkerRef.current }));
    } else {
      storeMarkerRef.current.setPosition(storePosition);
      storeInfoRef.current?.setContent(storeContent);
    }

    const ativos = new Set();
    motoristasOperacao.forEach((m) => {
      const loc = parseCoord(m);
      const key = getDriverKey(m);
      if (!loc || !key) return;
      ativos.add(key);
      const position = { lat: loc.latitude, lng: loc.longitude };
      const popupHtml = `<strong>${escapeHtml(m.nome || "Motorista")}</strong><br/>${m.online ? "Online" : "Offline"}<br/>Distância: ${formatDistance(m.kmLoja)}<br/>Atualizado: ${formatLastUpdate(m.atualizadoEm)}`;
      const current = driverMarkersRef.current.get(key);
      if (current) {
        current.marker.setPosition(position);
        current.marker.setIcon(createMarkerIcon(google, "driver", m.online));
        current.info.setContent(popupHtml);
      } else {
        const info = new google.maps.InfoWindow({ content: popupHtml });
        const marker = new google.maps.Marker({
          map,
          position,
          title: m.nome || "Motorista",
          icon: createMarkerIcon(google, "driver", m.online),
        });
        marker.addListener("click", () => {
          setSelectedDriverId(key);
          info.open({ map, anchor: marker });
        });
        driverMarkersRef.current.set(key, { marker, info });
      }
    });

    driverMarkersRef.current.forEach(({ marker }, key) => {
      if (!ativos.has(key)) {
        marker.setMap(null);
        driverMarkersRef.current.delete(key);
      }
    });
  }, [motoristasOperacao, lojaCoord, restaurante?.nome]);

  useEffect(() => {
    const map = mapRef.current;
    const loc = parseCoord(selecionado);
    if (!map || !loc) return;
    map.panTo({ lat: loc.latitude, lng: loc.longitude });
    map.setZoom(Math.max(map.getZoom() || 14, 16));
  }, [selecionado]);

  const centralizarTudo = () => {
    const google = googleRef.current;
    const map = mapRef.current;
    if (!google || !map || !lojaCoord) return;
    const bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: lojaCoord.latitude, lng: lojaCoord.longitude });
    motoristasOperacao.forEach((m) => {
      const loc = parseCoord(m);
      if (loc) bounds.extend({ lat: loc.latitude, lng: loc.longitude });
    });
    map.fitBounds(bounds, 80);
    google.maps.event.addListenerOnce(map, "idle", () => {
      if ((map.getZoom() || 0) > 15) map.setZoom(15);
    });
  };

  const abrirNovo = () => {
    setEditing(null);
    setForm(emptyForm);
    setOpen(true);
  };

  const abrirEditar = (m) => {
    setEditing(m);
    setForm({ nome: m.nome || "", email: m.email || "", cpf: m.cpf || "", senha: "" });
    setOpen(true);
  };

  const salvar = async () => {
    if (!form.nome.trim() || !form.email.trim() || !form.cpf.trim()) {
      setSnackbar({ open: true, severity: "warning", message: "Nome, e-mail e CPF são obrigatórios." });
      return;
    }
    if (!editing && !form.senha.trim()) {
      setSnackbar({ open: true, severity: "warning", message: "Informe uma senha inicial para o motorista." });
      return;
    }

    try {
      setSaving(true);
      if (editing?._id) {
        const payload = { nome: form.nome, email: form.email, cpf: form.cpf };
        if (form.senha.trim()) payload.senha = form.senha.trim();
        await atualizarEntregador(editing._id, payload);
      } else {
        await criarEntregador({ ...form, restauranteId });
      }
      setOpen(false);
      await carregar();
      setSnackbar({ open: true, severity: "success", message: editing ? "Motorista atualizado." : "Motorista cadastrado." });
    } catch (err) {
      const msg = err?.response?.data?.error || err?.response?.data?.message || "Erro ao salvar motorista.";
      setSnackbar({ open: true, severity: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const alternarBloqueio = async (m) => {
    const bloqueado = String(m.statusConta || "ativo").toLowerCase() === "bloqueado" || m.status === false;
    try {
      await atualizarEntregador(m._id, { statusConta: bloqueado ? "ativo" : "bloqueado" });
      await carregar();
      setSnackbar({ open: true, severity: "success", message: bloqueado ? "Motorista reativado." : "Motorista bloqueado." });
    } catch (err) {
      setSnackbar({ open: true, severity: "error", message: "Erro ao alterar acesso do motorista." });
    }
  };

  const remover = async (m) => {
    if (!window.confirm(`Excluir motorista ${m.nome}?`)) return;
    try {
      await excluirEntregador(m._id);
      await carregar();
      setSnackbar({ open: true, severity: "success", message: "Motorista excluído." });
    } catch (err) {
      setSnackbar({ open: true, severity: "error", message: "Erro ao excluir motorista." });
    }
  };

  const socketChip = socketStatus === "online"
    ? { color: "success", icon: <WifiIcon />, label: "Tempo real online" }
    : socketStatus === "conectando"
      ? { color: "warning", icon: <WifiIcon />, label: "Conectando mapa" }
      : { color: "default", icon: <WifiOffIcon />, label: "Tempo real offline" };

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, minHeight: "100vh", background: "radial-gradient(circle at top left, rgba(255,210,31,.20), transparent 32%), linear-gradient(180deg, #fff8ec 0%, #f8fafc 100%)" }}>
      <Paper sx={{ p: 2.5, borderRadius: 5, mb: 2, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap", border: "1px solid rgba(255,138,0,.18)", boxShadow: "0 18px 50px rgba(15,23,42,.08)" }}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: .5 }}>
            <Chip size="small" icon={<MapIcon />} label="Central de entregas" sx={{ fontWeight: 950, bgcolor: "#111827", color: "#ffd21f", "& .MuiChip-icon": { color: "#ffd21f" } }} />
            <Chip size="small" icon={socketChip.icon} color={socketChip.color} label={socketChip.label} sx={{ fontWeight: 900 }} />
            <Chip size="small" label="Google Maps" sx={{ fontWeight: 950, bgcolor: "rgba(34,197,94,.12)", color: "#166534" }} />
          </Stack>
          <Typography variant="h5" sx={{ fontWeight: 950, color: "#111827" }}>Motoristas</Typography>
          <Typography variant="body2" sx={{ color: "#64748b" }}>Gestão operacional com Google Maps, GPS ao vivo e controle de acesso dos entregadores.</Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Chip icon={<LocalShippingIcon />} label={`${stats.ativos} ativos`} color="success" sx={{ fontWeight: 900 }} />
          <Chip icon={<MyLocationIcon />} label={`${stats.online} online`} sx={{ fontWeight: 900, bgcolor: "rgba(255,210,31,.22)" }} />
          <Tooltip title="Centralizar mapa"><IconButton onClick={centralizarTudo}><MyLocationIcon /></IconButton></Tooltip>
          <Tooltip title="Atualizar"><IconButton onClick={() => { carregar(); carregarRestaurante(); }}><RefreshIcon /></IconButton></Tooltip>
          <Button variant="contained" startIcon={<AddIcon />} onClick={abrirNovo} sx={{ borderRadius: 3, fontWeight: 950, bgcolor: "#111827", color: "#ffd21f", "&:hover": { bgcolor: "#000" } }}>Novo motorista</Button>
        </Stack>
      </Paper>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        {[
          { label: "Online agora", value: stats.online, icon: <WifiIcon /> },
          { label: "Com localização", value: stats.comGps, icon: <MyLocationIcon /> },
          { label: "Entregas ativas", value: stats.entregasAtivas, icon: <RouteIcon /> },
          { label: "Cadastrados", value: motoristas.length, icon: <LocalShippingIcon /> },
        ].map((item) => (
          <Grid item xs={12} sm={6} md={3} key={item.label}>
            <Paper sx={{ p: 2, borderRadius: 4, border: "1px solid rgba(148,163,184,.22)", background: "linear-gradient(135deg, #fff, #fff7ed)" }}>
              <Stack direction="row" spacing={1.2} alignItems="center">
                <Box sx={{ width: 42, height: 42, borderRadius: 3, display: "grid", placeItems: "center", bgcolor: "#111827", color: "#ffd21f" }}>{item.icon}</Box>
                <Box>
                  <Typography sx={{ fontWeight: 950, fontSize: 22, lineHeight: 1 }}>{item.value}</Typography>
                  <Typography variant="caption" sx={{ color: "#64748b", fontWeight: 800 }}>{item.label}</Typography>
                </Box>
              </Stack>
            </Paper>
          </Grid>
        ))}
      </Grid>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 430px" },
          gap: 2,
          alignItems: "stretch",
          width: "100%",
        }}
      >
        <Box sx={{ minWidth: 0, width: "100%" }}>
          <Paper sx={{ height: { xs: 420, md: 620 }, borderRadius: 5, overflow: "hidden", position: "relative", border: "1px solid rgba(15,23,42,.12)", boxShadow: "0 24px 70px rgba(15,23,42,.16)", bgcolor: "#0f172a" }}>
            {!hasGoogleMapsKey() ? (
              <Stack alignItems="center" justifyContent="center" sx={{ height: "100%", color: "#fff", p: 3, textAlign: "center" }} spacing={1}>
                <MapIcon sx={{ fontSize: 54, color: "#ffd21f" }} />
                <Typography sx={{ fontWeight: 950, fontSize: 20 }}>Mapa aguardando chave do Google Maps</Typography>
                <Typography sx={{ maxWidth: 560, color: "rgba(255,255,255,.72)" }}>Configure VITE_GOOGLE_MAPS_API_KEY no build do Desktop. A chave não fica gravada no código.</Typography>
              </Stack>
            ) : !lojaCoord ? (
              <Stack alignItems="center" justifyContent="center" sx={{ height: "100%", color: "#fff", p: 3, textAlign: "center" }} spacing={1}>
                <StorefrontIcon sx={{ fontSize: 54, color: "#ffd21f" }} />
                <Typography sx={{ fontWeight: 950, fontSize: 20 }}>Localização da loja não configurada</Typography>
                <Typography sx={{ maxWidth: 560, color: "rgba(255,255,255,.72)" }}>Salve o endereço completo em Configurações. A API usa Google Geocoding para salvar a coordenada real da loja automaticamente.</Typography>
              </Stack>
            ) : mapError ? (
              <Stack alignItems="center" justifyContent="center" sx={{ height: "100%", color: "#fff", p: 3, textAlign: "center" }} spacing={1}>
                <MapIcon sx={{ fontSize: 54, color: "#ffd21f" }} />
                <Typography sx={{ fontWeight: 950, fontSize: 20 }}>Erro ao carregar Google Maps</Typography>
                <Typography sx={{ maxWidth: 560, color: "rgba(255,255,255,.72)" }}>{mapError}</Typography>
              </Stack>
            ) : (
              <>
                <Box ref={mapNodeRef} sx={{ width: "100%", height: "100%" }} />
                {mapLoading && (
                  <Stack alignItems="center" justifyContent="center" sx={{ position: "absolute", inset: 0, bgcolor: "rgba(15,23,42,.76)", color: "#fff" }} spacing={1}>
                    <CircularProgress size={28} sx={{ color: "#ffd21f" }} />
                    <Typography sx={{ fontWeight: 900 }}>Carregando Google Maps...</Typography>
                  </Stack>
                )}
              </>
            )}

            <Paper sx={{ position: "absolute", top: 16, left: 16, right: { xs: 16, sm: "auto" }, p: 1.4, borderRadius: 4, bgcolor: "rgba(255,255,255,.92)", backdropFilter: "blur(16px)", minWidth: { sm: 280 } }}>
              <Stack direction="row" spacing={1.2} alignItems="center">
                <Box sx={{ width: 38, height: 38, borderRadius: 3, display: "grid", placeItems: "center", background: "linear-gradient(135deg, #ffd21f, #ff8a00)", color: "#111827" }}><StorefrontIcon /></Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 950, lineHeight: 1.1 }}>{restaurante?.nome || "Sua loja"}</Typography>
                  <Typography variant="caption" sx={{ color: "#64748b" }}>{stats.online} motorista(s) conectado(s)</Typography>
                </Box>
              </Stack>
            </Paper>
          </Paper>
        </Box>

        <Box sx={{ minWidth: 0, width: "100%" }}>
          <Paper sx={{ p: 2, borderRadius: 5, height: { lg: 620 }, overflow: "hidden", display: "flex", flexDirection: "column", border: "1px solid rgba(148,163,184,.22)" }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Box>
                <Typography sx={{ fontWeight: 950, fontSize: 18 }}>Operação ao vivo</Typography>
                <Typography variant="caption" sx={{ color: "#64748b" }}>Clique no motorista para focar no mapa.</Typography>
              </Box>
              <Chip size="small" label={`${motoristasOperacao.length} total`} sx={{ fontWeight: 900 }} />
            </Stack>
            <Divider sx={{ mb: 1.5 }} />

            {loading ? (
              <Stack alignItems="center" sx={{ py: 8 }}><CircularProgress /></Stack>
            ) : motoristasOperacao.length === 0 ? (
              <Paper variant="outlined" sx={{ p: 4, borderRadius: 4, textAlign: "center" }}>
                <Typography sx={{ fontWeight: 900 }}>Nenhum motorista cadastrado ainda.</Typography>
                <Button sx={{ mt: 2 }} variant="contained" onClick={abrirNovo}>Cadastrar primeiro motorista</Button>
              </Paper>
            ) : (
              <Stack spacing={1.2} sx={{ overflowY: "auto", pr: .5, pb: 1 }}>
                {motoristasOperacao.map((m) => {
                  const key = getDriverKey(m);
                  const loc = parseCoord(m);
                  const selected = key && selectedDriverId === key;
                  return (
                    <Paper
                      key={key || m.email}
                      onClick={() => key && setSelectedDriverId(key)}
                      sx={{
                        p: 1.6,
                        borderRadius: 4,
                        cursor: "pointer",
                        border: selected ? "2px solid #ff8a00" : "1px solid rgba(148,163,184,.22)",
                        background: selected ? "linear-gradient(135deg, rgba(255,210,31,.22), #fff)" : "#fff",
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                        <Box sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                            <Typography sx={{ fontWeight: 950, fontSize: 16 }}>{m.nome || "Motorista"}</Typography>
                            <Chip size="small" icon={m.online ? <WifiIcon /> : <WifiOffIcon />} color={m.online ? "success" : "default"} label={m.online ? "Online" : "Offline"} sx={{ fontWeight: 900 }} />
                            {m.bloqueado && <Chip size="small" label="Bloqueado" color="warning" sx={{ fontWeight: 900 }} />}
                          </Stack>
                          <Typography variant="body2" sx={{ color: "#64748b", wordBreak: "break-all" }}>{m.email}</Typography>
                        </Box>
                        <Stack direction="row" spacing={.4}>
                          <Tooltip title="Editar"><IconButton size="small" onClick={(e) => { e.stopPropagation(); abrirEditar(m); }}><EditIcon fontSize="small" /></IconButton></Tooltip>
                          <Tooltip title={m.bloqueado ? "Ativar" : "Bloquear"}><IconButton size="small" color={m.bloqueado ? "success" : "warning"} onClick={(e) => { e.stopPropagation(); alternarBloqueio(m); }}>{m.bloqueado ? <CheckCircleIcon fontSize="small" /> : <BlockIcon fontSize="small" />}</IconButton></Tooltip>
                          <Tooltip title="Excluir"><IconButton size="small" color="error" onClick={(e) => { e.stopPropagation(); remover(m); }}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                        </Stack>
                      </Stack>

                      <Grid container spacing={1} sx={{ mt: 1 }}>
                        <Grid item xs={6}>
                          <Chip size="small" icon={<RouteIcon />} label={formatDistance(m.kmLoja)} sx={{ width: "100%", justifyContent: "flex-start", fontWeight: 900 }} />
                        </Grid>
                        <Grid item xs={6}>
                          <Chip size="small" icon={<AccessTimeIcon />} label={formatLastUpdate(m.atualizadoEm)} sx={{ width: "100%", justifyContent: "flex-start", fontWeight: 900 }} />
                        </Grid>
                        <Grid item xs={12}>
                          <Typography variant="caption" sx={{ color: loc ? "#16a34a" : "#b45309", fontWeight: 800 }}>
                            {loc ? `GPS: ${loc.latitude.toFixed(6)}, ${loc.longitude.toFixed(6)}` : "Aguardando primeira localização do app motorista"}
                          </Typography>
                        </Grid>
                      </Grid>
                    </Paper>
                  );
                })}
              </Stack>
            )}
          </Paper>
        </Box>
      </Box>

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 950 }}>{editing ? "Editar motorista" : "Novo motorista"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label="Nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} fullWidth />
            <TextField label="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} fullWidth />
            <TextField label="CPF" value={form.cpf} onChange={(e) => setForm({ ...form, cpf: e.target.value })} fullWidth />
            <TextField label={editing ? "Nova senha (opcional)" : "Senha inicial"} type="password" value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} fullWidth />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={salvar} disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={snackbar.open} autoHideDuration={4500} anchorOrigin={{ vertical: "top", horizontal: "right" }} onClose={() => setSnackbar({ ...snackbar, open: false })}>
        <Alert severity={snackbar.severity} variant="filled" onClose={() => setSnackbar({ ...snackbar, open: false })}>{snackbar.message}</Alert>
      </Snackbar>
    </Box>
  );
}
