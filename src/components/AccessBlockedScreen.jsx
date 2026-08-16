import React, { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, Paper, Typography } from '@mui/material';
import LockClockRoundedIcon from '@mui/icons-material/LockClockRounded';
import SupportAgentRoundedIcon from '@mui/icons-material/SupportAgentRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import QrCode2RoundedIcon from '@mui/icons-material/QrCode2Rounded';
import { api } from '../services/api';

const SUPPORT_URL=import.meta.env.VITE_MOVYO_SUPPORT_URL||'https://movyo.delivery';
export default function AccessBlockedScreen({message,onRetry,onLogout}){
  const [billing,setBilling]=useState(null);
  const [pixLoading,setPixLoading]=useState(false);
  const isOffline=String(message||'').toLowerCase().includes('conex');
  const isExpired=String(message||'').toLowerCase().includes('licen')||String(message||'').toLowerCase().includes('plano');
  const restauranteId=sessionStorage.getItem('movyoBlockedRestaurantId')||'';
  const money=(v)=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const desconto=Number(billing?.descontoPercentual||0);
  const cobranca=billing?.cobranca||null;

  useEffect(()=>{
    if(!isExpired||!restauranteId) return;
    api.get(`/api/restaurantes/cobranca/${restauranteId}/resumo`).then(res=>setBilling(res.data)).catch(()=>{});
  },[isExpired,restauranteId]);

  useEffect(()=>{
    if(!isExpired||!restauranteId||!cobranca?.qrCode) return undefined;
    const timer=setInterval(async()=>{
      try{
        const res=await api.get(`/api/restaurantes/cobranca/${restauranteId}/resumo`);
        const next=res?.data||null;
        setBilling(next);
        if(next?.diasParaVencer!=null&&Number(next.diasParaVencer)>0&&!next?.mostrarPix) onRetry?.();
      }catch{}
    },8000);
    return()=>clearInterval(timer);
  },[cobranca?.qrCode,isExpired,onRetry,restauranteId]);

  const gerarPix=async()=>{
    if(!restauranteId) return window.electron?.openExternal?.(SUPPORT_URL);
    try{
      setPixLoading(true);
      const res=await api.post(`/api/restaurantes/cobranca/${restauranteId}/pix`);
      setBilling(res?.data?.resumo||billing);
    }catch(e){
      alert(e?.response?.data?.mensagem||e?.message||'Nao foi possivel gerar o Pix agora.');
    }finally{ setPixLoading(false); }
  };

  return <Box sx={{minHeight:'100vh',display:'grid',placeItems:'center',p:3,background:'radial-gradient(circle at 20% 10%,rgba(255,59,138,.2),transparent 28rem),linear-gradient(135deg,#fff7fb,#f6f8fc)'}}>
    <Paper elevation={0} sx={{maxWidth:620,width:'100%',p:{xs:3,md:5},borderRadius:5,border:'1px solid rgba(255,59,138,.18)',boxShadow:'0 28px 80px rgba(15,23,42,.14)',textAlign:'center'}}>
      <Box sx={{width:76,height:76,borderRadius:4,mx:'auto',display:'grid',placeItems:'center',color:'white',background:'linear-gradient(135deg,#ff3b8a,#ff8a35)',boxShadow:'0 18px 40px rgba(255,59,138,.28)'}}><LockClockRoundedIcon sx={{fontSize:38}}/></Box>
      <Typography variant="h4" sx={{mt:3,fontWeight:950,color:'#111827'}}>{isOffline?'Validação temporariamente indisponível':'Acesso Movyo suspenso'}</Typography>
      <Typography sx={{mt:1.5,color:'#64748b',fontSize:17,lineHeight:1.65}}>{message}</Typography>
      <Typography sx={{mt:2,color:'#94a3b8'}}>Se o pagamento já foi regularizado, conecte o computador à internet e tente novamente.</Typography>
      {isExpired&&billing?.valorPlano>0&&<Box sx={{mt:3,p:2,border:'1px solid #bbf7d0',bgcolor:'#ecfdf5',borderRadius:3,textAlign:'left'}}>
        <Typography sx={{fontWeight:950,color:'#064e3b'}}>Plano {billing.planoNome||billing.planoCodigo}: {money(billing.valorPlano)}/mes</Typography>
        {desconto>0&&<Typography sx={{mt:1,fontWeight:950,color:'#16a34a',fontSize:18}}>Desconto especial de {desconto}% aplicado. Economia de {money(billing.descontoValor)}.</Typography>}
        <Typography sx={{mt:1,fontWeight:950,color:'#0f172a'}}>Total para liberar: {money(billing.valorFinal)}</Typography>
        {cobranca?.qrCodeBase64&&<Box sx={{mt:2,textAlign:'center'}}><img alt="Pix mensalidade" src={`data:image/png;base64,${cobranca.qrCodeBase64}`} style={{width:160,height:160,borderRadius:12}}/></Box>}
        {cobranca?.qrCode&&<Typography sx={{mt:1,color:'#334155',fontSize:12,wordBreak:'break-all'}}>{cobranca.qrCode}</Typography>}
      </Box>}
      <Box sx={{display:'flex',gap:1.5,justifyContent:'center',flexWrap:'wrap',mt:4}}>
        <Button variant="contained" startIcon={<RefreshRoundedIcon/>} onClick={onRetry} sx={{borderRadius:3,px:3,background:'linear-gradient(135deg,#ff3b8a,#ff7a45)'}}>Validar novamente</Button>
        {isExpired&&<Button variant="contained" disabled={pixLoading} startIcon={pixLoading?<CircularProgress size={16} color="inherit"/>:<QrCode2RoundedIcon/>} onClick={gerarPix} sx={{borderRadius:3,px:3,background:'#111827'}}>{cobranca?.qrCode?'Gerar novamente':'Gerar Pix da mensalidade'}</Button>}
        <Button variant="outlined" startIcon={<SupportAgentRoundedIcon/>} onClick={()=>window.electron?.openExternal?.(SUPPORT_URL)} sx={{borderRadius:3,px:3}}>Falar com suporte</Button>
        <Button color="inherit" onClick={onLogout}>Trocar conta</Button>
      </Box>
    </Paper>
  </Box>;
}
