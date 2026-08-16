// pages/Frete.jsx
import React, { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Paper,
  Tabs,
  Tab,
  Snackbar,
  Alert,
  Stack,
  Chip,
  Divider,
  Skeleton,
  Fade,
  Tooltip,
} from "@mui/material";
import { motion } from "framer-motion";

import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import RadarIcon from "@mui/icons-material/Radar";
import MapIcon from "@mui/icons-material/Map";

import FretePorRaio from "../components/FreteporRaio";
import FretePorArea from "../components/FreteporArea";
import { api } from "../services/api";

const Frete = () => {
  const restauranteId = localStorage.getItem("_id");

  const [tipoFrete, setTipoFrete] = useState("raio");
  const [faixasRaio, setFaixasRaio] = useState([{ ate: 2, valor: 5 }]);
  const [mockAreas, setMockAreas] = useState([]);
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    severity: "success",
  });

  const [loading, setLoading] = useState(true);
  const [erroLoad, setErroLoad] = useState(null);

  // ðŸ‘‰ vira funÃ§Ã£o independente pra poder ser reutilizada pelo filho
  const carregarFrete = useCallback(async () => {
    if (!restauranteId) {
      setLoading(false);
      setErroLoad("Restaurante nÃ£o identificado. FaÃ§a login novamente.");
      return;
    }

    setLoading(true);
    setErroLoad(null);

    try {
      const { data } = await api.get(`/api/frete/dados/${restauranteId}`);

      console.log("ðŸ’¡ Dados do frete recebidos:", data);

      if (data && data.success === false) {
        setTipoFrete("raio");
        setFaixasRaio([{ ate: 2, valor: 5 }]);
        setMockAreas([]);
        return;
      }

      if (data) {
        if (Array.isArray(data.areas)) setMockAreas(data.areas);
        if (Array.isArray(data.faixasRaio)) {
          console.log("âœ… Setando faixas de raio:", data.faixasRaio);
          setFaixasRaio(data.faixasRaio);
        }
        if (data.tipo === "raio" || data.tipo === "area") {
          setTipoFrete(data.tipo);
        }
      }
    } catch (err) {
      console.error("âŒ Erro ao buscar frete:", err);
      setTipoFrete("raio");
      setFaixasRaio([{ ate: 2, valor: 5 }]);
      setMockAreas([]);
      setErroLoad(err?.response?.data?.message || "Nao foi possivel carregar as configuracoes de frete.");
    } finally {
      setLoading(false);
    }
  }, [restauranteId]);

  useEffect(() => {
    carregarFrete();
  }, [carregarFrete]);

  // Salva APENAS o frete por raio, sem mexer nas Ã¡reas
  const handleSalvarRaio = async () => {
    try {
      const faixasValidas = (Array.isArray(faixasRaio) ? faixasRaio : [])
        .map((f) => ({
          ate: Number(String(f?.ate ?? "").replace(",", ".")),
          valor: Number(String(f?.valor ?? "").replace(",", ".")),
        }))
        .filter((f) => Number.isFinite(f.ate) && f.ate > 0 && Number.isFinite(f.valor) && f.valor >= 0);

      if (!faixasValidas.length) {
        setSnackbar({
          open: true,
          message: "Informe ao menos uma faixa de raio valida.",
          severity: "warning",
        });
        return;
      }

      await api.post(`/api/frete/area/${restauranteId}`, {
        faixasRaio: faixasValidas,
        tipo: "raio",
      });

      setFaixasRaio(faixasValidas);
      setTipoFrete("raio");
      setSnackbar({
        open: true,
        message: "Frete por raio salvo com sucesso!",
        severity: "success",
      });
      await carregarFrete();
    } catch (err) {
      console.error("Erro ao salvar frete por raio:", err);
      setSnackbar({
        open: true,
        message: err?.response?.data?.message || "Erro ao salvar frete por raio.",
        severity: "error",
      });
    }
  };

  const handleSnackbarClose = () =>
    setSnackbar((prev) => ({ ...prev, open: false }));

  const descricaoAtual =
    tipoFrete === "raio"
      ? "Defina o valor do frete conforme a distÃ¢ncia em km a partir do seu restaurante. Ideal para quem entrega em volta do ponto fixo."
      : "Desenhe Ã¡reas diretamente no mapa e configure valores especÃ­ficos por regiÃ£o. Ideal para cidades grandes ou zonas de entrega bem definidas.";

  const chipAtual =
    tipoFrete === "raio"
      ? {
          label: "Mais simples e rÃ¡pido de configurar",
          icon: <RadarIcon fontSize="small" />,
        }
      : {
          label: "Mais avanÃ§ado e flexÃ­vel",
          icon: <MapIcon fontSize="small" />,
        };

  return (
    <Box
      sx={{
        p: { xs: 2, md: 3 },
        maxWidth: 1100,
        mx: "auto",
      }}
    >
      {/* CabeÃ§alho */}
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        spacing={2}
        mb={3}
      >
        <Box>
          <Stack direction="row" alignItems="center" spacing={1}>
            <LocalShippingIcon color="primary" />
            <Typography variant="h5" fontWeight="bold">
              ConfiguraÃ§Ãµes de Frete
            </Typography>
          </Stack>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mt: 0.5, maxWidth: 600 }}
          >
            Controle como o frete serÃ¡ calculado para os seus clientes e deixe
            o valor de entrega transparente no app.
          </Typography>
        </Box>
      </Stack>

      {/* Card principal com tabs e descriÃ§Ã£o */}
      <Paper
        component={motion.div}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        elevation={3}
        sx={{
          borderRadius: 3,
          overflow: "hidden",
        }}
      >
        {/* Tabs */}
        <Box sx={{ px: 2, pt: 2 }}>
          <Tabs
            value={tipoFrete}
            onChange={(e, val) => setTipoFrete(val)}
            textColor="primary"
            indicatorColor="primary"
            variant="fullWidth"
            sx={{
              "& .MuiTab-root": {
                textTransform: "none",
                fontWeight: 600,
                fontSize: 14,
              },
            }}
          >
            <Tab
              label={
                <Stack direction="row" alignItems="center" spacing={1}>
                  <RadarIcon fontSize="small" />
                  <span>Frete por Raio</span>
                </Stack>
              }
              value="raio"
            />
            <Tab
              label={
                <Stack direction="row" alignItems="center" spacing={1}>
                  <MapIcon fontSize="small" />
                  <span>Frete por Ãrea no Mapa</span>
                </Stack>
              }
              value="area"
            />
          </Tabs>
        </Box>

        <Divider sx={{ mt: 1 }} />

        {/* DescriÃ§Ã£o do modo selecionado */}
        <Box sx={{ px: 3, pt: 2, pb: 1.5 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            alignItems={{ xs: "flex-start", sm: "center" }}
            justifyContent="space-between"
          >
            <Typography variant="body2" color="text.secondary">
              {descricaoAtual}
            </Typography>

            <Tooltip
              title={
                tipoFrete === "raio"
                  ? "Use quando vocÃª entrega em volta do restaurante e quer algo prÃ¡tico."
                  : "Use quando vocÃª precisa segmentar bem a cidade em regiÃµes."
              }
              arrow
            >
              <Chip
                size="small"
                icon={chipAtual.icon}
                label={chipAtual.label}
                color="primary"
                variant="outlined"
                sx={{ fontSize: 11, fontWeight: 500 }}
              />
            </Tooltip>
          </Stack>
        </Box>

        <Divider />

        {/* ConteÃºdo: loading, erro ou formulÃ¡rio */}
        <Box sx={{ p: 3 }}>
          {loading ? (
            <Stack spacing={2}>
              <Skeleton variant="rounded" height={32} />
              <Skeleton variant="rounded" height={32} />
              <Skeleton variant="rounded" height={80} />
            </Stack>
          ) : erroLoad ? (
            <Alert severity="error" variant="outlined">
              {erroLoad}
            </Alert>
          ) : (
            <Fade in timeout={250}>
              <Box>
                {tipoFrete === "raio" && (
                  <FretePorRaio
                    faixasRaio={faixasRaio}
                    setFaixasRaio={setFaixasRaio}
                    onSalvar={handleSalvarRaio}
                  />
                )}

                {tipoFrete === "area" && (
                  <FretePorArea
                    mockAreas={mockAreas}
                    setMockAreas={setMockAreas}
                    restauranteId={restauranteId}
                    setSnackbar={setSnackbar}
                    // ðŸ‘‰ callback pra recarregar tudo (Ã¡reas + raio) apÃ³s salvar
                    onAfterSave={carregarFrete}
                  />
                )}
              </Box>
            </Fade>
          )}
        </Box>
      </Paper>

      {/* Snackbar global */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={4500}
        onClose={handleSnackbarClose}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Alert
          severity={snackbar.severity}
          variant="filled"
          onClose={handleSnackbarClose}
          sx={{ width: "100%" }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default Frete;

