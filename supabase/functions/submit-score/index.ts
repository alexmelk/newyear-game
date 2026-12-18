// submit-score v3.0: БЕЗ отказов — приём результата всегда.
// Все античит-проверки превращены в вычисление флага suspicious: раунд, seed,
// сумма событий, хиты, время, плотность очков — ничего не отклоняется, всё лишь
// помечает запись для модерации в #/admin (плюс там же ▶-просмотр реплея).
// Гарантии только технические: разбор payload, потолок размера реплея, санитайз имени.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const rest = (path: string, init: RequestInit = {}) =>
  fetch(SB_URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: SB_KEY,
      Authorization: "Bearer " + SB_KEY,
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
  });

function cleanName(raw: unknown): string {
  let s = String(raw ?? "");
  s = s.replace(/[<>"'`{}\\|@#$%^&*()\[\]=+;:~?\/]/g, "");
  s = s.replace(/[\u0000-\u0020]+/g, " ").trim().slice(0, 24);
  return s.length > 0 ? s : "Аноним";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json();
    const name = cleanName(body.name);
    const score = Math.max(0, Math.min(1000000, Math.floor(Number(body.score)) || 0));
    const time = Number(body.time) || 0;
    const roundId = String(body.roundId ?? "");
    const replayStr = String(body.replay ?? "");
    const cidRaw = String(body.cid ?? "");
    const cid = /^[0-9a-zA-Z-]{10,40}$/.test(cidRaw) ? cidRaw : null;

    // единственные «технические» рамки (не про честность):
    if (replayStr.length > 400000) return json({ error: "replay too large" }, 413);

    let suspicious = false;

    // --- раунд: сверяем, но НЕ отказываем ---
    let round: any = null;
    if (/^[0-9a-f-]{36}$/i.test(roundId)) {
      const rr = await rest("rounds?select=seed,started_at,used&id=eq." + roundId);
      if (rr.ok) {
        const rs = await rr.json();
        if (Array.isArray(rs) && rs.length) round = rs[0];
      }
    }
    if (!round) suspicious = true;                       // нет раунда / не читается
    else if (round.used) suspicious = true;              // повторное использование

    // --- replay: считаем метрики для флага, но любые неувязки — не отказ ---
    let rp: any = null;
    try { rp = JSON.parse(replayStr); } catch { /* ниже флаг */ }
    let dur = 0;
    if (!rp || typeof rp !== "object" || !Array.isArray(rp.ev) || !Array.isArray(rp.inputs)) {
      suspicious = true;
    } else {
      dur = Number(rp.dur) || 0;
      let sum = 0, hits = 0, bad = 0;
      let lastT = -1;
      for (const e of rp.ev) {
        const t = Number(e[0]);
        if (!(t >= lastT - 0.01)) bad++;
        lastT = t;
        if (e[1] === "g") sum += 10;
        else if (e[1] === "b") sum += 50;
        else if (e[1] === "h") hits++;
      }
      if (sum !== score) suspicious = true;
      if (hits < 3 || hits > 100) suspicious = true;
      if (bad > 0) suspicious = true;
      if (rp.seed !== undefined && round && (rp.seed >>> 0) !== (round.seed >>> 0)) suspicious = true;
      if (Math.abs(dur - time) > 5) suspicious = true;
      if (round) {
        const elapsed = (Date.now() - new Date(round.started_at).getTime()) / 1000;
        if (dur > elapsed + 30 || elapsed > 7200) suspicious = true;
      }
      if (score / Math.max(1, dur) > 35) suspicious = true;
      if (score > Math.min(60000, Math.floor(time) * 60 + 200)) suspicious = true;
    }

    // --- анти-спам только от явной метели (не трогает живых игроков) ---
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const recent = await rest("scores?select=id&name=eq." + encodeURIComponent(name) + "&created_at=gte." + since + "&limit=30");
    if (recent.ok) {
      const rows = await recent.json();
      if (Array.isArray(rows) && rows.length >= 20) return json({ error: "too many requests" }, 429);
    }

    const ins = await rest("scores?columns=name,score,date,created_at,replay,replay_bytes,hidden,suspicious,round_id,client_id", {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify([{
        name, score,
        date: new Date().toISOString().slice(0, 10),
        created_at: new Date().toISOString(),
        replay: replayStr,
        replay_bytes: replayStr.length,
        hidden: false,
        suspicious,
        round_id: roundId || null,
        client_id: cid,
      }]),
    });
    if (!ins.ok) return json({ error: "insert failed", detail: (await ins.text()).slice(0, 200) }, 500);

    if (round && !round.used) {
      await rest("rounds?id=eq." + roundId, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ used: true }),
      });
    }

    const top = await rest("scores?select=id,name,score,date,client_id&hidden=eq.false&order=score.desc&limit=100");
    return json(top.ok ? await top.json() : []);
  } catch {
    return json({ error: "invalid request" }, 400);
  }
});
