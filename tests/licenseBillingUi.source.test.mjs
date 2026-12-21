import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const status=()=>fs.readFileSync('src/components/LicenseStatusCard.jsx','utf8');
const blocked=()=>fs.readFileSync('src/components/AccessBlockedScreen.jsx','utf8');

test('Desktop branches Ponto Certo billing from legacy Pix generation',()=>{
  const source=status();
  assert.match(source,/source\s*===\s*["']PONTO_CERTO["']/);
  assert.match(source,/Abrir boleto/);
  assert.match(source,/Copiar linha digitável/);
  assert.match(source,/Copiar Pix/);
  assert.match(source,/billing\.source[^\n]*PONTO_CERTO|isPontoCerto/);
  assert.match(source,/api\.post\(["']\/api\/restaurantes\/cobranca\/pix["']\)/);
});

test('blocked screen uses normalized Ponto Certo payment fields without direct Ponto Certo URL',()=>{
  const source=blocked();
  assert.match(source,/paymentUrl|pdfUrl/);
  assert.match(source,/digitableLine/);
  assert.match(source,/pixCopyPaste/);
  assert.match(source,/PONTO_CERTO/);
  assert.doesNotMatch(source,/pontoocerto\.duckdns\.org|MOVYO_BRIDGE_SECRET|X-PC-Signature/);
});

test('Ponto Certo branch never invokes legacy Pix generator',()=>{
  for(const source of [status(),blocked()]){
    assert.match(source,/const isPontoCerto[^;]*PONTO_CERTO/);
    assert.match(source,/gerarPix[\s\S]{0,220}if\s*\(isPontoCerto\)\s*return/);
    assert.match(source,/!isPontoCerto/);
  }
});

test('Ponto Certo billing UI identifies first-cycle prorata',()=>{
  const source=blocked();
  assert.match(source,/Pr(?:imeira|ó|o|óxima).*cobrança proporcional|Primeira cobrança proporcional|1ª cobrança proporcional/i);
  assert.match(source,/prorataDays/);
  assert.match(source,/prorataCycleDays/);
});
