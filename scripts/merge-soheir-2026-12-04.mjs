// م.سهير محروس, merged into one account on 2026-12-04 at the admin's request.
// The merge of 2026-10-06 (merge-soheir-2026-10-06.mjs) was never applied, and
// a third row appeared when she was added from the staff list. All on one number:
//   84061dd9  «سهير محروس»          2026-08-26  01117935985  KEEP — most history,
//             المسار الرابع
//   8c760d89  «م سهير محروس»        2026-09-21  +20…         المسار الخامس, history
//   b4aee5cd  «م.سهير محروس»        2026-10-18  01117935985  المسار الثاني, staff link
//   4290dbdd  «Sohir mahrous taalab» 2026-09-21  +20…         empty
// Staff account 8bd53406 (phone 01117935985, her password) is the one login.
//
// Nothing is dropped:
//   1. Friday and أذكار rows for a day the kept row already has are folded into
//      the kept row (highest count, earliest done time), then the copy goes;
//   2. every other row moves to the kept row as it is: places (with their day
//      reports), attendance, quiz attempts, …;
//   3. the staff link moves to the kept row;
//   4. the emptied rows are deleted, each only once nothing points at it.
// A JSON backup of every touched row is written first, outside the repo.
//
//   node scripts/merge-soheir-2026-12-04.mjs          # dry run
//   node scripts/merge-soheir-2026-12-04.mjs --apply  # write
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
  .filter(l => l && !l.startsWith('#') && l.includes('='))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const SOHBAH = '1bbbeae7-9479-48a0-a67f-6075ffb8ad10';
const APPLY = process.argv.includes('--apply');

const KEEP = '84061dd9-821a-4e2e-ba04-020b16f7bb7e';
const DROP = [
  '8c760d89-f5ac-4dd7-a69d-71e9efba2e54',
  'b4aee5cd-3bd5-44b6-b519-065ae1f4566e',
  '4290dbdd-7fbb-45b9-8071-09e40584cb32',
];
const TEACHER = '8bd53406-048a-49a0-92ae-14216b90c958';
const PHONE9 = '117935985';

const STUDENT_REFS = [
  ['attendance_records', 'student_id'], ['quiz_attempts', 'student_id'],
  ['student_unit_progress', 'student_id'], ['recitation_logs', 'student_id'],
  ['track_enrollments', 'student_id'], ['track_recitations', 'student_id'],
  ['track_recitations', 'listener_student_id'], ['track_alerts', 'student_id'],
  ['track_day_reports', 'student_id'], ['track_excuse_requests', 'student_id'],
  ['friday_challenge_entries', 'student_id'], ['dhikr_challenge_counts', 'student_id'],
  ['homework_submissions', 'student_id'], ['homework_progress', 'student_id'],
];

const stop = msg => { console.log(`STOP: ${msg}`); process.exit(1); };
const tableMissing = e => /does not exist|Could not find the table/i.test(e?.message ?? '');
const short = id => id.slice(0, 8);
async function count(table, col, id) {
  const { count: n, error } = await db.from(table).select('*', { count: 'exact', head: true }).eq(col, id);
  if (error && tableMissing(error)) return 0;
  if (error) stop(`${table}.${col}: ${error.message}`);
  return n ?? 0;
}
async function refs(id) {
  const out = {};
  for (const [t, c] of STUDENT_REFS) { const n = await count(t, c, id); if (n) out[`${t}.${c}`] = n; }
  return out;
}
const total = o => Object.values(o).reduce((a, b) => a + b, 0);
async function must(label, query) {
  const { data, error } = await query;
  if (error) stop(`${label}: ${error.message}`);
  console.log(`ok  ${label}`);
  return data;
}
const earliest = (a, b) => (!a ? b : !b ? a : (a < b ? a : b));
const latest = (a, b) => (!a ? b : !b ? a : (a > b ? a : b));

// --- check --------------------------------------------------------------------

const ALL = [KEEP, ...DROP];
const { data: rows, error: sErr } = await db.from('students').select('*').in('id', ALL);
if (sErr) stop(sErr.message);
for (const id of ALL) {
  const r = rows.find(x => x.id === id);
  if (!r) stop(`${short(id)} is gone — already merged?`);
  if (r.academy_id !== SOHBAH) stop(`${short(id)} is not in صحبة`);
  if (!r.phone_key.endsWith(PHONE9)) stop(`${short(id)} is on another number`);
  if (r.teacher_id && r.teacher_id !== TEACHER) stop(`${short(id)} is linked to another staff account`);
}
const { data: teacher, error: tErr } = await db.from('teachers').select('*').eq('id', TEACHER).single();
if (tErr) stop(tErr.message);
if (teacher.academy_id !== SOHBAH || !teacher.phone_key.endsWith(PHONE9)) stop('staff account does not match');

const before = {};
for (const id of ALL) before[id] = await refs(id);

const friday = await must('read Friday rows', db.from('friday_challenge_entries').select('*').in('student_id', ALL));
const dhikr = await must('read أذكار rows', db.from('dhikr_challenge_counts').select('*').in('student_id', ALL));
const places = await must('read places', db.from('track_enrollments')
  .select('*, track_cohorts(track_id, name_ar, tracks(name_ar))').in('student_id', ALL));

const keepCohorts = new Set();
for (const p of places) {
  if (keepCohorts.has(p.cohort_id)) stop(`two rows hold a place in the same دفعة (${p.track_cohorts.name_ar})`);
  keepCohorts.add(p.cohort_id);
}
const attendance = await must('read attendance', db.from('attendance_records').select('*').in('student_id', ALL));
const seen = new Set();
for (const a of attendance) {
  const k = `${a.circle_id}|${a.session_date}`;
  if (seen.has(k)) stop(`two rows have attendance in the same circle on ${a.session_date}`);
  seen.add(k);
}
const attempts = await must('read quiz attempts', db.from('quiz_attempts').select('*').in('student_id', ALL));
const seenA = new Set();
for (const a of attempts) {
  const k = `${a.quiz_id}|${a.attempt_no}`;
  if (seenA.has(k)) stop('two rows have the same quiz attempt');
  seenA.add(k);
}

// Fold plan: group by the unique key, the kept row wins the id.
function fold(list, keyOf, merge) {
  const groups = new Map();
  for (const r of list) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r]);
  const plan = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const winner = g.find(r => r.student_id === KEEP) ?? g[0];
    const losers = g.filter(r => r !== winner);
    plan.push({ winner, losers, patch: losers.reduce((acc, l) => merge(acc, l), { ...winner }) });
  }
  return plan;
}
const fridayPlan = fold(friday, r => r.friday, (a, l) => ({
  ...a,
  salawat: Math.max(a.salawat ?? 0, l.salawat ?? 0),
  kahf_pages: Math.max(a.kahf_pages ?? 0, l.kahf_pages ?? 0),
  salawat_at: earliest(a.salawat_at, l.salawat_at),
  updated_at: latest(a.updated_at, l.updated_at),
}));
const dhikrPlan = fold(dhikr, r => `${r.challenge_id}|${r.period_key}`, (a, l) => ({
  ...a,
  total: Math.max(a.total ?? 0, l.total ?? 0),
  reached_at: earliest(a.reached_at, l.reached_at),
  updated_at: latest(a.updated_at, l.updated_at),
}));

console.log('\nstaff  ', short(TEACHER), teacher.name, teacher.phone, '(sign-in stays as it is)');
for (const id of ALL) {
  const r = rows.find(x => x.id === id);
  console.log(id === KEEP ? 'keep   ' : 'drop   ', short(id), r.name, r.phone, JSON.stringify(before[id]));
}
for (const p of places) console.log(`place  ${short(p.id)} ${p.status} ${p.track_cohorts.tracks.name_ar} / ${p.track_cohorts.name_ar} (from ${short(p.student_id)})`);
console.log(`\n1. fold ${fridayPlan.length} Friday day(s) and ${dhikrPlan.length} أذكار day(s) that two rows both recorded`);
console.log('2. move every other row to', short(KEEP));
console.log('3. move the staff link to', short(KEEP));
console.log(`4. delete ${DROP.map(short).join(', ')}`);
const expected = Object.fromEntries(STUDENT_REFS.map(([t, c]) => [`${t}.${c}`, 0]));
for (const id of ALL) for (const [k, n] of Object.entries(before[id])) expected[k] += n;
const lostFriday = fridayPlan.reduce((a, p) => a + p.losers.length, 0);
const lostDhikr = dhikrPlan.reduce((a, p) => a + p.losers.length, 0);
expected['friday_challenge_entries.student_id'] -= lostFriday;
expected['dhikr_challenge_counts.student_id'] -= lostDhikr;
for (const k of Object.keys(expected)) if (!expected[k]) delete expected[k];
console.log('\nafter: ', short(KEEP), JSON.stringify(expected));
if (!APPLY) { console.log('\ndry run — pass --apply to write'); process.exit(0); }

// --- backup -------------------------------------------------------------------

const dir = path.join(os.homedir(), 'sohbah-backups');
fs.mkdirSync(dir, { recursive: true });
const backup = { students: rows, teacher, friday, dhikr, places, attendance, attempts };
for (const [t, c] of STUDENT_REFS) {
  if (['friday_challenge_entries', 'dhikr_challenge_counts', 'track_enrollments', 'attendance_records', 'quiz_attempts'].includes(t)) continue;
  const { data, error } = await db.from(t).select('*').in(c, ALL);
  if (error && !tableMissing(error)) stop(`backup ${t}: ${error.message}`);
  if (data?.length) backup[`${t}.${c}`] = data;
}
const file = path.join(dir, `merge-soheir-2026-12-04-${Date.now()}.json`);
fs.writeFileSync(file, JSON.stringify(backup, null, 1));
console.log(`backup ${file}`);

// --- write --------------------------------------------------------------------

for (const p of fridayPlan) {
  const { id, salawat, kahf_pages, salawat_at, updated_at } = p.patch;
  await must(`Friday ${p.winner.friday} keep ${short(id)}`, db.from('friday_challenge_entries')
    .update({ salawat, kahf_pages, salawat_at, updated_at }).eq('id', id));
  await must(`Friday ${p.winner.friday} drop copy`, db.from('friday_challenge_entries')
    .delete().in('id', p.losers.map(l => l.id)));
}
for (const p of dhikrPlan) {
  const { id, total: t, reached_at, updated_at } = p.patch;
  await must(`أذكار ${p.winner.period_key} keep ${short(id)}`, db.from('dhikr_challenge_counts')
    .update({ total: t, reached_at, updated_at }).eq('id', id));
  await must(`أذكار ${p.winner.period_key} drop copy`, db.from('dhikr_challenge_counts')
    .delete().in('id', p.losers.map(l => l.id)));
}

for (const [t, c] of STUDENT_REFS) {
  const { error } = await db.from(t).update({ [c]: KEEP }).in(c, DROP);
  if (error && tableMissing(error)) continue;
  if (error) stop(`move ${t}.${c}: ${error.message}`);
  console.log(`ok  move ${t}.${c}`);
}

await must('unlink old staff row', db.from('students').update({ teacher_id: null }).in('id', DROP));
await must('link kept row to staff account', db.from('students').update({ teacher_id: TEACHER }).eq('id', KEEP));

for (const id of DROP) {
  const left = await refs(id);
  if (total(left)) stop(`${short(id)} is still used, not deleting it: ${JSON.stringify(left)}`);
  await must(`delete ${short(id)}`, db.from('students').delete().eq('id', id).eq('academy_id', SOHBAH));
}

const after = await refs(KEEP);
console.log('\nmerged. kept row now:', JSON.stringify(after));
for (const k of new Set([...Object.keys(after), ...Object.keys(expected)])) {
  if ((after[k] ?? 0) !== (expected[k] ?? 0)) console.log(`WARNING ${k}: expected ${expected[k] ?? 0}, have ${after[k] ?? 0}`);
}
