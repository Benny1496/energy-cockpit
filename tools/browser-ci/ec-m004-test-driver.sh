#!/usr/bin/env bash
# EC-M004: isolated negative fixtures; no remote writes or product changes.
set -euo pipefail
: "$EVIDENCE" "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT"
original="$GITHUB_SHA"
base=44d5cb8d71ee17c95c88d09c407dae825e3f8ddb
manifest=tools/browser-ci/browser-test-manifest.json
updater=tools/browser-ci/update-manifest.mjs
page=test/stats-grid2cost.html
test "$GITHUB_ACTIONS" = true
test "$(git rev-parse HEAD)" = "$original"
test "$(git rev-parse HEAD^)" = "$base"
test -z "$(git status --porcelain)"
for f in "$updater" tools/browser-ci/update-manifest.test.mjs tools/browser-ci/browser-runner.mjs; do node --check "$f"; done
npm run build > "$EVIDENCE/build.log" 2>&1
npm run check > "$EVIDENCE/syntax.log" 2>&1
test -z "$(git status --porcelain)"
cp "$manifest" "$EVIDENCE/beta7-manifest.json"
printf '%s\n' "driver_sha=$original" "base_sha=$base" "run_id=$GITHUB_RUN_ID" "attempt=$GITHUB_RUN_ATTEMPT" > "$EVIDENCE/run-identity.txt"
commit_fixture(){
 local label="$1" file="$2"
 test "$(git rev-parse HEAD)" = "$original"
 git add -A -- "$file"
 test "$(git diff --cached --name-only)" = "$file"
 git -c user.name='EC test fixture' -c user.email='fixture@example.invalid' commit --no-gpg-sign -m "EC-M004 fixture: $label" >> "$EVIDENCE/fixtures.log"
 test "$(git rev-parse HEAD^)" = "$original"
 test "$(git diff --name-only "$original" HEAD)" = "$file"
 test -z "$(git status --porcelain)"
 printf '%s\n' "$label=$(git rev-parse HEAD)" >> "$EVIDENCE/run-identity.txt"
}
restore(){
 git checkout --detach "$original" >> "$EVIDENCE/restore.log" 2>&1
 test "$(git rev-parse HEAD)" = "$original"
 test -z "$(git status --porcelain)"
 cmp "$manifest" "$EVIDENCE/beta7-manifest.json"
}
# Early rejection helper: dry-run still exercises real Actions guards.
early(){
 local label="$1" message="$2" identity="$3" rc=0 before
 shift 3
 before="$(git status --porcelain)"
 mkdir "$EVIDENCE/$label"
 GITHUB_SHA="$identity" TMPDIR="$EVIDENCE/$label" node "$updater" --dry-run "$@" > "$EVIDENCE/$label.log" 2>&1 || rc=$?
 test "$rc" = 1
 grep -F "$message" "$EVIDENCE/$label.log"
 test -z "$(ls -A "$EVIDENCE/$label")"
 test "$(git status --porcelain)" = "$before"
 cmp "$manifest" "$EVIDENCE/beta7-manifest.json"
 printf '%s\n' "$label PASS exit=1 no_evidence no_manifest_write" >> "$EVIDENCE/early-summary.txt"
}
early unknown 'Unknown or invalid page' "$original" ec-no-such-page
early prefix 'Unknown or invalid page' "$original" stats-grid
early duplicate-page 'Duplicate page selection' "$original" stats-grid2cost stats-grid2cost.html
early unknown-option 'Unknown or duplicate option' "$original" --bogus
early duplicate-approval 'Duplicate decrease approval' "$original" stats-grid2cost --allow-decrease=stats-grid2cost --allow-decrease=stats-grid2cost
early wrong-source 'Source mismatch or dirty checkout' "$base" stats-grid2cost
CHROME=/nonexistent early override 'Unset custom browser override: CHROME' "$original" stats-grid2cost
printf '\n<!-- EC-M004 dirty fixture -->\n' >> "$page"
early dirty 'Source mismatch or dirty checkout' "$original" stats-grid2cost
git restore -- "$page"
restore
newpage=test/ec-m004-extra.html
test ! -e "$newpage"
printf '%s\n' '<!doctype html><title>unregistered fixture</title>' > "$newpage"
commit_fixture extra "$newpage"
early extra 'HTML inventory mismatch' "$(git rev-parse HEAD)" stats-grid2cost
restore
rm -- "$page"
commit_fixture removed "$page"
early removed 'HTML inventory mismatch' "$(git rev-parse HEAD)" stats-battery
restore
# Real browser cases invoke normal local write mode only inside disposable runner.
# The production Actions guard remains intact, proven by B.
browser(){
 local phase="$1" wanted="$2" message="$3" rc=0 head status_before
 shift 3
 head="$(git rev-parse HEAD)"
 status_before="$(git status --porcelain)"
 test -z "$status_before"
 mkdir "$EVIDENCE/$phase"
 cp "$manifest" "$EVIDENCE/$phase-before.json"
 env -u GITHUB_ACTIONS GITHUB_SHA="$head" TMPDIR="$EVIDENCE/$phase" node "$updater" "$@" > "$EVIDENCE/$phase.log" 2>&1 || rc=$?
 test "$rc" = "$wanted"
 grep -F "$message" "$EVIDENCE/$phase.log"
 cmp "$manifest" "$EVIDENCE/$phase-before.json"
 test "$(git rev-parse HEAD)" = "$head"
 test -z "$(git status --porcelain)"
 printf '%s\n' "$head" > "$EVIDENCE/$phase-source.txt"
}
node --input-type=module - "$page" <<'JS'
import fs from 'node:fs';import assert from 'node:assert/strict';
const p=process.argv[2],s=fs.readFileSync(p,'utf8');
const needle="==='0,30',t(e,'[data-t=\"ccC0\"]'))";
assert.equal(s.split(needle).length,3);
fs.writeFileSync(p,s.replace(needle,needle.replace('0,30','999,99')));
JS
commit_fixture assertion "$page"
browser assertion 1 'Failed or missing assertions: stats-grid2cost' stats-grid2cost
restore
node --input-type=module - "$page" <<'JS'
import fs from 'node:fs';import assert from 'node:assert/strict';
const p=process.argv[2],s=fs.readFileSync(p,'utf8'),needle="async function run(){";
assert.equal(s.split(needle).length,2);
fs.writeFileSync(p,s.replace(needle,needle+"\n  await wait(1500);\n  throw new Error('EC-M004 deliberate page error');"));
JS
commit_fixture pageerror "$page"
browser pageerror 1 'Browser or font failure: stats-grid2cost' stats-grid2cost
restore
node --input-type=module - "$manifest" <<'JS'
import fs from 'node:fs';import assert from 'node:assert/strict';
const p=process.argv[2],m=JSON.parse(fs.readFileSync(p,'utf8')),id='stats-feedhist';
const c=m.cases.find(x=>x.id===id);
assert.deepEqual([c.expectedAssertions,c.januaryAssertions],[11,9]);
c.expectedAssertions++;c.januaryAssertions++;
const g=m.shards.filter(x=>x.caseIds.includes(id)),part=m.fullParts.filter(x=>x.caseIds.includes(id));
assert.equal(g.length,1);assert.equal(part.length,1);
g[0].nominalChecks++;part[0].nominalChecks++;m.nominalChecks++;
fs.writeFileSync(p,JSON.stringify(m,null,2)+'\n');
JS
commit_fixture calendar "$manifest"
browser calendar 1 'Calendar-dependent count changed; review all variants: stats-feedhist' stats-feedhist --allow-decrease=stats-feedhist
restore
browser special 0 'Manifest already current' flow-daily
node --input-type=module - "$EVIDENCE" <<'JS'
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const e=process.argv[2],read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const expected={assertion:['stats-grid2cost'],pageerror:['stats-grid2cost'],calendar:['stats-feedhist'],special:['flow-daily-off','flow-daily-on','flow-daily-error']};
const summary={runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,earlyChecks:10,phases:{}};
assert.equal(fs.readFileSync(path.join(e,'early-summary.txt'),'utf8').trim().split('\n').length,10);
let completedAssertions=0;
for(const [phase,ids] of Object.entries(expected)){
 const dir=path.join(e,phase),names=fs.readdirSync(dir).filter(n=>n.startsWith('ec-manifest-update-'));
 assert.equal(names.length,1,phase);
 const root=path.join(dir,names[0]),r=read(path.join(root,'browser-report.json')),inv=read(path.join(root,'inventory-report.json'));
 const sha=fs.readFileSync(path.join(e,phase+'-source.txt'),'utf8').trim(),sort=a=>[...a].sort();
 assert.equal(r.sourceSha,sha);assert.equal(r.harnessSha,sha);assert.equal(r.runId,process.env.GITHUB_RUN_ID);assert.equal(r.attempt,process.env.GITHUB_RUN_ATTEMPT);
 assert.deepEqual(sort(r.selection),sort(ids));assert.deepEqual(sort(r.cases.map(c=>c.id)),sort(ids));
 assert.equal(r.expected,ids.length);assert.equal(r.fontMode,'inter');assert.equal(r.retries,0);assert.ok(!r.harnessError&&!r.cleanupError);
 assert.equal(inv.sourceSha,sha);assert.equal(inv.fontMode,'inter');assert.deepEqual(sort(inv.selected),sort(ids));
 assert.equal(inv.files.length,115);assert.equal(new Set(inv.files.map(f=>f.path)).size,115);assert.ok(inv.files.every(f=>f.ok===true));
 const log=fs.readFileSync(path.join(e,phase+'.log'),'utf8');
 for(const c of r.cases){
  assert.deepEqual(c,read(path.join(root,c.id+'-report.json')));
  if(phase!=='pageerror'){assert.deepEqual(c.pageErrors,[]);assert.deepEqual(c.requestErrors,[]);assert.equal(c.fontRegistration.status,'loaded');assert.equal(c.fontRegistration.check,true);}
 }
 if(phase==='assertion'){
  const c=r.cases[0];assert.equal(c.status,'ASSERTION_FAILURE');assert.deepEqual(c.assertions,{ok:2,failed:1});assert.equal(c.expectedAssertions,3);completedAssertions+=3;
 }else if(phase==='pageerror'){
  const c=r.cases[0];assert.equal(c.status,'PAGE_ERROR');assert.ok(c.pageErrors.some(x=>x.includes('EC-M004 deliberate page error')));
 }else if(phase==='calendar'){
  const c=r.cases[0],n=c.browserClock.month===1?9:11;
  assert.equal(c.status,'INVALID_RESULT');assert.equal(c.expectedAssertions,n+1);assert.deepEqual(c.assertions,{ok:n,failed:0});
  assert.ok(log.includes('Kalenderabhängigkeit manuell prüfen.'));assert.ok(!log.includes('zum Übernehmen:'));completedAssertions+=n;
 }else{
  for(const c of r.cases){assert.equal(c.status,'PASS');assert.equal(c.expectedAssertions,5);assert.deepEqual(c.assertions,{ok:5,failed:0});completedAssertions+=5;}
 }
 assert.equal(r.success,phase==='special');assert.equal(r.passed,phase==='special'?3:0);
 if(phase==='special'){
  const changes=read(path.join(root,'changes.json'));assert.deepEqual(changes.changes,[]);assert.equal(changes.nominalBefore,1879);assert.equal(changes.nominalAfter,1879);
  assert.ok(fs.readFileSync(path.join(root,'proposed-manifest.json')).equals(fs.readFileSync(path.join(e,'beta7-manifest.json'))));
 }else{
  assert.ok(!fs.existsSync(path.join(root,'proposed-manifest.json')));assert.ok(!fs.existsSync(path.join(root,'changes.json')));
 }
 if(phase!=='calendar')assert.ok(!log.includes('Sollzahl geändert:'));
 summary.phases[phase]={sha,selection:ids,status:r.cases.map(c=>c.status),assertions:r.cases.map(c=>c.assertions??null)};
}
assert.ok([27,29].includes(completedAssertions));
summary.completedAssertions=completedAssertions;summary.browserScenarios=6;summary.noManifestMutation=true;
fs.writeFileSync(path.join(e,'negative-summary.json'),JSON.stringify(summary,null,2)+'\n');
JS
restore
printf '%s\n' 'PASS: EC-M004 early guards, real assertion failure, page error, calendar protection and special multi-scenario control'
