"use strict";
// Диагностика сохранения: последние раунды (used? когда?), последние записи, live-версия submit-score
const fs = require("fs");
(async () => {
  const cfg = fs.readFileSync(__dirname + "/../../angular-app/src/app/core/config.ts", "utf8");
  const url = cfg.match(/SUPABASE_URL = "([^"]+)"/)[1];
  const key = (cfg.match(/SUPABASE_KEY =\s*\r?\n?\s*"([^"]+)"/) || [])[1];
  const H = { headers: { apikey: key, Authorization: "Bearer " + key } };
  const now = Date.now();
  const r1 = await (await fetch(url + "/rest/v1/rounds?select=id,started_at,used&order=started_at.desc&limit=8", H)).json();
  for (const r of r1) {
    const age = Math.round((now - new Date(r.started_at).getTime()) / 1000);
    console.log("round", r.id.slice(0, 8), "возраст", age + "с", r.used ? "ИСПОЛЬЗОВАН" : "свободен");
  }
  const r2 = await (await fetch(url + "/rest/v1/scores?select=id,name,score,suspicious,created_at&order=id.desc&limit=5", H));
  console.log("scores:", JSON.stringify(await r2.json()));
  // live-версия функции: маркеры v2.3 (нужен sbp-токен аргументом, иначе пропуск)
  const SBP = process.argv[2];
  if (SBP) {
    const body = await (await fetch("https://api.supabase.com/v1/projects/txysdosoenhgzhjsmffm/functions/submit-score/body",
      { headers: { Authorization: "Bearer " + SBP } })).text();
    console.log("deployed submit-score: sumMismatch:", body.includes("sumMismatch"), "| hits>100:", body.includes("hits > 100"), "| limit=100:", body.includes("limit=100"), "| длина", body.length);
  }
})().catch(e => { console.log("ERR", e); process.exitCode = 1; });
