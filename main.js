// main.js
const {
  app,
  BrowserWindow,
  dialog,
  safeStorage,
  ipcMain,
  Notification,
  nativeImage,
  shell,
  session,
  Menu,
  net,
  screen,
} = require("electron");
const path = require("path");
const fs = require("fs");
const packageName = require("./package.json").name;
const labBuild = ["mv-varejo-homologacao", "mv-restaurante-homologacao"].includes(packageName);
if (process.platform === "win32" && !app.commandLine.hasSwitch("user-data-dir")) {
  const profile = path.join(app.getPath("appData"), labBuild ? packageName : "movyo-desktop");
  fs.mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
}
const { readInstallationConfig } = require("./installationConfig.cjs");
const { readInstallationDiagnostics } = require("./installationDiagnostics.cjs");
const { discoverReplacement, requestServer } = require("./terminalRecovery.cjs");
const { createCloudLicense } = require("./cloudLicense.cjs");
const retailScale = require("./retailScale.cjs");
const { smartDFeTerminal } = require("./smartDFeTerminal.cjs");
const os = require("os");
const { execFile } = require("child_process");
const Store = require("electron-store").default;
const { autoUpdater } = require("electron-updater");
const log = require("electron-log");
require("dotenv").config();

// ✅ Evita cache antigo do Vite/Electron em modo dev
app.commandLine.appendSwitch("disable-http-cache");

// Log inicial
const earlyLogPath = path.join(app.getPath("userData"), "early.log");
fs.writeFileSync(earlyLogPath, "🟡 main.js iniciado\n");

log.transports.file.resolvePath = () => path.join(app.getPath("userData"), "main.log");
log.info("🚀 Iniciando main.js");

const store = new Store();
let mainWindow;
let oauthWindow = null;
let updaterState = {
  status: "idle",
  currentVersion: app.getVersion(),
  availableVersion: null,
  progress: 0,
  error: null,
  mandatory: false,
  notifyUser: false,
  checkedAt: null,
};
let updateCheckMode = "auto";
let installationConfig = { role: "cloud", apiOrigin: "" };
let originalTerminalOrigin;
let terminalCheck;
const fetchTerminal = (origin) => requestServer(origin, (url, options) => net.fetch(url, options));
const terminalSender = (event) => installationConfig.role === "terminal" &&
  event.sender === mainWindow?.webContents && event.senderFrame === event.sender.mainFrame;
let readingScale = false;
const scaleFolder = () => app.isPackaged ? process.resourcesPath : __dirname;
function checkScaleSender(event) {
  if (process.platform !== "win32" || event.sender !== mainWindow?.webContents ||
      event.senderFrame !== event.sender.mainFrame) throw new Error("Balança disponível no MV Sistemas Desktop para Windows.");
}
ipcMain.handle("fiscal:smartdfe", (event, command) => {
  checkScaleSender(event);
  return smartDFeTerminal(command);
});
ipcMain.handle("varejo:scale-ports", (event) => {
  checkScaleSender(event);
  return retailScale.listPorts(scaleFolder());
});
ipcMain.handle("varejo:scale-weight", async (event, settings) => {
  checkScaleSender(event);
  if (readingScale) throw new Error("Já existe uma leitura em andamento.");
  readingScale = true;
  try { return { grams: await retailScale.readWeight(scaleFolder(), settings) }; }
  catch (error) { return { error: error.message }; }
  finally { readingScale = false; }
});
function discoverMovyoServers() {
  const folder = app.isPackaged ? process.resourcesPath : __dirname;
  return require(path.join(folder, "lanSetup", "discovery.cjs")).discoverServers();
}
ipcMain.on("installation:config", (event) => {
  event.returnValue = canEnableLocalServer() ? { ...installationConfig, canEnableLocalServer: true } : installationConfig;
});
ipcMain.handle("installation:discover", async (event) => {
  return terminalSender(event) ? discoverMovyoServers() : [];
});
ipcMain.handle("installation:recover-terminal", async (event) => {
  if (!terminalSender(event)) return { status: "offline" };
  if (!terminalCheck) {
    const current = installationConfig;
    const record = store.get("terminalServer");
    const fingerprint = record?.apiOrigin === current.apiOrigin && record.originalOrigin === originalTerminalOrigin
      ? record.fingerprint : null;
    terminalCheck = discoverReplacement({
      origin: current.apiOrigin, fingerprint, probe: fetchTerminal, discover: discoverMovyoServers,
    }).then((result) => {
      if (installationConfig !== current) return { status: "online" };
      if (result.status === "online" && result.fingerprint && !fingerprint) {
        store.set("terminalServer", { originalOrigin: originalTerminalOrigin, apiOrigin: current.apiOrigin, fingerprint: result.fingerprint });
      }
      return { status: result.status, origin: result.origin };
    }).finally(() => { terminalCheck = null; });
  }
  return terminalCheck;
});
ipcMain.handle("installation:change-terminal", async (event, origin, automatic = false) => {
  if (!terminalSender(event)) {
    throw new Error("A troca de servidor é exclusiva do modo Terminal.");
  }
  const config = readInstallationConfig(JSON.stringify({ ...installationConfig, role: "terminal", apiOrigin: origin }));
  const record = store.get("terminalServer");
  let fingerprint;
  try {
    fingerprint = await fetchTerminal(config.apiOrigin);
  } catch {
    throw new Error("O servidor MV Sistemas não respondeu por HTTPS. Confira o endereço e o certificado.");
  }
  if (installationConfig.business === "varejo" && record?.fingerprint && record.fingerprint !== fingerprint) {
    throw new Error("O endereço não corresponde ao servidor de varejo vinculado a este terminal.");
  }
  if (automatic && (!fingerprint || record?.fingerprint !== fingerprint ||
      record.originalOrigin !== originalTerminalOrigin || store.get("terminalServer")?.apiOrigin !== record.apiOrigin)) {
    throw new Error("O endereço encontrado não pertence ao servidor vinculado.");
  }
  store.set("terminalServer", { originalOrigin: originalTerminalOrigin, apiOrigin: config.apiOrigin, fingerprint });
  installationConfig = { ...config, localOverride: true };
  return config.apiOrigin;
});
const CLOUD_SESSION_KEY = "lanCloudLicenseSession";
const cloudLicense = createCloudLicense({
  fetch: globalThis.fetch,
  get(id) {
    const record = store.get(CLOUD_SESSION_KEY);
    if (record?.id !== id || !safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(safeStorage.decryptString(Buffer.from(record.encrypted, "base64")));
  },
  set(id, tokens) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Armazenamento seguro indisponível.");
    store.set(CLOUD_SESSION_KEY, { id, encrypted: safeStorage.encryptString(JSON.stringify(tokens)).toString("base64") });
  },
});
ipcMain.handle("installation:license-enroll", (_event, { id, email, senha }) =>
  installationConfig.role === "cloud" ? null : cloudLicense.enroll(id, email, senha));
ipcMain.handle("installation:license-validate", (_event, id) =>
  installationConfig.role === "cloud" ? null : cloudLicense.validate(id));

function publishUpdaterState(patch = {}) {
  updaterState = { ...updaterState, ...patch, currentVersion: app.getVersion() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("atualizacao:status", updaterState);
  }
  return updaterState;
}

autoUpdater.logger = log;
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

function friendlyUpdateError(error) {
  const raw = String(error?.message || error || "");
  const lower = raw.toLowerCase();
  if (lower.includes("404") || lower.includes("not found") || lower.includes("releases.atom")) {
    return "Nenhuma release pública foi encontrada. Publique a versão no GitHub e tente novamente.";
  }
  if (lower.includes("401") || lower.includes("bad credentials") || lower.includes("unauthorized")) {
    return "O canal de atualização recusou a consulta. Verifique a configuração da release.";
  }
  if (lower.includes("403") || lower.includes("forbidden") || lower.includes("rate limit")) {
    return "O GitHub bloqueou temporariamente a consulta de atualização. Tente novamente em alguns minutos.";
  }
  if (
    lower.includes("enotfound") ||
    lower.includes("econnreset") ||
    lower.includes("etimedout") ||
    lower.includes("network") ||
    lower.includes("internet")
  ) {
    return "Não foi possível consultar atualizações agora. Confira a internet e tente novamente.";
  }
  return "O servidor de atualização está temporariamente indisponível. O aplicativo continuará funcionando normalmente.";
}

function reportUpdaterError(error, { manual = updateCheckMode === "manual" } = {}) {
  log.error("AutoUpdater:", error);
  return publishUpdaterState({
    status: "unavailable",
    error: friendlyUpdateError(error),
    notifyUser: Boolean(manual),
    checkedAt: new Date().toISOString(),
  });
}

async function checkForUpdatesSafely({ manual = false } = {}) {
  if (!app.isPackaged || labBuild || installationConfig.business === "varejo") {
    return publishUpdaterState({ status: "development", error: null, notifyUser: Boolean(manual) });
  }

  updateCheckMode = manual ? "manual" : "auto";
  publishUpdaterState({ status: "checking", error: null, notifyUser: false });

  try {
    await autoUpdater.checkForUpdates();
    return updaterState;
  } catch (error) {
    if (updaterState.status === "unavailable" && updaterState.error) return updaterState;
    return reportUpdaterError(error, { manual });
  } finally {
    updateCheckMode = "auto";
  }
}

const orderNotificationCache = new Map();
function focusMovyoWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  if (typeof mainWindow.moveTop === "function") mainWindow.moveTop();
}

function getNotificationIcon() {
  const filePath = path.join(__dirname, "assets", "notification.png");
  try {
    const image = nativeImage.createFromPath(filePath);
    return image.isEmpty() ? undefined : image;
  } catch {
    return undefined;
  }
}

function showPedidoNotification(payload = {}) {
  if (!Notification.isSupported()) return { ok: false, reason: "unsupported" };

  const pedidoId = String(payload?.pedidoId || "").trim();
  const now = Date.now();
  for (const [key, ts] of orderNotificationCache.entries()) {
    if (now - ts > 60 * 60 * 1000) orderNotificationCache.delete(key);
  }
  if (pedidoId && orderNotificationCache.has(pedidoId)) {
    return { ok: true, duplicate: true };
  }
  if (pedidoId) orderNotificationCache.set(pedidoId, now);

  const cliente = String(payload?.cliente || "Cliente").trim() || "Cliente";
  const notification = new Notification({
    title: `MV Sistemas - Versão ${app.getVersion()}`,
    body: `Novo pedido recebido!
Pedido de ${cliente} chegou.`,
    icon: getNotificationIcon(),
    timeoutType: "default",
  });
  notification.on("click", focusMovyoWindow);
  notification.show();
  return { ok: true };
}

function showMilestoneNotification(payload = {}) {
  if (!Notification.isSupported()) return { ok: false, reason: "unsupported" };
  const milestone = Math.max(0, Math.floor(Number(payload?.milestone) || 0));
  if (!milestone) return { ok: false, reason: "invalid_milestone" };

  const notification = new Notification({
    title: "🎉 Novo marco de pedidos!",
    body: `${milestone.toLocaleString("pt-BR")} pedidos realizados. Parabéns, equipe!`,
    icon: getNotificationIcon(),
    silent: false,
    timeoutType: "default",
  });
  notification.on("click", focusMovyoWindow);
  notification.show();
  return { ok: true };
}

// Garante que apenas uma instância do Movyo fique aberta por vez.
// Quando o usuário tenta abrir novamente, a janela existente é restaurada e recebe foco.
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  log.info("Uma instância do Movyo já está aberta. Encerrando a segunda tentativa.");
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();

    const activeWindow = oauthWindow && !oauthWindow.isDestroyed() ? oauthWindow : mainWindow;
    if (!activeWindow.isVisible()) activeWindow.show();
    activeWindow.focus();
    if (typeof activeWindow.moveTop === "function") activeWindow.moveTop();
  });
}

// ✅ Nome do app (pode mudar)
app.setName("MV Sistemas");
if (process.platform === "win32") {
  const labId = packageName === "mv-varejo-homologacao" ? "com.movyo.varejo.homologacao" : "com.movyo.restaurante.homologacao";
  app.setAppUserModelId(labBuild ? labId : "com.movyo.desktop");
}

// ✅ Partition do OAuth (Mercado Pago)
const OAUTH_PARTITION = "persist:mp-oauth";

// Captura de erros
process.on("uncaughtException", (err) => {
  log.error("❌ Uncaught Exception:", err);
  fs.appendFileSync(earlyLogPath, `❌ Uncaught Exception: ${err.stack || err}\n`);
});
process.on("unhandledRejection", (reason) => {
  log.error("❌ Unhandled Rejection:", reason);
  fs.appendFileSync(earlyLogPath, `❌ Unhandled Rejection: ${reason}\n`);
});

async function createWindow() {
  try {
    fs.appendFileSync(earlyLogPath, "🟢 Entrando em createWindow()\n");

    // ✅ Ícone (janela / taskbar no Windows/Linux)
    // Coloque seu arquivo em: <pasta_do_main.js>/assets/icon.png
    const iconPath = path.join(__dirname, "assets", "icon.png");

    mainWindow = new BrowserWindow({
      width: 1280,
      height: 720,

      // ✅ Agora pode fullscreen e maximizar
      resizable: true,
      fullscreenable: true,
      maximizable: true,
      minimizable: true,

      // ✅ Nome/título no topo
      title: "MV Sistemas",

      // ✅ some com a barra de menu
      autoHideMenuBar: true,

      // ✅ ícone
      icon: iconPath,

      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
        webviewTag: false,
        plugins: true, // Visualizador PDF do Chromium para o DANFE.
      },
    });

    // ✅ Remove menu File/Edit/View/Window/Help
    Menu.setApplicationMenu(null);
    mainWindow.setMenuBarVisibility(false);

    // Atalhos operacionais precisam ser capturados antes do Chromium no Windows.
    // Em algumas instalações, o sistema consome combinacoes com Alt e o React
    // nunca recebe o evento keydown.
    mainWindow.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" || !input.alt || input.control || input.meta || input.isAutoRepeat) return;
      const actions = {
        n: "novo-pedido",
        c: "caixa",
        i: "impressao",
        d: "diagnostico",
      };
      const action = actions[String(input.key || "").toLowerCase()];
      if (!action) return;
      event.preventDefault();
      mainWindow.webContents.send("operacao:atalho", action);
    });
    const isDev = !app.isPackaged;

    if (isDev) {
      log.info("💻 Rodando em modo desenvolvimento");

      // ✅ Limpa cache/storage antigo antes de carregar o Vite
      try {
        await mainWindow.webContents.session.clearCache();
        await mainWindow.webContents.session.clearStorageData({
          storages: [
            "appcache",
            "cookies",
            "filesystem",
            "indexdb",
            "localstorage",
            "shadercache",
            "websql",
            "serviceworkers",
            "cachestorage",
          ],
        });
      } catch (cacheErr) {
        log.warn("⚠️ Não consegui limpar cache dev:", cacheErr);
      }

      // ✅ Cache-buster para impedir Electron de reutilizar index antigo do build
      mainWindow.loadURL(`http://localhost:5173/?dev=${Date.now()}`);
      mainWindow.webContents.openDevTools({ mode: "detach" });
    } else {
      log.info("📦 Rodando build empacotado");
      mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

      // O repositório de releases é público. O token é necessário somente na máquina que publica.
      // A consulta automática é silenciosa para não interromper a operação em falhas temporárias.
      setTimeout(() => {
        checkForUpdatesSafely({ manual: false }).catch((error) =>
          reportUpdaterError(error, { manual: false })
        );
      }, 4000);
    }

    mainWindow.once("ready-to-show", () => {
      mainWindow.show();

      // ✅ FULLSCREEN ao abrir
      mainWindow.maximize();
      mainWindow.setFullScreen(true);

      // 🔒 Se quiser TRAVAR modo totem:
      // mainWindow.setKiosk(true);
    });

    mainWindow.on("closed", () => {
      mainWindow = null;
    });
  } catch (err) {
    log.error("🔥 Erro ao criar a janela:", err);
    fs.appendFileSync(earlyLogPath, `🔥 Erro em createWindow(): ${err.stack || err}\n`);
  }
}

/**
 * ✅ Limpa cookies/storage da partition do OAuth
 * Resolve o “lembrar-me” / login automático ao reconectar
 */
async function clearOauthPartition() {
  try {
    const ses = session.fromPartition(OAUTH_PARTITION);

    await ses.clearStorageData({
      storages: [
        "cookies",
        "localstorage",
        "sessionstorage",
        "indexdb",
        "serviceworkers",
        "cachestorage",
      ],
      quotas: ["temporary", "persistent", "syncable"],
    });

    try {
      await ses.clearCache();
    } catch (_) { }

    log.info("🧹 OAuth partition limpa com sucesso:", OAUTH_PARTITION);
    return { ok: true };
  } catch (err) {
    log.error("🧹 Falha ao limpar OAuth partition:", err);
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * ✅ OAuth Modal Mercado Pago
 * Fecha automaticamente ao detectar:
 * - callback do backend (/api/mercadopago/oauth/callback)
 * - ou retorno ao APP_URL com mp=ok/mp=erro (inclusive no # hash)
 *
 * ✅ Fecha com delay de 5 segundos
 */
function openOAuthWindow(oauthUrl) {
  if (!mainWindow) return { ok: false, error: "mainWindow não inicializada" };

  if (oauthWindow && !oauthWindow.isDestroyed()) {
    oauthWindow.close();
    oauthWindow = null;
  }

  const iconPath = path.join(__dirname, "assets", "icon.png");
  const parentBounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(parentBounds);
  const workArea = display?.workArea || { width: 1280, height: 720 };

  // O login seguro do Mercado Pago usa um layout largo para exibir instruções e QR lado a lado.
  // Mantemos a janela dentro da área útil do Windows (incluindo escala e barra de tarefas),
  // mas aproveitamos quase toda a largura disponível para que o QR não seja recortado.
  const width = Math.min(1180, Math.max(480, workArea.width - 48));
  const height = Math.min(860, Math.max(520, workArea.height - 48));

  oauthWindow = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(720, width),
    minHeight: Math.min(620, height),
    parent: mainWindow,
    modal: true,
    show: true,
    resizable: true,
    minimizable: false,
    maximizable: true,
    title: "Conectar Mercado Pago",
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // ✅ importante: esta partition guarda cookies/session do OAuth
      partition: OAUTH_PARTITION,
    },
  });

  // ✅ remove menus também no modal
  oauthWindow.setMenuBarVisibility(false);
  oauthWindow.center();

  // Em telas estreitas, reduz somente o conteúdo web. Assim a página completa continua
  // visível sem diminuir a janela para além da área útil do monitor.
  const zoomFactor = width < 1000 ? 0.78 : width < 1120 ? 0.88 : 1;
  oauthWindow.webContents.setZoomFactor(zoomFactor);

  // ✅ links que tentam abrir nova janela vão pro navegador externo
  oauthWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  const CLOSE_DELAY_MS = 5000;
  const CALLBACK_PATH = "/api/mercadopago/oauth/callback";

  const isCallbackUrl = (url) => url.includes(CALLBACK_PATH);

  const isDoneUrl = (url) => {
    // Fecha quando o backend terminar e redirecionar pro app com mp=ok ou mp=erro
    // Suporta tanto query normal quanto hash router (#/configuracoes?mp=ok)
    return url.includes("mp=ok") || url.includes("mp=erro");
  };

  let finishing = false;

  const finish = (payload) => {
    if (finishing) return;
    finishing = true;

    log.info(`⏳ OAuth finalizado. Fechando modal em ${CLOSE_DELAY_MS}ms...`, payload);

    setTimeout(() => {
      if (oauthWindow && !oauthWindow.isDestroyed()) {
        oauthWindow.close();
        oauthWindow = null;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.focus();
        mainWindow.webContents.send("mp:oAuthDone", payload);
      }
    }, CLOSE_DELAY_MS);
  };

  // ✅ redirects clássicos
  oauthWindow.webContents.on("will-redirect", (_event, url) => {
    log.info("➡️ OAuth will-redirect:", url);

    // 1) caiu no callback do backend
    if (isCallbackUrl(url)) {
      finish({ ok: null, reason: "callback_redirect", url });
      return;
    }

    // 2) voltou pro app com mp=ok/mp=erro
    if (isDoneUrl(url)) {
      const ok = url.includes("mp=ok");
      finish({ ok, reason: "done_redirect", url });
      return;
    }
  });

  // ✅ navegação normal
  oauthWindow.webContents.on("did-navigate", (_event, url) => {
    log.info("🧭 OAuth did-navigate:", url);

    if (isCallbackUrl(url)) {
      finish({ ok: null, reason: "callback_navigate", url });
      return;
    }

    if (isDoneUrl(url)) {
      const ok = url.includes("mp=ok");
      finish({ ok, reason: "done_navigate", url });
      return;
    }
  });

  // ✅ SPA/hash router
  oauthWindow.webContents.on("did-navigate-in-page", (_event, url) => {
    log.info("🧭 OAuth in-page:", url);

    if (isDoneUrl(url)) {
      const ok = url.includes("mp=ok");
      finish({ ok, reason: "done_in_page", url });
      return;
    }
  });

  oauthWindow.on("closed", () => {
    // se fechou sem finish, usuário cancelou
    if (!finishing && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("mp:oAuthDone", { ok: false, reason: "user_closed" });
    }
    oauthWindow = null;
  });

  oauthWindow.loadURL(oauthUrl);
  return { ok: true };
}

/* =========================
   ✅ IPC (Preload -> Main)
========================= */

// ✅ IPC pro preload chamar (abrir modal OAuth)
ipcMain.handle("open-oauth-window", async (_evt, url) => {
  try {
    return openOAuthWindow(url);
  } catch (err) {
    log.error("open-oauth-window error:", err);
    return { ok: false, error: err?.message || String(err) };
  }
});

// ✅ IPC pra limpar sessão do OAuth (cookies/storage)
ipcMain.handle("oauth:clearSession", async () => {
  try {
    // se o modal estiver aberto, fecha antes de limpar
    if (oauthWindow && !oauthWindow.isDestroyed()) {
      oauthWindow.close();
      oauthWindow = null;
    }
    return await clearOauthPartition();
  } catch (err) {
    log.error("oauth:clearSession error:", err);
    return { ok: false, error: err?.message || String(err) };
  }
});

// manter openExternal pra outros links
ipcMain.handle("open-external", async (_evt, url) => {
  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

/* =========================
   Atualizações
========================= */

autoUpdater.on("checking-for-update", () =>
  publishUpdaterState({ status: "checking", error: null, notifyUser: false })
);
autoUpdater.on("update-not-available", () =>
  publishUpdaterState({
    status: "up-to-date",
    availableVersion: null,
    progress: 0,
    error: null,
    notifyUser: updateCheckMode === "manual",
    checkedAt: new Date().toISOString(),
  })
);
autoUpdater.on("download-progress", (p) =>
  publishUpdaterState({
    status: "downloading",
    progress: Math.round(Number(p?.percent || 0)),
    error: null,
    notifyUser: true,
  })
);
autoUpdater.on("error", (error) =>
  reportUpdaterError(error, { manual: updateCheckMode === "manual" })
);
autoUpdater.on("update-available", (info) => {
  publishUpdaterState({status:"available",availableVersion:info?.version||null,progress:0,error:null,notifyUser:true,checkedAt:new Date().toISOString(),mandatory:Boolean(info?.releaseNotes && String(info.releaseNotes).includes("[OBRIGATORIA]"))});
  log.info("🔄 Atualização disponível. Baixando...");
  if (mainWindow) mainWindow.webContents.send("atualizacao:disponivel");
  new Notification({
    title: "MV Sistemas - Atualização disponível",
    body: "Nova versão sendo baixada em segundo plano.",
    icon: getNotificationIcon(),
  }).show();
});

autoUpdater.on("update-downloaded", (info) => {
  publishUpdaterState({status:"ready",availableVersion:info?.version||updaterState.availableVersion,progress:100,error:null,notifyUser:true,checkedAt:new Date().toISOString()});
  log.info("✅ Atualização baixada. Pronta para instalar.");
  if (mainWindow) mainWindow.webContents.send("atualizacao:pronta");
  new Notification({
    title: "MV Sistemas - Atualização pronta",
    body: "Reinicie o app para aplicar a nova versão.",
    icon: getNotificationIcon(),
  }).show();
});

ipcMain.handle("atualizacao:status", async () => updaterState);
ipcMain.handle("atualizacao:verificar", async () =>
  checkForUpdatesSafely({ manual: true })
);
ipcMain.handle('diagnostico:get', async () => {
  const [installation, printers] = await Promise.all([
    readInstallationDiagnostics(installationConfig, (url, options) => net.fetch(url, options)),
    mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.getPrintersAsync().catch(() => []) : [],
  ]);
  return {
    installation,
    app: { name: app.getName(), version: app.getVersion(), packaged: app.isPackaged, userData: app.getPath("userData") },
    system: { platform: process.platform, arch: process.arch, node: process.version, electron: process.versions.electron, hostname: os.hostname() },
    updater: updaterState,
    printers: (printers || []).map(({ name, isDefault, status }) => ({ name, isDefault: Boolean(isDefault), status })),
    logs: { main: path.join(app.getPath("userData"), "main.log"), early: earlyLogPath },
  };
});
ipcMain.handle('diagnostico:abrirLogs', async () => { await shell.openPath(app.getPath('userData')); return {ok:true}; });

function printerInstallDir() {
  const packagedDir = path.join(process.resourcesPath, "printerInstall");
  const developmentDir = path.join(__dirname, "src", "printerInstall");
  return fs.existsSync(packagedDir) ? packagedDir : developmentDir;
}

function runProcess(file, args = [], options = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 120000, ...options }, (error, stdout, stderr) => {
      if (error) {
        resolve({ ok: false, error: String(stderr || error.message || error).trim() });
        return;
      }
      resolve({ ok: true, output: String(stdout || "").trim() });
    });
  });
}

let localSetupPending = false;
let localSetupInstalled = false;

function canEnableLocalServer() {
  return process.platform === "win32" && app.isPackaged && !labBuild &&
    installationConfig.role === "cloud" &&
    fs.existsSync(path.join(process.resourcesPath, "lanServer", "api", "index.js")) &&
    fs.existsSync(path.join(process.resourcesPath, "lanSetup", "install-role.ps1"));
}

function isDesktopMainFrame(event) {
  return event.sender === mainWindow?.webContents && event.senderFrame === mainWindow.webContents.mainFrame;
}

ipcMain.handle("installation:enable-local-server", async (event, business) => {
  if (!isDesktopMainFrame(event) || !canEnableLocalServer() || localSetupPending || localSetupInstalled ||
      !["restaurante", "varejo"].includes(business)) {
    throw new Error("A configuração do servidor local está indisponível neste computador.");
  }
  localSetupPending = true;
  try {
    const script = path.join(process.resourcesPath, "lanSetup", "install-role.ps1");
    const literal = (value) => "'" + value.replace(/'/g, "''") + "'";
    const args = "$ErrorActionPreference='Stop'; try { & " + literal(script) +
      " -Resources " + literal(process.resourcesPath) + " -EnableLocal -Business " + literal(business) +
      "; exit 0 } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
    const command = Buffer.from(args, "utf16le").toString("base64");
    const result = await runProcess("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "$ErrorActionPreference='Stop'; " +
      "$job=Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru " +
      "-ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','" + command + "'); " +
      "Write-Output $job.ExitCode",
    ], { timeout: 0 });
    if (!result.ok) throw new Error("A autorização do Windows foi cancelada ou não pôde ser iniciada.");
    if (result.output !== "0") throw new Error("A instalação não foi concluída. Este computador ainda precisa ser verificado no Diagnóstico.");

    const configPath = path.join(process.env.ProgramData, "MovyoFood", "movyo-installation.json");
    const resultConfig = readInstallationConfig(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
    if (resultConfig.role !== "server" || (resultConfig.business || "restaurante") !== business) {
      throw new Error("O Windows não confirmou o modo Servidor.");
    }
    localSetupInstalled = true;
    return { ok: true };
  } finally {
    localSetupPending = false;
  }
});

ipcMain.handle("installation:restart-after-local-setup", (event) => {
  if (!isDesktopMainFrame(event) || !localSetupInstalled) return false;
  store.delete("session");
  store.delete(CLOUD_SESSION_KEY);
  cloudLicense.invalidate();
  app.relaunch();
  app.quit();
  return true;
});

let databaseMaintenancePending = false;
ipcMain.handle("installation:database-maintenance", async (event, action) => {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== mainWindow.webContents.mainFrame ||
      installationConfig.role !== "server" || !app.isPackaged ||
      !["backup", "restore"].includes(action) || databaseMaintenancePending) {
    throw new Error("Manutenção do banco indisponível.");
  }
  databaseMaintenancePending = true;
  try {
    const filters = [{ name: "Backup Movyo", extensions: ["movyobkp"] }];
    let filename;
    if (action === "backup") {
      const date = new Date().toISOString().slice(0, 10);
      const choice = await dialog.showSaveDialog(mainWindow, {
        title: "Salvar backup do banco local", defaultPath: "Movyo-" + date + ".movyobkp", filters,
      });
      if (choice.canceled || !choice.filePath) return { cancelled: true };
      filename = choice.filePath;
      if (!filename.toLowerCase().endsWith(".movyobkp")) filename += ".movyobkp";
    } else {
      const choice = await dialog.showOpenDialog(mainWindow, {
        title: "Selecionar backup do banco local", filters, properties: ["openFile"],
      });
      if (choice.canceled || !choice.filePaths[0]) return { cancelled: true };
      const confirmation = await dialog.showMessageBox(mainWindow, {
        type: "warning", title: "Restaurar banco local", message: "Substituir os dados atuais do servidor?",
        detail: "Os terminais ficarão temporariamente sem acesso ao servidor. A cópia deve ter sido criada por esta instalação.",
        buttons: ["Cancelar", "Restaurar banco"], defaultId: 0, cancelId: 0,
      });
      if (confirmation.response !== 1) return { cancelled: true };
      filename = choice.filePaths[0];
    }
    const script = path.join(process.resourcesPath, "lanSetup", "maintain-database.ps1");
    const literal = (value) => "'" + value.replace(/'/g, "''") + "'";
    const args = "& " + literal(script) + " -Action " + literal(action) + " -BackupPath " + literal(filename) +
      "; exit $LASTEXITCODE";
    const command = Buffer.from(args, "utf16le").toString("base64");
    const result = await runProcess("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "$ErrorActionPreference='Stop'; " +
      "$job=Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru " +
      "-ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','" + command + "'); " +
      "Write-Output $job.ExitCode",
    ], { timeout: 0 });
    if (!result.ok) throw new Error("Não foi possível iniciar a manutenção com privilégios de administrador.");
    switch (result.output) {
      case "0": return { ok: true };
      case "10": throw new Error("Esta loja usa sincronização. A restauração exige conciliar a cópia com a nuvem.");
      case "11": throw new Error("A cópia está danificada ou pertence a outra instalação.");
      case "12": throw new Error("Já existe um arquivo com esse nome. Escolha outro nome para o backup.");
      default: throw new Error("A manutenção do banco falhou. Confira os serviços e o log de manutenção do servidor.");
    }
  } finally {
    databaseMaintenancePending = false;
  }
});

ipcMain.handle("printer-service:restart", async () => {
  const bundledNssm = path.join(printerInstallDir(), "nssm.exe");
  const installedNssm = "C:\\ProgramData\\MovyoPrinterService\\nssm.exe";
  const nssm = fs.existsSync(installedNssm) ? installedNssm : bundledNssm;
  if (!fs.existsSync(nssm)) return { ok: false, error: "Executável de manutenção do serviço não encontrado." };

  const stopped = await runProcess(nssm, ["stop", "MovyoPrinterService"]);
  const started = await runProcess(nssm, ["start", "MovyoPrinterService"]);
  log.info("Printer service restart:", { stopped, started });
  return started.ok
    ? { ok: true, message: "Serviço de impressão reiniciado." }
    : { ok: false, error: started.error || stopped.error || "Não foi possível reiniciar o serviço." };
});

ipcMain.handle("printer-service:repair", async () => {
  const installer = path.join(printerInstallDir(), "MovyoPrinterService-Install.bat");
  if (!fs.existsSync(installer)) return { ok: false, error: "Instalador do serviço de impressão não encontrado." };

  const escaped = installer.replace(/'/g, "''");
  const result = await runProcess("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-Command",
    `Start-Process -FilePath '${escaped}' -Verb RunAs -Wait`,
  ]);
  log.info("Printer service repair:", result);
  return result.ok
    ? { ok: true, message: "Serviço de impressão reparado e atualizado." }
    : result;
});

ipcMain.on("atualizacao:reiniciar", () => {
  log.info("♻️ Reiniciando para instalar atualização...");
  autoUpdater.quitAndInstall();
});

/* =========================
   Sessão (electron-store)
========================= */

ipcMain.on('app:version', (event) => { event.returnValue = app.getVersion(); });
ipcMain.handle("login:save", async (_, data) => store.set("session", data));
ipcMain.handle("catalog:cloud-image", async (event, source) => {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return null;
  if (typeof source !== "string") return null;

  const limit = 8 * 1024 * 1024;
  try {
    const url = new URL(source);
    if (
      url.origin !== "https://api.movyo.delivery" ||
      url.username ||
      url.password ||
      !url.pathname.startsWith("/uploads/")
    ) return null;

    const response = await net.fetch(url.href, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    const type = response.headers.get("content-type");
    if (
      !response.ok ||
      !type?.startsWith("image/") ||
      !response.body ||
      Number(response.headers.get("content-length")) > limit
    ) {
      await response.body?.cancel();
      return null;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) return null;
      chunks.push(chunk);
    }
    return size ? { type, bytes: Buffer.concat(chunks, size) } : null;
  } catch {
    return null;
  }
});
ipcMain.handle("login:get", async () => store.get("session"));
ipcMain.handle("login:clear", async () => {
  cloudLicense.invalidate();
  store.delete(CLOUD_SESSION_KEY);
  store.delete("session");
});

/* =========================
   Notificações / Menu / Print
========================= */

ipcMain.on("mostrar-notificacao", (_event, { title, body }) => {
  new Notification({ title, body, icon: getNotificationIcon() }).show();
});

ipcMain.on("pedido:notificar", (_event, payload) => {
  showPedidoNotification(payload);
});

ipcMain.on("marco:notificar", (_event, payload) => {
  showMilestoneNotification(payload);
});

ipcMain.on("abrir-menu-custom", () => {
  log.info("⚙️ Menu custom acionado!");
});

ipcMain.handle("print-component", async (event, htmlContent, deviceName) => {
  let tempDir;
  let filePath;
  let printWindow;

  try {
    let printOptions = {};
    if (deviceName) {
      const printers = await event.sender.getPrintersAsync();
      if (!printers.some((printer) => printer.name === deviceName)) {
        return { ok: false, error: "A impressora selecionada não está disponível no Windows." };
      }
      printOptions = { silent: true, deviceName };
    }
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mv-print-"));
    filePath = path.join(tempDir, "documento.html");
    await fs.promises.writeFile(filePath, htmlContent);

    printWindow = new BrowserWindow({
      width: 800,
      height: 600,
      show: false,
      autoHideMenuBar: true,
    });

    printWindow.setMenuBarVisibility(false);

    await printWindow.loadFile(filePath);

    const result = await new Promise((resolve) => {
      printWindow.webContents.print(printOptions, (success, errorType) => {
        resolve({ success, errorType: errorType || null });
      });
    });

    if (!result.success) return { ok: false, error: result.errorType || "print_failed" };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  } finally {
    if (printWindow && !printWindow.isDestroyed()) printWindow.close();
    if (filePath) await fs.promises.unlink(filePath).catch(() => {});
    if (tempDir) await fs.promises.rmdir(tempDir).catch(() => {});
  }
});


/* =========================
   Inicialização
========================= */


// ✅ Lista impressoras instaladas no Windows/Linux/macOS via Electron
ipcMain.handle("listar-impressoras", async () => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return [];
    const printers = await mainWindow.webContents.getPrintersAsync();
    return (printers || []).map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isDefault: !!p.isDefault,
      status: p.status,
      options: p.options || {},
    }));
  } catch (err) {
    log.error("Erro ao listar impressoras:", err);
    return [];
  }
});

if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
    fs.appendFileSync(earlyLogPath, "🟢 app.whenReady executado\n");
    log.info("🚀 Aplicação iniciando...");

    // ✅ remove menu do app inteiro
    Menu.setApplicationMenu(null);

    if (app.isPackaged) {
      try {
        const configPath = !labBuild && process.platform === "win32" && process.env.ProgramData
          ? path.join(process.env.ProgramData, "MovyoFood", "movyo-installation.json") : null;
        const source = labBuild ? ((packageName === "mv-varejo-homologacao" && process.env.MV_VAREJO_LAB_CONFIG) || path.join(process.resourcesPath, "movyo-installation.json"))
          : configPath && fs.existsSync(configPath) ? configPath : path.join(process.resourcesPath, "movyo-installation.json");
        installationConfig = readInstallationConfig(fs.readFileSync(source, "utf8").replace(/^\uFEFF/, ""));
        if (installationConfig.role === "terminal") {
          originalTerminalOrigin = installationConfig.apiOrigin;
          const saved = store.get("terminalServer");
          if (saved?.originalOrigin === originalTerminalOrigin) {
            try {
              installationConfig = {
                ...readInstallationConfig(JSON.stringify({ ...installationConfig, role: "terminal", apiOrigin: saved.apiOrigin })),
                localOverride: saved.apiOrigin !== originalTerminalOrigin,
              };
            } catch { store.delete("terminalServer"); }
          }
        }
      } catch (error) {
        if (error.code !== "ENOENT") {
          dialog.showErrorBox("Configuração do Movyo", `Confira movyo-installation.json. ${error.message}`);
          app.quit();
          return;
        }
      }
    }
    createWindow();
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
