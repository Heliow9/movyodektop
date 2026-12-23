import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HashRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CssBaseline from "@mui/material/CssBaseline";
import Logo from "../src/assets/logo.png";
import Login from "./pages/Login";
import Varejo from "./pages/Varejo";
import VarejoFiscal from "./pages/VarejoFiscal";
import Home from "./pages/Home";
import Resumo from "./pages/Resumo";
import Whatsapp from "./pages/Whatsapp";
import Pedidos from "./pages/Pedidos";
import Produtos from "./pages/Produtos";
import Mesas from "./pages/Mesas";
import Frete from "./pages/Fretes";
import Garcons from "./pages/Garcons";
import Motoristas from "./pages/Motoristas";
import Configuracoes from "./pages/Configuracoes";
import Sidebar from "./components/SideBar";
import Estoque from "./pages/Estoque";
import Financeiro from "./pages/Financeiro";
import Diagnostico from "./pages/Diagnostico";
import GuiaOperacao from "./pages/GuiaOperacao";
import UpdateManager from "./components/UpdateManager";
import PricingNotice from "./components/PricingNotice";
import AccessBlockedScreen from "./components/AccessBlockedScreen";
import PlanUpgradeScreen from "./components/PlanUpgradeScreen";
import { saveValidLicense, getOfflineGrace, clearLicenseCache } from "./utils/offlineLicense";
import { PedidosProvider } from "../src/contexts/PedidosContext";
import GlobalPedidosSync from "./components/GlobalPedidosSync";
import TerminalConnectivity from "./components/TerminalConnectivity";
import { pairDesktopStoreSession } from "./services/operationalConnection";
import { ACCESS_BLOCK_EVENT, AUTH_EXPIRED_EVENT, ensureRefreshSession, fetchMe } from "./services/api";
import { clearDesktopStoreSession, usesRetailStore } from "./services/operationalConnection";
import {
  getAuthBlockMessageFromError,
  getRestauranteAccessBlockMessage,
  pickRestauranteFromPayload,
} from "./utils/licenseGuard";
import { getStoredRestaurantePlano, hasPlanFeature, saveStoredPlan } from "./utils/planRules";

const TOKEN_KEY = "_token";
const REFRESH_TOKEN_KEY = "_refreshToken";
const RESTAURANTE_ID_KEY = "_id";
const ACCESS_MESSAGE_KEY = "movyoAccessBlockMessage";
const ACCESS_VALIDATION_INTERVAL_MS = 60_000;

function getStoredAuth() {
  const token = String(localStorage.getItem(TOKEN_KEY) || "").trim();
  const restauranteId = String(localStorage.getItem(RESTAURANTE_ID_KEY) || "").trim();
  if (!token || !restauranteId) return null;
  return { token, restauranteId };
}

function clearStoredAuth() {
  clearDesktopStoreSession();
  clearLicenseCache();
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(RESTAURANTE_ID_KEY);
  localStorage.removeItem("tokenRestaurante");
  localStorage.removeItem("token");
  localStorage.removeItem("restauranteToken");
  localStorage.removeItem("movyoRestaurantePlano");
  localStorage.removeItem("movyoPlanoInfo");
}

async function clearElectronAuth() {
  try {
    await window.electron?.limparSessao?.();
  } catch (error) {
    console.warn("Não foi possível limpar a sessão do Electron:", error?.message || error);
  }
}

function restaurantFromMeResponse(payload) {
  return pickRestauranteFromPayload(payload) || (payload && typeof payload === "object" ? payload : null);
}

class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || String(error || "") };
  }

  componentDidCatch(error, info) {
    console.error("[MV Sistemas] Erro de renderização na página:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <Box sx={{ p: 4 }}>
          <h2>Não foi possível abrir esta tela.</h2>
          <p>{this.state.message || "Veja o console do DevTools para o erro completo."}</p>
          <button onClick={() => this.setState({ hasError: false, message: "" })}>
            Tentar novamente
          </button>
        </Box>
      );
    }
    return this.props.children;
  }
}

function Splash({ message = "Preparando seu painel..." }) {
  return (
    <Box
      display="flex"
      justifyContent="center"
      alignItems="center"
      minHeight="100vh"
      flexDirection="column"
      sx={{
        background:
          "radial-gradient(circle at 25% 15%, rgba(8,114,70,.18), transparent 28rem), radial-gradient(circle at 78% 5%, rgba(7,50,89,.22), transparent 26rem), linear-gradient(180deg, #fff8fc 0%, #f4f7fb 100%)",
        animation: "fadeIn 1s ease-in-out",
      }}
    >
      <img
        src={Logo}
        alt="MV Sistemas"
        style={{
          width: 220,
          marginBottom: 20,
          opacity: 0,
          animation: "fadeLogo 1.4s ease forwards",
        }}
      />
      <Typography sx={{ mt: -1, mb: 2, fontWeight: 800, color: "#0f172a", letterSpacing: 0.2 }}>
        {message}
      </Typography>
      <Box
        sx={{
          width: 40,
          height: 40,
          border: "4px solid rgba(8,114,70,.16)",
          borderTop: "4px solid #087246",
          boxShadow: "0 12px 30px rgba(8,114,70,.18)",
          borderRadius: "50%",
          animation: "spin 1s linear infinite",
        }}
      />
      <style>{`
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        @keyframes fadeIn { 0% { opacity: 0; } 100% { opacity: 1; } }
        @keyframes fadeLogo { 0% { opacity: 0; transform: scale(0.9); } 100% { opacity: 1; transform: scale(1); } }
      `}</style>
    </Box>
  );
}

function AuthRedirector({ authenticated }) {
  const location = useLocation();

  if (!authenticated && location.pathname !== "/login") {
    return <Navigate to="/login" replace />;
  }

  if (authenticated && (location.pathname === "/" || location.pathname === "/login")) {
    return <Navigate to="/resumo" replace />;
  }

  return null;
}

function FeatureGate({ feature, restaurante, children }) {
  const knownPlan = Boolean(restaurante?.plano || restaurante?.planoInfo?.codigo);
  if (knownPlan && !hasPlanFeature(restaurante, feature)) {
    return <PlanUpgradeScreen feature={feature} restaurante={restaurante} onBack={() => { window.location.hash = "#/dashboard"; }} />;
  }
  return children;
}

export default function App() {
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [currentRestaurant, setCurrentRestaurant] = useState(() => getStoredRestaurantePlano());
  const [blockedReason, setBlockedReason] = useState(() => sessionStorage.getItem(ACCESS_MESSAGE_KEY) || "");
  const [mostrandoSplash, setMostrandoSplash] = useState(true);
  const [splashMessage] = useState(
    () => sessionStorage.getItem("movyoTransitionMessage") || "Preparando seu painel..."
  );
  const validationInFlightRef = useRef(null);
  const logoutInFlightRef = useRef(false);
  const [offlineDeadline, setOfflineDeadline] = useState(0);

  const validateOffline = useCallback((restauranteId) => {
    if (sessionStorage.getItem(ACCESS_MESSAGE_KEY)) return false;
    const grace = getOfflineGrace(restauranteId);
    setOfflineDeadline(grace.allowed ? grace.deadline : 0);
    if (grace.allowed) return true;
    setBlockedReason("Conexão necessária. A validação offline expirou ou não está disponível para esta conta.");
    return false;
  }, []);

  const forceLogout = useCallback(async (message) => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;

    try {
      if (message) {
        const current=getStoredAuth();
        if(current){ sessionStorage.setItem('movyoBlockedToken',current.token); sessionStorage.setItem('movyoBlockedRestaurantId',current.restauranteId); }
        sessionStorage.setItem(ACCESS_MESSAGE_KEY, message); setBlockedReason(message);
      }
      clearStoredAuth();
      setAuth(null);
      await clearElectronAuth();

      if (window.location.hash !== "#/login") {
        window.location.hash = "#/login";
      }
    } finally {
      logoutInFlightRef.current = false;
    }
  }, []);

  const validateAccess = useCallback(
    async (authToValidate = getStoredAuth()) => {
      if (!authToValidate?.token || !authToValidate?.restauranteId) return false;
      const { restauranteId, token } = authToValidate;
      const retail = usesRetailStore();
      const localMode = ["server", "terminal"].includes(window.movyoInstall?.role);
      if (!retail && localMode && !sessionStorage.getItem(ACCESS_MESSAGE_KEY) && getOfflineGrace(restauranteId).allowed) {
        return validateOffline(restauranteId);
      }
      if (!retail && navigator.onLine === false) return validateOffline(restauranteId);
      const current = validationInFlightRef.current;
      if (current?.token === token && current.restauranteId === restauranteId) return current.task;
      const validation = { token, restauranteId };
      const isCurrent = () => validationInFlightRef.current === validation &&
        getStoredAuth()?.restauranteId === restauranteId;
      validationInFlightRef.current = validation;
      validation.task = (async () => {
      try {
        const response = await fetchMe(token);
        if (!isCurrent()) return false;
        const restaurante = restaurantFromMeResponse(response?.data);
        if (retail) {
          if (String(restaurante?.id || restaurante?._id) !== restauranteId ||
              !["mercado", "supermercado", "hortifruti"].includes(restaurante?.segmento)) {
            setBlockedReason("O servidor não confirmou esta conta de varejo.");
            return false;
          }
          setCurrentRestaurant(saveStoredPlan(restaurante));
          setBlockedReason("");
          return true;
        }
        const blockMessage = getRestauranteAccessBlockMessage(restaurante);
        if (blockMessage) {
          await forceLogout(blockMessage);
          return false;
        }
        await ensureRefreshSession();
        if (!isCurrent()) return false;
        let licenseRestaurant = restaurante;
        if (["server", "terminal"].includes(window.movyoInstall?.role)) {
          const proof = await window.electron?.validarLicencaLocal?.(String(restauranteId));
          if (!isCurrent()) return false;
          if (proof?.status === "blocked") {
            const message = proof.reason === "LICENCA_VENCIDA"
              ? "Licença vencida. Regularize o plano para continuar usando o Movyo."
              : "Restaurante bloqueado. Entre em contato com o suporte Movyo.";
            await forceLogout(message);
            return false;
          }
          if (proof?.status !== "valid") return validateOffline(restauranteId);
          licenseRestaurant = proof.restaurante;
        }
        if (!saveValidLicense(licenseRestaurant, restauranteId)) {
          setBlockedReason("A API não confirmou a licença para esta conta. Valide novamente.");
          return false;
        }
        setOfflineDeadline(localMode ? getOfflineGrace(restauranteId).deadline : 0);
        setCurrentRestaurant(saveStoredPlan(restaurante));
        sessionStorage.removeItem(ACCESS_MESSAGE_KEY);
        setBlockedReason("");
        return true;
      } catch (error) {
        if (!isCurrent()) return false;
        if (retail) {
          setBlockedReason(error.response?.data?.mensagem || "Não foi possível acessar o servidor do varejo na rede local.");
          return false;
        }
        const blockMessage = getAuthBlockMessageFromError(error);
        if (blockMessage) {
          await forceLogout(blockMessage);
          return false;
        }

        console.warn("Não foi possível validar a licença agora:", error?.message || error);
        const status = error?.response?.status;
        if (!status || [408, 429, 502, 503, 504].includes(status)) return validateOffline(restauranteId);
        setBlockedReason("O servidor não confirmou a licença para esta sessão. Valide novamente.");
        return false;
      } finally {
        if (validationInFlightRef.current === validation) validationInFlightRef.current = null;
      }
      })();
      return validation.task;
    },
    [forceLogout, validateOffline]
  );

  useEffect(() => {
    if (!offlineDeadline || !auth?.restauranteId) return undefined;
    let timer;
    function schedule() {
      timer = setTimeout(() => {
        const remaining = offlineDeadline - Date.now();
        if (remaining > 0) return schedule();
        if (getStoredAuth()?.restauranteId === auth.restauranteId) void validateAccess(getStoredAuth());
      }, Math.min(2147483647, Math.max(0, offlineDeadline - Date.now())));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [auth?.restauranteId, offlineDeadline, validateAccess]);

  useEffect(() => {
    let alive = true;

    const syncFromStorageOrElectron = async () => {
      try {
        let stored = getStoredAuth();

        // O localStorage é a sessão principal do renderer. O Electron serve como recuperação.
        if (!stored && window.electron?.obterSessao) {
          const sessao = await window.electron.obterSessao();
          if (sessao?.token && sessao?.restauranteId) {
            localStorage.setItem(TOKEN_KEY, sessao.token);
            localStorage.setItem(RESTAURANTE_ID_KEY, sessao.restauranteId);
            if (sessao.refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, sessao.refreshToken);
            stored = { token: sessao.token, restauranteId: sessao.restauranteId };
          }
        }

        if (!alive) return;

        if (stored) {
          const allowed = await validateAccess(stored);
          if (!alive) return;
          setAuth(allowed ? getStoredAuth() : null);
        } else {
          setAuth(null);
          if (window.location.hash !== "#/login") window.location.hash = "#/login";
        }
      } catch (error) {
        console.error("Erro ao verificar sessão:", error);
        if (!alive) return;
        clearStoredAuth();
        await clearElectronAuth();
        setAuth(null);
        if (window.location.hash !== "#/login") window.location.hash = "#/login";
      } finally {
        setTimeout(() => {
          if (!alive) return;
          sessionStorage.removeItem("movyoTransitionMessage");
          setMostrandoSplash(false);
        }, 650);
      }
    };

    syncFromStorageOrElectron();
    return () => {
      alive = false;
    };
  }, [validateAccess]);

  useEffect(() => {
    const checkToken = () => {
      const stored = getStoredAuth();
      setAuth(stored);
      setCurrentRestaurant(getStoredRestaurantePlano());
      if (!stored && window.location.hash !== "#/login") {
        window.location.hash = "#/login";
      }
    };

    window.addEventListener("storage", checkToken);
    window.addEventListener("movyo:auth-changed", checkToken);
    const timer = setInterval(checkToken, 1500);

    return () => {
      window.removeEventListener("storage", checkToken);
      window.removeEventListener("movyo:auth-changed", checkToken);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const onAccessBlocked = (event) => {
      const message = event?.detail?.message;
      if (message) forceLogout(message);
    };

    window.addEventListener(ACCESS_BLOCK_EVENT, onAccessBlocked);
    return () => window.removeEventListener(ACCESS_BLOCK_EVENT, onAccessBlocked);
  }, [forceLogout]);

  useEffect(() => {
    const onAuthExpired = () => forceLogout();
    window.addEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
  }, [forceLogout]);

  useEffect(() => {
    if (!auth?.token || !auth?.restauranteId) return undefined;

    const runValidation = () => validateAccess(getStoredAuth());
    const onFocus = () => runValidation();
    const onOnline = () => runValidation();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") runValidation();
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const timer = setInterval(runValidation, ACCESS_VALIDATION_INTERVAL_MS);

    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearInterval(timer);
    };
  }, [auth?.restauranteId, auth?.token, validateAccess]);

  useEffect(() => {
    if (!auth?.restauranteId || !auth?.token || usesRetailStore()) return undefined;
    const link = () => {
      const stored = getStoredAuth();
      if (stored && !sessionStorage.getItem(ACCESS_MESSAGE_KEY)) {
        pairDesktopStoreSession({ restaurantId: stored.restauranteId, token: stored.token }).catch(() => {});
      }
    };
    link();
    const timer = setInterval(link, 60000);
    window.addEventListener('online', link);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', link);
    };
  }, [auth?.restauranteId, auth?.token]);

  const authenticated = useMemo(
    () => Boolean(auth?.token && auth?.restauranteId),
    [auth]
  );

  if (mostrandoSplash) return <Splash message={splashMessage} />;

  if (blockedReason) {
    return <>
      {usesRetailStore() && <TerminalConnectivity />}
      <AccessBlockedScreen
      message={blockedReason}
      onRetry={async()=>{ let stored=getStoredAuth(); if(!stored){const token=sessionStorage.getItem('movyoBlockedToken');const restauranteId=sessionStorage.getItem('movyoBlockedRestaurantId');if(token&&restauranteId){localStorage.setItem(TOKEN_KEY,token);localStorage.setItem(RESTAURANTE_ID_KEY,restauranteId);stored={token,restauranteId};}} if(stored){ setMostrandoSplash(true); const ok=await validateAccess(stored); setMostrandoSplash(false); if(ok){sessionStorage.removeItem('movyoBlockedToken');sessionStorage.removeItem('movyoBlockedRestaurantId');setAuth(getStoredAuth());} } }}
      onLogout={async()=>{ sessionStorage.removeItem(ACCESS_MESSAGE_KEY); sessionStorage.removeItem('movyoBlockedToken'); sessionStorage.removeItem('movyoBlockedRestaurantId'); setBlockedReason(''); clearLicenseCache(); clearStoredAuth(); await clearElectronAuth(); window.location.hash='#/login'; }}
      />
    </>;
  }

  if (authenticated && ["mercado", "supermercado", "hortifruti"].includes(currentRestaurant.segmento)) {
    return (
      <PageErrorBoundary key={auth.restauranteId}>
        <CssBaseline />
        <TerminalConnectivity />
        <PricingNotice />
        <Varejo
          key={`${auth.restauranteId}:${currentRestaurant.operadorId || "master"}`}
          empresa={currentRestaurant}
          onLogout={() => forceLogout()}
        />
      </PageErrorBoundary>
    );
  }

  return (
    <PedidosProvider>
      <Router>
        <CssBaseline />
        <AuthRedirector authenticated={authenticated} />
        {authenticated && <PricingNotice />}
        <GlobalPedidosSync authenticated={authenticated} />
        <TerminalConnectivity />
        <Routes>
          <Route
            path="/login"
            element={authenticated ? <Navigate to="/resumo" replace /> : <Login />}
          />

          <Route
            path="/resumo"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Resumo />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />

          <Route
            path="/dashboard"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Home />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route path="/operacao" element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/whatsapp"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <FeatureGate feature="whatsappBot" restaurante={currentRestaurant}>
                      <Whatsapp />
                    </FeatureGate>
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/pedidos"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Pedidos />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/produtos"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Produtos />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/estoque"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <FeatureGate feature="inventory" restaurante={currentRestaurant}>
                      <Estoque />
                    </FeatureGate>
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route path="/caixa" element={<Navigate to="/financeiro/caixa" replace />} />
          <Route
            path="/financeiro/:aba?"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Financeiro />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/mesas"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Mesas />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/fretes"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <FeatureGate feature="delivery" restaurante={currentRestaurant}>
                      <Frete />
                    </FeatureGate>
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/garcons"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Garcons />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/motoristas"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <FeatureGate feature="driversApp" restaurante={currentRestaurant}>
                      <Motoristas />
                    </FeatureGate>
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/configuracoes"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary>
                    <Configuracoes />
                  </PageErrorBoundary>
                </Layout>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />

          <Route
            path="/guia"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary><GuiaOperacao /></PageErrorBoundary>
                </Layout>
              ) : <Navigate to="/login" replace />
            }
          />

          <Route
            path="/fiscal"
            element={authenticated ? (
              <Layout restaurante={currentRestaurant}>
                <PageErrorBoundary>
                  <div className="mv-restaurant-fiscal"><VarejoFiscal restaurant /></div>
                </PageErrorBoundary>
              </Layout>
            ) : <Navigate to="/login" replace />}
          />

          <Route
            path="/diagnostico"
            element={
              authenticated ? (
                <Layout restaurante={currentRestaurant}>
                  <PageErrorBoundary><Diagnostico /></PageErrorBoundary>
                </Layout>
              ) : <Navigate to="/login" replace />
            }
          />

          <Route path="*" element={<Navigate to={authenticated ? "/resumo" : "/login"} replace />} />
        </Routes>
      </Router>
    </PedidosProvider>
  );
}

function Layout({ children, restaurante }) {
  const knownPlan = Boolean(restaurante?.plano || restaurante?.planoInfo?.codigo);
  if (knownPlan && !hasPlanFeature(restaurante, "desktop")) {
    return <PlanUpgradeScreen feature="desktop" restaurante={restaurante} />;
  }

  return (
    <Box className="movyo-app-shell">
      <Sidebar />
      <Box component="main" className="movyo-main">
        {children}
      </Box>
      <UpdateManager />
    </Box>
  );
}
