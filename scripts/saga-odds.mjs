// Measures the Saga ladder: a bot preset plays the player's side against every foe with the real
// engine and bot. Used to order and tune the foes in src/engine/campaign.ts.
//   node scripts/saga-odds.mjs [games per foe] [presets] [foe ids]
//   node scripts/saga-odds.mjs 1000 normal,easy hrimgar,skuld
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ENTRY = `
import { SAGA, foeGameOptions } from './src/engine/campaign';
import { BOT_PROFILES, botDraft, botKeep, botPick, scaledProfile, seeded } from './src/engine/bot';
import { apply, newGame } from './src/engine/engine';
import { ROLLS_PER_ROUND } from './src/engine/data';
export { SAGA };
/** One fight; true when the player's side wins. */
export function fight(level, id, seed) {
  const foe = SAGA.find((f) => f.id === id);
  const rng = seeded(seed * 7919 + 13);
  for (let i = 0; i < 5; i++) rng();
  const who = [BOT_PROFILES[level], foe.profile];
  let s = newGame(['a', 'b'], foeGameOptions(foe));
  const mine = botDraft(who[0], rng);
  s = apply(s, { type: 'draft', by: 0, powers: mine }, rng);
  s = apply(s, { type: 'draft', by: 1, powers: foe.mirror ? mine : foe.runes }, rng);
  s = apply(s, { type: 'coinDone', by: 0 }, rng);
  for (let guard = 0; guard < 3000 && s.phase !== 'over'; guard++) {
    if (s.phase === 'roll') {
      const t = s.turn;
      s = apply(s, { type: 'roll', by: t }, rng);
      if (s.players[t].rolls < ROLLS_PER_ROUND) for (const i of botKeep(s, t, who[t], rng)) s = apply(s, { type: 'toggle', by: t, die: i });
      s = apply(s, { type: 'endTurn', by: t });
    } else if (s.phase === 'favor') {
      const picks = [0, 1].map((t) => botPick(s, t, who[t], rng));
      for (const t of [0, 1]) s = apply(s, { type: 'pick', by: t, pick: picks[t] });
    } else for (const t of [0, 1]) s = apply(s, { type: 'continue', by: t });
  }
  return s.winner === 0;
}`;

if (isMainThread) {
  const games = Number(process.argv[2] ?? 1000);
  const levels = (process.argv[3] ?? 'normal,easy').split(',');
  const dir = join(tmpdir(), 'runefall-sim');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `sim-${process.pid}.mjs`);
  const out = await build({ stdin: { contents: ENTRY, resolveDir: process.cwd() }, bundle: true, format: 'esm', platform: 'node', write: false });
  writeFileSync(file, out.outputFiles[0].text);
  const { SAGA } = await import(pathToFileURL(file).href);
  const only = process.argv[4]?.split(',');
  const foes = SAGA.filter((f) => !only || only.includes(f.id));
  const won = {};
  const jobs = [];
  const CHUNK = 50;
  for (const level of levels) for (const f of foes) for (let from = 0; from < games; from += CHUNK) jobs.push({ level, id: f.id, from, to: Math.min(games, from + CHUNK) });
  // slow foes first, so no worker is left with a long tail
  jobs.sort((a, b) => SAGA.find((f) => f.id === b.id).strength - SAGA.find((f) => f.id === a.id).strength);
  // half the cores: the computer stays usable
  const workers = Math.max(1, Math.floor(availableParallelism() / 2));
  await Promise.all(
    Array.from({ length: workers }, () =>
      new Promise((done, fail) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { file } });
        const next = () => {
          const j = jobs.shift();
          if (j) return w.postMessage(j);
          void w.terminate();
          done();
        };
        w.on('message', (m) => {
          if (m) won[`${m.level}:${m.id}`] = (won[`${m.level}:${m.id}`] ?? 0) + m.wins;
          next();
        });
        w.on('error', fail);
      }),
    ),
  );
  console.log(['#', 'foe', 'str', 'hp', 'tokens', ...levels].join('\t'));
  for (const f of foes)
    console.log([f.index + 1, f.id.padEnd(8), f.strength, `${f.hp[1]}${f.maxHp ? '/' + f.maxHp : ''}`, f.tokens?.join(':') ?? '-', ...levels.map((l) => ((100 * (won[`${l}:${f.id}`] ?? 0)) / games).toFixed(1))].join('\t'));
} else {
  const { fight } = await import(pathToFileURL(workerData.file).href);
  parentPort.on('message', (j) => {
    let wins = 0;
    for (let i = j.from; i < j.to; i++) if (fight(j.level, j.id, i + 1)) wins++;
    parentPort.postMessage({ ...j, wins });
  });
  parentPort.postMessage(null);
}
