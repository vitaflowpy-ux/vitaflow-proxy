/* atendimento-entrada.js — ENTRADA do robô de atendimento do número da VitaFlow (11) 91133-8515  ·  v1.1  ·  04/12/2026
   v1.1 (04/12, Thiago: gravar áudio normal e ele sair em outra voz, marcando a conversa "no próprio whatsapp"): o que o DONO escreve ou
   grava no grupo de bastidor (nome em vitaflow_sync/atendimento/voz/config.grupo, padrão "Voz") vai para vitaflow_sync/atendimento/voz/fila.
   Quem lê é o serviço voz.py do servidor. Mensagem de OUTRA pessoa nesse grupo, e qualquer outro grupo, continuam ignorados. Vale em
   qualquer modo do robô (a troca de voz não depende do Michel). O resto é igual à v1 (03/12/2026).
   Thiago (03/12): robô respondendo no número da VitaFlow "como se fosse eu"; primeiro em modo SÓ LENDO (sombra).
   Esta função é o webhook da instância Z-API desse número ("Ao receber" + "Notificar as enviadas por mim").
   NESTA VERSÃO ELA NUNCA ENVIA NADA A NINGUÉM: só põe na fila vitaflow_sync/atendimento/fila o que o cliente mandou e o que o dono
   respondeu à mão (para o robô comparar a resposta dele com a do dono). Quem lê a fila é o serviço do servidor (atendente.py).

   O QUE ENTRA NA FILA
     - mensagem do cliente (texto, áudio, foto, vídeo, documento) ..................... { eu: false }
     - mensagem que o dono mandou pelo celular/WhatsApp Web (fromMe, não fromApi) ...... { eu: true }
     - mensagem que o próprio robô mandar no futuro (fromApi) .......................... ignorada
   NÃO ENTRA: grupo (fora o de bastidor da voz, só o que o dono manda), canal, status, lista de transmissão, edição, modo "desligado", instância diferente da configurada.

   CONFIG (Firebase vitaflow_sync/atendimento/config): { modo: 'desligado' | 'sombra' | 'teste' | 'ligado', pausado: true|false }
     Sem config = 'desligado' (nada entra na fila). O painel grava ali.

   Variáveis (Netlify · vitaflow-proxy):
     ATD_ZAPI_INSTANCE   id da instância Z-API do número da VitaFlow (NOVA). Sem ela a função não aceita nada.
     FIREBASE_SECRET     (já existe)
   GET = "atendimento-entrada v1 ok" (sem dado nenhum). */
var VERSAO = 'v1.1';
var FB = 'https://pricehub-f0236-default-rtdb.firebaseio.com';
var FB_SECRET = process.env.FIREBASE_SECRET || '';
var INSTANCIA = process.env.ATD_ZAPI_INSTANCE || '';
var RAIZ = 'vitaflow_sync/atendimento';

function soDigitos(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
function chaveFb(s) { return String(s || '').replace(/[.#$\[\]\/@]/g, '_'); }
function chaveLid(body) {
  var c = String((body && body.chatLid) || '');
  if (!/@lid$/i.test(c)) { var p = String((body && body.phone) || ''); c = /@lid$/i.test(p) ? p : ''; }
  return (c && soDigitos(c)) ? chaveFb(c) : '';
}
function fbUrl(caminho) { return FB + '/' + caminho + '.json' + (FB_SECRET ? '?auth=' + encodeURIComponent(FB_SECRET) : ''); }
async function fetchT(url, opts, ms) {
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, ms || 6000);
  try { return await fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal })); }
  finally { clearTimeout(t); }
}
async function fbGet(caminho) {
  try { var r = await fetchT(fbUrl(caminho), {}, 5000); if (!r.ok) return undefined; return await r.json(); }
  catch (e) { return undefined; }                       /* undefined = não deu para ler (diferente de null = não existe) */
}
async function fbPut(caminho, valor) {
  try {
    var r = await fetchT(fbUrl(caminho), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(valor) }, 5000);
    return r.ok;
  } catch (e) { return false; }
}
function tipoDaMensagem(body) {
  if (body.text && body.text.message) return { tipo: 'texto', texto: String(body.text.message).trim() };
  if (body.audio) return { tipo: 'audio', texto: '', url: body.audio.audioUrl || '' };
  if (body.video) return { tipo: 'video', texto: String(body.video.caption || ''), url: body.video.videoUrl || '' };
  if (body.image) return { tipo: 'imagem', texto: String(body.image.caption || ''), url: body.image.imageUrl || '' };
  if (body.document) return { tipo: 'documento', texto: String(body.document.caption || body.document.fileName || ''), url: body.document.documentUrl || '' };
  return { tipo: 'outro', texto: '' };
}
function normNome(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
/* v1.1: o grupo é o de bastidor? Pelo id gravado no painel (config.grupo_id) ou pelo nome (config.grupo, padrão "Voz") */
function grupoDaVoz(c, cfgVoz) {
  var id = cfgVoz && String(cfgVoz.grupo_id || '');
  if (id) return id === c.item.grupo;
  return normNome(c.nomeGrupo) === normNome((cfgVoz && cfgVoz.grupo) || 'Voz');
}
function modoDe(cfg) {
  var m = cfg && String(cfg.modo || '');
  return (m === 'sombra' || m === 'teste' || m === 'ligado') ? m : 'desligado';
}
/* decide o que fazer com um corpo do webhook. Puro (para teste). Devolve { ok:false, motivo } ou { ok:true, item, k, lidK } */
function classificar(body, instancia, agora) {
  if (!instancia) return { ok: false, motivo: 'sem instancia configurada' };
  if (!body || typeof body !== 'object') return { ok: false, motivo: 'json invalido' };
  if (String(body.instanceId || '') !== String(instancia)) return { ok: false, motivo: 'outra instancia' };
  if (body.type && body.type !== 'ReceivedCallback') return { ok: false, motivo: 'tipo ' + body.type };
  if (body.isNewsletter || body.isStatusReply || body.broadcast) return { ok: false, motivo: 'ignorado' };
  if (body.isGroup || String(body.phone || '').indexOf('-group') >= 0) {            /* v1.1: grupo só serve para a troca de voz, e só o que o dono manda */
    if (!body.fromMe || body.fromApi === true || body.isEdit) return { ok: false, motivo: 'ignorado' };
    var mv = tipoDaMensagem(body), gid = String(body.phone || '');
    if (!gid || (mv.tipo !== 'texto' && mv.tipo !== 'audio')) return { ok: false, motivo: 'ignorado' };
    var sv = chaveFb(String(body.messageId || '')).replace(/[^A-Za-z0-9_-]/g, '').slice(-8) || String(Math.floor(Math.random() * 1e6));
    return { ok: true, voz: true, nomeGrupo: String(body.chatName || ''), chave: agora + '_' + sv,
      item: { t: agora, grupo: gid, mid: String(body.messageId || ''), tipo: mv.tipo, texto: String(mv.texto || '').slice(0, 300), url: mv.url || '' } };
  }
  if (body.isEdit) return { ok: false, motivo: 'edicao' };
  var phone = String(body.phone || '');
  if (!phone || phone.indexOf('-group') >= 0) return { ok: false, motivo: 'sem telefone' };
  if (body.fromMe && body.fromApi === true) return { ok: false, motivo: 'do proprio robo' };
  var m = tipoDaMensagem(body);
  if (m.tipo === 'outro') return { ok: false, motivo: 'tipo de mensagem sem conteudo' };
  var lidK = chaveLid(body), k = chaveFb(phone);
  var sufixo = chaveFb(String(body.messageId || '')).slice(-8) || String(Math.floor(Math.random() * 1e6));
  return { ok: true, k: k, lidK: lidK, soLid: !!(lidK && k === lidK), chave: agora + '_' + k + '_' + sufixo,
    item: { t: agora, k: k, telefone: phone, lid: lidK || '', mid: String(body.messageId || ''), eu: !!body.fromMe,
      nome: body.fromMe ? '' : String(body.senderName || body.chatName || '').slice(0, 80),
      tipo: m.tipo, texto: String(m.texto || '').slice(0, 4000), url: m.url || '' } };
}
exports._teste = { grupoDaVoz: grupoDaVoz, classificar: classificar, modoDe: modoDe, tipoDaMensagem: tipoDaMensagem, chaveLid: chaveLid };
exports.handler = async function (event) {
  var resp = function (code, txt) { return { statusCode: code, body: txt }; };
  if (event.httpMethod !== 'POST') return resp(200, 'atendimento-entrada ' + VERSAO + ' ok');
  var body; try { body = JSON.parse(event.body || '{}'); } catch (e) { return resp(200, 'json invalido'); }
  var c = classificar(body, INSTANCIA, Date.now());
  if (!c.ok) return resp(200, c.motivo);
  if (c.voz) {
    var cfgVoz = await fbGet(RAIZ + '/voz/config');
    if (cfgVoz === undefined) return resp(200, 'nao li a config da voz — nada entrou');
    if (!grupoDaVoz(c, cfgVoz)) return resp(200, 'ignorado');
    var okV = await fbPut(RAIZ + '/voz/fila/' + c.chave, c.item);
    if (!okV) console.error('[atendimento-entrada] nao gravei na fila da voz');
    return resp(200, okV ? 'voz na fila' : 'falhou a fila da voz');
  }
  var cfg = await fbGet(RAIZ + '/config');
  if (cfg === undefined) return resp(200, 'nao li a config — nada entrou');
  if (modoDe(cfg) === 'desligado') return resp(200, 'desligado');
  /* a mensagem do dono pelo celular às vezes chega só com o identificador novo da conversa ("…@lid"): acha o telefone de verdade */
  if (c.item.eu && c.soLid) {
    var mapa = await fbGet(RAIZ + '/lid/' + c.lidK);
    if (mapa && mapa.k && mapa.telefone) { c.item.k = String(mapa.k); c.item.telefone = String(mapa.telefone); c.chave = c.chave.replace('_' + c.k + '_', '_' + c.item.k + '_'); }
  } else if (!c.item.eu && c.lidK && !c.soLid) {
    await fbPut(RAIZ + '/lid/' + c.lidK, { k: c.k, telefone: c.item.telefone, t: c.item.t });
  }
  var ok = await fbPut(RAIZ + '/fila/' + c.chave, c.item);
  if (!ok) console.error('[atendimento-entrada] nao gravei na fila');
  return resp(200, ok ? 'na fila' : 'falhou a fila');
};
