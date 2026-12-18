"use strict";
// Стресс-тест serverless submit-score v3.0: приёма ВСЕГДА, отказов нет.
// 1) фантомный раунд  2) использованный раунд  3) невалидный seed  4) нормальная игра
// Каждую вставку проверяем на http 200 и потом удаляем через admin.
const fs = require("fs");
(async () => {
  const cfg = fs.readFileSync(__dirname + "/../../angular-app/src/app/core/config.ts", "utf8");
  const url = cfg.match(/SUPABASE_URL = "([^"]+)"/)[1];
  const key = (cfg.match(/SUPABASE_KEY =\s*\r?\n?\s*"([^"]+)"/) || [])[1];
  const H = { headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" } };
  const A = { ...H.headers, "x-admin-pass": "Deg-Moroz-yvw2sc" };
  const ev = [[1, "g"], [2, "g"], [2.4, "h"], [2.5, "h"], [2.6, "h"]];
  async function send(tag, { roundId, seed, name, score, time, dur, bad }) {
    const rp = bad ? "this is not json{{{" : JSON.stringify({ seed, v: 7, dur, inputs: [[0, 100]], ev });
    const r = await fetch(url + "/functions/v1/submit-score", {
      method: "POST", headers: H.headers,
      body: JSON.stringify({ name, score, time, roundId, replay: rp, cid: "stresscid00000000000000000000" }),
    });
    const t = await r.text();
    const row = await (await fetch(url + "/rest/v1/scores?select=id,suspicious&name=eq." + encodeURIComponent(name) + "&order=id.desc&limit=1", H)).json();
    console.log(tag, "-> http", r.status, "| принята:", r.status === 200, "| suspicious:", row[0] && row[0].suspicious, "|", t.slice(0, 40));
    if (row.length) {
      const d = await fetch(url + "/functions/v1/admin", { method: "POST", headers: A, body: JSON.stringify({ action: "delete", id: String(row[0].id) }) });
      console.log("   cleanup", d.status);
    }
  }
  await send("фантомный раунд     ", { roundId: "00000000-0000-4000-8000-000000000000", seed: 1, name: "СТРЕСС1", score: 20, time: 5, dur: 5 });
  await send("битый seed          ", { roundId: "00000000-0000-4000-8000-000000000000", seed: 42, name: "СТРЕСС2", score: 999, time: 5, dur: 900 });
  await send("не JSON реплей      ", { roundId: "00000000-0000-4000-8000-000000000000", seed: 1, name: "СТРЕСС3", score: 50, time: 5, dur: 5, bad: true });
  const rr = await (await fetch(url + "/functions/v1/start-round", { method: "POST", headers: H.headers, body: "{}" })).json();
  await send("нормальная игра     ", { roundId: rr.roundId, seed: rr.seed, name: "СТРЕСС4", score: 20, time: 5, dur: 5 });
  await send("тот же раунд повторно", { roundId: rr.roundId, seed: rr.seed, name: "СТРЕСС5", score: 20, time: 5, dur: 5 });
})().catch(e => { console.log("ERR", e); process.exitCode = 1; });
