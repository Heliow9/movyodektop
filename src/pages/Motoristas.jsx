import React, { useEffect, useMemo, useState } from "react";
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
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AssignmentTurnedInIcon from "@mui/icons-material/AssignmentTurnedIn";
import BlockIcon from "@mui/icons-material/Block";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import MapIcon from "@mui/icons-material/Map";
import MyLocationIcon from "@mui/icons-material/MyLocation";
import RefreshIcon from "@mui/icons-material/Refresh";
import RouteIcon from "@mui/icons-material/Route";
import {
  api,
  atualizarEntregador,
  criarEntregador,
  excluirEntregador,
  fetchEntregadores,
} from "../services/api";

function getRestauranteId() {
  return (
    localStorage.getItem("_id") ||
    localStorage.getItem("restauranteId") ||
    localStorage.getItem("idRestaurante") ||
    ""
  );
}

const emptyForm = { nome: "", email: "", cpf: "", senha: "" };
const RECIFE_CENTER = { lat: -8.0476, lng: -34.8770 };

function asList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.entregadores)) return data.entregadores;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.pedidos)) return data.pedidos;
  return [];
}

function getId(obj) {
  return String(obj?._id || obj?.id || obj?.entregadorId?._id || obj?.entregadorId || "");
}

function getPedidoEntregadorId(pedido) {
  const raw = pedido?.entregador || pedido?.entregadorId || pedido?.motoristaId || pedido?.motoboyId;
  if (!raw) return "";
  if (typeof raw === "object") return String(raw._id || raw.id || "");
  return String(raw);
}

function toNumberCoord(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function getCoord(source) {
  const candidates = [
    source?.localizacao,
    source?.ultimaLocalizacao,
    source?.posicaoAtual,
    source?.coords,
    source?.location,
    source?.entregadorId?.localizacao,
    source?.entregador?.localizacao,
    source,
  ];

  for (const c of candidates) {
    const lat = toNumberCoord(c?.latitude ?? c?.lat);
    const lng = toNumberCoord(c?.longitude ?? c?.lng ?? c?.lon);
    if (lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function formatHora(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function statusContaBloqueado(m) {
  return String(m.statusConta || "ativo").toLowerCase() === "bloqueado" || m.status === false;
}

function buildMapSrc(coords) {
  const center = coords[0] || RECIFE_CENTER;
  const delta = coords.length > 1 ? 0.08 : 0.035;
  const bbox = [
    center.lng - delta,
    center.lat - delta,
    center.lng + delta,
    center.lat + delta,
  ].map((n) => n.toFixed(6)).join("%2C");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${center.lat.toFixed(6)}%2C${center.lng.toFixed(6)}`;
}

function projectPin(coord, coords) {
  if (coords.length <= 1) return { left: "50%", top: "50%" };
  const lats = coords.map((c) => c.lat);
  const lngs = coords.map((c) => c.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = Math.max(maxLat - minLat, 0.001);
  const spanLng = Math.max(maxLng - minLng, 0.001);
  const x = 10 + ((coord.lng - minLng) / spanLng) * 80;
  const y = 90 - ((coord.lat - minLat) / spanLat) * 80;
  return { left: `${x}%`, top: `${y}%` };
}

function StatCard({ icon, label, value, color = "#0A2A4A", hint }) {
  return (
    <Paper sx={{ p: 2, borderRadius: 3, border: "1px solid rgba(148,163,184,.25)", height: "100%" }}>
      <Stack direction="row" spacing={1.5} alignItems="center">
        <Box sx={{ width: 42, height: 42, borderRadius: 2.5, display: "grid", placeItems: "center", bgcolor: `${color}14`, color }}>
          {icon}
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="caption" sx={{ color: "#64748b", fontWeight: 800, textTransform: "uppercase" }}>{label}</Typography>
          <Typography sx={{ fontWeight: 950, fontSize: 24, color }}>{value}</Typography>
          {hint ? <Typography variant="caption" sx={{ color: "#94a3b8" }}>{hint}</Typography> : null}
        </Box>
      </Stack>
    </Paper>
  );
}

function MotoristasMap({ motoristas }) {
  const withCoords = motoristas.filter((m) => m.coord);
  const coords = withCoords.map((m) => m.coord);
  const mapSrc = buildMapSrc(coords);

  return (
    <Paper sx={{ p: 2, borderRadius: 4, border: "1px solid rgba(148,163,184,.25)", overflow: "hidden" }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <Box>
          <Typography sx={{ fontWeight: 950, color: "#0A2A4A" }}>Acompanhamento em mapa</Typography>
          <Typography variant="body2" sx={{ color: "#64748b" }}>
            Motoristas com localização enviada pelo app aparecem sobre o mapa.
          </Typography>
        </Box>
        <Chip icon={<MyLocationIcon />} label={`${withCoords.length} com localização`} sx={{ fontWeight: 800 }} />
      </Stack>

      <Box sx={{ position: "relative", height: { xs: 340, md: 440 }, borderRadius: 3, overflow: "hidden", bgcolor: "#e2e8f0", border: "1px solid rgba(15,23,42,.12)" }}>
        <Box
          component="iframe"
          title="Mapa de motoristas"
          src={mapSrc}
          sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, filter: "saturate(.95)" }}
        />
        <Box sx={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          {withCoords.map((m) => {
            const pos = projectPin(m.coord, coords);
            return (
              <Tooltip key={m.id} title={`${m.nome} - ${m.statusLabel}`} placement="top" arrow>
                <Box
                  sx={{
                    position: "absolute",
                    ...pos,
                    transform: "translate(-50%, -100%)",
                    minWidth: 34,
                    height: 34,
                    px: 1,
                    borderRadius: "999px 999px 999px 4px",
                    bgcolor: m.emRota ? "#f97316" : m.online ? "#16a34a" : "#0ea5e9",
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 950,
                    boxShadow: "0 12px 30px rgba(15,23,42,.28)",
                    border: "2px solid #fff",
                  }}
                >
                  {String(m.nome || "?").slice(0, 1).toUpperCase()}
                </Box>
              </Tooltip>
            );
          })}
        </Box>
        {!withCoords.length ? (
          <Box sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", bgcolor: "rgba(255,255,255,.75)", textAlign: "center", p: 3 }}>
            <Box>
              <MapIcon sx={{ fontSize: 46, color: "#94a3b8" }} />
              <Typography sx={{ fontWeight: 900, color: "#0f172a" }}>Aguardando localização dos motoristas</Typography>
              <Typography variant="body2" sx={{ color: "#64748b" }}>Quando o app do motorista enviar latitude e longitude, o acompanhamento aparece aqui.</Typography>
            </Box>
          </Box>
        ) : null}
      </Box>
    </Paper>
  );
}

export default function Motoristas() {
  const [restauranteId, setRestauranteId] = useState(getRestauranteId());
  const [motoristas, setMotoristas] = useState([]);
  const [onlineHoje, setOnlineHoje] = useState([]);
  const [pedidosAtivos, setPedidosAtivos] = useState([]);
  const [resumoDia, setResumoDia] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [filtro, setFiltro] = useState("todos");
  const [snackbar, setSnackbar] = useState({ open: false, severity: "success", message: "" });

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

  const carregar = async () => {
    if (!restauranteId) return;
    try {
      setLoading(true);
      const [entregadoresRes, onlineRes, pedidosRes] = await Promise.allSettled([
        fetchEntregadores(restauranteId),
        api.get(`/api/entregadores-online/${restauranteId}`),
        api.get(`/api/pedidos/ativos/${restauranteId}`),
      ]);

      const entregadores = entregadoresRes.status === "fulfilled" ? asList(entregadoresRes.value.data) : [];
      setMotoristas(entregadores);
      setOnlineHoje(onlineRes.status === "fulfilled" ? asList(onlineRes.value.data) : []);
      setPedidosAtivos(pedidosRes.status === "fulfilled" ? asList(pedidosRes.value.data) : []);

      const resumoEntries = await Promise.allSettled(
        entregadores
          .map((m) => getId(m))
          .filter(Boolean)
          .map(async (id) => {
            const res = await api.get(`/api/pedidos/resumo-dia/${id}`, { params: { restauranteId } });
            return [id, res.data || {}];
          })
      );

      setResumoDia(Object.fromEntries(
        resumoEntries
          .filter((r) => r.status === "fulfilled")
          .map((r) => r.value)
      ));
    } catch (err) {
      console.error("Erro ao carregar motoristas:", err);
      setSnackbar({ open: true, severity: "error", message: "Erro ao carregar motoristas." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { carregar(); /* eslint-disable-next-line */ }, [restauranteId]);

  const onlineById = useMemo(() => {
    const map = new Map();
    onlineHoje.forEach((o) => {
      const id = getId(o?.entregadorId || o?.entregador || o);
      if (id) map.set(id, o);
    });
    return map;
  }, [onlineHoje]);

  const pedidosPorMotorista = useMemo(() => {
    const map = new Map();
    pedidosAtivos.forEach((p) => {
      const id = getPedidoEntregadorId(p);
      if (!id) return;
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(p);
    });
    return map;
  }, [pedidosAtivos]);

  const motoristasOperacionais = useMemo(() => {
    return motoristas.map((m) => {
      const id = getId(m);
      const onlineInfo = onlineById.get(id);
      const coord = getCoord(onlineInfo) || getCoord(m);
      const pedidos = pedidosPorMotorista.get(id) || [];
      const bloqueado = statusContaBloqueado(m);
      const online = !!onlineInfo && !bloqueado;
      const emRota = pedidos.length > 0;
      const statusLabel = bloqueado ? "Bloqueado" : emRota ? "Em rota" : online ? "Online" : "Disponível";
      return {
        ...m,
        id,
        nome: m.nome || "Motorista",
        coord,
        online,
        emRota,
        bloqueado,
        statusLabel,
        pedidosAtivos: pedidos,
        entradasHoje: onlineInfo?.dataEntrada || onlineInfo?.createdAt || onlineInfo?.updatedAt,
        entregasHoje: Number(resumoDia[id]?.entregasHoje || 0),
      };
    });
  }, [motoristas, onlineById, pedidosPorMotorista, resumoDia]);

  const motoristasFiltrados = useMemo(() => {
    if (filtro === "online") return motoristasOperacionais.filter((m) => m.online);
    if (filtro === "rota") return motoristasOperacionais.filter((m) => m.emRota);
    if (filtro === "bloqueados") return motoristasOperacionais.filter((m) => m.bloqueado);
    return motoristasOperacionais;
  }, [filtro, motoristasOperacionais]);

  const stats = useMemo(() => {
    const ativos = motoristasOperacionais.filter((m) => !m.bloqueado).length;
    const online = motoristasOperacionais.filter((m) => m.online).length;
    const emRota = motoristasOperacionais.filter((m) => m.emRota).length;
    const entregasHoje = motoristasOperacionais.reduce((acc, m) => acc + Number(m.entregasHoje || 0), 0);
    const semMotorista = pedidosAtivos.filter((p) => !getPedidoEntregadorId(p)).length;
    return { ativos, online, emRota, entregasHoje, semMotorista };
  }, [motoristasOperacionais, pedidosAtivos]);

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
    const bloqueado = statusContaBloqueado(m);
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

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, minHeight: "100vh", background: "linear-gradient(180deg, #fff8fc 0%, #f4f7fb 100%)" }}>
      <Paper sx={{ p: 2.5, borderRadius: 4, mb: 2, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 950, color: "#0A2A4A" }}>Motoristas</Typography>
          <Typography variant="body2" sx={{ color: "#64748b" }}>Cadastre, acompanhe rotas e consulte relatórios operacionais dos entregadores.</Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
          <TextField select size="small" label="Filtro" value={filtro} onChange={(e) => setFiltro(e.target.value)} sx={{ minWidth: 150 }}>
            <MenuItem value="todos">Todos</MenuItem>
            <MenuItem value="online">Online</MenuItem>
            <MenuItem value="rota">Em rota</MenuItem>
            <MenuItem value="bloqueados">Bloqueados</MenuItem>
          </TextField>
          <Tooltip title="Atualizar"><IconButton onClick={carregar}><RefreshIcon /></IconButton></Tooltip>
          <Button variant="contained" startIcon={<AddIcon />} onClick={abrirNovo} sx={{ borderRadius: 3, fontWeight: 900 }}>Novo motorista</Button>
        </Stack>
      </Paper>

      {loading ? (
        <Stack alignItems="center" sx={{ py: 8 }}><CircularProgress /></Stack>
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid item xs={12} sm={6} lg={3}><StatCard icon={<LocalShippingIcon />} label="Ativos" value={stats.ativos} color="#16a34a" /></Grid>
            <Grid item xs={12} sm={6} lg={3}><StatCard icon={<MyLocationIcon />} label="Online hoje" value={stats.online} color="#0ea5e9" /></Grid>
            <Grid item xs={12} sm={6} lg={3}><StatCard icon={<RouteIcon />} label="Em rota" value={stats.emRota} color="#f97316" hint={`${stats.semMotorista} pedido(s) sem motorista`} /></Grid>
            <Grid item xs={12} sm={6} lg={3}><StatCard icon={<AssignmentTurnedInIcon />} label="Entregas hoje" value={stats.entregasHoje} color="#7c3aed" /></Grid>
          </Grid>

          <Grid container spacing={2}>
            <Grid item xs={12} lg={7}>
              <MotoristasMap motoristas={motoristasFiltrados} />
            </Grid>
            <Grid item xs={12} lg={5}>
              <Paper sx={{ p: 2, borderRadius: 4, border: "1px solid rgba(148,163,184,.25)", height: "100%" }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                  <Box>
                    <Typography sx={{ fontWeight: 950, color: "#0A2A4A" }}>Operação em tempo real</Typography>
                    <Typography variant="body2" sx={{ color: "#64748b" }}>Status, localização e pedidos vinculados.</Typography>
                  </Box>
                  <Chip label={`${motoristasFiltrados.length} motoristas`} sx={{ fontWeight: 800 }} />
                </Stack>
                <Divider sx={{ mb: 1.5 }} />

                {motoristasFiltrados.length === 0 ? (
                  <Paper sx={{ p: 4, borderRadius: 3, textAlign: "center", bgcolor: "#f8fafc" }}>
                    <Typography sx={{ fontWeight: 900 }}>Nenhum motorista neste filtro.</Typography>
                    <Typography variant="body2" sx={{ color: "#64748b" }}>Cadastre um motorista ou altere o filtro.</Typography>
                  </Paper>
                ) : (
                  <Stack spacing={1.2} sx={{ maxHeight: 440, overflow: "auto", pr: 0.5 }}>
                    {motoristasFiltrados.map((m) => (
                      <Paper key={m.id} sx={{ p: 1.5, borderRadius: 3, border: "1px solid rgba(148,163,184,.20)" }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 950 }}>{m.nome}</Typography>
                            <Typography variant="body2" sx={{ color: "#64748b", wordBreak: "break-all" }}>{m.email}</Typography>
                            <Typography variant="caption" sx={{ color: "#94a3b8" }}>
                              Entrada: {formatHora(m.entradasHoje)} {m.coord ? `• ${m.coord.lat.toFixed(5)}, ${m.coord.lng.toFixed(5)}` : "• sem localização"}
                            </Typography>
                          </Box>
                          <Chip
                            size="small"
                            color={m.bloqueado ? "default" : m.emRota ? "warning" : m.online ? "success" : "info"}
                            label={m.statusLabel}
                            sx={{ fontWeight: 800 }}
                          />
                        </Stack>
                        <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mt: 1 }}>
                          <Chip size="small" label={`${m.pedidosAtivos.length} pedido(s) ativo(s)`} />
                          <Chip size="small" label={`${m.entregasHoje} entregue(s) hoje`} />
                        </Stack>
                        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                          <Button size="small" startIcon={<EditIcon />} onClick={() => abrirEditar(m)}>Editar</Button>
                          <Button size="small" color={m.bloqueado ? "success" : "warning"} startIcon={m.bloqueado ? <CheckCircleIcon /> : <BlockIcon />} onClick={() => alternarBloqueio(m)}>
                            {m.bloqueado ? "Ativar" : "Bloquear"}
                          </Button>
                          <IconButton size="small" color="error" onClick={() => remover(m)}><DeleteIcon fontSize="small" /></IconButton>
                        </Stack>
                      </Paper>
                    ))}
                  </Stack>
                )}
              </Paper>
            </Grid>
          </Grid>

          <Paper sx={{ p: 2, borderRadius: 4, border: "1px solid rgba(148,163,184,.25)", mt: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Box>
                <Typography sx={{ fontWeight: 950, color: "#0A2A4A" }}>Relatório de motoristas</Typography>
                <Typography variant="body2" sx={{ color: "#64748b" }}>Resumo diário por motorista para acompanhamento e fechamento operacional.</Typography>
              </Box>
            </Stack>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 900 }}>Motorista</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Status</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Pedidos ativos</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Entregas hoje</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Localização</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>CPF</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {motoristasFiltrados.map((m) => (
                    <TableRow key={m.id} hover>
                      <TableCell>{m.nome}</TableCell>
                      <TableCell>{m.statusLabel}</TableCell>
                      <TableCell>{m.pedidosAtivos.length}</TableCell>
                      <TableCell>{m.entregasHoje}</TableCell>
                      <TableCell>{m.coord ? `${m.coord.lat.toFixed(5)}, ${m.coord.lng.toFixed(5)}` : "Sem localização"}</TableCell>
                      <TableCell>{m.cpf || "-"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </>
      )}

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
