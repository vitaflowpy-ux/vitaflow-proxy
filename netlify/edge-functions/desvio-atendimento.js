// VitaFlow — desvio temporário (03/12/2026). O webhook "Ao receber" da instância Z-API do Michel foi salvo com o endereço digitado errado
// (/.netlify/functios/...). Esta função de borda recebe nesse endereço e repassa, sem mexer no corpo, para a função atendimento-entrada.
// Não lê, não guarda e não envia nada além do repasse. Sai quando o endereço for corrigido no painel da Z-API.
export default async (request) => {
  if (request.method !== "POST") return new Response("ok", { status: 200 });
  const corpo = await request.text();
  const r = await fetch("https://vitaflow-proxy.netlify.app/.netlify/functions/atendimento-entrada", {
    method: "POST",
    headers: { "content-type": request.headers.get("content-type") || "application/json" },
    body: corpo,
  });
  return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
};
export const config = { path: "/.netlify/functios/atendimento-entrada" };
