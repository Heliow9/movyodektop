// components/FretePorArea.jsx
import React, { useEffect, useRef, useState } from "react";
import {
  Box,
  Typography,
  Paper,
  TextField,
  Button,
  FormControlLabel,
  Checkbox,
  InputAdornment,
  List,
  ListItem,
  ListItemText,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Chip,
  Stack,
  CircularProgress,
} from "@mui/material";
import { Save, Edit, Delete, Replay } from "@mui/icons-material";
import {
  hasGoogleMapsKey,
  loadGoogleMaps,
  pathFromStoredCoordinates,
  storedCoordinatesFromPath,
} from "../utils/googleMapsLoader";

const getAuthHeaders = () => {
  const token = String(
    localStorage.getItem("_token") ||
      localStorage.getItem("tokenRestaurante") ||
      ""
  ).trim();

  if (!token) return {};

  return {
    Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
  };
};

const readApiError = async (res, fallback) => {
  try {
    const data = await res.json();
    return data?.message || data?.mensagem || data?.error || fallback;
  } catch {
    return fallback;
  }
};

const escapeHtml = (value = "") => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

const getPolygonCenter = (google, path = []) => {
  const bounds = new google.maps.LatLngBounds();
  path.forEach((point) => bounds.extend(point));
  return bounds.getCenter();
};

const fitPaths = (google, map, paths = [], maxZoom = 14) => {
  const bounds = new google.maps.LatLngBounds();
  let count = 0;
  paths.forEach((path) => {
    path.forEach((point) => {
      if (point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))) {
        bounds.extend(point);
        count += 1;
      }
    });
  });
  if (!count) return;
  map.fitBounds(bounds, 50);
  google.maps.event.addListenerOnce(map, "idle", () => {
    if ((map.getZoom() || 0) > maxZoom) map.setZoom(maxZoom);
  });
};

const buildAreaInfoHtml = ({ id, nome, valor, editable = false }) => {
  const safeNome = escapeHtml(nome || "Área");
  const valorNum = Number(valor || 0);
  if (editable) {
    return `<strong contenteditable="true" id="label-${id}" onblur="window.dispatchEvent(new CustomEvent('nomeAreaEditado'))">${safeNome}</strong><br/><small>Defina o valor abaixo e clique em Salvar</small>`;
  }
  return `<strong>${safeNome}</strong><br/><small>R$ ${valorNum.toFixed(2).replace(".", ",")}</small>`;
};

const FretePorArea = ({
  mockAreas,
  setMockAreas,
  restauranteId,
  API_URL,
  setSnackbar,
  onAfterSave,
}) => {
  const [valorArea, setValorArea] = useState(0);
  const [multiplasAreas, setMultiplasAreas] = useState(false);
  const [valoresAreas, setValoresAreas] = useState({});
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editIndex, setEditIndex] = useState(null);
  const [editNome, setEditNome] = useState("");
  const [editValor, setEditValor] = useState("");
  const [deleteIndex, setDeleteIndex] = useState(null);
  const [modoDesenhoAtivo, setModoDesenhoAtivo] = useState(false);
  const [areaSelecionadaIndex, setAreaSelecionadaIndex] = useState(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapError, setMapError] = useState("");

  const mapContainer = useRef(null);
  const googleRef = useRef(null);
  const mapRef = useRef(null);
  const drawingManagerRef = useRef(null);
  const drawnAreasRef = useRef(new Map());
  const savedOverlaysRef = useRef(new Map());
  const highlightPolygonRef = useRef(null);
  const valoresAreasRef = useRef(valoresAreas);

  const areas = Array.isArray(mockAreas) ? mockAreas : [];

  useEffect(() => {
    valoresAreasRef.current = valoresAreas;
  }, [valoresAreas]);

  const showSnackbar = (payload) => {
    if (typeof setSnackbar === "function") setSnackbar(payload);
  };

  const updateAreaNames = () => {
    setValoresAreas((prev) => {
      const updated = { ...prev };
      drawnAreasRef.current.forEach((_, featureId) => {
        const el = document.getElementById(`label-${featureId}`);
        const prevData = prev[featureId] || {};
        updated[featureId] = {
          nome: el?.innerText || prevData.nome || "Área",
          valor:
            typeof prevData.valor === "number"
              ? prevData.valor
              : parseFloat(prevData.valor) || 0,
        };
      });
      valoresAreasRef.current = updated;
      return updated;
    });
  };

  const clearTemporaryDrawings = () => {
    drawnAreasRef.current.forEach(({ polygon, infoWindow }) => {
      polygon?.setMap?.(null);
      infoWindow?.close?.();
    });
    drawnAreasRef.current = new Map();
    setValoresAreas({});
    valoresAreasRef.current = {};
  };

  const clearSavedOverlays = () => {
    savedOverlaysRef.current.forEach(({ polygon, infoWindow }) => {
      polygon?.setMap?.(null);
      infoWindow?.close?.();
    });
    savedOverlaysRef.current = new Map();
  };

  useEffect(() => {
    let cancelled = false;
    if (!mapContainer.current || mapRef.current || !hasGoogleMapsKey()) return undefined;

    setMapLoading(true);
    setMapError("");

    loadGoogleMaps(["drawing", "geometry", "places"])
      .then((google) => {
        if (cancelled || !mapContainer.current) return;
        googleRef.current = google;

        const map = new google.maps.Map(mapContainer.current, {
          center: { lat: -8.063, lng: -34.877 },
          zoom: 12,
          clickableIcons: false,
          fullscreenControl: true,
          streetViewControl: false,
          mapTypeControl: false,
          gestureHandling: "greedy",
        });

        const drawingManager = new google.maps.drawing.DrawingManager({
          drawingMode: google.maps.drawing.OverlayType.POLYGON,
          drawingControl: true,
          drawingControlOptions: {
            position: google.maps.ControlPosition.TOP_RIGHT,
            drawingModes: [google.maps.drawing.OverlayType.POLYGON],
          },
          polygonOptions: {
            fillColor: "#ff8a00",
            fillOpacity: 0.18,
            strokeColor: "#ff8a00",
            strokeOpacity: 0.95,
            strokeWeight: 3,
            clickable: true,
            editable: true,
            draggable: false,
            zIndex: 3,
          },
        });

        drawingManager.setMap(map);
        drawingManager.setDrawingMode(google.maps.drawing.OverlayType.POLYGON);
        setModoDesenhoAtivo(true);

        google.maps.event.addListener(drawingManager, "polygoncomplete", (polygon) => {
          const id = `area-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          drawingManager.setDrawingMode(null);
          setModoDesenhoAtivo(false);

          const currentValues = valoresAreasRef.current;
          const nomePadrao = `Área ${Object.keys(currentValues || {}).length + 1}`;
          const path = polygon.getPath();
          const center = getPolygonCenter(google, Array.from({ length: path.getLength() }, (_, i) => path.getAt(i)));
          const infoWindow = new google.maps.InfoWindow({
            content: buildAreaInfoHtml({ id, nome: nomePadrao, editable: true }),
            position: center,
          });

          infoWindow.open({ map });
          drawnAreasRef.current.set(id, { polygon, infoWindow });
          setValoresAreas((prev) => {
            const next = { ...prev, [id]: { nome: nomePadrao, valor: prev[id]?.valor || 0 } };
            valoresAreasRef.current = next;
            return next;
          });
        });

        google.maps.event.addListener(drawingManager, "drawingmode_changed", () => {
          setModoDesenhoAtivo(drawingManager.getDrawingMode() === google.maps.drawing.OverlayType.POLYGON);
        });

        mapRef.current = map;
        drawingManagerRef.current = drawingManager;
        window.addEventListener("nomeAreaEditado", updateAreaNames);
      })
      .catch((err) => setMapError(err?.message || "Erro ao carregar Google Maps."))
      .finally(() => {
        if (!cancelled) setMapLoading(false);
      });

    return () => {
      cancelled = true;
      window.removeEventListener("nomeAreaEditado", updateAreaNames);
      clearTemporaryDrawings();
      clearSavedOverlays();
      highlightPolygonRef.current?.setMap?.(null);
      drawingManagerRef.current?.setMap?.(null);
      drawingManagerRef.current = null;
      mapRef.current = null;
      googleRef.current = null;
    };
  }, []);

  useEffect(() => {
    const google = googleRef.current;
    const map = mapRef.current;
    if (!google || !map) return;

    clearSavedOverlays();
    if (!areas.length) return;

    const pathsToFit = [];

    areas.forEach((area, index) => {
      const path = pathFromStoredCoordinates(area.coordenadas);
      if (!path.length) return;
      pathsToFit.push(path);

      const polygon = new google.maps.Polygon({
        paths: path,
        map,
        fillColor: areaSelecionadaIndex === index ? "#facc15" : "#ff8a00",
        fillOpacity: areaSelecionadaIndex === index ? 0.28 : 0.16,
        strokeColor: areaSelecionadaIndex === index ? "#111827" : "#ff8a00",
        strokeOpacity: 0.95,
        strokeWeight: areaSelecionadaIndex === index ? 4 : 2,
        clickable: true,
      });

      const infoWindow = new google.maps.InfoWindow({
        content: buildAreaInfoHtml({ id: `salva-${index}`, nome: area.nome, valor: area.valor }),
        position: getPolygonCenter(google, path),
      });

      polygon.addListener("click", () => {
        setAreaSelecionadaIndex(index);
        infoWindow.open({ map });
      });

      savedOverlaysRef.current.set(index, { polygon, infoWindow, path });
    });

    fitPaths(google, map, pathsToFit);
  }, [mockAreas, areaSelecionadaIndex]);

  const focarAreaNoMapa = (index) => {
    const google = googleRef.current;
    const map = mapRef.current;
    if (!google || !map || !areas[index]?.coordenadas) return;

    const path = pathFromStoredCoordinates(areas[index].coordenadas);
    if (!path.length) return;

    highlightPolygonRef.current?.setMap?.(null);
    highlightPolygonRef.current = new google.maps.Polygon({
      paths: path,
      map,
      fillColor: "#ffd21f",
      fillOpacity: 0.20,
      strokeColor: "#111827",
      strokeOpacity: 0.95,
      strokeWeight: 4,
      clickable: false,
      zIndex: 10,
    });

    fitPaths(google, map, [path], 15);
    setAreaSelecionadaIndex(index);

    const overlay = savedOverlaysRef.current.get(index);
    overlay?.infoWindow?.open?.({ map });
  };

  const verTodasAreas = () => {
    const google = googleRef.current;
    const map = mapRef.current;
    if (!google || !map || !areas.length) return;
    const paths = areas.map((area) => pathFromStoredCoordinates(area.coordenadas)).filter((path) => path.length);
    fitPaths(google, map, paths);
    setAreaSelecionadaIndex(null);
    highlightPolygonRef.current?.setMap?.(null);
  };

  const salvarMock = async () => {
    updateAreaNames();

    const novas = Array.from(drawnAreasRef.current.entries()).map(([id, { polygon }]) => {
      const data = valoresAreasRef.current[id] || {};
      return {
        tipo: multiplasAreas ? "multipla" : "individual",
        nome: document.getElementById(`label-${id}`)?.innerText || data.nome || "Área",
        valor: parseFloat(multiplasAreas ? data.valor : valorArea) || 0,
        coordenadas: storedCoordinatesFromPath(polygon.getPath()),
      };
    });

    if (novas.length === 0) {
      showSnackbar({ open: true, message: "Desenhe ao menos uma área no mapa antes de salvar.", severity: "warning" });
      return;
    }

    const areasFinal = [...areas, ...novas];

    try {
      const res = await fetch(`${API_URL}/api/frete/area/${restauranteId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          areas: areasFinal,
          tipo: "area",
        }),
      });

      if (!res.ok) {
        throw new Error(await readApiError(res, "Erro ao salvar áreas"));
      }

      setMockAreas(areasFinal);
      setValorArea(0);
      setModoDesenhoAtivo(false);
      clearTemporaryDrawings();
      await onAfterSave?.();

      showSnackbar({ open: true, message: "Áreas salvas com sucesso!", severity: "success" });
    } catch (err) {
      console.error("Erro ao salvar dados de frete", err);
      showSnackbar({ open: true, message: err.message || "Erro ao salvar áreas", severity: "error" });
    }
  };

  const redesenharArea = () => {
    const google = googleRef.current;
    if (!google || !drawingManagerRef.current) return;
    drawingManagerRef.current.setDrawingMode(google.maps.drawing.OverlayType.POLYGON);
    setModoDesenhoAtivo(true);
  };

  const editarArea = (index) => {
    setEditIndex(index);
    setEditNome(areas[index].nome);
    setEditValor(areas[index].valor);
    setEditDialogOpen(true);
  };

  const confirmarEdicao = async () => {
    const atualizadas = [...areas];
    atualizadas[editIndex] = {
      ...atualizadas[editIndex],
      nome: editNome,
      valor: parseFloat(editValor),
    };
    try {
      const res = await fetch(`${API_URL}/api/frete/area/${restauranteId}/${editIndex}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ nome: editNome, valor: parseFloat(editValor) }),
      });

      if (!res.ok) {
        throw new Error(await readApiError(res, "Erro ao atualizar área"));
      }

      setMockAreas(atualizadas);
      setEditDialogOpen(false);
      await onAfterSave?.();
      showSnackbar({ open: true, message: "Área atualizada com sucesso!", severity: "success" });
    } catch (err) {
      console.error("Erro ao atualizar área", err);
      showSnackbar({ open: true, message: err.message || "Erro ao atualizar área", severity: "error" });
    }
  };

  const deletarArea = (index) => setDeleteIndex(index);

  const confirmarDeleteArea = async () => {
    const index = deleteIndex;
    if (index === null) return;

    const atualizadas = areas.filter((_, i) => i !== index);

    try {
      const res = await fetch(`${API_URL}/api/frete/area/${restauranteId}/${index}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });

      if (!res.ok) {
        throw new Error(await readApiError(res, "Erro ao deletar área"));
      }

      setMockAreas(atualizadas);
      setDeleteIndex(null);
      await onAfterSave?.();
      showSnackbar({ open: true, message: "Área deletada.", severity: "info" });
    } catch (err) {
      console.error("Erro ao deletar área", err);
      showSnackbar({ open: true, message: err.message || "Erro ao deletar área", severity: "error" });
    }
  };

  const cancelarDeleteArea = () => setDeleteIndex(null);

  return (
    <Paper sx={{ p: 2 }} elevation={3}>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={1} gap={1} flexWrap="wrap">
        <Box>
          <Typography variant="subtitle1" fontWeight="medium">Frete por Área no Google Maps</Typography>
          <Typography variant="body2" color="text.secondary">Clique no mapa para desenhar o polígono da área de entrega.</Typography>
        </Box>

        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Chip
            size="small"
            label={modoDesenhoAtivo ? "Modo desenho ativo" : "Visualizando áreas"}
            color={modoDesenhoAtivo ? "primary" : "default"}
            variant={modoDesenhoAtivo ? "filled" : "outlined"}
          />
          <Chip size="small" label="Google Maps" color="success" variant="outlined" />
          <Button variant="outlined" color="primary" startIcon={<Replay />} size="small" onClick={redesenharArea}>Redesenhar área</Button>
          <Button variant="contained" color="primary" startIcon={<Save />} onClick={salvarMock} size="small">Salvar</Button>
        </Stack>
      </Box>

      <FormControlLabel
        control={<Checkbox checked={multiplasAreas} onChange={(e) => setMultiplasAreas(e.target.checked)} />}
        label="Permitir múltiplas áreas com valores diferentes"
      />

      {multiplasAreas ? (
        Object.entries(valoresAreas).map(([featureId, data]) => (
          <TextField
            key={featureId}
            label={`Valor da ${data.nome}`}
            type="number"
            value={data.valor}
            onChange={(e) => setValoresAreas((prev) => ({ ...prev, [featureId]: { ...prev[featureId], valor: e.target.value } }))}
            sx={{ my: 1, maxWidth: 220, display: "block" }}
            InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
          />
        ))
      ) : (
        <TextField
          label="Valor do frete para área desenhada"
          type="number"
          value={valorArea}
          onChange={(e) => setValorArea(e.target.value)}
          sx={{ my: 2, maxWidth: 220 }}
          InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
        />
      )}

      <Box sx={{ borderRadius: 2, overflow: "hidden", border: "2px solid #ccc", boxShadow: 1, height: 400, my: 2, position: "relative", bgcolor: "#0f172a" }}>
        {!hasGoogleMapsKey() ? (
          <Stack alignItems="center" justifyContent="center" sx={{ height: "100%", color: "#fff", p: 3, textAlign: "center" }} spacing={1}>
            <Typography fontWeight={900}>Configure VITE_GOOGLE_MAPS_API_KEY</Typography>
            <Typography variant="body2" sx={{ color: "rgba(255,255,255,.72)" }}>Essa tela usa Google Maps JavaScript API com biblioteca de desenho.</Typography>
          </Stack>
        ) : mapError ? (
          <Stack alignItems="center" justifyContent="center" sx={{ height: "100%", color: "#fff", p: 3, textAlign: "center" }} spacing={1}>
            <Typography fontWeight={900}>Erro ao carregar Google Maps</Typography>
            <Typography variant="body2" sx={{ color: "rgba(255,255,255,.72)" }}>{mapError}</Typography>
          </Stack>
        ) : (
          <>
            <div ref={mapContainer} style={{ height: "100%", width: "100%" }} />
            {mapLoading && (
              <Stack alignItems="center" justifyContent="center" sx={{ position: "absolute", inset: 0, bgcolor: "rgba(15,23,42,.72)", color: "#fff" }} spacing={1}>
                <CircularProgress size={28} sx={{ color: "#ffd21f" }} />
                <Typography fontWeight={900}>Carregando Google Maps...</Typography>
              </Stack>
            )}
          </>
        )}
      </Box>

      {areas.length > 0 && (
        <Box mt={3}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1}>
            <Typography variant="h6">Áreas Salvas</Typography>
            <Button size="small" onClick={verTodasAreas}>Ver todas as áreas</Button>
          </Stack>

          <List>
            {areas.map((area, index) => (
              <ListItem key={index} divider button onClick={() => focarAreaNoMapa(index)} selected={areaSelecionadaIndex === index}>
                <ListItemText primary={area.nome} secondary={`Valor: R$ ${parseFloat(area.valor).toFixed(2)} • Tipo: ${area.tipo}`} />
                <IconButton onClick={(e) => { e.stopPropagation(); editarArea(index); }}><Edit /></IconButton>
                <IconButton onClick={(e) => { e.stopPropagation(); deletarArea(index); }}><Delete /></IconButton>
              </ListItem>
            ))}
          </List>
        </Box>
      )}

      <Dialog open={editDialogOpen} onClose={() => setEditDialogOpen(false)}>
        <DialogTitle>Editar Área</DialogTitle>
        <DialogContent>
          <TextField label="Nome da área" value={editNome} onChange={(e) => setEditNome(e.target.value)} fullWidth margin="normal" />
          <TextField
            label="Valor do frete"
            type="number"
            value={editValor}
            onChange={(e) => setEditValor(e.target.value)}
            fullWidth
            margin="normal"
            InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditDialogOpen(false)}>Cancelar</Button>
          <Button onClick={confirmarEdicao} variant="contained" color="primary">Salvar</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deleteIndex !== null} onClose={cancelarDeleteArea}>
        <DialogTitle>Remover área</DialogTitle>
        <DialogContent>Tem certeza que deseja excluir esta área? Essa ação não pode ser desfeita.</DialogContent>
        <DialogActions>
          <Button onClick={cancelarDeleteArea}>Cancelar</Button>
          <Button onClick={confirmarDeleteArea} color="error" variant="contained">Excluir</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
};

export default FretePorArea;
