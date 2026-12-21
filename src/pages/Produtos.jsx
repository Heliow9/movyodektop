// src/pages/Produtos.jsx
import React, { useState, useEffect } from "react";
import {
  Box,
  Typography,
  Tabs,
  Tab,
  Snackbar,
  Alert,
  Paper,
} from "@mui/material";
import ProdutosTab from "../components/ProdutosTab";
import CategoriasTab from "../components/CategoriasTab";
import RestaurantMenuOutlinedIcon from "@mui/icons-material/RestaurantMenuOutlined";
import CategoryOutlinedIcon from "@mui/icons-material/CategoryOutlined";
import LunchDiningOutlinedIcon from "@mui/icons-material/LunchDiningOutlined";

export default function Produtos() {
  const [tab, setTab] = useState(0);
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    severity: "success",
  });

  // opcional: lembrar última aba aberta
  useEffect(() => {
    const stored = localStorage.getItem("produtos_tab");
    if (stored !== null) {
      const parsed = Number(stored);
      if (parsed === 0 || parsed === 1) setTab(parsed);
    }
  }, []);

  const handleChangeTab = (_e, value) => {
    setTab(value);
    localStorage.setItem("produtos_tab", String(value));
  };

  const handleSnackbar = (message, severity = "success") =>
    setSnackbar({ open: true, message, severity });

  const handleCloseSnackbar = () =>
    setSnackbar((prev) => ({ ...prev, open: false }));

  return (
    <Box
      sx={{
        minHeight: "100vh",
        p: { xs: 1.5, sm: 3 },
        backgroundColor: "#f2f5f7",
        display: "flex",
        justifyContent: "center",
      }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: 1440,
        }}
      >
        <Paper
          elevation={0}
          sx={{
            borderRadius: 4,
            overflow: "hidden",
            border: "1px solid #dce6e9",
            backgroundColor: "#fff",
          }}
        >
          {/* Cabeçalho */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 2,
              px: { xs: 2, sm: 3 },
              py: 3,
              color: "#fff",
              background: "linear-gradient(115deg, #073259, #104741)",
            }}
          >
            <Box aria-hidden="true" sx={{ p: 1.25, borderRadius: 2, bgcolor: "#ffffff1f", display: "flex" }}>
              <RestaurantMenuOutlinedIcon />
            </Box>
            <Box>
              <Typography component="h1" variant="h5" fontWeight={800}>Produtos e cardápio</Typography>
              <Typography variant="body2" sx={{ color: "#d9eeea", mt: 0.5 }}>
                Organize os itens vendidos no restaurante e na vitrine digital.
              </Typography>
            </Box>
          </Box>

          {/* Abas */}
          <Tabs
            value={tab}
            onChange={handleChangeTab}
            aria-label="Seções do cardápio"
            sx={{
              px: { xs: 1, sm: 2 },
              borderBottom: "1px solid #e2eaec",
              "& .MuiTab-root": {
                textTransform: "none",
                fontWeight: 600,
                fontSize: "0.9rem",
                minHeight: 52,
                px: 2,
              },
              "& .MuiTab-root.Mui-selected": {
                color: "#087246",
              },
              "& .MuiTabs-indicator": {
                bgcolor: "#087246",
                height: 3,
              },
            }}
          >
            <Tab icon={<CategoryOutlinedIcon fontSize="small" />} iconPosition="start" label="Categorias" />
            <Tab icon={<LunchDiningOutlinedIcon fontSize="small" />} iconPosition="start" label="Produtos" />
          </Tabs>

          {/* Conteúdo das abas */}
          <Box
            sx={{
              p: { xs: 1.5, sm: 3 },
              backgroundColor: "#f8fafb",
            }}
          >
            {tab === 0 && <CategoriasTab handleSnackbar={handleSnackbar} />}
            {tab === 1 && <ProdutosTab handleSnackbar={handleSnackbar} />}
          </Box>
        </Paper>

        {/* Snackbar global da tela */}
        <Snackbar
          open={snackbar.open}
          autoHideDuration={4500}
          onClose={handleCloseSnackbar}
          anchorOrigin={{ vertical: "top", horizontal: "right" }}
        >
          <Alert
            onClose={handleCloseSnackbar}
            severity={snackbar.severity}
            variant="filled"
            sx={{ width: "100%" }}
          >
            {snackbar.message}
          </Alert>
        </Snackbar>
      </Box>
    </Box>
  );
}
