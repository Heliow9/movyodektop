import React, { useMemo, useState } from "react";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import PrintRoundedIcon from "@mui/icons-material/PrintRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";
import BuildRoundedIcon from "@mui/icons-material/BuildRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import RouterRoundedIcon from "@mui/icons-material/RouterRounded";
import LocalPizzaRoundedIcon from "@mui/icons-material/LocalPizzaRounded";
import PrintTicketPreview from "./PrintTicketPreview";
import {
  PRINT_MODULES,
  PRINT_PROFILES,
  applyPrintProfile,
  normalizePrintOperation,
} from "../services/printProfiles";

const LAYOUTS = {
  cliente: [
    { id: "entregaA", label: "Cliente completo" },
    { id: "entregaB", label: "Expedição / conferência" },
    { id: "balcaoA", label: "Balcão / retirada" },
  ],
  financeiro: [
    { id: "entregaA", label: "Financeiro completo" },
    { id: "entregaB", label: "Conferência financeira" },
  ],
  cozinha: [{ id: "cozinhaA", label: "Produção" }],
};

function updateRoute(operation, id, patch) {
  return normalizePrintOperation({
    ...operation,
    routes: {
      ...operation.routes,
      [id]: { ...operation.routes[id], ...patch },
    },
  });
}

function RouteCard({ id, operation, onChange, printers, devices }) {
  const route = operation.routes[id];
  const device = devices[id] || {};
  const layouts = LAYOUTS[id] || LAYOUTS.cozinha;
  const printerName = device.printerName ?? route.printerName ?? "";

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 1.6,
        borderRadius: 3,
        borderColor: route.enabled ? "rgba(22,163,74,.25)" : "rgba(148,163,184,.25)",
        bgcolor: route.enabled ? "rgba(240,253,244,.55)" : "rgba(248,250,252,.7)",
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
        <Box>
          <Typography sx={{ fontWeight: 950, fontSize: 14 }}>{route.label}</Typography>
          <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
            {id === "cliente"
              ? "Via entregue ao cliente, com itens e valores."
              : id === "financeiro"
                ? "Cópia do restaurante para caixa e conferência."
                : "Sem valores; destaca preparo e observações."}
          </Typography>
        </Box>
        <Switch
          size="small"
          checked={route.enabled}
          onChange={(event) => onChange(updateRoute(operation, id, { enabled: event.target.checked }))}
        />
      </Stack>

      <Stack gap={1.1} sx={{ mt: 1.4, opacity: route.enabled ? 1 : 0.55 }}>
        <FormControl fullWidth size="small" disabled={!route.enabled}>
          <InputLabel>Impressora</InputLabel>
          <Select
            label="Impressora"
            value={printerName}
            onChange={(event) => {
              device.setPrinterName?.(event.target.value);
              onChange(updateRoute(operation, id, { printerName: event.target.value }));
            }}
          >
            {!printers.length && <MenuItem value="" disabled>Nenhuma impressora detectada</MenuItem>}
            {printers.map((printer) => {
              const name = printer.name || printer.displayName || String(printer);
              return <MenuItem key={`${id}_${name}`} value={name}>{printer.displayName || name}</MenuItem>;
            })}
          </Select>
        </FormControl>

        <FormControl fullWidth size="small" disabled={!route.enabled}>
          <InputLabel>Modelo do cupom</InputLabel>
          <Select
            label="Modelo do cupom"
            value={device.layout ?? route.layout}
            onChange={(event) => {
              device.setLayout?.(event.target.value);
              onChange(updateRoute(operation, id, { layout: event.target.value }));
            }}
          >
            {layouts.map((layout) => <MenuItem key={layout.id} value={layout.id}>{layout.label}</MenuItem>)}
          </Select>
        </FormControl>

        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <FormControlLabel
            sx={{ m: 0 }}
            control={
              <Switch
                size="small"
                checked={route.automatic}
                disabled={!route.enabled}
                onChange={(event) =>
                  onChange(updateRoute(operation, id, { automatic: event.target.checked }))
                }
              />
            }
            label={<Typography sx={{ fontSize: 12.5, fontWeight: 800 }}>Automática</Typography>}
          />
          <TextField
            size="small"
            type="number"
            label="Vias"
            value={device.copies ?? route.copies}
            disabled={!route.enabled}
            onChange={(event) => {
              device.setCopies?.(event.target.value);
              onChange(updateRoute(operation, id, { copies: Number(event.target.value || 1) }));
            }}
            inputProps={{ min: 1, max: 10 }}
            sx={{ width: 86 }}
          />
        </Stack>
      </Stack>
    </Paper>
  );
}

export default function PrintSettingsExperience({
  operation,
  setOperation,
  serviceOnline,
  serviceMessage,
  printers,
  devices,
  advanced,
  onSave,
  onTest,
  onRestartService,
  onRepairService,
  saving,
}) {
  const [previewDestination, setPreviewDestination] = useState("cliente");
  const selectedProfile = useMemo(
    () => PRINT_PROFILES.find((profile) => profile.id === operation.profile),
    [operation.profile]
  );

  const toggleModule = (moduleId) => {
    const selected = operation.modules.includes(moduleId);
    setOperation(normalizePrintOperation({
      ...operation,
      modules: selected
        ? operation.modules.filter((item) => item !== moduleId)
        : [...operation.modules, moduleId],
    }));
  };

  return (
    <Stack gap={2}>
      <Paper
        className="movyo-print-hero"
        elevation={0}
        sx={{
          p: { xs: 2, md: 2.5 },
          borderRadius: 4,
          color: "white",
          background: "linear-gradient(125deg,#101827 0%,#232044 55%,#6f1e51 100%)",
          boxShadow: "0 22px 70px rgba(15,23,42,.18)",
        }}
      >
        <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" gap={2}>
          <Box>
            <Stack direction="row" gap={1} alignItems="center">
              <PrintRoundedIcon sx={{ color: "#ffad58" }} />
              <Typography variant="h5" sx={{ fontWeight: 950 }}>Central de impressão</Typography>
            </Stack>
            <Typography sx={{ mt: 0.6, color: "rgba(255,255,255,.7)", maxWidth: 650 }}>
              Configure a operação, escolha os destinos e veja o cupom antes de gastar papel.
            </Typography>
          </Box>
          <Stack alignItems={{ md: "flex-end" }} gap={1}>
            <Chip
              icon={serviceOnline ? <CheckCircleRoundedIcon /> : undefined}
              label={serviceOnline ? "Serviço conectado" : "Serviço offline"}
              color={serviceOnline ? "success" : "error"}
              sx={{ fontWeight: 900 }}
            />
            <Typography sx={{ fontSize: 11.5, color: "rgba(255,255,255,.66)" }}>
              {serviceMessage || "Aguardando diagnóstico do serviço local."}
            </Typography>
          </Stack>
        </Stack>
      </Paper>

      {!serviceOnline && (
        <Alert
          severity="warning"
          action={
            <Stack direction="row" gap={0.5}>
              <Button color="inherit" size="small" onClick={onRestartService}>Reiniciar</Button>
              <Button color="inherit" size="small" onClick={onRepairService}>Reparar</Button>
            </Stack>
          }
          sx={{ borderRadius: 3 }}
        >
          A configuração pode ser salva, mas os testes dependem do MV Sistemas Printer Service.
        </Alert>
      )}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "minmax(0,1.25fr) minmax(360px,.75fr)" }, gap: 2 }}>
        <Stack gap={2}>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 4 }}>
            <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 1.5 }}>
              <Chip label="1" color="primary" sx={{ fontWeight: 950 }} />
              <Box>
                <Typography sx={{ fontWeight: 950 }}>Perfil da operação</Typography>
                <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
                  O perfil é um ponto de partida; os módulos podem ser combinados livremente.
                </Typography>
              </Box>
            </Stack>
            <FormControl fullWidth>
              <InputLabel>Perfil principal</InputLabel>
              <Select
                label="Perfil principal"
                value={operation.profile}
                onChange={(event) => setOperation(applyPrintProfile(operation, event.target.value))}
              >
                {PRINT_PROFILES.map((profile) => (
                  <MenuItem key={profile.id} value={profile.id}>
                    <Box>
                      <Typography sx={{ fontWeight: 850 }}>{profile.label}</Typography>
                      <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{profile.description}</Typography>
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <Alert severity="info" icon={<LocalPizzaRoundedIcon />} sx={{ mt: 1.5, borderRadius: 3 }}>
              {selectedProfile?.description} Uma pizzaria também pode ativar Hambúrgueres, Bebidas ou qualquer outro módulo.
            </Alert>

            <Typography sx={{ mt: 2, mb: 1, fontWeight: 900, fontSize: 13 }}>O que você vende?</Typography>
            <Stack direction="row" flexWrap="wrap" gap={0.8}>
              {PRINT_MODULES.map((module) => {
                const selected = operation.modules.includes(module.id);
                return (
                  <Chip
                    key={module.id}
                    clickable
                    onClick={() => toggleModule(module.id)}
                    color={selected ? "primary" : "default"}
                    variant={selected ? "filled" : "outlined"}
                    label={module.label}
                    sx={{ fontWeight: 850 }}
                  />
                );
              })}
            </Stack>

            <Stack direction={{ xs: "column", sm: "row" }} gap={2} alignItems={{ sm: "center" }} sx={{ mt: 2 }}>
              <Box>
                <Typography sx={{ fontWeight: 900, fontSize: 13 }}>Largura do papel</Typography>
                <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>O MV Sistemas ajusta as colunas automaticamente.</Typography>
              </Box>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={operation.paperWidth}
                onChange={(_, value) => value && setOperation(normalizePrintOperation({ ...operation, paperWidth: value }))}
              >
                <ToggleButton value="58">58 mm</ToggleButton>
                <ToggleButton value="80">80 mm</ToggleButton>
              </ToggleButtonGroup>
              <FormControlLabel
                sx={{ ml: { sm: "auto" } }}
                control={
                  <Switch
                    checked={operation.autoPrintEnabled}
                    onChange={(event) =>
                      setOperation(normalizePrintOperation({ ...operation, autoPrintEnabled: event.target.checked }))
                    }
                  />
                }
                label="Automação habilitada"
              />
            </Stack>
          </Paper>

          <Paper variant="outlined" sx={{ p: 2, borderRadius: 4 }}>
            <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 1.5 }}>
              <Chip label="2" color="primary" sx={{ fontWeight: 950 }} />
              <Box>
                <Typography sx={{ fontWeight: 950 }}>Destinos e regras</Typography>
                <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
                  O mesmo pedido gera vias independentes para cliente, financeiro e cozinha.
                </Typography>
              </Box>
            </Stack>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "repeat(3,minmax(0,1fr))" }, gap: 1.2 }}>
              {["cliente", "financeiro", "cozinha"].map((id) => (
                <RouteCard
                  key={id}
                  id={id}
                  operation={operation}
                  onChange={setOperation}
                  printers={printers}
                  devices={devices}
                />
              ))}
            </Box>
          </Paper>

          <Accordion elevation={0} sx={{ border: "1px solid rgba(148,163,184,.25)", borderRadius: "16px !important" }}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}>
              <Box>
                <Typography sx={{ fontWeight: 950 }}>Configurações avançadas</Typography>
                <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
                  Marca, colunas, corte, linhas finais e codificação.
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2,1fr)", lg: "repeat(3,1fr)" }, gap: 1.2 }}>
                <TextField select label="Marca / compatibilidade" value={advanced.brand} onChange={(event) => advanced.setBrand(event.target.value)}>
                  {["Generica ESC/POS", "Gertec", "Elgin", "Bematech", "Epson", "Daruma", "POS-58"].map((brand) => (
                    <MenuItem key={brand} value={brand}>{brand}</MenuItem>
                  ))}
                </TextField>
                <TextField label="Colunas" type="number" value={advanced.columns} onChange={(event) => advanced.setColumns(event.target.value)} />
                <TextField select label="Corte" value={advanced.cutMode} onChange={(event) => advanced.setCutMode(event.target.value)}>
                  <MenuItem value="full">Corte total</MenuItem>
                  <MenuItem value="partial">Corte parcial</MenuItem>
                  <MenuItem value="none">Sem corte</MenuItem>
                </TextField>
                <TextField label="Linhas finais" type="number" value={advanced.feedLines} onChange={(event) => advanced.setFeedLines(event.target.value)} />
                <TextField select label="Codificação" value={advanced.encoding} onChange={(event) => advanced.setEncoding(event.target.value)}>
                  <MenuItem value="win1252">Windows-1252</MenuItem>
                  <MenuItem value="cp860">CP860</MenuItem>
                  <MenuItem value="utf8">UTF-8</MenuItem>
                </TextField>
              </Box>
            </AccordionDetails>
          </Accordion>

          <Stack direction={{ xs: "column", sm: "row" }} gap={1} justifyContent="flex-end">
            <Button startIcon={<RestartAltRoundedIcon />} onClick={onRestartService}>Reiniciar serviço</Button>
            <Button startIcon={<BuildRoundedIcon />} onClick={onRepairService}>Reparar serviço</Button>
            <Button
              variant="outlined"
              startIcon={<PrintRoundedIcon />}
              disabled={!serviceOnline}
              onClick={() => onTest(previewDestination)}
            >
              Testar esta via
            </Button>
            <Button variant="contained" onClick={onSave} disabled={saving}>
              Salvar configuração de impressão
            </Button>
          </Stack>
        </Stack>

        <Box sx={{ position: { xl: "sticky" }, top: { xl: 18 }, alignSelf: "start" }}>
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            value={previewDestination}
            onChange={(_, value) => value && setPreviewDestination(value)}
            sx={{ mb: 1 }}
          >
            <ToggleButton value="cliente">Cliente</ToggleButton>
            <ToggleButton value="financeiro">Financeiro</ToggleButton>
            <ToggleButton value="cozinha">Cozinha</ToggleButton>
          </ToggleButtonGroup>
          <PrintTicketPreview operation={operation} destination={previewDestination} />
          <Stack direction="row" gap={0.7} alignItems="center" sx={{ mt: 1 }}>
            <RouterRoundedIcon sx={{ fontSize: 17, color: "text.secondary" }} />
            <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
              Cada destino possui fila e confirmação independentes.
            </Typography>
          </Stack>
        </Box>
      </Box>
    </Stack>
  );
}
