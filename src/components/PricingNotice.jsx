import { useEffect, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import mensalidades from "../assets/comunicado-mensalidades-2027.png";
import planos from "../assets/comunicado-planos-2027.png";

const seenKey = "mvPricingNotice2027";
const cutoff = "2027-01-10";

export default function PricingNotice() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Recife",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    if(today > cutoff || sessionStorage.getItem(seenKey)) return;
    sessionStorage.setItem(seenKey,"1");
    setOpen(true);
  }, []);
  return <Dialog open={open} onClose={()=>setOpen(false)} maxWidth="lg" fullWidth scroll="paper">
    <DialogTitle sx={{fontWeight:900}}>Comunicado de mensalidades 2027</DialogTitle>
    <DialogContent dividers>
      <Box sx={{display:"grid",gridTemplateColumns:{xs:"1fr",md:"1fr 1fr"},gap:2,alignItems:"start"}}>
        <Box component="img" src={mensalidades} alt="Novas mensalidades para clientes atuais a partir de janeiro de 2027" sx={{width:"100%",height:"auto",borderRadius:1}}/>
        <Box component="img" src={planos} alt="Tabela de planos e valores de NFC-e de 2027" sx={{width:"100%",height:"auto",borderRadius:1}}/>
      </Box>
    </DialogContent>
    <DialogActions><Button variant="contained" onClick={()=>setOpen(false)}>Fechar</Button></DialogActions>
  </Dialog>;
}
