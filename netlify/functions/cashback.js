'use strict';
/* =============================================================================
   cashback.js — CASHBACK VITAFLOW  ·  v7  ·  05/12/2026 (v6 = v5 + ficha interna do cliente: adm_ficha_ler / adm_ficha_salvar · v7 = + adm_mover_cpf)
   v5 (05/12, Thiago: "tem clientes que recebem produtos com algum problema e não querem troca, preferem ficar com crédito… outros que indicam
       clientes… eu dou esse percentual em créditos… que ele possa usar de qualquer forma no site ou na athena mesmo com promoção, com cupom" ·
       "crédito nunca vence. eu quero poder dar o crédito na mão para o cliente que eu quiser e além disso quero poder excluir o cashback
       também, pois tem clientes que estão comprando com desconto do cashback no manual e às vezes esqueço de marcar e o cash continua"):
       · CRÉDITO MANUAL = um crédito a mais no MESMO saldo do cashback (creditos/<cpf>/CRED_<ts>, tipo:'credito', expira em 01/01/2100 = não
         vence). Por estar no mesmo saldo, já vale no carrinho, no atacado, na Athena e no Orçamento, junto com cupom e promoção, sem mudar
         nenhum deles. O Apps Script não mexe nele (só cancela/reativa crédito cuja chave é um pedido da planilha) e não manda lembrete (não vence).
         O cashback (que vence) é gasto ANTES do crédito (cbCalcular gasta primeiro o que vence primeiro).
       · BAIXA MANUAL = um uso já 'usado' (usos/<cpf>/BAIXA_<ts>, canal:'manual'). Não é feito com cancelado:true no crédito porque o Apps Script
         REATIVA de hora em hora o crédito de pedido pago. Sem valor = baixa só a parte de cashback (o crédito manual fica); com valor = até o saldo.
       · Ações novas de ADMIN (mesmo login das outras): adm_credito {cpf, valor, motivo, email?, telefone?, nome?} · adm_credito_cancelar
         {cpf, chave} · adm_baixa {cpf, valor?, motivo?}. As três devolvem o resumo novo do CPF (igual ao adm_consultar).
       · Saídas: 'lotes' continua só com o que VENCE (as telas escrevem "vence em …"); o que não vence vem em 'credito_fixo' (centavos).
         adm_consultar traz também 'manuais' (créditos dados à mão, com a chave para cancelar).
   v4 (28/11, Thiago: "os pedidos 'aguardando pagamento' ficam presos… o cashback fica preso e não aparece mais para o cliente nos outros que
       ele faz" → decisão dele: "se o cliente fizer outro pedido, o cashback preso no pedido não pago volta na hora para ele usar, e o pedido
       antigo… não pode mais ser pago"): a reserva de pedido NÃO PAGO com mais de 20 min (a mesma regra que a v1 já usava para soltar na
       hora de reservar de novo) passa a contar como DISPONÍVEL no saldo — no carrinho, na Athena, na Minha Conta e no Orçamento. Antes o
       saldo descontava a reserva presa, o carrinho mostrava zero e nem chegava a reservar (só o Apps Script soltava, depois de 73 h).
       · adm_reservar (Orçamento) também solta as reservas presas (> 20 min) do CPF, igual ao 'reservar'.
       · A reserva solta assim fica com motivo 'nova_reserva': a função pagar-pedido não deixa mais pagar aquele pedido antigo.
   v3 (06/11, bloco 31 do painel único): as ações de ADMIN também aceitam o LOGIN DO PAINEL ÚNICO — {tokenPainel, apikey} no lugar do
       idToken (JWT do banco novo, role authenticated, conferido em api.vitaflowoficial.com/auth/v1/user, igual à função painel-firebase;
       "sim" guardado 10 min). O Orçamento dentro do painel usa isso para consultar e usar o cashback na venda. admin = 'painel:' + e-mail.
   v2 (04/11, Thiago: "pode fazer A, B e C" — consultar o cashback do cliente e usar o saldo na venda do ORÇAMENTO): ações de ADMIN
       (idToken do Firebase Auth + admins/<uid> = true, igual à conta-cliente): adm_consultar {idToken, cpf} → saldo, vencimentos,
       histórico e nome · adm_reservar {idToken, cpf, pedido, valor} → reserva sem conferir e-mail/telefone (canal 'orcamento') ·
       adm_liberar {idToken, cpf, pedido}.
   Pedido do Thiago (04/11): trocar o sorteio por cashback para todo cliente que compra.
   Regras dele: 3% · validade 45 dias · liberado logo depois da confirmação do pagamento (cancelado/estornado → o crédito cai
   sozinho) · só sobre o valor PAGO em produtos (cupom já descontado, frete nunca) · atacado participa igual · revendedor (V) fora ·
   pode usar JUNTO com cupom · pode usar o saldo inteiro, sem mínimo · aparece no carrinho (já aplicado), na Minha Conta e na
   Athena · lembrete por e-mail 5 dias antes de vencer · pedido cancelado em que o cliente USOU cashback → o valor volta pro saldo
   (com a validade original) · para usar: o mesmo CPF + o mesmo e-mail (site) ou o mesmo telefone (Athena) das compras.
   Netlify Function no repo vitaflow-proxy → netlify/functions/cashback.js
   QUEM GRAVA O QUÊ (Realtime Database, nó fechado — só com FIREBASE_SECRET):
     vitaflow_cashback/creditos/<cpf>/<pedido>  ← Apps Script (cashbackProcessar): { pedido, valor, base, pct, em, expira, email, tel, nome, cancelado }
     vitaflow_cashback/usos/<cpf>/<pedido>      ← ESTA função (reservado) e o Apps Script (usado/liberado): { pedido, valor, em, status, canal }
     vitaflow_cashback/tel/<DDD+8 dígitos>/<cpf> ← Apps Script: índice telefone → CPF (a Athena acha o cliente pelo WhatsApp)
     vitaflow_cashback/config                   ← { ativo, pct, dias, aviso_dias, inicio } (padrão no Apps Script)
   Valores em CENTAVOS. O cálculo do saldo (cbCalcular) é o MESMO texto do Apps Script.
   AÇÕES (POST JSON, CORS aberto):
     { acao:'saldo', cpf, email | telefone, ignorar? }        → { ok, saldo, lotes:[{valor, expira, validade}], validade_proxima }
         sem crédito ou CPF/e-mail/telefone que não confere → { ok:true, saldo:0 } (não diz se existe saldo)
         ignorar = nº do pedido de uma reserva anterior DESTE navegador (conta como liberada)
         só telefone (sem cpf) = Athena: o CPF sai do índice tel/ (o de maior saldo, se houver mais de um)
     { acao:'reservar', cpf, email | telefone, pedido, valor, canal, anterior? } → { ok, valor } (valor = o que foi reservado, ≤ saldo)
     { acao:'liberar', cpf, email | telefone, pedido }        → { ok }
     v5 (admin): { acao:'adm_credito', cpf, valor, motivo, email?, telefone?, nome? } · { acao:'adm_credito_cancelar', cpf, chave } ·
                 { acao:'adm_baixa', cpf, valor?, motivo? }  → resumo do CPF + o que foi feito
   O Apps Script troca 'reservado' por 'usado' quando o pedido é pago, ou por 'liberado' se não for pago em 73 h ou for cancelado.
   Variáveis de ambiente (já existem no vitaflow-proxy): FIREBASE_SECRET.
   ============================================================================= */
var crypto = require('crypto');
var VFDB = 'https://api.vitaflowoficial.com';   /* v3: banco novo (login do painel) */
var FB_BASE = 'https://pricehub-f0236-default-rtdb.firebaseio.com';
var RAIZ = 'vitaflow_cashback';
var DIA = 86400000;
var CRED_EXPIRA = 4102444800000;   /* v5: 01/01/2100 — "validade" do crédito manual (não vence) */
var CRED_MAX = 2000000;            /* v5: teto de segurança por lançamento = R$ 20.000,00 (centavos) */
var RESERVA_TROCA_MS = 20 * 60000;   /* reserva antiga do MESMO CPF, não paga, com mais de 20 min → liberada quando ele reserva de novo */
var CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
function resp(code, obj) { return { statusCode: code, headers: CORS, body: JSON.stringify(obj) }; }

function segredo() { return process.env.FIREBASE_SECRET || ''; }
async function fbGet(caminho) {
  var r = await fetch(FB_BASE + '/' + caminho + '.json?auth=' + encodeURIComponent(segredo()));
  if (!r.ok) throw new Error('firebase GET ' + r.status + ' ' + caminho);
  return r.json();
}
async function fbPatch(caminho, obj) {
  var r = await fetch(FB_BASE + '/' + caminho + '.json?auth=' + encodeURIComponent(segredo()), {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
  if (!r.ok) throw new Error('firebase PATCH ' + r.status + ' ' + caminho);
}

function soDig(s) { return String(s || '').replace(/\D/g, ''); }
function cpf11(v) { var d = soDig(v); while (d.length < 11 && d.length >= 9) d = '0' + d; return d; }
function chave(s) { return String(s || '').replace(/[.#$\[\]\/]/g, '_'); }
function normEmail(s) { return String(s || '').trim().toLowerCase(); }
/* telefone: DDD + 8 últimos dígitos (aceita com/sem 55 e com/sem o 9) */
function telChave(t) {
  var d = soDig(t);
  if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
  if (d.length < 10) return '';
  return d.slice(0, 2) + d.slice(-8);
}
function ddmmaaaa(ts) { var d = new Date(Number(ts) - 3 * 3600000); return ('0' + d.getUTCDate()).slice(-2) + '/' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + d.getUTCFullYear(); }
function pedidoValido(p) { return /^VF-\d{4}-[SMAWP]X?\d{1,5}$/i.test(String(p || '').trim()); }

/* ===== CASHBACK — cálculo do saldo (ES5: o MESMO texto roda no Apps Script e na função cashback.js) =====
   Créditos: um por pedido pago, com valor (centavos), em (pagamento), expira. Cancelado = não conta.
   Usos: reservado/usado contam; liberado não. Cada uso consome os créditos que vencem primeiro (e que já
   existiam e não estavam vencidos na hora do uso). Saldo = o que sobra nos créditos ainda não vencidos. */
function cbCalcular(creditos, usos, agora) {
  var lotes = [], us = [], k, c, u, i, j;
  creditos = creditos || {}; usos = usos || {};
  for (k in creditos) {
    if (!creditos.hasOwnProperty(k)) continue;
    c = creditos[k];
    if (!c || c.cancelado) continue;
    var v = Math.round(Number(c.valor) || 0);
    if (v <= 0) continue;
    lotes.push({ k: k, pedido: String(c.pedido || k), v: v, rest: v, em: Number(c.em) || 0, exp: Number(c.expira) || 0 });
  }
  lotes.sort(function (a, b) { return (a.exp - b.exp) || (a.em - b.em); });
  for (k in usos) {
    if (!usos.hasOwnProperty(k)) continue;
    u = usos[k];
    if (!u || (u.status !== 'reservado' && u.status !== 'usado')) continue;
    var uv = Math.round(Number(u.valor) || 0);
    if (uv <= 0) continue;
    us.push({ k: k, v: uv, em: Number(u.em) || 0 });
  }
  us.sort(function (a, b) { return a.em - b.em; });
  for (i = 0; i < us.length; i++) {
    var falta = us[i].v;
    for (j = 0; j < lotes.length && falta > 0; j++) {
      var l = lotes[j];
      if (l.rest <= 0 || l.exp <= us[i].em || l.em > us[i].em) continue;
      var tira = Math.min(falta, l.rest);
      l.rest -= tira; falta -= tira;
    }
  }
  var saldo = 0, ativos = [];
  for (j = 0; j < lotes.length; j++) {
    if (lotes[j].rest > 0 && lotes[j].exp > agora) {
      saldo += lotes[j].rest;
      ativos.push({ k: lotes[j].k, pedido: lotes[j].pedido, valor: lotes[j].rest, expira: lotes[j].exp });
    }
  }
  return { saldo: saldo, lotes: ativos };
}


async function config() {
  var c = null;
  try { c = await fbGet(RAIZ + '/config'); } catch (e) { c = null; }
  c = c || {};
  return { ativo: c.ativo !== false, pct: Number(c.pct) || 3, dias: Number(c.dias) || 45 };
}

/* créditos + usos do CPF, e se o e-mail/telefone confere com o de algum pedido que gerou crédito */
async function lerCliente(cpf, email, tel) {
  var cr = (await fbGet(RAIZ + '/creditos/' + cpf)) || {};
  var e = normEmail(email), t = telChave(tel), ok = false;
  Object.keys(cr).forEach(function (k) {
    var c = cr[k] || {};
    if (e && normEmail(c.email) === e) ok = true;
    if (t && telChave(c.tel) === t) ok = true;
  });
  var us = ok ? ((await fbGet(RAIZ + '/usos/' + cpf)) || {}) : {};
  return { autorizado: ok, creditos: cr, usos: us };
}

/* v4: reserva de pedido não pago com mais de 20 min conta como livre (pedido novo solta) — só para o CÁLCULO; quem grava 'liberado' é a reserva nova */
function semReservasPresas(usos, agora) {
  var o = {};
  Object.keys(usos || {}).forEach(function (x) {
    var u = usos[x];
    o[x] = (u && u.status === 'reservado' && (agora - (Number(u.em) || 0)) > RESERVA_TROCA_MS) ? Object.assign({}, u, { status: 'liberado' }) : u;
  });
  return o;
}

function semReserva(usos, pedido) {
  var k = chave(String(pedido || '').trim().toUpperCase()), o = {};
  Object.keys(usos || {}).forEach(function (x) { o[x] = usos[x]; });
  if (k && o[k] && o[k].status === 'reservado') o[k] = Object.assign({}, o[k], { status: 'liberado' });
  return o;
}

/* v5: separa o que vence (cashback) do que não vence (crédito manual) */
function ehFixo(expira) { return (Number(expira) || 0) >= CRED_EXPIRA; }
function fixoDe(calc) { var t = 0; calc.lotes.forEach(function (l) { if (ehFixo(l.expira)) t += l.valor; }); return t; }
function saida(calc) {
  var lotes = calc.lotes.filter(function (l) { return !ehFixo(l.expira); }).map(function (l) { return { valor: l.valor, expira: l.expira, validade: ddmmaaaa(l.expira) }; });
  return { ok: true, saldo: calc.saldo, credito_fixo: fixoDe(calc), lotes: lotes, validade_proxima: lotes.length ? lotes[0].validade : '' };
}

/* Athena: sem CPF, acha pelo telefone (índice gravado pelo Apps Script junto com o crédito) */
async function cpfDoTelefone(tel, agora) {
  var t = telChave(tel);
  if (!t) return '';
  var idx = (await fbGet(RAIZ + '/tel/' + t)) || {};
  var cpfs = Object.keys(idx).filter(function (c) { return /^\d{11}$/.test(c); }).slice(0, 5);
  if (cpfs.length <= 1) return cpfs[0] || '';
  var melhor = '', maior = -1;
  for (var i = 0; i < cpfs.length; i++) {
    var cl = await lerCliente(cpfs[i], '', tel);
    var sd = cl.autorizado ? cbCalcular(cl.creditos, semReservasPresas(cl.usos, agora), agora).saldo : 0;   /* v4 */
    if (sd > maior) { maior = sd; melhor = cpfs[i]; }
  }
  return melhor;
}
async function cpfDoCorpo(b, agora) {
  var cpf = cpf11(b.cpf);
  if (cpf.length !== 11 && !b.email && b.telefone) cpf = await cpfDoTelefone(b.telefone, agora);
  return cpf;
}

async function acaoSaldo(b, agora) {
  var cfg = await config();
  if (!cfg.ativo) return { ok: true, ativo: false, saldo: 0, lotes: [] };
  var cpf = await cpfDoCorpo(b, agora);
  if (cpf.length !== 11) return { ok: true, saldo: 0, lotes: [] };
  var cl = await lerCliente(cpf, b.email, b.telefone);
  if (!cl.autorizado) return { ok: true, saldo: 0, lotes: [] };
  var usos = semReservasPresas(b.ignorar ? semReserva(cl.usos, b.ignorar) : cl.usos, agora);   /* v4: + reservas presas (> 20 min) */
  var o = saida(cbCalcular(cl.creditos, usos, agora));
  o.pct = cfg.pct; o.dias = cfg.dias;
  return o;
}

async function acaoReservar(b, agora) {
  var cfg = await config();
  if (!cfg.ativo) return { ok: false, erro: 'desligado', valor: 0 };
  var cpf = await cpfDoCorpo(b, agora), pedido = String(b.pedido || '').trim().toUpperCase();
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido', valor: 0 };
  if (!pedidoValido(pedido)) return { ok: false, erro: 'pedido_invalido', valor: 0 };
  var pedir = Math.round(Number(b.valor) || 0);
  if (pedir <= 0) return { ok: false, erro: 'valor_invalido', valor: 0 };
  var cl = await lerCliente(cpf, b.email, b.telefone);
  if (!cl.autorizado) return { ok: false, erro: 'nao_autorizado', valor: 0 };
  var k = chave(pedido), usos = cl.usos, mud = {};
  if (usos[k] && (usos[k].status === 'reservado' || usos[k].status === 'usado')) return { ok: true, valor: Number(usos[k].valor) || 0, ja: true };
  /* libera a reserva anterior deste navegador e as antigas (> 20 min) ainda reservadas deste CPF */
  var ant = b.anterior ? chave(String(b.anterior).trim().toUpperCase()) : '';
  Object.keys(usos).forEach(function (x) {
    var u = usos[x];
    if (!u || u.status !== 'reservado' || x === k) return;
    if (x === ant || (agora - (Number(u.em) || 0)) > RESERVA_TROCA_MS) {
      mud[x + '/status'] = 'liberado'; mud[x + '/motivo'] = 'nova_reserva'; mud[x + '/atualizado'] = agora;
      usos[x] = Object.assign({}, u, { status: 'liberado' });
    }
  });
  var calc = cbCalcular(cl.creditos, usos, agora);
  var valor = Math.min(pedir, calc.saldo);
  if (valor > 0) {
    mud[k] = { pedido: pedido, valor: valor, em: agora, status: 'reservado', canal: String(b.canal || 'site').slice(0, 12) };
  }
  if (Object.keys(mud).length) await fbPatch(RAIZ + '/usos/' + cpf, mud);
  return { ok: true, valor: valor, saldo: calc.saldo };
}

async function acaoLiberar(b, agora) {
  var cpf = await cpfDoCorpo(b, agora), pedido = String(b.pedido || '').trim().toUpperCase();
  if (cpf.length !== 11 || !pedidoValido(pedido)) return { ok: false, erro: 'dados_invalidos' };
  var cl = await lerCliente(cpf, b.email, b.telefone);
  if (!cl.autorizado) return { ok: false, erro: 'nao_autorizado' };
  var k = chave(pedido);
  if (cl.usos[k] && cl.usos[k].status === 'reservado') {
    var m = {}; m[k + '/status'] = 'liberado'; m[k + '/motivo'] = 'cliente'; m[k + '/atualizado'] = agora;
    await fbPatch(RAIZ + '/usos/' + cpf, m);
  }
  return { ok: true };
}

/* ---------- admin (Orçamento) ---------- */
/* v3: login do painel único = JWT do banco novo (role authenticated), conferido no próprio banco; guarda o "sim" por 10 min (= painel-firebase) */
var _painelVistos = {};
async function conferirPainel(token, apikey) {
  token = String(token || ''); apikey = String(apikey || '');
  if (token.split('.').length !== 3 || apikey.split('.').length !== 3) return '';
  var pl;
  try { pl = JSON.parse(Buffer.from(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch (e) { return ''; }
  if (String(pl.role || '') !== 'authenticated' || !pl.sub) return '';
  var exp = Number(pl.exp || 0) * 1000;
  if (exp && exp <= Date.now()) return '';
  var k = crypto.createHash('sha256').update(token).digest('hex');
  var c = _painelVistos[k];
  if (c && c.ate > Date.now()) return c.email;
  try {
    var ctrl = new AbortController(); var t = setTimeout(function () { ctrl.abort(); }, 8000);
    var r = await fetch(VFDB + '/auth/v1/user', { headers: { apikey: apikey, Authorization: 'Bearer ' + token }, signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return '';
    var u = await r.json();
    var email = String(u && u.email || '');
    if (!email) return '';
    _painelVistos[k] = { email: email, ate: Math.min(Date.now() + 10 * 60 * 1000, exp || (Date.now() + 10 * 60 * 1000)) };
    return email;
  } catch (e) { return ''; }
}
async function conferirAdmin(token) {
  token = String(token || '');
  var partes = token.split('.');
  if (partes.length !== 3) return null;
  var uid = '';
  try { var pl = JSON.parse(Buffer.from(partes[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); uid = pl.user_id || pl.sub || ''; } catch (e) { return null; }
  if (!uid || !/^[A-Za-z0-9]+$/.test(uid)) return null;
  try {
    var r = await fetch(FB_BASE + '/admins/' + uid + '.json?auth=' + encodeURIComponent(token));
    if (!r.ok) return null;
    return (await r.json()) === true ? uid : null;
  } catch (e) { return null; }
}
async function acaoAdmConsultar(b, agora) {
  var cpf = cpf11(b.cpf);
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido' };
  var cr = (await fbGet(RAIZ + '/creditos/' + cpf)) || {};
  var r = await resumoConta([cpf], agora, true);
  var nome = '', ult = 0;
  Object.keys(cr).forEach(function (k) { var c = cr[k] || {}; if (c.nome && (Number(c.em) || 0) >= ult) { ult = Number(c.em) || 0; nome = c.nome; } });
  r.ok = true; r.cpf = cpf; r.nome = nome;
  r.manuais = Object.keys(cr).filter(function (k) { return cr[k] && cr[k].tipo === 'credito'; }).map(function (k) {   /* v5 */
    var c = cr[k]; return { chave: k, valor: Number(c.valor) || 0, ts: Number(c.em) || 0, data: ddmmaaaa(c.em), motivo: String(c.motivo || ''), cancelado: !!c.cancelado };
  }).sort(function (a, b) { return b.ts - a.ts; }).slice(0, 20).map(function (m) { delete m.ts; return m; });
  return r;
}
/* ---------- v6 (05/12/2026): FICHA INTERNA do cliente (aba Clientes do Orçamento) ----------
   Thiago: "deve haver um banco de dados onde eu possa registrar alguma particularidade de cada cliente" · "esse controle de cliente vip é
   interno da vitaflow, não quero que os clientes saibam". Nó vitaflow_clientes_ficha/<cpf> — só o admin lê e grava (adm_ficha_ler /
   adm_ficha_salvar). NADA daqui entra em resposta para cliente (saldo, Minha Conta, Athena). */
var FICHA_RAIZ = 'vitaflow_clientes_ficha';
function fichaTxt(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max); }
function fichaNum(v) { if (v === '' || v == null) return ''; var n = parseInt(v, 10); return (isNaN(n) || n < 0) ? '' : Math.min(n, 99999); }
function fichaLista(v, fn) { return (Array.isArray(v) ? v : []).slice(0, 60).map(fn).filter(function (x) { return x; }); }
function fichaLimpar(f) {
  f = (f && typeof f === 'object') ? f : {};
  var c = (f.cont && typeof f.cont === 'object') ? f.cont : {};
  return {
    vip: f.vip === true,
    obs: fichaTxt(f.obs, 4000),
    alertas: fichaLista(f.alertas, function (a) { a = a || {}; var t = fichaTxt(a.t, 500); return t ? { t: t, forte: a.forte === true, forn: a.forn === true, em: fichaTxt(a.em, 10) } : null; }),
    ocorrencias: fichaLista(f.ocorrencias, function (o) { o = o || {}; var t = fichaTxt(o.t, 500); return t ? { t: t, data: fichaTxt(o.data, 10), pedido: fichaTxt(o.pedido, 30) } : null; }),
    reposicao: fichaLista(f.reposicao, function (r) { r = r || {}; var p = fichaTxt(r.produto, 200); return p ? { produto: p, em: fichaTxt(r.em, 10), feito: r.feito === true } : null; }),
    brindes: fichaLista(f.brindes, function (g) { g = g || {}; var p = fichaTxt(g.produto, 200); return p ? { produto: p, em: fichaTxt(g.em, 10), motivo: fichaTxt(g.motivo, 300), enviado: g.enviado === true } : null; }),
    notas: fichaLista(f.notas, function (n) { n = n || {}; var t = fichaTxt(n.t, 500); return t ? { t: t, data: fichaTxt(n.data, 10), tipo: fichaTxt(n.tipo, 30) } : null; }),
    cont: { compras: fichaNum(c.compras), extravios: fichaNum(c.extravios), seguro: fichaNum(c.seguro) },
    cont_obs: fichaTxt(f.cont_obs, 1000)
  };
}
async function acaoAdmFichaLer(b) {
  var cpf = cpf11(b.cpf);
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido' };
  var f = await fbGet(FICHA_RAIZ + '/' + cpf);
  var out = fichaLimpar(f);
  return { ok: true, cpf: cpf, existe: !!f, ficha: out, atualizado: (f && Number(f.atualizado)) || 0 };
}
async function acaoAdmFichaSalvar(b, agora, uid) {
  var cpf = cpf11(b.cpf);
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido' };
  var f = fichaLimpar(b.ficha);
  f.atualizado = agora; f.por = String(uid || '').slice(0, 80);
  var o = {}; o[cpf] = f;
  await fbPatch(FICHA_RAIZ, o);
  return { ok: true, cpf: cpf, ficha: fichaLimpar(f), atualizado: agora };
}
/* v6: texto INTERNO (Telegram do Thiago) com a ficha do cliente de um pedido. '' quando o cliente não tem nada na ficha. Nunca lança erro. */
function fichaTextoInterno(f, titulo) {
  if (!f) return '';
  var L = [];
  if (f.vip) L.push('⭐ CLIENTE VIP');
  f.alertas.forEach(function (a) { if (a.forte) L.push('⚠️ ' + a.t); });
  f.alertas.forEach(function (a) { if (!a.forte) L.push('• ' + a.t); });
  f.brindes.forEach(function (g) { if (!g.enviado) L.push('🎁 Brinde PENDENTE: ' + g.produto); });
  if (f.ocorrencias.length) L.push('📌 ' + f.ocorrencias.length + ' ocorrência(s) — última: ' + f.ocorrencias[0].t);
  if (f.obs) L.push('📝 ' + f.obs.slice(0, 300));
  if (!L.length) return '';
  return '📋 FICHA DO CLIENTE' + (titulo ? ' — ' + titulo : '') + '\n' + L.join('\n');
}
async function fichaAvisoDoPedido(pedido) {
  try {
    if (!segredo()) return '';
    var k = chave(String(pedido || '').trim().toUpperCase()); if (!k) return '';
    var lidos = await Promise.all([fbGet('vitaflow_pedidos/' + k), fbGet('vitaflow_pedidos_hdr')]);
    var l = lidos[0], hdr = (lidos[1] || []).map(function (h) { return String(h || '').trim().toUpperCase(); });
    if (!l || !l.length) return '';
    var iC = hdr.indexOf('CPF'); if (iC < 0) iC = 3; var iN = hdr.indexOf('NOME'); if (iN < 0) iN = 1;
    var cpf = cpf11(l[iC]); if (cpf.length !== 11) return '';
    var f = await fbGet(FICHA_RAIZ + '/' + cpf); if (!f) return '';
    return fichaTextoInterno(fichaLimpar(f), 'pedido ' + String(pedido).toUpperCase() + (l[iN] ? ' · ' + String(l[iN]).trim() : ''));
  } catch (e) { return ''; }
}
/* v6: pendências de TODOS os clientes (brinde prometido e não enviado, aviso de reposição não feito) + lista de VIPs */
async function acaoAdmFichaPendencias() {
  var tudo = (await fbGet(FICHA_RAIZ)) || {}, brindes = [], reposicao = [], vips = [];
  Object.keys(tudo).forEach(function (cpf) {
    var f = fichaLimpar(tudo[cpf]);
    if (f.vip) vips.push(cpf);
    f.brindes.forEach(function (g) { if (!g.enviado) brindes.push({ cpf: cpf, produto: g.produto, em: g.em, motivo: g.motivo }); });
    f.reposicao.forEach(function (r) { if (!r.feito) reposicao.push({ cpf: cpf, produto: r.produto, em: r.em }); });
  });
  return { ok: true, brindes: brindes, reposicao: reposicao, vips: vips, fichas: Object.keys(tudo).length };
}
/* v6: resumo de todas as fichas com conteúdo (o Compras mostra na hora da compra e oferece exportar os itens 🚚) */
async function acaoAdmFichaResumos() {
  var tudo = (await fbGet(FICHA_RAIZ)) || {}, out = {};
  Object.keys(tudo).forEach(function (cpf) {
    var f = fichaLimpar(tudo[cpf]);
    var r = { vip: f.vip, forn: f.alertas.filter(function (a) { return a.forn; }).map(function (a) { return a.t; }), fortes: f.alertas.filter(function (a) { return a.forte; }).map(function (a) { return a.t; }),
      outros: f.alertas.filter(function (a) { return !a.forte; }).map(function (a) { return a.t; }), brindes: f.brindes.filter(function (g) { return !g.enviado; }).map(function (g) { return g.produto; }), obs: f.obs.slice(0, 300) };
    if (r.vip || r.forn.length || r.fortes.length || r.outros.length || r.brindes.length || r.obs) out[cpf] = r;
  });
  return { ok: true, fichas: out };
}
/* v7 (05/12/2026, Thiago: "faça essa limpeza completa no banco de dados e deixe perfeito"): CPF digitado errado num pedido → o cashback daquele
   pedido ficou no CPF errado. adm_mover_cpf {de, para, testar} leva TODOS os créditos e usos de 'de' para 'para' (mesmas chaves; chave repetida
   ganha sufixo _m) e acerta o índice de telefone. testar:true só conta, não grava. 'para' tem que ser CPF válido. */
function cpfDv(c) { c = String(c || ''); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false; var s = 0, i, d; for (i = 0; i < 9; i++) s += +c[i] * (10 - i); d = (s * 10) % 11 % 10; if (d !== +c[9]) return false; s = 0; for (i = 0; i < 10; i++) s += +c[i] * (11 - i); d = (s * 10) % 11 % 10; return d === +c[10]; }
async function acaoAdmMoverCpf(b, agora, uid) {
  var de = cpf11(b.de), para = cpf11(b.para);
  if (de.length !== 11 || para.length !== 11 || de === para) return { ok: false, erro: 'cpf_invalido' };
  if (!cpfDv(para)) return { ok: false, erro: 'para_invalido' };
  var lidos = await Promise.all([fbGet(RAIZ + '/creditos/' + de), fbGet(RAIZ + '/usos/' + de), fbGet(RAIZ + '/creditos/' + para), fbGet(RAIZ + '/usos/' + para)]);
  var crDe = lidos[0] || {}, usDe = lidos[1] || {}, crPara = lidos[2] || {}, usPara = lidos[3] || {};
  var nCr = Object.keys(crDe).length, nUs = Object.keys(usDe).length;
  if (b.testar === true || (!nCr && !nUs)) return { ok: true, de: de, para: para, creditos: nCr, usos: nUs, movido: false };
  var novoCr = {}, novoUs = {}, tels = {};
  Object.keys(crDe).forEach(function (k) { var kk = crPara[k] ? k + '_m' : k; var c = crDe[k] || {}; c.movido_de = de; c.movido_em = agora; novoCr[kk] = c; var t = telChave(c.tel); if (t) tels[t] = 1; });
  Object.keys(usDe).forEach(function (k) { var kk = usPara[k] ? k + '_m' : k; var u = usDe[k] || {}; u.movido_de = de; novoUs[kk] = u; });
  if (nCr) await fbPatch(RAIZ + '/creditos/' + para, novoCr);
  if (nUs) await fbPatch(RAIZ + '/usos/' + para, novoUs);
  var apaga = {}; apaga[de] = null;
  await fbPatch(RAIZ + '/creditos', apaga);
  await fbPatch(RAIZ + '/usos', apaga);
  var ks = Object.keys(tels);
  for (var i = 0; i < ks.length; i++) { var o = {}; o[de] = null; o[para] = true; try { await fbPatch(RAIZ + '/tel/' + ks[i], o); } catch (e) {} }
  try { await fbPatch(RAIZ + '/log_mover/' + agora + '_' + sufixo(), { de: de, para: para, creditos: nCr, usos: nUs, por: String(uid || '').slice(0, 80), em: agora }); } catch (e) {}
  return { ok: true, de: de, para: para, creditos: nCr, usos: nUs, movido: true };
}
/* ---------- v5: crédito manual e baixa manual (admin) ---------- */
function sufixo() { return crypto.randomBytes(2).toString('hex'); }   /* dois lançamentos no mesmo milissegundo não se sobrepõem */
async function acaoAdmCredito(b, agora, uid) {
  var cpf = cpf11(b.cpf);
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido' };
  var valor = Math.round(Number(b.valor) || 0);
  if (valor <= 0 || valor > CRED_MAX) return { ok: false, erro: 'valor_invalido' };
  var motivo = String(b.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!motivo) return { ok: false, erro: 'falta_motivo' };
  var cr = (await fbGet(RAIZ + '/creditos/' + cpf)) || {};
  /* e-mail/telefone: os informados; sem eles, os do crédito mais novo do CPF (é por eles que o cliente prova que o saldo é dele) */
  var email = normEmail(b.email), tel = soDig(b.telefone), nome = String(b.nome || '').replace(/\s+/g, ' ').trim().slice(0, 80), ult = -1;
  Object.keys(cr).forEach(function (k) {
    var c = cr[k] || {}, em = Number(c.em) || 0;
    if (em < ult) return;
    if (c.email || c.tel || c.nome) { ult = em; if (!b.email && c.email) email = normEmail(c.email); if (!b.telefone && c.tel) tel = soDig(c.tel); if (!b.nome && c.nome) nome = String(c.nome); }
  });
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, erro: 'email_invalido' };
  if (tel && !telChave(tel)) return { ok: false, erro: 'telefone_invalido' };
  if (!email && !tel) return { ok: false, erro: 'falta_contato' };
  var k = 'CRED_' + agora + '_' + sufixo(), mud = {};
  mud['creditos/' + cpf + '/' + k] = { pedido: 'crédito VitaFlow', tipo: 'credito', valor: valor, em: agora, expira: CRED_EXPIRA, email: email, tel: tel,
    nome: nome, motivo: motivo, admin: String(uid || ''), criado: agora, cancelado: false };
  var tk = telChave(tel);
  if (tk) mud['tel/' + tk + '/' + cpf] = true;   /* a Athena acha o cliente pelo WhatsApp */
  await fbPatch(RAIZ, mud);
  var r = await acaoAdmConsultar({ cpf: cpf }, agora);
  r.feito = { tipo: 'credito', chave: k, valor: valor };
  return r;
}
async function acaoAdmCreditoCancelar(b, agora, uid) {
  var cpf = cpf11(b.cpf), k = String(b.chave || '');
  if (cpf.length !== 11 || !/^CRED_\d{10,16}_[a-z0-9]{4}$/.test(k)) return { ok: false, erro: 'dados_invalidos' };
  var c = await fbGet(RAIZ + '/creditos/' + cpf + '/' + k);
  if (!c || c.tipo !== 'credito') return { ok: false, erro: 'nao_encontrado' };
  if (!c.cancelado) await fbPatch(RAIZ + '/creditos/' + cpf + '/' + k, { cancelado: true, cancelado_em: agora, cancelado_por: String(uid || '') });
  var r = await acaoAdmConsultar({ cpf: cpf }, agora);
  r.feito = { tipo: 'credito_cancelado', chave: k };
  return r;
}
async function acaoAdmBaixa(b, agora, uid) {
  var cpf = cpf11(b.cpf);
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido' };
  var cr = (await fbGet(RAIZ + '/creditos/' + cpf)) || {};
  var usos = (await fbGet(RAIZ + '/usos/' + cpf)) || {};
  var calc = cbCalcular(cr, semReservasPresas(usos, agora), agora);
  var temValor = !(b.valor === undefined || b.valor === null || b.valor === '');
  var pedir = temValor ? Math.round(Number(b.valor) || 0) : (calc.saldo - fixoDe(calc));   /* sem valor = só o cashback (o crédito manual fica) */
  if (temValor && pedir <= 0) return { ok: false, erro: 'valor_invalido' };
  var valor = Math.max(0, Math.min(pedir, calc.saldo));
  var k = 'BAIXA_' + agora + '_' + sufixo();
  if (valor > 0) {
    var m = {};
    m[k] = { pedido: 'venda manual', valor: valor, em: agora, status: 'usado', canal: 'manual', motivo: String(b.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 140), admin: String(uid || '') };
    await fbPatch(RAIZ + '/usos/' + cpf, m);
  }
  var r = await acaoAdmConsultar({ cpf: cpf }, agora);
  r.feito = { tipo: 'baixa', chave: valor > 0 ? k : '', valor: valor };
  return r;
}
async function acaoAdmReservar(b, agora, uid) {
  var cfg = await config();
  if (!cfg.ativo) return { ok: false, erro: 'desligado', valor: 0 };
  var cpf = cpf11(b.cpf), pedido = String(b.pedido || '').trim().toUpperCase();
  if (cpf.length !== 11) return { ok: false, erro: 'cpf_invalido', valor: 0 };
  if (!pedidoValido(pedido)) return { ok: false, erro: 'pedido_invalido', valor: 0 };
  var pedir = Math.round(Number(b.valor) || 0);
  if (pedir <= 0) return { ok: false, erro: 'valor_invalido', valor: 0 };
  var cr = (await fbGet(RAIZ + '/creditos/' + cpf)) || {};
  var usos = (await fbGet(RAIZ + '/usos/' + cpf)) || {};
  var k = chave(pedido);
  if (usos[k] && (usos[k].status === 'reservado' || usos[k].status === 'usado')) return { ok: true, valor: Number(usos[k].valor) || 0, ja: true };
  var mud = {};
  Object.keys(usos).forEach(function (x) {   /* v4: pedido novo solta as reservas presas (> 20 min) deste CPF, igual ao 'reservar' */
    var u = usos[x];
    if (!u || u.status !== 'reservado' || x === k || (agora - (Number(u.em) || 0)) <= RESERVA_TROCA_MS) return;
    mud[x + '/status'] = 'liberado'; mud[x + '/motivo'] = 'nova_reserva'; mud[x + '/atualizado'] = agora;
    usos[x] = Object.assign({}, u, { status: 'liberado' });
  });
  var calc = cbCalcular(cr, usos, agora);
  var valor = Math.min(pedir, calc.saldo);
  if (valor > 0) mud[k] = { pedido: pedido, valor: valor, em: agora, status: 'reservado', canal: 'orcamento', admin: uid };
  if (Object.keys(mud).length) await fbPatch(RAIZ + '/usos/' + cpf, mud);
  return { ok: true, valor: valor, saldo: calc.saldo };
}
async function acaoAdmLiberar(b, agora) {
  var cpf = cpf11(b.cpf), pedido = String(b.pedido || '').trim().toUpperCase();
  if (cpf.length !== 11 || !pedidoValido(pedido)) return { ok: false, erro: 'dados_invalidos' };
  var usos = (await fbGet(RAIZ + '/usos/' + cpf)) || {};
  var k = chave(pedido);
  if (usos[k] && usos[k].status === 'reservado') {
    var m = {}; m[k + '/status'] = 'liberado'; m[k + '/motivo'] = 'orcamento'; m[k + '/atualizado'] = agora;
    await fbPatch(RAIZ + '/usos/' + cpf, m);
  }
  return { ok: true };
}

/* Minha Conta (conta-cliente.js): resumo dos CPFs da conta — a conta já foi autenticada lá (sessão) */
async function resumoConta(cpfs, agora, admin) {   /* v5: 'admin' = quem pede é o Orçamento (o MOTIVO do crédito é anotação interna: nunca vai para a Minha Conta) */
  var cfg = await config();
  var out = { ativo: cfg.ativo, pct: cfg.pct, dias: cfg.dias, saldo: 0, credito_fixo: 0, lotes: [], historico: [] };   /* v5: + credito_fixo */
  var lidos = await Promise.all((cpfs || []).slice(0, 3).map(async function (c) {
    try { return { cr: (await fbGet(RAIZ + '/creditos/' + c)) || {}, us: (await fbGet(RAIZ + '/usos/' + c)) || {} }; }
    catch (e) { return { cr: {}, us: {} }; }
  }));
  lidos.forEach(function (x) {
    var calc = cbCalcular(x.cr, semReservasPresas(x.us, agora), agora);   /* v4 */
    out.saldo += calc.saldo;
    out.credito_fixo += fixoDe(calc);   /* v5: o que não vence não entra em 'lotes' (as telas escrevem "vence em …") */
    calc.lotes.forEach(function (l) { if (!ehFixo(l.expira)) out.lotes.push({ valor: l.valor, expira: l.expira, validade: ddmmaaaa(l.expira) }); });
    Object.keys(x.cr).forEach(function (k) {
      var c = x.cr[k] || {};
      var fx = c.tipo === 'credito' || ehFixo(c.expira);   /* v5: crédito manual — tipo continua 'ganho' para as telas antigas; 'manual' e 'motivo' para as novas */
      out.historico.push({ tipo: 'ganho', manual: fx, motivo: (fx && admin) ? String(c.motivo || '') : '', pedido: String(c.pedido || k), valor: Number(c.valor) || 0, ts: Number(c.em) || 0, data: ddmmaaaa(c.em),
        validade: fx ? '' : ddmmaaaa(c.expira), situacao: c.cancelado ? 'cancelado' : ((Number(c.expira) || 0) <= agora ? 'vencido' : 'ativo') });
    });
    Object.keys(x.us).forEach(function (k) {
      var u = x.us[k] || {};
      if (u.status !== 'usado') return;
      out.historico.push({ tipo: 'uso', manual: u.canal === 'manual', pedido: String(u.pedido || k), valor: Number(u.valor) || 0, ts: Number(u.em) || 0, data: ddmmaaaa(u.em) });
    });
  });
  out.lotes.sort(function (a, b) { return a.expira - b.expira; });
  out.historico.sort(function (a, b) { return b.ts - a.ts; });
  out.historico = out.historico.slice(0, 30).map(function (h) { delete h.ts; return h; });
  out.validade_proxima = out.lotes.length ? out.lotes[0].validade : '';
  return out;
}

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') return resp(204, {});
  if (event.httpMethod !== 'POST') return resp(405, { ok: false, erro: 'metodo' });
  if (!segredo()) return resp(500, { ok: false, erro: 'config' });
  var b = {};
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return resp(400, { ok: false, erro: 'json' }); }
  var agora = Date.now();
  try {
    if (b.acao === 'saldo') return resp(200, await acaoSaldo(b, agora));
    if (b.acao === 'reservar') return resp(200, await acaoReservar(b, agora));
    if (b.acao === 'liberar') return resp(200, await acaoLiberar(b, agora));
    if (b.acao === 'adm_consultar' || b.acao === 'adm_reservar' || b.acao === 'adm_liberar' || b.acao === 'adm_credito' || b.acao === 'adm_credito_cancelar' || b.acao === 'adm_baixa' || b.acao === 'adm_ficha_ler' || b.acao === 'adm_ficha_salvar' || b.acao === 'adm_ficha_pendencias' || b.acao === 'adm_ficha_resumos' || b.acao === 'adm_mover_cpf') {
      var uid = b.tokenPainel ? (function (e) { return e ? 'painel:' + e : null; })(await conferirPainel(b.tokenPainel, b.apikey)) : await conferirAdmin(b.idToken);   /* v3: painel único ou Firebase Auth */
      if (!uid) return resp(200, { ok: false, erro: 'nao_admin' });
      if (b.acao === 'adm_consultar') return resp(200, await acaoAdmConsultar(b, agora));
      if (b.acao === 'adm_reservar') return resp(200, await acaoAdmReservar(b, agora, uid));
      if (b.acao === 'adm_credito') return resp(200, await acaoAdmCredito(b, agora, uid));                    /* v5 */
      if (b.acao === 'adm_credito_cancelar') return resp(200, await acaoAdmCreditoCancelar(b, agora, uid));  /* v5 */
      if (b.acao === 'adm_baixa') return resp(200, await acaoAdmBaixa(b, agora, uid));                        /* v5 */
      if (b.acao === 'adm_ficha_ler') return resp(200, await acaoAdmFichaLer(b));                              /* v6 */
      if (b.acao === 'adm_ficha_salvar') return resp(200, await acaoAdmFichaSalvar(b, agora, uid));           /* v6 */
      if (b.acao === 'adm_ficha_pendencias') return resp(200, await acaoAdmFichaPendencias());                /* v6 */
      if (b.acao === 'adm_ficha_resumos') return resp(200, await acaoAdmFichaResumos());                      /* v6 */
      if (b.acao === 'adm_mover_cpf') return resp(200, await acaoAdmMoverCpf(b, agora, uid));                  /* v7 */
      return resp(200, await acaoAdmLiberar(b, agora));
    }
    return resp(400, { ok: false, erro: 'acao' });
  } catch (e) {
    console.error('[cashback] ' + e.message);
    return resp(200, { ok: false, erro: 'falha', saldo: 0, valor: 0 });
  }
};
/* Athena (botconversa.js, mesmo site): chama direto, sem HTTP. Nunca lança erro. */
async function libSaldo(b) { try { if (!segredo()) return { ok: false, saldo: 0 }; return await acaoSaldo(b || {}, Date.now()); } catch (e) { console.error('[cashback] lib saldo: ' + e.message); return { ok: false, saldo: 0 }; } }
async function libReservar(b) { try { if (!segredo()) return { ok: false, valor: 0 }; return await acaoReservar(b || {}, Date.now()); } catch (e) { console.error('[cashback] lib reservar: ' + e.message); return { ok: false, valor: 0 }; } }
exports.lib = { fichaAvisoDoPedido: fichaAvisoDoPedido, fichaTextoInterno: fichaTextoInterno, fichaLer: async function (cpf) { try { var c = cpf11(cpf); if (c.length !== 11 || !segredo()) return null; var f = await fbGet(FICHA_RAIZ + '/' + c); return f ? fichaLimpar(f) : null; } catch (e) { return null; } }, cbCalcular: cbCalcular, resumoConta: resumoConta, telChave: telChave, saldo: libSaldo, reservar: libReservar, CRED_EXPIRA: CRED_EXPIRA };
