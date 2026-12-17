#!/usr/bin/env bash
# EC-M003-A isolated test driver; never pushed to the eventual PR candidate.
set -euo pipefail
: "$EVIDENCE" "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT"
original="$GITHUB_SHA"
manifest=tools/browser-ci/browser-test-manifest.json
mkdir -p "$EVIDENCE/current" "$EVIDENCE/stale" "$EVIDENCE/strict"
test "$(git rev-parse HEAD)" = "$original"
test -z "$(git status --porcelain)"
printf '%s\n' "driver_sha=$original" "base_sha=44d5cb8d71ee17c95c88d09c407dae825e3f8ddb" "run_id=$GITHUB_RUN_ID" "attempt=$GITHUB_RUN_ATTEMPT" > "$EVIDENCE/run-identity.txt"
test "$(git rev-parse HEAD^)" = 44d5cb8d71ee17c95c88d09c407dae825e3f8ddb
cp "$manifest" "$EVIDENCE/beta7-manifest.json"
for f in tools/browser-ci/update-manifest.mjs tools/browser-ci/update-manifest.test.mjs tools/browser-ci/browser-runner.mjs; do node --check "$f"; done
node --test tools/browser-ci/update-manifest.test.mjs > "$EVIDENCE/unit-tests.log" 2>&1 || { cat "$EVIDENCE/unit-tests.log"; exit 1; }
node --input-type=module - "$EVIDENCE/unit-tests.log" <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
const s=fs.readFileSync(process.argv[2],'utf8');
for(const [k,v] of Object.entries({tests:22,pass:22,fail:0,cancelled:0,skipped:0,todo:0})){
 const m=[...s.matchAll(new RegExp('^# '+k+' (\\d+)\\s*$','gm'))];
 assert.equal(m.length,1,k);assert.equal(Number(m[0][1]),v,k);
}
JS
npm run build > "$EVIDENCE/build.log" 2>&1
npm run check > "$EVIDENCE/syntax.log" 2>&1
test -z "$(git status --porcelain)"
# Existing real pages; exact names must exclude stats-grid2cost.
TMPDIR="$EVIDENCE/current" node tools/browser-ci/update-manifest.mjs stats-battery stats-grid2 --dry-run > "$EVIDENCE/current.log" 2>&1 || { cat "$EVIDENCE/current.log"; exit 1; }
test -z "$(git status --porcelain)"
# Recreate the historical stale count only in a local, detached runner commit.
# No test HTML, product code or bundle changes. No credentials, push or PR.
node --input-type=module - "$manifest" <<'JS'
import fs from 'node:fs';import assert from 'node:assert/strict';
const p=process.argv[2],m=JSON.parse(fs.readFileSync(p,'utf8'));
const c=m.cases.find(x=>x.id==='stats-battery'),g=m.shards.find(x=>x.id==='S4'),part=m.fullParts.find(x=>x.id==='S4-1');
assert.deepEqual([c.expectedAssertions,c.januaryAssertions,part.nominalChecks,g.nominalChecks,m.nominalChecks],[13,13,110,206,1879]);
c.expectedAssertions=c.januaryAssertions=8;part.nominalChecks-=5;g.nominalChecks-=5;m.nominalChecks-=5;
fs.writeFileSync(p,JSON.stringify(m,null,2)+'\n');
JS
git add -- "$manifest"
git -c user.name='EC test fixture' -c user.email='fixture@example.invalid' commit --no-gpg-sign -m 'EC-M003-A local stale-manifest fixture only' > "$EVIDENCE/fixture-commit.log"
fixture="$(git rev-parse HEAD)"
printf '%s\n' "fixture_sha=$fixture" "fixture_parent=$(git rev-parse HEAD^)" >> "$EVIDENCE/run-identity.txt"
test "$(git rev-parse HEAD^)" = "$original"
test "$(git diff --name-only "$original" "$fixture")" = "$manifest"
test -z "$(git status --porcelain)"
cp "$manifest" "$EVIDENCE/stale-manifest.json"
git diff "$original" "$fixture" -- "$manifest" > "$EVIDENCE/fixture.patch"
# The reference runner binds GITHUB_SHA to its tested checkout. Explicitly
# distinguish this local fixture SHA from the actual GitHub driver SHA above.
rc=0
GITHUB_SHA="$fixture" EC_EVIDENCE_DIR="$EVIDENCE/strict" node tools/browser-tests.mjs stats-battery.html > "$EVIDENCE/strict.log" 2>&1 || rc=$?
test "$rc" = 1
grep -Fx 'Sollzahl geändert: stats-battery 8 → 13, zum Übernehmen: node tools/browser-ci/update-manifest.mjs stats-battery' "$EVIDENCE/strict.log"
GITHUB_SHA="$fixture" TMPDIR="$EVIDENCE/stale" node tools/browser-ci/update-manifest.mjs stats-battery --dry-run > "$EVIDENCE/stale.log" 2>&1 || { cat "$EVIDENCE/stale.log"; exit 1; }
test -z "$(git status --porcelain)"
cmp "$manifest" "$EVIDENCE/stale-manifest.json"
node --input-type=module - "$EVIDENCE" "$original" "$fixture" <<'JS'
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const [e,original,fixture]=process.argv.slice(2);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const base=read(path.join(e,'beta7-manifest.json'));
const old=read(path.join(e,'stale-manifest.json'));
function load(dir){
 const d=path.join(e,dir);
 const names=fs.readdirSync(d).filter(n=>n.startsWith('ec-manifest-update-'));
 assert.equal(names.length,1,dir);
 const root=path.join(d,names[0]);
 return {root,changes:read(path.join(root,'changes.json')),manifest:read(path.join(root,'proposed-manifest.json')),report:read(path.join(root,'browser-report.json'))};
}
function verifyRun(r,sha,ids,success){
 assert.equal(r.sourceSha,sha);assert.equal(r.harnessSha,sha);
 assert.equal(r.runId,process.env.GITHUB_RUN_ID);assert.equal(r.attempt,process.env.GITHUB_RUN_ATTEMPT);
 assert.deepEqual([...r.selection].sort(),[...ids].sort());
 assert.equal(r.cases.length,ids.length);assert.equal(r.expected,ids.length);
 assert.equal(r.success,success);assert.equal(r.passed,success?ids.length:0);
 assert.equal(r.fontMode,'inter');assert.equal(r.retries,0);
 assert.ok(!r.harnessError&&!r.cleanupError);
}
const current=load('current'),stale=load('stale'),strict=read(path.join(e,'strict/browser-report.json'));
verifyRun(current.report,original,['stats-battery','stats-grid2'],true);
assert.deepEqual(Object.fromEntries(current.report.cases.map(x=>[x.id,x.assertions.ok])),{'stats-battery':13,'stats-grid2':15});
assert.deepEqual(current.changes.changes,[]);assert.deepEqual(current.manifest,base);
verifyRun(strict,fixture,['stats-battery'],false);verifyRun(stale.report,fixture,['stats-battery'],false);
for(const r of [strict,stale.report]){
 const x=r.cases[0];assert.equal(x.status,'INVALID_RESULT');
 assert.equal(x.expectedAssertions,8);assert.deepEqual(x.assertions,{ok:13,failed:0});
 assert.deepEqual(x.pageErrors,[]);assert.deepEqual(x.requestErrors,[]);
}
assert.deepEqual(stale.changes.changes,[{id:'stats-battery',before:8,after:13}]);
assert.equal(stale.changes.nominalBefore,1874);assert.equal(stale.changes.nominalAfter,1879);
assert.deepEqual(stale.manifest,base);
assert.equal(old.cases.find(c=>c.id==='stats-battery').expectedAssertions,8);
fs.writeFileSync(path.join(e,'positive-summary.json'),JSON.stringify({driverSha:original,fixtureSha:fixture,unitTests:22,exactPages:['stats-battery','stats-grid2'],currentAssertions:28,strictExit:1,staleAssertions:13,changes:stale.changes.changes,manifestMatchesBeta7:true,dryRunUnchanged:true},null,2)+'\n');
JS
git checkout --detach "$original" > "$EVIDENCE/restore.log" 2>&1
test "$(git rev-parse HEAD)" = "$original"
test -z "$(git status --porcelain)"
cmp "$manifest" "$EVIDENCE/beta7-manifest.json"
printf '%s\n' 'PASS: EC-M003-A positive reference, exact selection, strict count hint, dry-run and beta.7 manifest equality'
