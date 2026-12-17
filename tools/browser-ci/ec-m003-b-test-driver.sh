#!/usr/bin/env bash
# EC-M003-B: actual writes in disposable GitHub runner fixtures, never pushed.
set -euo pipefail
: "$EVIDENCE" "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT"
original="$GITHUB_SHA"
base=44d5cb8d71ee17c95c88d09c407dae825e3f8ddb
manifest=tools/browser-ci/browser-test-manifest.json
updater=tools/browser-ci/update-manifest.mjs
test "$GITHUB_ACTIONS" = true
test "$(git rev-parse HEAD)" = "$original"
test "$(git rev-parse HEAD^)" = "$base"
test -z "$(git status --porcelain)"
printf '%s\n' "driver_sha=$original" "base_sha=$base" "run_id=$GITHUB_RUN_ID" "attempt=$GITHUB_RUN_ATTEMPT" > "$EVIDENCE/run-identity.txt"
for f in "$updater" tools/browser-ci/update-manifest.test.mjs tools/browser-ci/browser-runner.mjs; do node --check "$f"; done
npm run build > "$EVIDENCE/build.log" 2>&1
npm run check > "$EVIDENCE/syntax.log" 2>&1
test -z "$(git status --porcelain)"
cp "$manifest" "$EVIDENCE/beta7-manifest.json"
# Independent expected snapshots, built from the committed beta.7 manifest.
# Only the explicit scenario and containing aggregate fields are modified.
node --input-type=module - "$EVIDENCE" <<'JS'
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const e=process.argv[2],read=n=>JSON.parse(fs.readFileSync(path.join(e,n),'utf8'));
const base=read('beta7-manifest.json');
const change=(m,id,old,next,group,part)=>{
 const c=m.cases.find(x=>x.id===id),g=m.shards.find(x=>x.id===group),p=m.fullParts.find(x=>x.id===part);
 assert.ok(g.caseIds.includes(id)&&p.caseIds.includes(id)&&p.group===group);
 assert.deepEqual([c.expectedAssertions,c.januaryAssertions],[old,old]);
 c.expectedAssertions=c.januaryAssertions=next;
 g.nominalChecks+=next-old;p.nominalChecks+=next-old;m.nominalChecks+=next-old;
};
const snapshot=(n,m)=>fs.writeFileSync(path.join(e,n),JSON.stringify(m,null,2)+'\n');
const sums=m=>[m.nominalChecks,...['S4','S5'].map(id=>m.shards.find(g=>g.id===id).nominalChecks),...['S4-1','S4-2','S5-1'].map(id=>m.fullParts.find(p=>p.id===id).nominalChecks)];
assert.deepEqual(sums(base),[1879,206,210,110,96,210]);
const stale=structuredClone(base);
change(stale,'stats-battery',13,8,'S4','S4-1');
change(stale,'stats-grid2',15,17,'S4','S4-2');
change(stale,'stats-grid2cost',3,4,'S5','S5-1');
assert.deepEqual(sums(stale),[1877,203,211,105,98,211]);
snapshot('expected-stale.json',stale);
const partial=structuredClone(stale);
change(partial,'stats-battery',8,13,'S4','S4-1');
change(partial,'stats-grid2',17,15,'S4','S4-2');
assert.deepEqual(sums(partial),[1880,206,211,110,96,211]);
snapshot('expected-partial.json',partial);
const final=structuredClone(partial);
change(final,'stats-grid2cost',4,3,'S5','S5-1');
assert.deepEqual(final,base);
snapshot('expected-final.json',final);
JS
cmp "$EVIDENCE/expected-final.json" "$EVIDENCE/beta7-manifest.json"
commit_fixture(){
 local label="$1" previous
 previous="$(git rev-parse HEAD)"
 test "$(git diff --name-only)" = "$manifest"
 test -z "$(git diff --cached --name-only)"
 git add -- "$manifest"
 git -c user.name='EC test fixture' -c user.email='fixture@example.invalid' commit --no-gpg-sign -m "EC-M003-B fixture: $label" > "$EVIDENCE/commit-$label.log"
 test "$(git rev-parse HEAD^)" = "$previous"
 test "$(git diff --name-only "$previous" HEAD)" = "$manifest"
 test -z "$(git status --porcelain)"
 printf '%s\n' "${label}_sha=$(git rev-parse HEAD)" "${label}_parent=$previous" >> "$EVIDENCE/run-identity.txt"
}
cp "$EVIDENCE/expected-stale.json" "$manifest"
commit_fixture stale
stale="$(git rev-parse HEAD)"
git diff "$original" "$stale" -- "$manifest" > "$EVIDENCE/stale.patch"
mkdir -p "$EVIDENCE/actions-guard" "$EVIDENCE/refused" "$EVIDENCE/approved" "$EVIDENCE/noop" "$EVIDENCE/final"
# First verify that the real Actions environment still refuses write mode.
rc=0
GITHUB_SHA="$stale" TMPDIR="$EVIDENCE/actions-guard" node "$updater" stats-battery stats-grid2 --allow-decrease=stats-grid2 > "$EVIDENCE/actions-guard.log" 2>&1 || rc=$?
test "$rc" = 1
grep -Fx 'Only dry-run is permitted in GitHub Actions' "$EVIDENCE/actions-guard.log"
test -z "$(ls -A "$EVIDENCE/actions-guard")"
cmp "$manifest" "$EVIDENCE/expected-stale.json"
test -z "$(git status --porcelain)"
# The following subprocesses simulate Flo's normal local use, in an isolated
# detached runner fixture only. No credentials, push or automated commit.
# GITHUB_ACTIONS is removed only for those subprocesses; run ID/attempt remain
# present and the checkout SHA is explicitly bound to each fixture.
run_local(){
 local phase="$1" fixture="$2"
 shift 2
 env -u GITHUB_ACTIONS GITHUB_SHA="$fixture" TMPDIR="$EVIDENCE/$phase" node "$updater" "$@" > "$EVIDENCE/$phase.log" 2>&1
}
rc=0
run_local refused "$stale" stats-battery stats-grid2 || rc=$?
test "$rc" = 1
grep -Fx 'Decrease requires --allow-decrease=stats-grid2' "$EVIDENCE/refused.log"
cmp "$manifest" "$EVIDENCE/expected-stale.json"
test "$(git rev-parse HEAD)" = "$stale"
test -z "$(git status --porcelain)"
run_local approved "$stale" stats-battery stats-grid2 --allow-decrease=stats-grid2 || { cat "$EVIDENCE/approved.log"; exit 1; }
grep -Fx 'Manifest updated. Review git diff, commit the change, then run strict CI.' "$EVIDENCE/approved.log"
cmp "$manifest" "$EVIDENCE/expected-partial.json"
test "$(git rev-parse HEAD)" = "$stale"
test "$(git status --porcelain)" = " M $manifest"
cp "$manifest" "$EVIDENCE/written-partial.json"
git diff -- "$manifest" > "$EVIDENCE/approved.patch"
# A second maintenance call needs a clean checkout, as documented.
# Only this test driver commits its temporary fixture, not the updater.
commit_fixture partial
partial="$(git rev-parse HEAD)"
before_stat="$(stat -c '%i %s %y %z %a' "$manifest")"
run_local noop "$partial" stats-battery stats-grid2 || { cat "$EVIDENCE/noop.log"; exit 1; }
grep -Fx 'Manifest already current' "$EVIDENCE/noop.log"
test "$(stat -c '%i %s %y %z %a' "$manifest")" = "$before_stat"
cmp "$manifest" "$EVIDENCE/expected-partial.json"
test "$(git rev-parse HEAD)" = "$partial"
test -z "$(git status --porcelain)"
# The excluded stats-grid2cost remains stale until explicitly selected.
run_local final "$partial" stats-grid2cost --allow-decrease=stats-grid2cost || { cat "$EVIDENCE/final.log"; exit 1; }
grep -Fx 'Manifest updated. Review git diff, commit the change, then run strict CI.' "$EVIDENCE/final.log"
cmp "$manifest" "$EVIDENCE/beta7-manifest.json"
test "$(git rev-parse HEAD)" = "$partial"
test "$(git status --porcelain)" = " M $manifest"
cp "$manifest" "$EVIDENCE/written-final.json"
# Check all four real runner reports, individual evidence, identity and counts.
node --input-type=module - "$EVIDENCE" "$original" "$stale" "$partial" <<'JS'
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const [e,driver,stale,partial]=process.argv.slice(2);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const expected={
 refused:{sha:stale,rows:[['stats-battery',8,13],['stats-grid2',17,15]],success:false},
 approved:{sha:stale,rows:[['stats-battery',8,13],['stats-grid2',17,15]],success:false,changes:[{id:'stats-battery',before:8,after:13},{id:'stats-grid2',before:17,after:15}],before:1877,after:1880,manifest:'expected-partial.json'},
 noop:{sha:partial,rows:[['stats-battery',13,13],['stats-grid2',15,15]],success:true,changes:[],before:1880,after:1880,manifest:'expected-partial.json'},
 final:{sha:partial,rows:[['stats-grid2cost',4,3]],success:false,changes:[{id:'stats-grid2cost',before:4,after:3}],before:1880,after:1879,manifest:'beta7-manifest.json'}
};
let assertions=0;
for(const [phase,x] of Object.entries(expected)){
 const dir=path.join(e,phase),names=fs.readdirSync(dir).filter(n=>n.startsWith('ec-manifest-update-'));
 assert.equal(names.length,1,phase);
 const root=path.join(dir,names[0]),r=read(path.join(root,'browser-report.json')),inv=read(path.join(root,'inventory-report.json'));
 const ids=x.rows.map(y=>y[0]).sort();
 assert.equal(r.sourceSha,x.sha);assert.equal(r.harnessSha,x.sha);
 assert.equal(r.runId,process.env.GITHUB_RUN_ID);assert.equal(r.attempt,process.env.GITHUB_RUN_ATTEMPT);
 assert.deepEqual([...r.selection].sort(),ids);assert.deepEqual(r.cases.map(c=>c.id).sort(),ids);
 assert.equal(r.cases.length,x.rows.length);assert.equal(r.expected,x.rows.length);
 assert.equal(r.success,x.success);assert.equal(r.passed,x.rows.filter(y=>y[1]===y[2]).length);
 assert.equal(r.fontMode,'inter');assert.equal(r.retries,0);assert.ok(!r.harnessError&&!r.cleanupError);
 assert.equal(inv.sourceSha,x.sha);assert.equal(inv.fontMode,'inter');assert.deepEqual([...inv.selected].sort(),ids);
 assert.equal(inv.files.length,115);assert.equal(new Set(inv.files.map(f=>f.path)).size,115);assert.ok(inv.files.every(f=>f.ok===true));
 for(const [id,before,after] of x.rows){
  const c=r.cases.find(y=>y.id===id);
  assert.deepEqual(c,read(path.join(root,id+'-report.json')));
  assert.equal(c.status,before===after?'PASS':'INVALID_RESULT');
  assert.equal(c.expectedAssertions,before);assert.deepEqual(c.assertions,{ok:after,failed:0});
  assert.deepEqual(c.pageErrors,[]);assert.deepEqual(c.requestErrors,[]);
  assert.equal(c.fontRegistration.status,'loaded');assert.equal(c.fontRegistration.check,true);
  assertions+=after;
 }
 if(phase==='refused'){
  assert.ok(!fs.existsSync(path.join(root,'proposed-manifest.json')));
  assert.ok(!fs.existsSync(path.join(root,'changes.json')));
 }else{
  const c=read(path.join(root,'changes.json'));
  assert.equal(c.sourceSha,x.sha);assert.deepEqual([...c.selection].sort(),ids);
  assert.deepEqual(c.changes,x.changes);assert.equal(c.nominalBefore,x.before);assert.equal(c.nominalAfter,x.after);
  assert.ok(fs.readFileSync(path.join(root,'proposed-manifest.json')).equals(fs.readFileSync(path.join(e,x.manifest))));
 }
}
assert.equal(assertions,87);
const after=read(path.join(e,'written-partial.json')),before=read(path.join(e,'expected-stale.json'));
assert.deepEqual(after.cases.filter(c=>!['stats-battery','stats-grid2'].includes(c.id)),before.cases.filter(c=>!['stats-battery','stats-grid2'].includes(c.id)));
assert.equal(after.cases.find(c=>c.id==='stats-grid2cost').expectedAssertions,4);
fs.writeFileSync(path.join(e,'write-summary.json'),JSON.stringify({driverSha:driver,staleSha:stale,partialSha:partial,runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,browserExecutions:7,browserAssertions:assertions,actionsWriteBlocked:true,decreaseRefusedWithoutMutation:true,selectedWriteExact:true,unselectedStalePreserved:true,noopUnchanged:true,finalMatchesBeta7:true,updaterDidNotCommit:true},null,2)+'\n');
JS
commit_fixture final
git checkout --detach "$original" > "$EVIDENCE/restore.log" 2>&1
test "$(git rev-parse HEAD)" = "$original"
test -z "$(git status --porcelain)"
cmp "$manifest" "$EVIDENCE/beta7-manifest.json"
printf '%s\n' 'PASS: EC-M003-B actual write, refusal, selected multi-page update, unchanged unselected pages, idempotency, CI guard and exact beta.7 restore'
