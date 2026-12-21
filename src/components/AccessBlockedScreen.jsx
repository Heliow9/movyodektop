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
  const isExpired=String(message||'').toLowerCase().includes('licença vencida');
  const restauranteId=sessionStorage.getItem('movyoBlockedRestaurantId')||'';
  const money=(v)=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const desconto=Number(billing?.descontoPercentual||0);
  const cobranca=billing?.cobranca||null;
  const isPontoCerto=billing?.source==='PONTO_CERTO';
  const pixCode=cobranca?.pixCopyPaste||cobranca?.qrCode||'';
  const qrCodeBase64=cobranca?.pixQrCode||cobranca?.qrCodeBase64||'';
  const digitableLine=cobranca?.digitableLine||'';
  const boletoUrl=cobranca?.paymentUrl||cobranca?.pdfUrl||'';
  const isProrata=Boolean(cobranca?.isProrata||billing?.isProrata);
  const prorataDays=Number(cobranca?.prorataDays??billing?.prorataDays??0);
  const prorataCycleDays=Number(cobranca?.prorataCycleDays??billing?.prorataCycleDays??0);

  useEffect(()=>{
    if(!isExpired||!restauranteId) return;
    api.get(`/api/restaurantes/cobranca/${restauranteId}/resumo`).then(res=>setBilling(res.data)).catch(()=>{});
  },[isExpired,restauranteId]);

  useEffect(()=>{
    const shouldPoll=Boolean(cobranca?.id||cobranca?.paymentId||pixCode||digitableLine||boletoUrl);
    if(!isExpired||!restauranteId||!shouldPoll) return undefined;
    const timer=setInterval(async()=>{
      try{
        const res=await api.get(`/api/restaurantes/cobranca/${restauranteId}/resumo`);
        const next=res?.data||null;
        setBilling(next);
        const paid=!!next?.pagamentoConfirmado;
        const pcReleased=next?.source==='PONTO_CERTO'&&!next?.billingAccessBlocked&&['ACTIVE','GRACE'].includes(String(next?.billingStatus||'').toUpperCase());
        if(paid||pcReleased||(next?.diasParaVencer!=null&&Number(next.diasParaVencer)>0&&!next?.mostrarPix&&!next?.cobranca)) onRetry?.();
      }catch{}
    },8000);
    return()=>clearInterval(timer);
  },[cobranca?.id,cobranca?.paymentId,pixCode,digitableLine,boletoUrl,isExpired,onRetry,restauranteId]);

  const gerarPix=async()=>{
    if(isPontoCerto) return;
    if(!restauranteId) return window.electron?.openExternal?.(SUPPORT_URL);
    try{
      setPixLoading(true);
      const res=await api.post(`/api/restaurantes/cobranca/${restauranteId}/pix`);
      setBilling(res?.data?.resumo||billing);
    }catch(e){
      alert(e?.response?.data?.mensagem||e?.message||'Nao foi possivel gerar o Pix agora.');
    }finally{ setPixLoading(false); }
  };


  const copiarTexto=async(value)=>{
    if(!value) return;
    try{ await navigator.clipboard?.writeText(value); }catch{}
  };
  const abrirBoleto=()=>{
    if(!boletoUrl) return;
    if(window.electron?.openExternal) window.electron.openExternal(boletoUrl);
    else window.open?.(boletoUrl,'_blank','noopener,noreferrer');
  };
  return <Box sx={{minHeight:'100vh',display:'grid',placeItems:'center',p:3,background:'radial-gradient(circle at 20% 10%,rgba(8,114,70,.2),transparent 28rem),linear-gradient(135deg,#fff7fb,#f6f8fc)'}}>
    <Paper elevation={0} sx={{maxWidth:620,width:'100%',p:{xs:3,md:5},borderRadius:5,border:'1px solid rgba(8,114,70,.18)',boxShadow:'0 28px 80px rgba(15,23,42,.14)',textAlign:'center'}}>
      <Box sx={{width:76,height:76,borderRadius:4,mx:'auto',display:'grid',placeItems:'center',color:'white',background:'linear-gradient(135deg,#087246,#ff8a35)',boxShadow:'0 18px 40px rgba(8,114,70,.28)'}}><LockClockRoundedIcon sx={{fontSize:38}}/></Box>
      <Typography variant="h4" sx={{mt:3,fontWeight:950,color:'#111827'}}>{isOffline?'Validação temporariamente indisponível':'Acesso MV Sistemas suspenso'}</Typography>
      <Typography sx={{mt:1.5,color:'#64748b',fontSize:17,lineHeight:1.65}}>{message}</Typography>
      <Typography sx={{mt:2,color:'#94a3b8'}}>Se o pagamento já foi regularizado, conecte o computador à internet e tente novamente.</Typography>
      {isExpired&&billing?.valorPlano>0&&<Box sx={{mt:3,p:2,border:'1px solid #bbf7d0',bgcolor:'#ecfdf5',borderRadius:3,textAlign:'left'}}>
        <Typography sx={{fontWeight:950,color:'#064e3b'}}>Plano {billing.planoNome||billing.planoCodigo}: {money(billing.valorPlano)}/mes</Typography>
        {desconto>0&&<Typography sx={{mt:1,fontWeight:950,color:'#16a34a',fontSize:18}}>Desconto especial de {desconto}% aplicado. Economia de {money(billing.descontoValor)}.</Typography>}
        <Typography sx={{mt:1,fontWeight:950,color:'#0f172a'}}>Total para liberar: {money(billing.valorFinal)}</Typography>
        {isProrata&&prorataDays>0&&prorataCycleDays>0&&<Typography sx={{mt:.6,fontWeight:900,color:'#0369a1'}}>Primeira cobrança proporcional: {prorataDays} de {prorataCycleDays} dias do ciclo.</Typography>}
        {qrCodeBase64&&<Box sx={{mt:2,textAlign:'center'}}><img alt="Pix mensalidade" src={`data:image/png;base64,${qrCodeBase64}`} style={{width:160,height:160,borderRadius:12}}/></Box>}
        {pixCode&&<Typography sx={{mt:1,color:'#334155',fontSize:12,wordBreak:'break-all'}}>{pixCode}</Typography>}
        {isPontoCerto&&<Box sx={{mt:2,display:'flex',gap:1,flexWrap:'wrap',justifyContent:'center'}}>
          {boletoUrl&&<Button variant="contained" onClick={abrirBoleto}>Abrir boleto</Button>}
          {digitableLine&&<Button variant="outlined" onClick={()=>copiarTexto(digitableLine)}>Copiar linha digitável</Button>}
          {pixCode&&<Button variant="outlined" onClick={()=>copiarTexto(pixCode)}>Copiar Pix</Button>}
        </Box>}
      </Box>}
      <Box sx={{display:'flex',gap:1.5,justifyContent:'center',flexWrap:'wrap',mt:4}}>
        <Button variant="contained" startIcon={<RefreshRoundedIcon/>} onClick={onRetry} sx={{borderRadius:3,px:3,background:'linear-gradient(135deg,#087246,#145257)'}}>Validar novamente</Button>
        {isExpired&&!isPontoCerto&&<Button variant="contained" disabled={pixLoading} startIcon={pixLoading?<CircularProgress size={16} color="inherit"/>:<QrCode2RoundedIcon/>} onClick={gerarPix} sx={{borderRadius:3,px:3,background:'#111827'}}>{pixCode?'Gerar novamente':'Gerar Pix da mensalidade'}</Button>}
        <Button variant="outlined" startIcon={<SupportAgentRoundedIcon/>} onClick={()=>window.electron?.openExternal?.(SUPPORT_URL)} sx={{borderRadius:3,px:3}}>Falar com suporte</Button>
        <Button color="inherit" onClick={onLogout}>Trocar conta</Button>
      </Box>
    </Paper>
  </Box>;
}
