import React, { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import MicRoundedIcon from "@mui/icons-material/MicRounded";
import StopCircleRoundedIcon from "@mui/icons-material/StopCircleRounded";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ImageSearchRoundedIcon from "@mui/icons-material/ImageSearchRounded";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:10000";
const iaApi = axios.create({ baseURL: `${API_URL}/api/ia`, timeout: 45_000 });
iaApi.interceptors.request.use((config) => {
  const token = localStorage.getItem("_token") || "";
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const LABELS = {
  categoria: "Categoria",
  nome: "Nome padronizado",
  descricao: "Descrição para o cardápio",
  precoBase: "Preço informado",
  tipoItem: "Tipo do item",
  maxSabores: "Máximo de sabores",
  calculoPrecoPor: "Cálculo do preço",
  imprimir: "Enviar para produção",
  setorImpressao: "Destino de produção",
  destaque: "Destaque",
  ativoVitrine: "Ativo na vitrine",
  termoImagem: "Termo para buscar imagem",
  adicionaisSugeridos: "Adicionais sugeridos",
  complementosSugeridos: "Complementos sugeridos",
};

const DISPLAY_VALUE = (key, value) => {
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (Array.isArray(value)) return value.join(", ");
  if (key === "precoBase" && value !== "" && value != null) return `R$ ${Number(value).toFixed(2)}`;
  return String(value ?? "");
};

const normalize = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function errorMessage(err) {
  if (err?.response?.status === 429) return err.response.data?.message || "Limite temporário da IA atingido.";
  if (err?.response?.status === 503) return "A Groq ainda não foi configurada no servidor.";
  if (err?.code === "ECONNABORTED") return "A IA demorou demais. Tente novamente em alguns segundos.";
  return err?.response?.data?.message || err?.message || "Não foi possível consultar a IA agora.";
}

export default function ProdutoIaAssistente({
  produtoForm,
  setProdutoForm,
  categoriaSelecionada,
  categorias = [],
  produtos = [],
  onBuscarImagem,
  onImpressaoSugerida,
  handleSnackbar,
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState(null);
  const [selected, setSelected] = useState({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [recording, setRecording] = useState(false);
  const [imported, setImported] = useState([]);
  const [importAlerts, setImportAlerts] = useState([]);
  const [importOpen, setImportOpen] = useState(false);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => () => streamRef.current?.getTracks?.().forEach((track) => track.stop()), []);

  const categoryPayload = useMemo(
    () => categorias.map((c) => ({ id: String(c._id || c.id || ""), nome: c.nome || "" })),
    [categorias]
  );
  const existingNames = useMemo(() => produtos.map((p) => p?.nome).filter(Boolean), [produtos]);

  const findCategory = (name) => {
    const target = normalize(name);
    if (!target) return null;
    return categorias.find((c) => normalize(c.nome) === target)
      || categorias.find((c) => normalize(c.nome).includes(target) || target.includes(normalize(c.nome)))
      || null;
  };

  const prepareReview = (raw, { descriptionOnly = false } = {}) => {
    const next = { ...raw };
    const matchedCategory = findCategory(next.categoriaNome);
    if (matchedCategory) next.categoria = String(matchedCategory._id || matchedCategory.id);
    const defaults = {};
    Object.keys(LABELS).forEach((key) => {
      const value = next[key];
      const present = Array.isArray(value) ? value.length > 0 : value !== "" && value !== null && value !== undefined;
      defaults[key] = present && (!descriptionOnly || key === "descricao");
    });
    setSuggestion(next);
    setSelected(defaults);
    setReviewOpen(true);
  };

  const requestSuggestion = async (mode) => {
    setError("");
    if (!produtoForm.nome?.trim() && !produtoForm.descricao?.trim()) {
      setError("Informe pelo menos o nome do produto.");
      return;
    }
    try {
      setBusy(mode);
      const response = await iaApi.post("/produtos/sugerir", {
        mode,
        produto: produtoForm,
        categoria: categoriaSelecionada ? { id: categoriaSelecionada._id, nome: categoriaSelecionada.nome } : null,
        categorias: categoryPayload,
        nomesExistentes: existingNames,
      });
      prepareReview(response.data?.sugestao || {}, { descriptionOnly: mode === "descricao" });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const submitAudio = async (blob) => {
    try {
      setBusy("voz");
      setError("");
      const form = new FormData();
      form.append("audio", blob, `produto-${Date.now()}.webm`);
      form.append("categorias", JSON.stringify(categoryPayload));
      form.append("nomesExistentes", JSON.stringify(existingNames));
      const response = await iaApi.post("/produtos/transcrever", form);
      setTranscript(response.data?.transcricao || "");
      prepareReview(response.data?.sugestao || {});
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Este computador não disponibilizou gravação de áudio para o aplicativo.");
      return;
    }
    try {
      setError("");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm" });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => event.data?.size && chunksRef.current.push(event.data);
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (blob.size) submitAudio(blob);
      };
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(err?.name === "NotAllowedError" ? "Permita o uso do microfone para cadastrar por voz." : "Não foi possível iniciar o microfone.");
    }
  };

  const importMenu = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setBusy("importar");
      setError("");
      const form = new FormData();
      form.append("arquivo", file);
      form.append("categorias", JSON.stringify(categoryPayload));
      const response = await iaApi.post("/produtos/importar-cardapio", form);
      setImported(response.data?.produtos || []);
      setImportAlerts(response.data?.alertas || []);
      setImportOpen(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const applySuggestion = () => {
    if (!suggestion) return;
    setProdutoForm((current) => {
      const next = { ...current };
      ["categoria", "nome", "descricao", "precoBase", "tipoItem", "maxSabores", "calculoPrecoPor", "imprimir", "setorImpressao", "destaque", "ativoVitrine"].forEach((key) => {
        if (selected[key] && suggestion[key] !== undefined && suggestion[key] !== "") next[key] = suggestion[key];
      });
      if (selected.tipoItem && suggestion.tipoItem === "pizza") {
        next.pizzaMultisabor = Number(next.maxSabores || 1) > 1;
      } else if (selected.tipoItem && suggestion.tipoItem === "comum") {
        next.maxSabores = 1;
        next.pizzaMultisabor = false;
        next.calculoPrecoPor = "maior";
      }
      if (selected.adicionaisSugeridos) {
        const known = new Set((next.adicionais || []).map((item) => normalize(item.nome)));
        next.adicionais = [...(next.adicionais || []), ...(suggestion.adicionaisSugeridos || []).filter((name) => !known.has(normalize(name))).map((nome) => ({ nome, preco: 0 }))];
      }
      if (selected.complementosSugeridos) {
        const known = new Set((next.complementos || []).map((item) => normalize(item.nome)));
        next.complementos = [...(next.complementos || []), ...(suggestion.complementosSugeridos || []).filter((name) => !known.has(normalize(name))).map((nome) => ({ nome, preco: 0 }))];
      }
      return next;
    });
    if (selected.imprimir || selected.setorImpressao) onImpressaoSugerida?.();
    if (selected.termoImagem && suggestion.termoImagem) onBuscarImagem?.(suggestion.termoImagem);
    setReviewOpen(false);
    handleSnackbar?.("Sugestões aplicadas. Revise antes de salvar.", "success");
  };

  const selectableEntries = suggestion
    ? Object.keys(LABELS).filter((key) => {
        const value = suggestion[key];
        return Array.isArray(value) ? value.length : value !== "" && value !== null && value !== undefined;
      })
    : [];

  return (
    <>
      <Paper elevation={0} sx={{ p: 1.5, mb: 2, borderRadius: 2.5, border: "1px solid rgba(124,58,237,.22)", background: "linear-gradient(135deg, rgba(124,58,237,.07), rgba(236,72,153,.05))" }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.2} alignItems={{ md: "center" }} justifyContent="space-between">
          <Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <AutoAwesomeRoundedIcon color="secondary" fontSize="small" />
              <Typography fontWeight={1000}>Assistente Groq</Typography>
              <Chip size="small" label="Só aplica após confirmar" sx={{ height: 21, fontSize: 11 }} />
            </Stack>
            <Typography variant="caption" color="text.secondary">Complete campos, dite um produto ou extraia itens de uma imagem/PDF.</Typography>
          </Box>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button size="small" variant="contained" color="secondary" startIcon={busy === "completar" ? <CircularProgress size={15} color="inherit" /> : <AutoAwesomeRoundedIcon />} disabled={!!busy || (!produtoForm.nome && !produtoForm.descricao)} onClick={() => requestSuggestion("completar")} sx={{ textTransform: "none", fontWeight: 900 }}>Completar com IA</Button>
            <Button size="small" variant="outlined" startIcon={busy === "descricao" ? <CircularProgress size={15} /> : <DescriptionRoundedIcon />} disabled={!!busy || (!produtoForm.nome && !produtoForm.descricao)} onClick={() => requestSuggestion("descricao")} sx={{ textTransform: "none", fontWeight: 800 }}>Melhorar descrição</Button>
            <Button size="small" variant={recording ? "contained" : "outlined"} color={recording ? "error" : "inherit"} startIcon={recording ? <StopCircleRoundedIcon /> : busy === "voz" ? <CircularProgress size={15} /> : <MicRoundedIcon />} disabled={!!busy && busy !== "voz"} onClick={toggleRecording} sx={{ textTransform: "none", fontWeight: 800 }}>{recording ? "Parar e analisar" : "Cadastrar por voz"}</Button>
            <Button size="small" variant="outlined" startIcon={busy === "importar" ? <CircularProgress size={15} /> : <UploadFileRoundedIcon />} disabled={!!busy || recording} onClick={() => fileInputRef.current?.click()} sx={{ textTransform: "none", fontWeight: 800 }}>Importar cardápio</Button>
            <input ref={fileInputRef} hidden type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={importMenu} />
          </Stack>
        </Stack>
        {!!busy && <LinearProgress color="secondary" sx={{ mt: 1.3, borderRadius: 99 }} />}
        {!!transcript && <Typography variant="caption" display="block" sx={{ mt: 1, color: "text.secondary" }}>Última fala: “{transcript}”</Typography>}
        {!!error && <Alert severity="warning" onClose={() => setError("")} sx={{ mt: 1.2 }}>{error} O cadastro manual continua disponível.</Alert>}
      </Paper>

      <Dialog open={reviewOpen} onClose={() => setReviewOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Box><Typography fontWeight={1000}>Revisar sugestões da IA</Typography><Typography variant="caption" color="text.secondary">Marque somente o que deseja aplicar.</Typography></Box>
          <IconButton onClick={() => setReviewOpen(false)}><CloseRoundedIcon /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {!!suggestion?.duplicadoProvavel && <Alert severity="warning" sx={{ mb: 1.5 }}>Possível produto duplicado: <b>{suggestion.duplicadoProvavel}</b>.</Alert>}
          {(suggestion?.alertas || []).map((item) => <Alert key={item} severity="info" sx={{ mb: 1 }}>{item}</Alert>)}
          <Stack spacing={0.5}>
            {selectableEntries.map((key) => (
              <Paper key={key} variant="outlined" sx={{ px: 1.2, py: 0.6, borderRadius: 2 }}>
                <FormControlLabel
                  sx={{ alignItems: "flex-start", m: 0, width: "100%" }}
                  control={<Checkbox checked={!!selected[key]} onChange={(event) => setSelected((current) => ({ ...current, [key]: event.target.checked }))} />}
                  label={<Box sx={{ pt: 0.7 }}><Typography variant="caption" color="text.secondary">{LABELS[key]}</Typography><Typography variant="body2" fontWeight={800}>{DISPLAY_VALUE(key, suggestion[key])}</Typography></Box>}
                />
              </Paper>
            ))}
          </Stack>
          {!!suggestion?.palavrasChave?.length && <Box sx={{ mt: 1.5 }}><Typography variant="caption" color="text.secondary">Palavras-chave sugeridas</Typography><Stack direction="row" gap={0.6} flexWrap="wrap" sx={{ mt: 0.5 }}>{suggestion.palavrasChave.map((word) => <Chip key={word} label={word} size="small" />)}</Stack></Box>}
        </DialogContent>
        <DialogActions>
          {suggestion?.termoImagem && <Tooltip title="Abre a busca sem alterar os demais campos"><Button startIcon={<ImageSearchRoundedIcon />} onClick={() => { onBuscarImagem?.(suggestion.termoImagem); setReviewOpen(false); }} sx={{ mr: "auto", textTransform: "none" }}>Buscar imagem</Button></Tooltip>}
          <Button onClick={() => setReviewOpen(false)} color="inherit">Cancelar</Button>
          <Button variant="contained" color="secondary" onClick={applySuggestion} disabled={!Object.values(selected).some(Boolean)}>Aplicar selecionados</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={importOpen} onClose={() => setImportOpen(false)} fullWidth maxWidth="md">
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><Box><Typography fontWeight={1000}>Produtos encontrados no cardápio</Typography><Typography variant="caption" color="text.secondary">{imported.length} item(ns). Cada item será revisado antes do cadastro.</Typography></Box><IconButton onClick={() => setImportOpen(false)}><CloseRoundedIcon /></IconButton></DialogTitle>
        <DialogContent dividers>
          {importAlerts.map((item) => <Alert key={item} severity="info" sx={{ mb: 1 }}>{item}</Alert>)}
          {!imported.length ? <Alert severity="warning">Nenhum produto legível foi encontrado.</Alert> : (
            <List disablePadding>
              {imported.map((item, index) => <React.Fragment key={`${item.nome}-${index}`}>
                <ListItem secondaryAction={<Button size="small" variant="outlined" onClick={() => { prepareReview(item); setImportOpen(false); }} sx={{ textTransform: "none" }}>Revisar</Button>}>
                  <ListItemText primary={item.nome} secondary={[item.categoriaNome, item.precoBase !== "" ? `R$ ${Number(item.precoBase).toFixed(2)}` : "preço não identificado", item.descricao].filter(Boolean).join(" • ")} />
                </ListItem>
                <Divider />
              </React.Fragment>)}
            </List>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setImportOpen(false)}>Fechar</Button></DialogActions>
      </Dialog>
    </>
  );
}
