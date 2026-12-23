// ProdutosTab.jsx – MV Sistemas turbinada (UI/UX) + vínculo Produto -> Receita (Estoque Avançado)
// ✅ PLUS: imagens favoritas no BACKEND, upload local e importação de URL para o servidor
// ✅ PLUS: switches Destaque, Impressão e Ativo na Vitrine
//
// Requer backend:
// - GET    /api/imagens/buscar?q=...        (busca somente favoritas)
// - POST   /api/imagens/importar-url        { url } copia imagem para /uploads/produtos
// - POST   /api/imagens/upload              multipart image
// - GET/POST/DELETE /api/imagens/favoritas
// - POST   /api/imagens/favoritas/sync      { urls: [] }

import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";

import {
  Paper,
  Typography,
  Grid,
  TextField,
  Button,
  Divider,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
  Chip,
  IconButton,
  FormControlLabel,
  InputAdornment,
  Switch,
  CircularProgress,
  Tooltip,
  Stack,
  Tabs,
  Tab,
  Skeleton,
  Alert,
} from "@mui/material";

import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import PrintIcon from "@mui/icons-material/Print";
import PrintDisabledIcon from "@mui/icons-material/PrintDisabled";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";

import axios from "axios";
import { api } from "../services/api";
import VarejoFiscalFields, { regimeLabel } from "../pages/VarejoFiscalFields";
import "../pages/Varejo.css";
import { attachAccessGuardInterceptor } from "../services/api";
import ProdutoIaAssistente from "./ProdutoIaAssistente";
import SugestaoPrecoRestaurante from "./SugestaoPrecoRestaurante";
import ReajusteCategoriaRestaurante from "./ReajusteCategoriaRestaurante";
import CatalogImage from "./CatalogImage";
import brandMark from "../assets/brand-mark.png";
import { cacheCatalogImages } from "../utils/catalogImageCache";
import { readOrderSnapshot, saveOrderSnapshot } from "../utils/offlineOrderCache.mjs";
import { LEGACY_PRODUCT_PLACEHOLDER as MOCK_IMAGE, resolveCatalogProductImage as catalogImageUrl } from "../utils/resolveAssetUrl";

import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import CategoryIcon from "@mui/icons-material/Category";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import ImageSearchIcon from "@mui/icons-material/ImageSearch";
import CloseIcon from "@mui/icons-material/Close";
import StarIcon from "@mui/icons-material/Star";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import LinkIcon from "@mui/icons-material/Link";
import SearchIcon from "@mui/icons-material/Search";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import StorefrontIcon from "@mui/icons-material/Storefront";
import FilterAltIcon from "@mui/icons-material/FilterAlt";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import LocalPizzaRoundedIcon from "@mui/icons-material/LocalPizzaRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:10000";
const catalogPrice = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

// ---------- Auth token ----------
function getToken() {
  return localStorage.getItem("_token") || "";
}

// ---------- Estoque API (com token) ----------
const estoqueApi = axios.create({
  baseURL: `${API_URL}/api/estoque`,
  timeout: 20000,
});

attachAccessGuardInterceptor(estoqueApi);

estoqueApi.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ---------- Imagens API (com token) ----------
const imagensApi = axios.create({
  baseURL: `${API_URL}/api/imagens`,
  timeout: 20000,
});

attachAccessGuardInterceptor(imagensApi);

imagensApi.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ---------- Helpers ----------

function normalizeUrl(u) {
  return String(u || "").trim();
}

const KEYWORDS_NAO_IMPRIMIR = [
  "cupom", "taxa", "frete", "entrega", "troco", "embalagem", "sacola", "guardanapo",
  "talher", "canudo", "gelo",
];

const KEYWORDS_IMPRIMIR = [
  "pizza", "hamburg", "hambúrg", "lanche", "sandu", "hot dog", "cachorro", "pastel", "coxinha",
  "esfiha", "açaí", "acai", "sushi", "temaki", "yakisoba", "prato", "marmita", "almoço", "almoco",
  "jantar", "combo", "porção", "porcao", "batata", "frango", "carne", "peixe", "massa", "macarr",
  "lasanha", "risoto", "salada", "sobremesa", "torta", "bolo", "brigadeiro", "pudim",
  "milk shake", "milkshake", "sorvete",
];

const SINAIS_COMIDA = ["com", "sem", "adicional", "borda", "sabor", "recheio"];
const PRINT_SECTORS = [
  { value: "auto", label: "Automático (recomendado)" },
  { value: "pizzaria", label: "Pizzaria / forno" },
  { value: "chapa", label: "Chapa / lanches" },
  { value: "cozinha", label: "Cozinha geral" },
  { value: "bar", label: "Bar / bebidas" },
  { value: "sobremesa", label: "Sobremesas" },
  { value: "nenhum", label: "Não imprimir" },
];


// -------- Impressão: sugestão inteligente --------
function sugerirImpressaoPorNome(nome) {
  const n = String(nome || "").toLowerCase().trim();
  if (!n) return { sugestao: true, motivo: "Sem nome: padrão como imprimir." };

  const tem = (arr) => arr.some((k) => n.includes(k));

  if (tem(KEYWORDS_NAO_IMPRIMIR)) {
    return { sugestao: false, motivo: "Parece bebida/serviço/acessório (geralmente não imprime)." };
  }
  if (tem(KEYWORDS_IMPRIMIR)) {
    return { sugestao: true, motivo: "Parece item de preparo (geralmente imprime na produção)." };
  }
  if (tem(SINAIS_COMIDA)) {
    return { sugestao: true, motivo: "Tem indícios de preparo/personalização (recomendado imprimir)." };
  }
  return { sugestao: true, motivo: "Não identificado — mantendo padrão como imprimir." };
}


function uniqUrls(urls) {
  const s = new Set();
  (urls || []).forEach((u) => {
    const nu = normalizeUrl(u);
    if (nu) s.add(nu);
  });
  return Array.from(s);
}

// ✅ Card de imagem reutilizável (favoritas/resultados)
function ImageCard({
  restauranteId,
  url,
  thumb,
  isFav,
  onSelect,
  onToggleFav,
  onRemoveFav,
  variant = "result", // "fav" | "result"
}) {
  const imgSrc = thumb || url;

  return (
    <Box
      sx={{
        position: "relative",
        borderRadius: 2,
        overflow: "hidden",
        border: "1px solid rgba(148,163,184,0.35)",
        cursor: "pointer",
        bgcolor: "#f8fafc",
        transition: "transform 0.12s ease, box-shadow 0.12s ease",
        "&:hover": { transform: "translateY(-2px)", boxShadow: "0 10px 25px rgba(2,6,23,0.06)" },
        WebkitAppRegion: "no-drag",
      }}
      onClick={onSelect}
      title="Clique para selecionar"
    >
      <CatalogImage
        restauranteId={restauranteId}
        src={catalogImageUrl(imgSrc)}
        fallback={brandMark}
        alt="Imagem da biblioteca"
        loading="lazy"
        sx={{
          width: "100%",
          height: 150,
          objectFit: "cover",
          display: "block",
          background: "#f1f5f9",
        }}
      />

      <Box sx={{ position: "absolute", top: 8, right: 8, display: "flex", gap: 0.5 }}>
        {variant === "fav" ? (
          <Tooltip title="Remover dos favoritos">
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveFav?.();
              }}
              sx={{
                bgcolor: "rgba(255,255,255,0.92)",
                "&:hover": { bgcolor: "rgba(255,255,255,1)" },
                WebkitAppRegion: "no-drag",
              }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : (
          <Tooltip title={isFav ? "Remover dos favoritos" : "Favoritar"}>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFav?.();
              }}
              sx={{
                bgcolor: "rgba(255,255,255,0.92)",
                "&:hover": { bgcolor: "rgba(255,255,255,1)" },
                WebkitAppRegion: "no-drag",
              }}
            >
              {isFav ? <StarIcon fontSize="small" /> : <StarBorderIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
      </Box>
    </Box>
  );
}

function fiscalFieldsFilled(fiscal, regime) {
  const standard = !regime.startsWith("simples") && regime !== "mei" || regime.includes("excesso");
  const codes = {ncm:/^\d{8}$/,cfop:/^5\d{3}$/,origem:/^[0-8]$/,pis:/^\d{2}$/,cofins:/^\d{2}$/,
    ...(standard ? {cstIcms:/^\d{2}$/} : {csosn:/^\d{3}$/})};
  return Boolean(regime) && Object.entries(codes).every(([key,pattern])=>pattern.test(String(fiscal?.[key]??"")));
}

export default function ProdutosTab({ handleSnackbar }) {
  const restauranteId = localStorage.getItem("_id");
  const [fiscalRegime, setFiscalRegime] = useState("");
  const [fiscalTab, setFiscalTab] = useState("fiscal");
  useEffect(() => {
    api.get("/api/restaurantes/fiscal/smartdfe")
      .then(({data}) => setFiscalRegime(data.emitente?.regime || "simples"))
      .catch(() => setFiscalRegime(""));
  }, [restauranteId]);

  const [categorias, setCategorias] = useState(
    () => readOrderSnapshot(restauranteId, "categorias")?.items || []
  );
  const [produtos, setProdutos] = useState(
    () => readOrderSnapshot(restauranteId, "produtos-cadastro")?.items || []
  );
  const [produtoDestaqueId, setProdutoDestaqueId] = useState(null);
  const [produtoDuplicandoId, setProdutoDuplicandoId] = useState(null);
  const [impressaoUsuarioDefiniu, setImpressaoUsuarioDefiniu] = useState(false);
  const [catalogoOffline, setCatalogoOffline] = useState(false);

  const produtoRefs = useRef({});
  const formRef = useRef(null);
  const favoritasSincronizadas = useRef(false);

  // -------- Receitas (estoque avançado) --------
  const [receitas, setReceitas] = useState([]);
  const [loadingReceitas, setLoadingReceitas] = useState(false);

  const fetchReceitas = async () => {
    try {
      setLoadingReceitas(true);
      const res = await estoqueApi.get("/receitas");
      const list = Array.isArray(res.data) ? res.data : res.data?.data || [];

      const norm = list
        .map((r) => ({
          id: String(r.id || r._id),
          nome: r.nome || "(sem nome)",
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome));

      setReceitas(norm);
    } catch (err) {
      console.error("Erro ao buscar receitas:", err);
      handleSnackbar?.("Erro ao carregar receitas do estoque", "error");
      setReceitas([]);
    } finally {
      setLoadingReceitas(false);
    }
  };

  const receitaById = useMemo(() => {
    const m = new Map();
    receitas.forEach((r) => m.set(String(r.id), r));
    return m;
  }, [receitas]);



  // -------- Produto Form --------
  const [produtoForm, setProdutoForm] = useState({
    fiscalVarejo: {},
    nome: "",
    descricao: "",
    precoBase: "",
    imagem: "",
    categoria: "",
    sabores: [],
    bordas: [],
    adicionais: [],
    complementos: [],
    extras: {},
    tipoItem: "comum",
    maxSabores: 1,
    calculoPrecoPor: "maior",
    pizzaMultisabor: false,
    receita: "",
    estoquePizza: { ativo: false, fracionarSabores: true, definicaoSabor: "pizza_inteira" },
    // ✅ NOVO
    destaque: false,
    // ✅ NOVO
    ativoVitrine: true,
    // ✅ NOVO
    imprimir: true,
    setorImpressao: "auto",


  });

  const [tempInputs, setTempInputs] = useState({
    sabores: { nome: "", preco: "" },
    bordas: { nome: "", preco: "" },
    adicionais: { nome: "", preco: "" },
    complementos: { nome: "", preco: "" },
    extras: {},
  });

  const [produtoEditandoId, setProdutoEditandoId] = useState(null);
  const [reajusteCategorias, setReajusteCategorias] = useState({});
  const [categoriaErro, setCategoriaErro] = useState(false);

  // Filtros de UI
  const [filtroTexto, setFiltroTexto] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("todas");
  const [mostrarSomenteInativos, setMostrarSomenteInativos] = useState(false);
  const [pizzaTutorialOpen, setPizzaTutorialOpen] = useState(false);

  useEffect(() => {
    const isMultiFlavorPizza =
      produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1;
    if (!isMultiFlavorPizza) return;
    const tutorialKey = "movyo:pizza-estoque-tutorial-v1";
    if (localStorage.getItem(tutorialKey) === "concluido") return;
    setPizzaTutorialOpen(true);
    localStorage.setItem(tutorialKey, "concluido");
  }, [produtoForm.tipoItem, produtoForm.maxSabores]);

  // -------- Modal Imagens + Favoritas no BACKEND --------
  const [imgModalOpen, setImgModalOpen] = useState(false);
  const [imgQuery, setImgQuery] = useState("");
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState("");
  const [imgResults, setImgResults] = useState([]); // [{url, thumb}]
  const [favImages, setFavImages] = useState(
    () => readOrderSnapshot(restauranteId, "imagens-favoritas")?.items || []
  );
  const [favLoading, setFavLoading] = useState(false);
  const [imgTab, setImgTab] = useState(0); // 0 = Favoritas, 1 = Resultados
  const [imgUrlInput, setImgUrlInput] = useState("");
  const [imgImporting, setImgImporting] = useState(false);
  const imgFileInputRef = useRef(null);

  useEffect(() => {
    saveOrderSnapshot(restauranteId, "imagens-favoritas", favImages);
  }, [restauranteId, favImages]);

  const fetchFavoritas = async (silent = false) => {
    try {
      if (!silent) setFavLoading(true);
      const r = await imagensApi.get("/favoritas");
      const list = Array.isArray(r.data) ? r.data : r.data?.data || [];
      setFavImages(uniqUrls(list));
    } catch (err) {
      console.error("Erro ao buscar favoritas:", err);
      if (!err.response && favImages.length) return;
      if (err.response) setFavImages([]);
      handleSnackbar?.("Erro ao carregar favoritas", "error");
    } finally {
      if (!silent) setFavLoading(false);
    }
  };

  const addFavorita = async (url) => {
    const u = normalizeUrl(url);
    if (!u) return;
    try {
      await imagensApi.post("/favoritas", { url: u });
      setFavImages((prev) => uniqUrls([u, ...(prev || [])]));
    } catch (err) {
      console.error("Erro ao favoritar:", err);
      handleSnackbar?.("Erro ao favoritar imagem", "error");
    }
  };

  const removeFavorita = async (url) => {
    const u = normalizeUrl(url);
    if (!u) return;
    try {
      await imagensApi.delete("/favoritas", { data: { url: u } });
      setFavImages((prev) => (prev || []).filter((x) => normalizeUrl(x) !== u));
    } catch (err) {
      console.error("Erro ao remover favorita:", err);
      handleSnackbar?.("Erro ao remover favorita", "error");
    }
  };

  const isFav = (url) => {
    const u = normalizeUrl(url);
    return (favImages || []).some((x) => normalizeUrl(x) === u);
  };

  const syncFavoritasFromProdutos = async (listaProdutos) => {
    try {
      const urls = uniqUrls((listaProdutos || []).map((p) => p?.imagem).filter((url) => url && url !== MOCK_IMAGE));
      if (!urls.length) return;
      const r = await imagensApi.post("/favoritas/sync", { urls });
      const list = Array.isArray(r.data) ? r.data : r.data?.data || [];
      setFavImages(uniqUrls(list));
      favoritasSincronizadas.current = true;
    } catch (err) {
      console.warn("syncFavoritasFromProdutos falhou:", err);
    }
  };

  const openImageModal = async () => {
    setImgError("");
    setImgResults([]);
    setImgTab(0);
    setImgQuery(produtoForm?.nome ? String(produtoForm.nome).slice(0, 60) : "");
    setImgUrlInput("");
    setImgModalOpen(true);
    await fetchFavoritas(true);
    if (!favoritasSincronizadas.current && navigator.onLine !== false) await syncFavoritasFromProdutos(produtos);
  };

  const openImageModalWithQuery = async (query) => {
    setImgError("");
    setImgResults([]);
    setImgTab(0);
    setImgQuery(String(query || produtoForm?.nome || "").slice(0, 100));
    setImgUrlInput("");
    setImgModalOpen(true);
    await fetchFavoritas(true);
    if (!favoritasSincronizadas.current && navigator.onLine !== false) await syncFavoritasFromProdutos(produtos);
  };

  const closeImageModal = () => {
    setImgModalOpen(false);
    setImgLoading(false);
    setImgError("");
  };

  const selectImage = async (url) => {
    const u = normalizeUrl(url);
    if (!u) return;

    setProdutoForm((prev) => ({ ...prev, imagem: u }));

    // ✅ vira favorita compartilhada
    await addFavorita(u);

    handleSnackbar?.("Imagem selecionada!", "success");
    closeImageModal();
  };

  const toggleFavFromAny = async (url) => {
    if (isFav(url)) await removeFavorita(url);
    else await addFavorita(url);
  };


  const isLocalUploadUrl = (url) => {
    const u = normalizeUrl(url);
    return !u || u.includes("/uploads/produtos/") || u.startsWith("/uploads/produtos/");
  };

  const importarImagemUrl = async (url, { selecionar = true } = {}) => {
    const u = normalizeUrl(url);
    if (!u) {
      handleSnackbar?.("Informe a URL da imagem.", "warning");
      return null;
    }
    try {
      setImgImporting(true);
      const res = await imagensApi.post("/importar-url", { url: u });
      const localUrl = normalizeUrl(res.data?.url || res.data?.data);
      if (!localUrl) throw new Error("URL local não retornada pelo servidor");
      setFavImages((prev) => uniqUrls([localUrl, ...(prev || [])]));
      if (selecionar) {
        setProdutoForm((prev) => ({ ...prev, imagem: localUrl }));
        handleSnackbar?.("Imagem copiada para o servidor e selecionada!", "success");
        closeImageModal();
      } else {
        handleSnackbar?.("Imagem copiada para o servidor!", "success");
      }
      return localUrl;
    } catch (err) {
      console.error("Erro ao importar imagem por URL:", err);
      handleSnackbar?.("Não foi possível copiar a imagem para o servidor.", "error");
      return null;
    } finally {
      setImgImporting(false);
    }
  };

  const uploadImagemProduto = async (file) => {
    if (!file) return null;
    try {
      setImgImporting(true);
      const form = new FormData();
      form.append("image", file);
      const res = await imagensApi.post("/upload", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const localUrl = normalizeUrl(res.data?.url || res.data?.data);
      if (!localUrl) throw new Error("URL local não retornada pelo servidor");
      setFavImages((prev) => uniqUrls([localUrl, ...(prev || [])]));
      setProdutoForm((prev) => ({ ...prev, imagem: localUrl }));
      handleSnackbar?.("Imagem enviada e selecionada!", "success");
      closeImageModal();
      return localUrl;
    } catch (err) {
      console.error("Erro ao enviar imagem:", err);
      handleSnackbar?.("Erro ao enviar imagem para o servidor.", "error");
      return null;
    } finally {
      setImgImporting(false);
      if (imgFileInputRef.current) imgFileInputRef.current.value = "";
    }
  };

  const prepararImagemProduto = async (imagem) => {
    const u = normalizeUrl(imagem);
    if (!u || u === MOCK_IMAGE || isLocalUploadUrl(u)) return u;
    // Se o usuário colou uma URL externa direto no campo, copia antes de salvar o produto.
    return (await importarImagemUrl(u, { selecionar: false })) || u;
  };

  const searchImages = async () => {
    const q = String(imgQuery || "").trim();
    // Busca somente nas imagens favoritas salvas no servidor.
    try {
      setImgTab(1);
      setImgLoading(true);
      setImgError("");

      const res = await imagensApi.get("/buscar", { params: { q } });
      const data = res.data;

      let list = [];
      if (Array.isArray(data)) {
        list = data.map((u) => ({ url: String(u), thumb: String(u) }));
      } else if (Array.isArray(data?.results)) {
        list = data.results
          .map((it) => ({
            url: String(it.url || it.image || it.src || ""),
            thumb: String(it.thumb || it.preview || it.url || it.image || ""),
          }))
          .filter((x) => x.url);
      } else if (Array.isArray(data?.data)) {
        list = data.data
          .map((it) => ({
            url: String(it.url || it.image || it.src || ""),
            thumb: String(it.thumb || it.preview || it.url || it.image || ""),
          }))
          .filter((x) => x.url);
      }

      const seen = new Set();
      const norm = [];
      for (const it of list) {
        const u = normalizeUrl(it.url);
        if (!u || seen.has(u)) continue;
        seen.add(u);
        norm.push({ url: u, thumb: normalizeUrl(it.thumb) || u });
      }

      setImgResults(norm);
      if (!norm.length) setImgError("Nenhuma favorita encontrada. Envie uma imagem ou copie uma URL para criar favoritas.");
    } catch (err) {
      console.error("Erro ao buscar imagens:", err);
      setImgResults([]);
      setImgError("Falha ao buscar favoritas no servidor.");
    } finally {
      setImgLoading(false);
    }
  };

  // -------- init --------
  useEffect(() => {
    fetchCategorias();
    fetchProdutos();
    fetchReceitas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  function useDebouncedValue(value, delay = 200) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}



  const fetchCategorias = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/categorias/${restauranteId}`);
      const items = Array.isArray(res.data) ? res.data : [];
      setCategorias(items);
      saveOrderSnapshot(restauranteId, "categorias", items);
    } catch (e) {
      const cached = !e.response && readOrderSnapshot(restauranteId, "categorias");
      if (cached) {
        setCategorias(cached.items);
        return;
      }
      console.error("Erro ao buscar categorias:", e);
      handleSnackbar?.("Erro ao carregar categorias", "error");
      setCategorias([]);
    }
  };

  const fetchProdutos = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/produtos/${restauranteId}`);
      const data = Array.isArray(res.data) ? res.data : [];
      const dataUnica = Array.from(new Map(data.map((p) => [String(p._id || p.id || p.nome), p])).values());
      const comImagem = dataUnica.map((p) => ({
        ...p,
        imagem: p.imagem || MOCK_IMAGE,
      }));
      setProdutos(comImagem);
      setCatalogoOffline(false);
      saveOrderSnapshot(restauranteId, "produtos-cadastro", comImagem);
      void cacheCatalogImages(restauranteId, comImagem.map((item) => ({ imagem: catalogImageUrl(item.imagem) })));
    } catch (e) {
      const cached = !e.response && readOrderSnapshot(restauranteId, "produtos-cadastro");
      if (cached) {
        setProdutos(cached.items);
        setCatalogoOffline(true);
        return;
      }
      console.error("Erro ao buscar produtos:", e);
      handleSnackbar?.("Erro ao carregar produtos", "error");
      setProdutos([]);
    }
  };

  async function aplicarReajusteCategoria(categoriaId, payload) {
    try {
      const { data } = await axios.put(`${API_URL}/api/produtos/${restauranteId}/categorias/${categoriaId}/reajuste`, payload);
      await fetchProdutos();
      handleSnackbar?.(`${data.alterados} produto(s) com preço atualizado.`, "success");
    } catch (error) {
      if (error.response?.status === 409 || !error.response) await fetchProdutos();
      throw error;
    }
  }

  const limparFormulario = () => {
    setProdutoForm({
      fiscalVarejo: {},
      nome: "",
      descricao: "",
      precoBase: "",
      imagem: "",
      categoria: "",
      sabores: [],
      bordas: [],
      adicionais: [],
      complementos: [],
      extras: {},
      tipoItem: "comum",
      maxSabores: 1,
      calculoPrecoPor: "maior",
      pizzaMultisabor: false,
      receita: "",
      estoquePizza: { ativo: false, fracionarSabores: true, definicaoSabor: "pizza_inteira" },
      // ✅ NOVO
      destaque: false,
      ativoVitrine: true,
      imprimir: true,
      setorImpressao: "auto",

    });

    setTempInputs({
      sabores: { nome: "", preco: "" },
      bordas: { nome: "", preco: "" },
      adicionais: { nome: "", preco: "" },
      complementos: { nome: "", preco: "" },
      extras: {},
    });

    setProdutoEditandoId(null);
    setCategoriaErro(false);
    setImpressaoUsuarioDefiniu(false);
  };

  const handleCreateProduto = async () => {
    if (!produtoForm.nome || !produtoForm.categoria || produtoForm.categoria === "none") {
      setCategoriaErro(true);
      handleSnackbar?.("Por favor, selecione uma categoria válida.", "warning");
      return;
    }

    const isPizzaMultisabor =
      produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1;
    const saboresSemReceita = (produtoForm.sabores || []).filter(
      (sabor) => !(sabor.receitaId || sabor.receita)
    );
    const iniciouConfiguracaoEstoque = Boolean(
      produtoForm.receita ||
        (produtoForm.sabores || []).some((item) => item.receitaId || item.receita) ||
        (produtoForm.bordas || []).some((item) => item.receitaId || item.receita) ||
        (produtoForm.adicionais || []).some((item) => item.receitaId || item.receita) ||
        (produtoForm.complementos || []).some((item) => item.receitaId || item.receita)
    );

    if (isPizzaMultisabor && iniciouConfiguracaoEstoque && !produtoForm.receita) {
      handleSnackbar?.("Selecione a receita base da pizza para ativar o controle de estoque.", "warning");
      return;
    }
    if (isPizzaMultisabor && iniciouConfiguracaoEstoque && !(produtoForm.sabores || []).length) {
      handleSnackbar?.("Adicione os sabores da pizza e vincule suas receitas de estoque.", "warning");
      return;
    }
    if (isPizzaMultisabor && iniciouConfiguracaoEstoque && saboresSemReceita.length) {
      handleSnackbar?.(
        `Vincule a receita de estoque para: ${saboresSemReceita.map((item) => item.nome || "sabor sem nome").join(", ")}.`,
        "warning"
      );
      return;
    }

    const precoBaseNumber = Number(String(produtoForm.precoBase || "").replace(",", "."));

    const imagemPreparada = await prepararImagemProduto(produtoForm.imagem || "");

    const payload = {
      ...produtoForm,
      precoBase: Number.isNaN(precoBaseNumber) ? 0 : precoBaseNumber,
      imagem: imagemPreparada || MOCK_IMAGE,
      restaurante: restauranteId,
      receita: produtoForm.receita ? produtoForm.receita : null,
      // ✅ garante boolean
      tipoItem: produtoForm.tipoItem === "pizza" ? "pizza" : "comum",
      tipo: produtoForm.tipoItem === "pizza" ? "pizza" : "comum",
      maxSabores: produtoForm.tipoItem === "pizza" ? Math.max(1, Math.min(12, Number(produtoForm.maxSabores || 1))) : 1,
      pizzaMultisabor: produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1,
      calculoPrecoPor: produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1 ? produtoForm.calculoPrecoPor || "maior" : "maior",
      estoquePizza:
        produtoForm.tipoItem === "pizza"
          ? {
              ...(produtoForm.estoquePizza || {}),
              ativo: Boolean(
                produtoForm.receita ||
                  (produtoForm.sabores || []).some((item) => item.receitaId || item.receita)
              ),
              receitaBaseId: produtoForm.receita || null,
              fracionarSabores: true,
              definicaoSabor: "pizza_inteira",
            }
          : { ativo: false, fracionarSabores: true, definicaoSabor: "pizza_inteira" },
      destaque: !!produtoForm.destaque,
      ativoVitrine: produtoForm.ativoVitrine !== false,
      imprimir: !!produtoForm.imprimir,
      imprimeNaCozinha: !!produtoForm.imprimir,

    };

    try {
      if (produtoEditandoId) {
        await axios.put(`${API_URL}/api/produtos/${produtoEditandoId}`, payload);
      } else {
        await axios.post(`${API_URL}/api/produtos`, payload);
      }

      // ✅ garante favorita no backend
      if (payload.imagem) await addFavorita(payload.imagem);

      limparFormulario();
      fetchProdutos();

      handleSnackbar?.(
        produtoEditandoId ? "Produto atualizado com sucesso!" : "Produto cadastrado com sucesso!"
      );
    } catch (err) {
      console.error("Erro ao salvar produto:", err);
      handleSnackbar?.(err?.response?.data?.erro || "Erro ao salvar produto", "error");
    }
  };

  const handleAddItem = (key, tipoExtra = null) => {
    if (tipoExtra) {
      const temp = tempInputs.extras[tipoExtra] || { nome: "", preco: "" };
      const precoFloat = Number(String(temp.preco || "").replace(",", "."));
      if (!temp.nome || Number.isNaN(precoFloat)) return;

      setProdutoForm((prev) => ({
        ...prev,
        extras: {
          ...prev.extras,
          [tipoExtra]: [...(prev.extras[tipoExtra] || []), { nome: temp.nome, preco: precoFloat, pausado: false }],
        },
      }));

      setTempInputs((prev) => ({
        ...prev,
        extras: {
          ...prev.extras,
          [tipoExtra]: { nome: "", preco: "" },
        },
      }));
    } else {
      const temp = tempInputs[key];
      const precoFloat = Number(String(temp.preco || "").replace(",", "."));
      if (!temp.nome || Number.isNaN(precoFloat)) return;

      setProdutoForm((prev) => ({
        ...prev,
        [key]: [...prev[key], { nome: temp.nome, preco: precoFloat }],
      }));

      setTempInputs((prev) => ({
        ...prev,
        [key]: { nome: "", preco: "" },
      }));
    }
  };

  const handleDuplicarProduto = async (id) => {
    if (produtoDuplicandoId) return;

    const produtoOriginal = produtos.find((produto) => String(produto._id) === String(id));
    if (!produtoOriginal) {
      handleSnackbar?.("Produto não encontrado para duplicação.", "error");
      return;
    }

    setProdutoDuplicandoId(id);

    try {
      // Não usamos mais /api/produtos/duplicar/:id aqui. Essa rota estava
      // reaproveitando o _id do produto e acabava alterando o registro original.
      // Criamos um novo produto pela mesma rota usada no cadastro normal.
      const copia = JSON.parse(JSON.stringify(produtoOriginal));

      delete copia._id;
      delete copia.id;
      delete copia.__v;
      delete copia.createdAt;
      delete copia.updatedAt;
      delete copia.dataCriacao;
      delete copia.dataAtualizacao;

      const categoriaId = produtoOriginal.categoria?._id || produtoOriginal.categoria;
      const receitaId = produtoOriginal.receita?._id || produtoOriginal.receita || null;

      const payload = {
        ...copia,
        nome: `${String(produtoOriginal.nome || "Produto").trim()} - Cópia`,
        categoria: categoriaId,
        restaurante: restauranteId,
        receita: receitaId,
        imagem: produtoOriginal.imagem || MOCK_IMAGE,
        precoBase: Number(produtoOriginal.precoBase || 0),
        sabores: JSON.parse(JSON.stringify(produtoOriginal.sabores || [])),
        bordas: JSON.parse(JSON.stringify(produtoOriginal.bordas || [])),
        adicionais: JSON.parse(JSON.stringify(produtoOriginal.adicionais || [])),
        complementos: JSON.parse(JSON.stringify(produtoOriginal.complementos || [])),
        extras: JSON.parse(JSON.stringify(produtoOriginal.extras || {})),
        tipoItem: produtoOriginal.tipoItem || produtoOriginal.tipo || "comum",
        maxSabores: Number(produtoOriginal.maxSabores || 1),
        calculoPrecoPor: produtoOriginal.calculoPrecoPor || "maior",
        pizzaMultisabor: !!produtoOriginal.pizzaMultisabor || Number(produtoOriginal.maxSabores || 1) > 1,
        destaque: !!produtoOriginal.destaque,
        ativoVitrine: produtoOriginal.ativoVitrine !== false,
        imprimir: produtoOriginal.imprimir ?? produtoOriginal.imprimeNaCozinha ?? true,
        imprimeNaCozinha: produtoOriginal.imprimeNaCozinha ?? produtoOriginal.imprimir ?? true,
        setorImpressao: produtoOriginal.setorImpressao || "auto",
      };

      const res = await axios.post(`${API_URL}/api/produtos`, payload);
      const produtoCriado = res.data?.produto || res.data?.data || res.data;
      const novoId = produtoCriado?._id || produtoCriado?.id;

      await fetchProdutos();

      if (novoId) {
        setProdutoDestaqueId(novoId);
        setTimeout(() => {
          const ref = produtoRefs.current[novoId];
          if (ref) ref.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 250);
        setTimeout(() => setProdutoDestaqueId(null), 4000);
      }

      handleSnackbar?.("Produto duplicado com sucesso!", "success");
    } catch (err) {
      console.error("Erro ao duplicar produto:", err);
      const mensagem = err?.response?.data?.message || err?.response?.data?.erro;
      handleSnackbar?.(mensagem || "Erro ao duplicar produto", "error");
    } finally {
      setProdutoDuplicandoId(null);
    }
  };

  const handleRemoveItem = (key, index, tipoExtra = null) => {
    if (tipoExtra) {
      const novaLista = (produtoForm.extras[tipoExtra] || []).filter((_, i) => i !== index);
      setProdutoForm((prev) => ({
        ...prev,
        extras: { ...prev.extras, [tipoExtra]: novaLista },
      }));
    } else {
      const novaLista = produtoForm[key].filter((_, i) => i !== index);
      setProdutoForm((prev) => ({ ...prev, [key]: novaLista }));
    }
  };

  const handleToggleExtraPaused = (tipoExtra, index) => {
    setProdutoForm((prev) => ({
      ...prev,
      extras: {
        ...prev.extras,
        [tipoExtra]: (prev.extras?.[tipoExtra] || []).map((item, itemIndex) =>
          itemIndex === index ? { ...item, pausado: !item.pausado } : item
        ),
      },
    }));
  };

  const moverProduto = (categoriaId, produtoId, direcao) => {
    const novaLista = [...produtos];
    const produtosDaCategoria = novaLista
      .filter((p) => (p.categoria?._id || p.categoria) === categoriaId)
      .sort((a, b) => (a.ordem || 0) - (b.ordem || 0));

    const index = produtosDaCategoria.findIndex((p) => p._id === produtoId);
    const destino = index + direcao;
    if (index < 0 || destino < 0 || destino >= produtosDaCategoria.length) return;

    [produtosDaCategoria[index], produtosDaCategoria[destino]] = [
      produtosDaCategoria[destino],
      produtosDaCategoria[index],
    ];

    produtosDaCategoria.forEach((p, i) => (p.ordem = i));

    const novaOrdemFinal = novaLista.map((p) => {
      const atualizado = produtosDaCategoria.find((px) => px._id === p._id);
      return atualizado || p;
    });

    setProdutos(novaOrdemFinal);

    const payload = produtosDaCategoria.map((p) => ({ _id: p._id, ordem: p.ordem }));

    handleSnackbar?.("Reordenando produtos…", "info");
    axios
      .put(`${API_URL}/api/produtos/ordem/reordenar`, { produtos: payload })
      .then(() => handleSnackbar?.("Ordem atualizada!"))
      .catch(() => handleSnackbar?.("Erro ao atualizar ordem", "error"));
  };

  const toggleProdutoAtivo = async (produtoId, estadoAtual) => {
    try {
      await axios.put(`${API_URL}/api/produtos/${produtoId}/${estadoAtual ? "desativar" : "ativar"}`);
      fetchProdutos();
      handleSnackbar?.(`Produto ${estadoAtual ? "desativado" : "ativado"}!`);
    } catch (err) {
      console.error("Erro ao ativar/desativar produto:", err);
      handleSnackbar?.("Erro ao alterar status do produto", "error");
    }
  };


  const toggleProdutoVitrine = async (produtoId, estadoAtual) => {
    try {
      await axios.put(`${API_URL}/api/produtos/${produtoId}/vitrine`, {
        ativoVitrine: !(estadoAtual !== false),
      });
      fetchProdutos();
      handleSnackbar?.(`Produto ${estadoAtual !== false ? "removido da vitrine" : "liberado na vitrine"}!`);
    } catch (err) {
      console.error("Erro ao alterar vitrine:", err);
      handleSnackbar?.("Erro ao alterar produto na vitrine", "error");
    }
  };

  const handleDeleteProduto = async (id) => {
    if (!window.confirm("Tem certeza que deseja excluir este produto?")) return;
    try {
      await axios.delete(`${API_URL}/api/produtos/${id}`);
      fetchProdutos();
      handleSnackbar?.("Produto excluído!");
    } catch (err) {
      console.error("Erro ao excluir produto:", err);
      handleSnackbar?.("Erro ao excluir produto", "error");
    }
  };
  const sugestaoImpressao = useMemo(() => {
    return sugerirImpressaoPorNome(produtoForm.nome);
  }, [produtoForm.nome]);

  useEffect(() => {
    if (!produtoForm.categoria) return;
    if (impressaoUsuarioDefiniu) return;

    const alvo = !!sugestaoImpressao.sugestao;

    // ✅ NÃO faz setState se já está igual
    if (produtoForm.imprimir === alvo) return;

    setProdutoForm((prev) => ({
      ...prev,
      imprimir: alvo,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugestaoImpressao.sugestao, produtoForm.categoria, impressaoUsuarioDefiniu, produtoForm.imprimir]);



  const renderAdicionais = () => {
    const categoriaSelecionada = categorias.find((c) => c._id === produtoForm.categoria);
    if (!categoriaSelecionada) return null;



    const renderGrupo = (label, key) => (
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1 }}>
          <Typography fontWeight={900}>{label}</Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Adicione opções e valores extras para o cliente escolher
          </Typography>
        </Box>

        <Paper
          elevation={0}
          sx={{
            p: 1.5,
            borderRadius: 2,
            border: "1px solid rgba(148,163,184,0.35)",
            bgcolor: "rgba(2,6,23,0.02)",
          }}
        >
          <Grid container spacing={1}>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Nome"
                size="small"
                fullWidth
                value={tempInputs[key].nome}
                onChange={(e) =>
                  setTempInputs((prev) => ({
                    ...prev,
                    [key]: { ...prev[key], nome: e.target.value },
                  }))
                }
              />
            </Grid>
            <Grid item xs={12} sm={3}>
              <TextField
                label="Preço"
                size="small"
                fullWidth
                type="number"
                inputProps={{ step: "0.01", min: "0" }}
                value={tempInputs[key].preco}
                onChange={(e) =>
                  setTempInputs((prev) => ({
                    ...prev,
                    [key]: { ...prev[key], preco: e.target.value },
                  }))
                }
                InputProps={{
                  startAdornment: <InputAdornment position="start">R$</InputAdornment>,
                }}
              />
            </Grid>
            <Grid item xs={12} sm={3}>
              <Button
                fullWidth
                variant="outlined"
                size="small"
                onClick={() => handleAddItem(key)}
                sx={{ height: 40, textTransform: "none", fontWeight: 800, borderRadius: 2 }}
              >
                Adicionar
              </Button>
            </Grid>

            <Grid item xs={12}>
              {(produtoForm[key] || []).length ? (
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                  {produtoForm[key].map((item, index) => (
                    <Chip
                      key={index}
                      label={`${item.nome} • R$ ${Number(item.preco || 0).toFixed(2)}`}
                      onDelete={() => handleRemoveItem(key, index)}
                      sx={{ maxWidth: "100%" }}
                    />
                  ))}
                </Box>
              ) : (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  Nenhum item adicionado ainda.
                </Typography>
              )}
            </Grid>
          </Grid>
        </Paper>
      </Box>
    );

    const getDescricaoTipoExtra = (extra) => {
      if (extra.tipoSelecion === "multiplo") {
        return `Múltiplas escolhas ${extra.obrigatorio ? `(mín. ${extra.minimoSelecionados}, ` : "("
          }máx. ${extra.maximoSelecionados})`;
      }
      return extra.obrigatorio ? "Escolha única (obrigatório)" : "Escolha única";
    };

    const renderExtras = () =>
      categoriaSelecionada.tiposExtras?.map((extra, idx) => (
        <Box key={idx} sx={{ mb: 3 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", mb: 1 }}>
            <Typography fontWeight={900}>
              {extra.nome}{" "}
              <Typography component="span" variant="caption" sx={{ color: "text.secondary", ml: 0.8 }}>
                — {getDescricaoTipoExtra(extra)}
              </Typography>
            </Typography>
          </Box>

          <Paper
            elevation={0}
            sx={{
              p: 1.5,
              borderRadius: 2,
              border: "1px solid rgba(148,163,184,0.35)",
              bgcolor: "rgba(2,6,23,0.02)",
            }}
          >
            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Nome"
                  size="small"
                  fullWidth
                  value={tempInputs.extras?.[extra.nome]?.nome || ""}
                  onChange={(e) =>
                    setTempInputs((prev) => ({
                      ...prev,
                      extras: {
                        ...prev.extras,
                        [extra.nome]: {
                          ...prev.extras?.[extra.nome],
                          nome: e.target.value,
                        },
                      },
                    }))
                  }
                />
              </Grid>
              <Grid item xs={12} sm={3}>
                <TextField
                  label="Preço"
                  size="small"
                  fullWidth
                  type="number"
                  inputProps={{ step: "0.01", min: "0" }}
                  value={tempInputs.extras?.[extra.nome]?.preco || ""}
                  onChange={(e) =>
                    setTempInputs((prev) => ({
                      ...prev,
                      extras: {
                        ...prev.extras,
                        [extra.nome]: {
                          ...prev.extras?.[extra.nome],
                          preco: e.target.value,
                        },
                      },
                    }))
                  }
                  InputProps={{
                    startAdornment: <InputAdornment position="start">R$</InputAdornment>,
                  }}
                />
              </Grid>
              <Grid item xs={12} sm={3}>
                <Button
                  fullWidth
                  variant="outlined"
                  size="small"
                  onClick={() => handleAddItem(null, extra.nome)}
                  sx={{ height: 40, textTransform: "none", fontWeight: 800, borderRadius: 2 }}
                >
                  Adicionar
                </Button>
              </Grid>

              <Grid item xs={12}>
                {(produtoForm.extras?.[extra.nome] || []).length ? (
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    {(produtoForm.extras?.[extra.nome] || []).map((item, index) => (
                      <Paper
                        key={`${item.nome}-${index}`}
                        variant="outlined"
                        sx={{ px: 1, py: 0.35, borderRadius: 2, bgcolor: item.pausado ? "rgba(239,68,68,0.06)" : "white" }}
                      >
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Chip
                            size="small"
                            color={item.pausado ? "default" : "success"}
                            label={`${item.nome} • R$ ${Number(item.preco || 0).toFixed(2)}`}
                            onDelete={() => handleRemoveItem(null, index, extra.nome)}
                          />
                          <FormControlLabel
                            sx={{ m: 0, ml: 0.25 }}
                            control={
                              <Switch
                                size="small"
                                checked={!item.pausado}
                                onChange={() => handleToggleExtraPaused(extra.nome, index)}
                              />
                            }
                            label={item.pausado ? "Pausado" : "Disponível"}
                          />
                        </Stack>
                      </Paper>
                    ))}
                  </Box>
                ) : (
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    Nenhum item adicionado ainda.
                  </Typography>
                )}
              </Grid>
            </Grid>
          </Paper>
        </Box>
      ));

    return (
      <Box mt={3}>
        {produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1 && (
          <PizzaTutorialCallout onOpen={() => setPizzaTutorialOpen(true)} />
        )}

        <Paper
          elevation={0}
          sx={{
            p: 1.6,
            borderRadius: 2,
            border: "1px solid rgba(148,163,184,0.35)",
            bgcolor: "rgba(15, 23, 42, 0.03)",
            mb: 2,
          }}
        >
          <StackReceitaVinculo
            produtoForm={produtoForm}
            setProdutoForm={setProdutoForm}
            receitas={receitas}
            loadingReceitas={loadingReceitas}
          />
        </Paper>

        {(produtoForm.tipoItem === "pizza" || categoriaSelecionada.permiteSabores) && renderGrupo("Sabores", "sabores")}
        {(produtoForm.tipoItem === "pizza" || categoriaSelecionada.permiteBordas) && renderGrupo("Bordas", "bordas")}
        {(produtoForm.tipoItem === "pizza" || categoriaSelecionada.permiteAdicionais) && renderGrupo("Adicionais", "adicionais")}
        {categoriaSelecionada.permiteComplementos && renderGrupo("Complementos", "complementos")}
        {renderExtras()}

        {produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1 && (
          <PizzaRecipeMapping
            produtoForm={produtoForm}
            setProdutoForm={setProdutoForm}
            receitas={receitas}
            loadingReceitas={loadingReceitas}
          />
        )}

        <PizzaTutorialDialog
          open={pizzaTutorialOpen}
          onClose={() => setPizzaTutorialOpen(false)}
        />
      </Box>
    );
  };

  // -------- filtros --------
const filtroTextoDebounced = useDebouncedValue(filtroTexto, 180);

const produtosFiltrados = useMemo(() => {
  const texto = (filtroTextoDebounced || "").trim().toLowerCase();
  const cat = filtroCategoria;
  const onlyInativos = mostrarSomenteInativos;

  return (produtos || []).filter((p) => {
    const nome = (p.nome || "").toLowerCase();
    const desc = (p.descricao || "").toLowerCase();

    const matchTexto = !texto || nome.includes(texto) || desc.includes(texto);
    const matchCategoria = cat === "todas" || (p.categoria?._id || p.categoria) === cat;
    const matchStatus = onlyInativos ? p.ativo === false : true;

    return matchTexto && matchCategoria && matchStatus;
  });
}, [produtos, filtroTextoDebounced, filtroCategoria, mostrarSomenteInativos]);


const produtosPorCategoria = useMemo(() => {
  const map = new Map();
  (categorias || []).forEach((c) => map.set(String(c._id), []));
  (produtosFiltrados || []).forEach((p) => {
    const cid = String(p.categoria?._id || p.categoria || "");
    if (!map.has(cid)) map.set(cid, []);
    map.get(cid).push(p);
  });
  // ordena por ordem dentro de cada categoria
  for (const [cid, arr] of map.entries()) {
    arr.sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  }
  return map;
}, [categorias, produtosFiltrados]);


  const nenhumaCategoriaComProdutos = categorias.every((cat) => {
    const produtosCat = produtosFiltrados.filter(
      (p) => (p.categoria?._id || p.categoria) === cat._id
    );
    return produtosCat.length === 0;
  });

  const categoriaSelecionada = categorias.find((c) => c._id === produtoForm.categoria);

  return (
    <Box
      sx={{
        minWidth: 0,
      }}
    >
      {/* ---------- MODAL BUSCA DE IMAGENS + FAVORITAS (BACKEND) ---------- */}
      <Dialog
        open={imgModalOpen}
        onClose={closeImageModal}
        fullWidth
        maxWidth="md"
        PaperProps={{
          sx: { WebkitAppRegion: "no-drag", borderRadius: 3, overflow: "hidden" },
        }}
      >
        <DialogTitle
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            WebkitAppRegion: "no-drag",
            bgcolor: "rgba(2,6,23,0.02)",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, WebkitAppRegion: "no-drag" }}>
            <ImageSearchIcon />
            <Box>
              <Typography fontWeight={900}>Imagens do restaurante</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Use favoritas, copie uma URL para o servidor ou envie um arquivo
              </Typography>
            </Box>
          </Box>
          <IconButton onClick={closeImageModal} size="small" sx={{ WebkitAppRegion: "no-drag" }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers sx={{ pb: 2, WebkitAppRegion: "no-drag" }}>
          {/* Favoritas, URL e upload */}
          <Grid container spacing={1.5} alignItems="center" sx={{ mb: 1, WebkitAppRegion: "no-drag" }}>
            <Grid item xs={12} md={9}>
              <TextField
                fullWidth
                autoFocus
                size="small"
                label="Buscar nas favoritas"
                value={imgQuery}
                onChange={(e) => setImgQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") searchImages();
                  if (e.key === "Escape") closeImageModal();
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                inputProps={{
                  style: { WebkitAppRegion: "no-drag" },
                  onMouseDown: (e) => e.stopPropagation(),
                  onClick: (e) => e.stopPropagation(),
                }}
                InputProps={{
                  sx: { WebkitAppRegion: "no-drag" },
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" />
                    </InputAdornment>
                  ),
                  endAdornment: (
                    <InputAdornment position="end">
                      {!!imgQuery && (
                        <Tooltip title="Limpar">
                          <IconButton
                            size="small"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setImgQuery("");
                            }}
                          >
                            <CloseIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </InputAdornment>
                  ),
                }}
                helperText="Dica: Enter para buscar • Esc para fechar"
              />
            </Grid>

            <Grid item xs={12} md={3}>
              <Button
                fullWidth
                variant="contained"
                onClick={searchImages}
                disabled={imgLoading || imgImporting}
                onMouseDown={(e) => e.stopPropagation()}
                sx={{
                  textTransform: "none",
                  fontWeight: 900,
                  borderRadius: 2,
                  height: 40,
                }}
                startIcon={imgLoading ? <CircularProgress size={16} /> : null}
              >
                {imgLoading ? "Buscando" : "Buscar favoritas"}
              </Button>
            </Grid>

            {/* Sugestões */}
            <Grid item xs={12}>
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                {["pizza", "hambúrguer", "sushi", "açaí", "coxinha"].map((t) => (
                  <Chip
                    key={t}
                    size="small"
                    label={t}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      setImgQuery(t);
                      setTimeout(searchImages, 0);
                    }}
                    sx={{ cursor: "pointer" }}
                  />
                ))}
              </Box>
            </Grid>
          </Grid>

          <Grid container spacing={1.5} alignItems="center" sx={{ mt: 0.5, mb: 1.5 }}>
            <Grid item xs={12} md={8}>
              <TextField
                fullWidth
                size="small"
                label="Copiar imagem de uma URL para o servidor"
                placeholder="Cole aqui a URL da imagem encontrada no Google"
                value={imgUrlInput}
                onChange={(e) => setImgUrlInput(e.target.value)}
                disabled={imgImporting}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <LinkIcon fontSize="small" />
                    </InputAdornment>
                  ),
                }}
              />
            </Grid>
            <Grid item xs={12} md={2}>
              <Button
                fullWidth
                variant="contained"
                onClick={() => importarImagemUrl(imgUrlInput, { selecionar: true })}
                disabled={imgImporting || !normalizeUrl(imgUrlInput)}
                sx={{ height: 40, borderRadius: 2, fontWeight: 900, textTransform: "none" }}
              >
                {imgImporting ? <CircularProgress size={18} /> : "Copiar"}
              </Button>
            </Grid>
            <Grid item xs={12} md={2}>
              <input
                ref={imgFileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => uploadImagemProduto(e.target.files?.[0])}
              />
              <Button
                fullWidth
                variant="outlined"
                startIcon={<UploadFileIcon />}
                onClick={() => imgFileInputRef.current?.click()}
                disabled={imgImporting}
                sx={{ height: 40, borderRadius: 2, fontWeight: 900, textTransform: "none" }}
              >
                Enviar
              </Button>
            </Grid>
          </Grid>

          <Divider sx={{ my: 1.5 }} />

          {/* Tabs */}
          <Box sx={{ mb: 1 }}>
            <Tabs
              value={imgTab}
              onChange={(_, v) => setImgTab(v)}
              variant="fullWidth"
              sx={{
                borderRadius: 2,
                border: "1px solid rgba(148,163,184,0.35)",
                bgcolor: "rgba(2,6,23,0.02)",
                overflow: "hidden",
                "& .MuiTab-root": { textTransform: "none", fontWeight: 900 },
              }}
            >
              <Tab
                icon={<StarIcon fontSize="small" />}
                iconPosition="start"
                label={`Favoritas (${favImages?.length || 0})`}
              />
              <Tab
                icon={<ImageSearchIcon fontSize="small" />}
                iconPosition="start"
                label={`Busca nas favoritas (${imgResults?.length || 0})`}
              />
            </Tabs>
          </Box>

          {/* Conteúdo */}
          {imgTab === 0 ? (
            <Box sx={{ mb: 1 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
                <Typography fontWeight={900}>Favoritas do restaurante</Typography>
                {favLoading && <CircularProgress size={16} />}
              </Box>

              {favImages?.length ? (
                <Box sx={{ maxHeight: 360, overflow: "auto", pr: 0.5 }}>
                  <Grid container spacing={1}>
                    {favImages.map((url) => (
                      <Grid item xs={6} sm={4} md={3} key={url}>
                        <ImageCard
                          restauranteId={restauranteId}
                          url={url}
                          thumb={url}
                          isFav={true}
                          variant="fav"
                          onSelect={() => selectImage(url)}
                          onRemoveFav={() => removeFavorita(url)}
                        />
                      </Grid>
                    ))}
                  </Grid>
                </Box>
              ) : (
                <Box
                  sx={{
                    p: 2,
                    borderRadius: 2,
                    border: "1px dashed rgba(148,163,184,0.6)",
                    color: "text.secondary",
                    bgcolor: "#f9fafb",
                  }}
                >
                  <Typography variant="body2">
                    Ainda não há favoritas. Quando você selecionar uma imagem, ela entra aqui para todos os usuários.
                  </Typography>
                </Box>
              )}
            </Box>
          ) : (
            <Box>
              <Typography fontWeight={900} sx={{ mb: 1 }}>
                Resultados da pesquisa
              </Typography>

              {imgError && (
                <Box
                  sx={{
                    p: 1.5,
                    mb: 2,
                    borderRadius: 2,
                    border: "1px solid rgba(239,68,68,0.25)",
                    bgcolor: "rgba(239,68,68,0.06)",
                    color: "#b91c1c",
                  }}
                >
                  <Typography variant="body2">{imgError}</Typography>
                </Box>
              )}

              {imgLoading ? (
                <Grid container spacing={1}>
                  {Array.from({ length: 8 }).map((_, i) => (
                    <Grid item xs={6} sm={4} md={3} key={i}>
                      <Skeleton variant="rounded" height={150} />
                    </Grid>
                  ))}
                </Grid>
              ) : imgResults?.length ? (
                <Box sx={{ maxHeight: 360, overflow: "auto", pr: 0.5 }}>
                  <Grid container spacing={1}>
                    {imgResults.map((it) => (
                      <Grid item xs={6} sm={4} md={3} key={it.url}>
                        <ImageCard
                          restauranteId={restauranteId}
                          url={it.url}
                          thumb={it.thumb || it.url}
                          isFav={isFav(it.url)}
                          variant="result"
                          onSelect={() => selectImage(it.url)}
                          onToggleFav={() => toggleFavFromAny(it.url)}
                        />
                      </Grid>
                    ))}
                  </Grid>
                </Box>
              ) : (
                <Box
                  sx={{
                    p: 2,
                    borderRadius: 2,
                    border: "1px dashed rgba(148,163,184,0.6)",
                    color: "text.secondary",
                    bgcolor: "#f9fafb",
                  }}
                >
                  <Typography variant="body2">Busque nas favoritas ou envie/copie uma imagem nova para o servidor.</Typography>
                </Box>
              )}
            </Box>
          )}
        </DialogContent>

        <DialogActions sx={{ px: 2, py: 1.5, WebkitAppRegion: "no-drag" }}>
          <Button
            onClick={async () => {
              await fetchFavoritas(true);
              closeImageModal();
            }}
            sx={{ textTransform: "none" }}
          >
            Fechar
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- TOPO: título + mini resumo ---------- */}
      {catalogoOffline && <Alert severity="info" sx={{ mb: 2 }}>Exibindo o catálogo salvo neste dispositivo.</Alert>}

      {/* ---------- FORMULÁRIO ---------- */}
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, md: 3 },
          borderRadius: 3,
          border: "1px solid #dce6e9",
          bgcolor: "#fff",
          mb: 2,
        }}
      >
        <Box ref={formRef} sx={{ mb: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 1 }}>
            <Box>
              <Typography component="h2" variant="h6" fontWeight={800} sx={{ color: "#073259" }}>
                {produtoEditandoId ? "Editar produto" : "Cadastrar novo produto"}
              </Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Dica: escolha a categoria primeiro para liberar campos e opções.
              </Typography>
            </Box>

            {(produtoEditandoId || produtoForm.nome || produtoForm.descricao || produtoForm.precoBase || produtoForm.imagem) && (
              <Tooltip title="Limpar formulário">
                <Button
                  startIcon={<RestartAltIcon />}
                  onClick={limparFormulario}
                  variant="text"
                  color="inherit"
                  sx={{ textTransform: "none", fontWeight: 900 }}
                >
                  Limpar
                </Button>
              </Tooltip>
            )}
          </Box>

          <ProdutoIaAssistente
            produtoForm={produtoForm}
            setProdutoForm={setProdutoForm}
            categoriaSelecionada={categoriaSelecionada}
            categorias={categorias}
            produtos={produtos}
            onBuscarImagem={openImageModalWithQuery}
            onImpressaoSugerida={() => setImpressaoUsuarioDefiniu(true)}
            handleSnackbar={handleSnackbar}
          />

          <Grid container spacing={2}>
            {/* Categoria */}
            <Grid item xs={12} sm={3}>
              <FormControl fullWidth error={categoriaErro} size="small">
                <InputLabel id="categoria-label">Categoria</InputLabel>
                <Select
                  labelId="categoria-label"
                  label="Categoria"
                  value={produtoForm.categoria}
                  onChange={(e) => {
                    setProdutoForm({ ...produtoForm, categoria: e.target.value });
                    setCategoriaErro(false);
                  }}
                  startAdornment={
                    <InputAdornment position="start">
                      <CategoryIcon fontSize="small" />
                    </InputAdornment>
                  }
                >
                  <MenuItem value="none">Selecione</MenuItem>
                  {categorias.map((cat) => (
                    <MenuItem key={cat._id} value={cat._id}>
                      {cat.nome}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {!!categoriaSelecionada && (
                <Typography variant="caption" sx={{ display: "block", mt: 0.7, color: "text.secondary" }}>
                  Categoria: <b>{categoriaSelecionada.nome}</b>
                </Typography>
              )}
            </Grid>

            {/* Campos */}
            <Grid item xs={12} sm={9}>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="Tipo do item"
                    size="small"
                    fullWidth
                    select
                    value={produtoForm.tipoItem || "comum"}
                    onChange={(e) => {
                      const tipoItem = e.target.value;
                      setProdutoForm((prev) => ({
                        ...prev,
                        tipoItem,
                        tipo: tipoItem,
                        maxSabores: tipoItem === "pizza" ? Math.max(1, Number(prev.maxSabores || 2)) : 1,
                        pizzaMultisabor: tipoItem === "pizza" && Number(prev.maxSabores || 2) > 1,
                        calculoPrecoPor: tipoItem === "pizza" ? prev.calculoPrecoPor || "maior" : "maior",
                      }));
                    }}
                    disabled={!produtoForm.categoria}
                  >
                    <MenuItem value="comum">Item comum</MenuItem>
                    <MenuItem value="pizza">Pizza</MenuItem>
                  </TextField>
                </Grid>

                {produtoForm.tipoItem === "pizza" && (
                  <Grid item xs={12} sm={4}>
                    <TextField
                      label="Quantos sabores pode conter"
                      size="small"
                      fullWidth
                      type="number"
                      inputProps={{ min: 1, max: 12, step: 1 }}
                      value={produtoForm.maxSabores || 1}
                      onChange={(e) => {
                        const maxSabores = Math.max(1, Math.min(12, Number(e.target.value || 1)));
                        setProdutoForm((prev) => ({
                          ...prev,
                          maxSabores,
                          pizzaMultisabor: maxSabores > 1,
                        }));
                      }}
                      disabled={!produtoForm.categoria}
                    />
                  </Grid>
                )}

                {produtoForm.tipoItem === "pizza" && Number(produtoForm.maxSabores || 1) > 1 && (
                  <Grid item xs={12} sm={4}>
                    <TextField
                      label="Calcular preço por"
                      size="small"
                      fullWidth
                      select
                      value={produtoForm.calculoPrecoPor || "maior"}
                      onChange={(e) => setProdutoForm((prev) => ({ ...prev, calculoPrecoPor: e.target.value }))}
                      disabled={!produtoForm.categoria}
                    >
                      <MenuItem value="maior">Maior valor</MenuItem>
                      <MenuItem value="media">Média dos sabores</MenuItem>
                    </TextField>
                  </Grid>
                )}

                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Nome do produto"
                    size="small"
                    fullWidth
                    value={produtoForm.nome}
                    onChange={(e) => setProdutoForm({ ...produtoForm, nome: e.target.value })}
                    disabled={!produtoForm.categoria}
                  />
                </Grid>

                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Descrição"
                    size="small"
                    fullWidth
                    value={produtoForm.descricao}
                    onChange={(e) => setProdutoForm({ ...produtoForm, descricao: e.target.value })}
                    disabled={!produtoForm.categoria}
                  />
                </Grid>

                <Grid item xs={12} sm={4}>
                  <TextField
                    label="Preço base"
                    size="small"
                    fullWidth
                    type="number"
                    inputProps={{ step: "0.01", min: "0" }}
                    value={produtoForm.precoBase}
                    onChange={(e) => setProdutoForm({ ...produtoForm, precoBase: e.target.value })}
                    disabled={!produtoForm.categoria}
                    InputProps={{
                      startAdornment: <InputAdornment position="start">R$</InputAdornment>,
                    }}
                  />
                </Grid>

                {produtoEditandoId && <Grid item xs={12}>
                  <SugestaoPrecoRestaurante key={produtoEditandoId}
                    precoAtual={produtos.find((produto) => produto._id === produtoEditandoId)?.precoBase}
                    categoryPercentage={reajusteCategorias[produtoForm.categoria]}
                    onApply={(precoBase) => setProdutoForm((previous) => ({ ...previous, precoBase }))} />
                </Grid>}

                {/* ✅ NOVO: Destaque */}
                <Grid item xs={12} sm={4}>
                  <Paper
                    elevation={0}
                    sx={{
                      height: 40,
                      display: "flex",
                      alignItems: "center",
                      px: 1.2,
                      borderRadius: 2,
                      border: "1px solid rgba(148,163,184,0.35)",
                      bgcolor: "rgba(2,6,23,0.02)",
                    }}
                  >
                    <FormControlLabel
                      control={
                        <Switch
                          size="small"
                          checked={!!produtoForm.destaque}
                          onChange={(e) => setProdutoForm((prev) => ({ ...prev, destaque: e.target.checked }))}
                          disabled={!produtoForm.categoria}
                        />
                      }
                      label={
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.8 }}>
                          {produtoForm.destaque ? <StarIcon fontSize="small" /> : <StarBorderIcon fontSize="small" />}
                          <Typography sx={{ fontWeight: 900, fontSize: 13 }}>Destaque</Typography>
                        </Box>
                      }
                      sx={{ m: 0 }}
                    />
                  </Paper>
                </Grid>

                {/* ✅ NOVO: Ativo na Vitrine */}
                <Grid item xs={12} sm={4}>
                  <Paper
                    elevation={0}
                    sx={{
                      height: 40,
                      display: "flex",
                      alignItems: "center",
                      px: 1.2,
                      borderRadius: 2,
                      border: "1px solid rgba(148,163,184,0.35)",
                      bgcolor: produtoForm.ativoVitrine === false ? "rgba(100,116,139,0.08)" : "rgba(34,197,94,0.08)",
                    }}
                  >
                    <FormControlLabel
                      control={
                        <Switch
                          size="small"
                          checked={produtoForm.ativoVitrine !== false}
                          onChange={(e) => setProdutoForm((prev) => ({ ...prev, ativoVitrine: e.target.checked }))}
                          disabled={!produtoForm.categoria}
                        />
                      }
                      label={
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.8 }}>
                          <StorefrontIcon fontSize="small" />
                          <Typography sx={{ fontWeight: 900, fontSize: 13 }}>Vitrine</Typography>
                        </Box>
                      }
                      sx={{ m: 0 }}
                    />
                  </Paper>
                </Grid>

                {/* ✅ NOVO: Impressão (com sugestão inteligente) */}
                <Grid item xs={12} sm={4}>
                  <Paper
                    elevation={0}
                    sx={{
                      minHeight: 40,
                      display: "flex",
                      alignItems: "center",
                      px: 1.2,
                      borderRadius: 2,
                      border: "1px solid rgba(148,163,184,0.35)",
                      bgcolor: "rgba(2,6,23,0.02)",
                    }}
                  >
                    <FormControlLabel
                      control={
                        <Switch
                          size="small"
                          checked={!!produtoForm.imprimir}
                          onChange={(e) => {
                            setImpressaoUsuarioDefiniu(true);
                            setProdutoForm((prev) => ({
                              ...prev,
                              imprimir: e.target.checked,
                              setorImpressao: e.target.checked
                                ? (prev.setorImpressao === "nenhum" ? "auto" : prev.setorImpressao || "auto")
                                : "nenhum",
                            }));
                          }}
                          disabled={!produtoForm.categoria}
                        />
                      }
                      label={
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.8 }}>
                          {produtoForm.imprimir ? <PrintIcon fontSize="small" /> : <PrintDisabledIcon fontSize="small" />}
                          <Typography sx={{ fontWeight: 900, fontSize: 13 }}>Imprimir</Typography>
                          <Tooltip title={sugestaoImpressao.motivo}>
                            <InfoOutlinedIcon fontSize="small" style={{ opacity: 0.65 }} />
                          </Tooltip>
                        </Box>
                      }
                      sx={{ m: 0 }}
                    />
                  </Paper>

                  <Typography variant="caption" sx={{ display: "block", mt: 0.7, color: "text.secondary" }}>
                    Sugestão: <b>{sugestaoImpressao.sugestao ? "Imprimir" : "Não imprimir"}</b> — {sugestaoImpressao.motivo}
                    {impressaoUsuarioDefiniu ? " (você decidiu manualmente)" : " (auto)"}.
                  </Typography>
                </Grid>

                <Grid item xs={12} sm={4}>
                  <FormControl fullWidth size="small" disabled={!produtoForm.categoria || !produtoForm.imprimir}>
                    <InputLabel id="setor-impressao-label">Destino de produção</InputLabel>
                    <Select
                      labelId="setor-impressao-label"
                      label="Destino de produção"
                      value={produtoForm.imprimir ? (produtoForm.setorImpressao || "auto") : "nenhum"}
                      onChange={(e) => {
                        setImpressaoUsuarioDefiniu(true);
                        setProdutoForm((prev) => ({
                          ...prev,
                          setorImpressao: e.target.value,
                          imprimir: e.target.value !== "nenhum",
                        }));
                      }}
                    >
                      {PRINT_SECTORS.map((sector) => (
                        <MenuItem key={sector.value} value={sector.value}>{sector.label}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Typography variant="caption" sx={{ display: "block", mt: 0.7, color: "text.secondary" }}>
                    Define se o item vai para forno, chapa, cozinha, bar ou sobremesas.
                  </Typography>
                </Grid>


                {/* Imagem */}
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="Imagem (URL)"
                    size="small"
                    fullWidth
                    value={produtoForm.imagem}
                    onChange={(e) => setProdutoForm({ ...produtoForm, imagem: e.target.value })}
                    disabled={!produtoForm.categoria}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start">
                          <LinkIcon fontSize="small" />
                        </InputAdornment>
                      ),
                      endAdornment: (
                        <InputAdornment position="end">
                          <Tooltip title="Buscar imagens e usar favoritas do restaurante">
                            <span>
                              <IconButton
                                onClick={openImageModal}
                                disabled={!produtoForm.categoria}
                                edge="end"
                                size="small"
                              >
                                <ImageSearchIcon />
                              </IconButton>
                            </span>
                          </Tooltip>
                        </InputAdornment>
                      ),
                    }}
                    helperText="Clique na lupa para buscar imagens e gerenciar favoritas (compartilhado entre usuários)."
                  />
                </Grid>

                {/* Preview imagem */}
                <Grid item xs={12}>
                  <Box
                    sx={{
                      display: "flex",
                      gap: 1.5,
                      alignItems: "center",
                      p: 1.2,
                      borderRadius: 2,
                      border: "1px solid rgba(148,163,184,0.35)",
                      bgcolor: "rgba(255,255,255,0.75)",
                    }}
                  >
                    <CatalogImage
                      restauranteId={restauranteId}
                      src={catalogImageUrl(produtoForm.imagem)}
                      fallback={brandMark}
                      alt="Prévia da foto do produto"
                      sx={{
                        width: 92,
                        height: 58,
                        objectFit: "cover",
                        borderRadius: 1.5,
                        border: "1px solid rgba(148,163,184,0.35)",
                        flexShrink: 0,
                        background: "#f1f5f9",
                      }}
                    />
                    <Box sx={{ minWidth: 0 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                        <Typography sx={{ fontWeight: 900, lineHeight: 1.2 }}>
                          {produtoForm.nome || "Prévia do produto"}
                        </Typography>

                        {!!produtoForm.destaque && (
                          <Chip
                            size="small"
                            icon={<StarIcon sx={{ color: "#111827 !important" }} />}
                            label="Destaque"
                            sx={{
                              height: 20,
                              fontSize: "0.7rem",
                              borderRadius: 999,
                              bgcolor: "rgba(250,204,21,0.25)",
                              fontWeight: 1000,
                            }}
                          />
                        )}
                      </Box>

                      <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        {produtoForm.descricao || "A descrição aparece no cardápio."}
                      </Typography>
                    </Box>
                    <Box sx={{ ml: "auto" }}>
                      <Chip
                        size="small"
                        label={`R$ ${Number(String(produtoForm.precoBase || 0).replace(",", ".") || 0).toFixed(2)}`}
                        sx={{ fontWeight: 900 }}
                      />
                    </Box>
                  </Box>
                </Grid>
              </Grid>
            </Grid>

            {/* Opções avançadas */}
            {produtoForm.categoria && (
              <Grid item xs={12}>
                {renderAdicionais()}
              </Grid>
            )}

            <Grid item xs={12}>
              <Accordion disableGutters sx={{ border: "1px solid #d5e1e8", borderRadius: 2, boxShadow: "none" }}>
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Typography fontWeight={800}>Dados fiscais do produto</Typography>
                    <Chip size="small" label={regimeLabel(fiscalRegime)} />
                    <Chip size="small" color={fiscalFieldsFilled(produtoForm.fiscalVarejo,fiscalRegime)?"success":"warning"} label={fiscalFieldsFilled(produtoForm.fiscalVarejo,fiscalRegime)?"Campos básicos preenchidos":"Dados fiscais pendentes"} />
                  </Stack>
                </AccordionSummary>
                <AccordionDetails>
                  <Alert severity="info" sx={{mb:2}}>Informe a tributação de saída do produto conforme a orientação contábil. Pizzas e itens compostos precisam de classificação fiscal correspondente ao produto vendido.</Alert>
                  <Tabs value={fiscalTab} onChange={(_,value)=>setFiscalTab(value)} sx={{mb:2}}>
                    <Tab value="fiscal" label="Fiscal" />
                    <Tab value="ibs" label="IBS e CBS" />
                  </Tabs>
                  <VarejoFiscalFields value={produtoForm.fiscalVarejo || {}} regime={fiscalRegime} tab={fiscalTab}
                    disabled={!produtoForm.categoria} onChange={value=>setProdutoForm(previous=>({...previous,fiscalVarejo:value}))} />
                </AccordionDetails>
              </Accordion>
            </Grid>

            {/* Ações */}
            <Grid item xs={12}>
              <Stack direction="row" spacing={1} alignItems="center">
                <Button
                  variant="contained"
                  onClick={handleCreateProduto}
                  disabled={!produtoForm.categoria}
                  sx={{
                    textTransform: "none",
                    fontWeight: 900,
                    borderRadius: 999,
                    px: 3,
                    backgroundImage: produtoEditandoId
                      ? "linear-gradient(135deg, #2563eb, #1d4ed8)"
                      : "linear-gradient(135deg, #087246, #073259)",
                  }}
                >
                  {produtoEditandoId ? "Salvar alterações" : "Cadastrar produto"}
                </Button>

                {produtoEditandoId && (
                  <Button
                    variant="text"
                    color="inherit"
                    onClick={limparFormulario}
                    sx={{ textTransform: "none", fontWeight: 900 }}
                  >
                    Cancelar edição
                  </Button>
                )}
              </Stack>
            </Grid>
          </Grid>
        </Box>
      </Paper>

      {/* ---------- FILTROS ---------- */}
      <Paper
        elevation={0}
        sx={{
          mb: 2.5,
          p: 1.5,
          borderRadius: 3,
          border: "1px solid rgba(148,163,184,0.35)",
          backgroundColor: "#f9fafb",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
          <FilterAltIcon fontSize="small" />
          <Typography fontWeight={1000}>Filtros</Typography>
          <Box sx={{ ml: "auto" }}>
            <Button
              size="small"
              variant="text"
              color="inherit"
              startIcon={<RestartAltIcon />}
              onClick={() => {
                setFiltroTexto("");
                setFiltroCategoria("todas");
                setMostrarSomenteInativos(false);
              }}
              sx={{ textTransform: "none", fontWeight: 900 }}
            >
              Limpar filtros
            </Button>
          </Box>
        </Box>

        <Grid container spacing={1.5} alignItems="center">
          <Grid item xs={12} md={4}>
            <TextField
              size="small"
              fullWidth
              label="Buscar por nome ou descrição"
              value={filtroTexto}
              onChange={(e) => setFiltroTexto(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
          </Grid>

          <Grid item xs={12} sm={6} md={4}>
            <FormControl fullWidth size="small">
              <InputLabel id="filtro-cat-label">Categoria</InputLabel>
              <Select
                labelId="filtro-cat-label"
                label="Categoria"
                value={filtroCategoria}
                onChange={(e) => setFiltroCategoria(e.target.value)}
              >
                <MenuItem value="todas">Todas</MenuItem>
                {categorias.map((cat) => (
                  <MenuItem key={cat._id} value={cat._id}>
                    {cat.nome}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>

          <Grid item xs={12} sm={6} md={4}>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={mostrarSomenteInativos}
                  onChange={(e) => setMostrarSomenteInativos(e.target.checked)}
                />
              }
              label="Somente inativos"
            />
          </Grid>
        </Grid>

        <Divider sx={{ my: 1.5 }} />

        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          Mostrando <b>{produtosFiltrados.length}</b> produto(s)
        </Typography>
      </Paper>

      {/* ---------- LISTA ---------- */}
      <Typography component="h2" variant="h6" sx={{ fontWeight: 800, mb: 1.5, color: "#073259" }}>
        Produtos cadastrados
      </Typography>

      {nenhumaCategoriaComProdutos ? (
        <Box
          sx={{
            p: 3,
            borderRadius: 3,
            border: "1px dashed rgba(148,163,184,0.6)",
            textAlign: "center",
            color: "text.secondary",
            backgroundColor: "#f9fafb",
          }}
        >
          <Typography variant="body2" sx={{ mb: 0.5 }}>
            Nenhum produto encontrado com os filtros atuais.
          </Typography>
          <Typography variant="caption">
            Ajuste os filtros ou cadastre um novo produto usando o formulário acima.
          </Typography>
        </Box>
      ) : (
        categorias.map((cat) => {
          const produtosCat = produtosFiltrados
            .filter((p) => (p.categoria?._id || p.categoria) === cat._id)
            .sort((a, b) => (a.ordem || 0) - (b.ordem || 0));

          if (!produtosCat.length) return null;

          return (
            <Accordion
              key={cat._id}
              sx={{
                mb: 1.5,
                borderRadius: 2,
                overflow: "hidden",
                border: "1px solid rgba(148,163,184,0.35)",
                "&:before": { display: "none" },
              }}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{ bgcolor: "rgba(2,6,23,0.02)" }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <Typography fontWeight={1000}>{cat.nome}</Typography>
                  <Chip size="small" label={`${produtosCat.length}`} sx={{ fontWeight: 900 }} />
                </Box>
              </AccordionSummary>

              <AccordionDetails>
                <ReajusteCategoriaRestaurante categoria={cat}
                  produtos={produtos.filter((produto) => (produto.categoria?._id || produto.categoria) === cat._id)}
                  percentage={reajusteCategorias[cat._id] || ""}
                  onChange={(value) => setReajusteCategorias((previous) => ({ ...previous, [cat._id]: value }))}
                  onApply={(payload) => aplicarReajusteCategoria(cat._id, payload)}
                  blocked={Boolean(produtoEditandoId) && produtoForm.categoria === cat._id}
                  offline={catalogoOffline} />
                <Grid container spacing={2}>
                  {produtosCat.map((prod) => {
                    const receitaId = String(prod?.receita?._id || prod?.receita || "");
                    const receitaNome = receitaId ? receitaById.get(receitaId)?.nome || "Receita vinculada" : null;

                    return (
                      <Grid item xs={12} md={6} key={prod._id}>
                        <Paper elevation={0}
                          ref={(el) => (produtoRefs.current[prod._id] = el)}
                          sx={{
                            p: 2,
                            display: "grid",
                            gridTemplateColumns: { xs: "76px minmax(0, 1fr)", sm: "100px minmax(0, 1fr)" },
                            gap: 2,
                            alignItems: "start",
                            borderRadius: 3,
                            border: "1px solid #dce6e9",
                            height: "100%",
                            backgroundColor: prod._id === produtoDestaqueId ? "rgba(255, 249, 196, 0.8)" : "white",
                            transition: "background-color 0.5s ease, transform 0.12s ease",
                            "&:hover": { transform: "translateY(-1px)" },
                          }}
                        >
                          {/* Imagem + infos */}
                            <CatalogImage
                              restauranteId={restauranteId}
                              src={catalogImageUrl(prod.imagem)}
                              fallback={brandMark}
                              alt=""
                              sx={{
                                width: "100%",
                                aspectRatio: "1",
                                display: "block",
                                objectFit: "cover",
                                borderRadius: 1.5,
                                mb: 1,
                                border: "1px solid rgba(148,163,184,0.35)",
                                background: "#f1f5f9",
                              }}
                            />

                          <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                            <Typography fontWeight={800} sx={{ color: "#073259", lineHeight: 1.25 }}>
                              {prod.nome}
                            </Typography>

                            <Typography variant="body1" sx={{ fontWeight: 800, color: "#087246", mt: 0.25 }}>
                              {catalogPrice.format(Number(prod.precoBase || 0))}
                            </Typography>
                            {prod.descricao && (
                              <Typography variant="body2" color="text.secondary" sx={{
                                mt: 0.5, display: "-webkit-box", WebkitLineClamp: 2,
                                WebkitBoxOrient: "vertical", overflow: "hidden",
                              }}>
                                {prod.descricao}
                              </Typography>
                            )}

                            <Box sx={{ mt: 0.8, display: "flex", flexWrap: "wrap", gap: 0.6 }}>
                              <Chip size="small" variant="outlined" color={fiscalFieldsFilled(prod.fiscalVarejo,fiscalRegime)?"success":"warning"}
                                label={fiscalFieldsFilled(prod.fiscalVarejo,fiscalRegime)?"Fiscal preenchido":"Fiscal pendente"} />
                              <Chip
                                size="small"
                                label={prod.ativo === false ? "Inativo" : "Ativo"}
                                sx={{
                                  height: 20,
                                  fontSize: "0.7rem",
                                  borderRadius: 999,
                                  bgcolor: prod.ativo === false ? "#4b5563" : "#16a34a",
                                  color: "#fff",
                                  fontWeight: 900,
                                }}
                              />

                              <Chip
                                size="small"
                                label={prod.ativoVitrine === false ? "Fora da vitrine" : "Na vitrine"}
                                sx={{
                                  height: 22,
                                  fontWeight: 900,
                                  bgcolor: prod.ativoVitrine === false ? "#e5e7eb" : "#dcfce7",
                                  color: prod.ativoVitrine === false ? "#374151" : "#166534",
                                }}
                              />
                              {!!prod.destaque && (
                                <Chip
                                  size="small"
                                  icon={<StarIcon sx={{ color: "#111827 !important" }} />}
                                  label="Destaque"
                                  sx={{
                                    height: 20,
                                    fontSize: "0.7rem",
                                    borderRadius: 999,
                                    bgcolor: "rgba(250,204,21,0.25)",
                                    fontWeight: 1000,
                                  }}
                                />
                              )}

                              {!!receitaNome && (
                                <Tooltip title={`Vinculado ao estoque: ${receitaNome}`}>
                                  <Chip
                                    size="small"
                                    icon={<Inventory2OutlinedIcon sx={{ color: "#111827 !important" }} />}
                                    label="Receita"
                                    sx={{
                                      height: 20,
                                      fontSize: "0.7rem",
                                      borderRadius: 999,
                                      bgcolor: "rgba(8,114,70,0.10)",
                                      fontWeight: 1000,
                                    }}
                                  />
                                </Tooltip>
                              )}
                            </Box>
                          </Box>

                          {/* Conteúdo / ações */}
                          <Box sx={{ gridColumn: "1 / -1", minWidth: 0, borderTop: "1px solid #e6ecef", pt: 1 }}>
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 1,
                                flexWrap: "wrap",
                              }}
                            >
                              <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", alignItems: "center" }}>
                                <Tooltip title="Mover para cima">
                                  <span>
                                    <IconButton size="small" onClick={() => moverProduto(cat._id, prod._id, -1)}>
                                      <ArrowUpwardIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>
                                <Tooltip title="Mover para baixo">
                                  <span>
                                    <IconButton size="small" onClick={() => moverProduto(cat._id, prod._id, 1)}>
                                      <ArrowDownwardIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>

                                <Tooltip title="Duplicar produto">
                                  <span>
                                    <IconButton
                                      size="small"
                                      color="secondary"
                                      disabled={!!produtoDuplicandoId}
                                      onClick={() => handleDuplicarProduto(prod._id)}
                                    >
                                      {String(produtoDuplicandoId) === String(prod._id) ? (
                                        <CircularProgress size={18} color="inherit" />
                                      ) : (
                                        <ContentCopyIcon fontSize="small" />
                                      )}
                                    </IconButton>
                                  </span>
                                </Tooltip>

                                <Tooltip title="Editar">
                                  <span>
                                    <IconButton
                                      size="small"
                                      color="primary"
                                      onClick={() => {
                                        setProdutoEditandoId(prod._id);
                                        setProdutoForm({
                                          fiscalVarejo: prod.fiscalVarejo || {},
                                          nome: prod.nome,
                                          descricao: prod.descricao || "",
                                          precoBase: prod.precoBase || "",
                                          imagem: prod.imagem || MOCK_IMAGE,
                                          categoria: prod.categoria?._id || prod.categoria,
                                          sabores: prod.sabores || [],
                                          bordas: prod.bordas || [],
                                          adicionais: prod.adicionais || [],
                                          complementos: prod.complementos || [],
                                          extras: prod.extras || {},
                                          tipoItem: prod.tipoItem || prod.tipo || "comum",
                                          maxSabores: Number(prod.maxSabores || 1),
                                          calculoPrecoPor: prod.calculoPrecoPor || "maior",
                                          pizzaMultisabor: !!prod.pizzaMultisabor || Number(prod.maxSabores || 1) > 1,
                                          receita: String(prod.receita?._id || prod.receita || ""),
                                          estoquePizza: prod.estoquePizza || {
                                            ativo: Boolean(prod.receita),
                                            receitaBaseId: String(prod.receita?._id || prod.receita || ""),
                                            fracionarSabores: true,
                                            definicaoSabor: "pizza_inteira",
                                          },
                                          // ✅ NOVO: carregar flags no editar
                                          destaque: !!prod.destaque,
                                          ativoVitrine: prod.ativoVitrine !== false,
                          imprimir: prod.imprimeNaCozinha !== false && prod.imprimir !== false,
                          setorImpressao: prod.setorImpressao || "auto",
                                        });

                                        setTimeout(() => {
                                          formRef.current?.scrollIntoView({
                                            behavior: "smooth",
                                            block: "start",
                                          });
                                        }, 100);
                                      }}
                                    >
                                      <EditIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>

                                <Tooltip title="Excluir">
                                  <span>
                                    <IconButton size="small" color="error" onClick={() => handleDeleteProduto(prod._id)}>
                                      <DeleteIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>
                              </Box>

                              <FormControlLabel
                                control={
                                  <Switch
                                    size="small"
                                    checked={prod.ativo !== false}
                                    onChange={() => toggleProdutoAtivo(prod._id, prod.ativo)}
                                  />
                                }
                                label={prod.ativo === false ? "Inativo" : "Ativo"}
                                sx={{ ml: 1 }}
                              />
                              <FormControlLabel
                                control={
                                  <Switch
                                    size="small"
                                    checked={prod.ativoVitrine !== false}
                                    onChange={() => toggleProdutoVitrine(prod._id, prod.ativoVitrine)}
                                  />
                                }
                                label={prod.ativoVitrine === false ? "Fora da vitrine" : "Vitrine"}
                                sx={{ ml: 1 }}
                              />
                            </Box>

                          </Box>
                        </Paper>
                      </Grid>
                    );
                  })}
                </Grid>
              </AccordionDetails>
            </Accordion>
          );
        })
      )}
    </Box>
  );
}

// ---- componente interno simples pra manter o JSX organizado ----
function StackReceitaVinculo({ produtoForm, setProdutoForm, receitas, loadingReceitas }) {
  const isPizza = produtoForm.tipoItem === "pizza";
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.6 }}>
        <Inventory2OutlinedIcon fontSize="small" />
        <Typography sx={{ fontWeight: 1000 }}>
          {isPizza ? "Receita base da pizza" : "Vínculo com Estoque (Receita)"}
        </Typography>
        {loadingReceitas && <CircularProgress size={16} />}
      </Box>

      <Typography sx={{ fontSize: 12, opacity: 0.75, mb: 1.2 }}>
        {isPizza
          ? "A base é consumida inteira em toda pizza: massa, molho, embalagem e demais itens fixos."
          : "Selecione uma receita para o produto baixar automaticamente os insumos após a confirmação do pedido."}
      </Typography>

      <FormControl fullWidth size="small">
        <InputLabel id="receita-label">{isPizza ? "Receita base" : "Receita (estoque)"}</InputLabel>
        <Select
          labelId="receita-label"
          label={isPizza ? "Receita base" : "Receita (estoque)"}
          value={produtoForm.receita || ""}
          onChange={(e) => setProdutoForm((prev) => ({ ...prev, receita: e.target.value }))}
          startAdornment={
            <InputAdornment position="start">
              <Inventory2OutlinedIcon fontSize="small" />
            </InputAdornment>
          }
        >
          <MenuItem value="">
            <em>{isPizza ? "Sem receita base" : "Sem receita (não baixa estoque)"}</em>
          </MenuItem>

          {loadingReceitas ? (
            <MenuItem value="" disabled>
              Carregando receitas...
            </MenuItem>
          ) : (
            receitas.map((r) => (
              <MenuItem key={r.id} value={r.id}>
                {r.nome}
              </MenuItem>
            ))
          )}
        </Select>
      </FormControl>
    </Box>
  );
}

function PizzaTutorialCallout({ onOpen }) {
  return (
    <Alert
      icon={<LocalPizzaRoundedIcon />}
      severity="info"
      action={
        <Button
          color="inherit"
          size="small"
          startIcon={<SchoolRoundedIcon />}
          onClick={onOpen}
          sx={{ textTransform: "none", fontWeight: 950, whiteSpace: "nowrap" }}
        >
          Ver tutorial
        </Button>
      }
      sx={{
        mb: 2,
        borderRadius: 3,
        bgcolor: "rgba(37,99,235,.07)",
        border: "1px solid rgba(37,99,235,.16)",
        alignItems: "center",
        "& .MuiAlert-message": { width: "100%" },
      }}
    >
      <Typography sx={{ fontWeight: 950 }}>Estoque inteligente para pizza multisabor</Typography>
      <Typography sx={{ fontSize: 12.5, mt: 0.25 }}>
        Base inteira + receitas dos sabores proporcionais + bordas e adicionais inteiros.
      </Typography>
    </Alert>
  );
}

function PizzaRecipeMapping({ produtoForm, setProdutoForm, receitas, loadingReceitas }) {
  const sabores = Array.isArray(produtoForm.sabores) ? produtoForm.sabores : [];
  const configured = sabores.filter((item) => item.receitaId || item.receita).length;
  const groups = [
    { key: "sabores", title: "Receitas dos sabores", required: true, items: sabores },
    { key: "bordas", title: "Receitas das bordas", required: false, items: produtoForm.bordas || [] },
    { key: "adicionais", title: "Receitas dos adicionais", required: false, items: produtoForm.adicionais || [] },
    { key: "complementos", title: "Receitas dos complementos", required: false, items: produtoForm.complementos || [] },
  ].filter((group) => group.items.length > 0);

  const updateRecipe = (key, index, receitaId) => {
    setProdutoForm((prev) => ({
      ...prev,
      [key]: (prev[key] || []).map((item, itemIndex) =>
        itemIndex === index ? { ...item, receitaId: receitaId || null } : item
      ),
    }));
  };

  return (
    <Paper
      elevation={0}
      sx={{
        mt: 2,
        p: { xs: 1.5, md: 2 },
        borderRadius: 3,
        border: "1px solid rgba(8,114,70,.18)",
        background: "linear-gradient(135deg, rgba(8,114,70,.055), rgba(7,50,89,.05))",
      }}
    >
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={1}>
        <Box>
          <Stack direction="row" gap={1} alignItems="center">
            <LocalPizzaRoundedIcon sx={{ color: "#087246" }} />
            <Typography sx={{ fontWeight: 1000 }}>Composição do estoque multisabor</Typography>
          </Stack>
          <Typography sx={{ mt: 0.45, fontSize: 12.5, color: "text.secondary" }}>
            Cada receita de sabor deve representar os ingredientes usados em uma pizza inteira daquele sabor.
          </Typography>
        </Box>
        <Chip
          icon={configured === sabores.length && sabores.length ? <CheckCircleRoundedIcon /> : undefined}
          label={`${configured}/${sabores.length} sabores configurados`}
          color={configured === sabores.length && sabores.length ? "success" : "warning"}
          sx={{ fontWeight: 900, alignSelf: { xs: "flex-start", sm: "center" } }}
        />
      </Stack>

      <Box
        sx={{
          mt: 1.6,
          p: 1.3,
          borderRadius: 2.5,
          bgcolor: "rgba(255,255,255,.8)",
          border: "1px solid rgba(15,23,42,.06)",
        }}
      >
        <Typography sx={{ fontSize: 12.5, fontWeight: 900 }}>
          Regra automática
        </Typography>
        <Typography sx={{ fontSize: 12, color: "text.secondary", mt: 0.2 }}>
          Pizza com 2 sabores: 100% da base + 50% de cada sabor. Com 3 sabores: 100% da base + 33,33% de cada sabor.
        </Typography>
      </Box>

      {!sabores.length && (
        <Alert severity="warning" sx={{ mt: 1.6, borderRadius: 2.5 }}>
          Adicione os sabores acima para poder vincular as receitas do estoque.
        </Alert>
      )}

      <Stack gap={2} sx={{ mt: 2 }}>
        {groups.map((group) => (
          <Box key={group.key}>
            <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 0.9 }}>
              <Typography sx={{ fontWeight: 950, fontSize: 13.5 }}>{group.title}</Typography>
              <Chip
                size="small"
                label={group.required ? "Obrigatório para baixa completa" : "Opcional"}
                sx={{ height: 23, fontSize: 10.5, fontWeight: 800 }}
              />
            </Stack>
            <Stack gap={0.9}>
              {group.items.map((item, index) => {
                const value = String(item.receitaId || item.receita || "");
                return (
                  <Box
                    key={`${group.key}_${item.id || item.nome}_${index}`}
                    sx={{
                      display: "grid",
                      gridTemplateColumns: { xs: "1fr", md: "minmax(180px,.8fr) minmax(260px,1.2fr)" },
                      gap: 1,
                      alignItems: "center",
                      p: 1.15,
                      borderRadius: 2.3,
                      bgcolor: "white",
                      border: value
                        ? "1px solid rgba(22,163,74,.18)"
                        : group.required
                          ? "1px solid rgba(245,158,11,.24)"
                          : "1px solid rgba(15,23,42,.07)",
                    }}
                  >
                    <Box minWidth={0}>
                      <Typography noWrap sx={{ fontWeight: 900, fontSize: 13.5 }}>{item.nome || "Opção sem nome"}</Typography>
                      <Typography sx={{ fontSize: 11.5, color: value ? "#15803d" : "#94a3b8" }}>
                        {value ? "Baixa configurada" : "Não baixa ingredientes"}
                      </Typography>
                    </Box>
                    <FormControl fullWidth size="small">
                      <InputLabel>Receita do estoque</InputLabel>
                      <Select
                        label="Receita do estoque"
                        value={value}
                        disabled={loadingReceitas}
                        onChange={(event) => updateRecipe(group.key, index, event.target.value)}
                      >
                        <MenuItem value=""><em>Sem receita vinculada</em></MenuItem>
                        {receitas.map((receita) => (
                          <MenuItem key={receita.id} value={receita.id}>{receita.nome}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Box>
                );
              })}
            </Stack>
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}

function PizzaTutorialDialog({ open, onClose }) {
  const steps = [
    {
      title: "1. Crie a receita base",
      text: "Cadastre massa, molho, embalagem e tudo que é usado inteiro em qualquer pizza.",
      example: "Base grande: 350 g de massa + 150 ml de molho + 1 caixa.",
    },
    {
      title: "2. Crie uma receita para cada sabor",
      text: "A quantidade de cada receita deve representar uma pizza inteira daquele sabor.",
      example: "Calabresa inteira: 200 g de calabresa + 80 g de cebola + 200 g de queijo.",
    },
    {
      title: "3. Vincule sabores, bordas e adicionais",
      text: "Selecione a receita correspondente em cada opção deste produto.",
      example: "Bordas e adicionais são consumidos integralmente; sabores são fracionados.",
    },
    {
      title: "4. O MV Sistemas calcula a fração",
      text: "O preço pode usar maior valor ou média, mas o estoque sempre segue a divisão física.",
      example: "½ Calabresa + ½ Frango = base inteira + 50% de cada receita de sabor.",
    },
  ];

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Stack direction="row" gap={1.2} alignItems="center">
            <Box sx={{ width: 42, height: 42, borderRadius: 3, display: "grid", placeItems: "center", color: "white", background: "linear-gradient(135deg,#087246,#073259)" }}>
              <LocalPizzaRoundedIcon />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 1000, fontSize: 20 }}>Tutorial: estoque de pizza multisabor</Typography>
              <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>Configure uma vez; o MV Sistemas fraciona cada pedido automaticamente.</Typography>
            </Box>
          </Stack>
          <IconButton aria-label="Fechar tutorial" onClick={onClose}><CloseIcon /></IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent dividers>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2,1fr)" }, gap: 1.5 }}>
          {steps.map((step) => (
            <Paper key={step.title} elevation={0} sx={{ p: 1.7, borderRadius: 3, border: "1px solid rgba(15,23,42,.08)" }}>
              <Typography sx={{ fontWeight: 950, color: "#0f172a" }}>{step.title}</Typography>
              <Typography sx={{ mt: 0.55, fontSize: 13, color: "#475569" }}>{step.text}</Typography>
              <Box sx={{ mt: 1.2, p: 1.1, borderRadius: 2, bgcolor: "rgba(8,114,70,.06)", color: "#9d174d", fontSize: 12, fontWeight: 800 }}>
                {step.example}
              </Box>
            </Paper>
          ))}
        </Box>
        <Alert severity="success" sx={{ mt: 2, borderRadius: 3 }}>
          Não crie receitas para combinações como “Calabresa + Frango”. Cadastre base e sabores separadamente.
        </Alert>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} variant="contained" sx={{ borderRadius: 2.5, textTransform: "none", fontWeight: 950, background: "linear-gradient(135deg,#087246,#073259)" }}>
          Entendi, vamos configurar
        </Button>
      </DialogActions>
    </Dialog>
  );
}
