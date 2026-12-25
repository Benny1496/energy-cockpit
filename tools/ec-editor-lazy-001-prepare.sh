#!/bin/bash
set -euo pipefail
source_dir="$1"
candidate_dir="$2"
patch="$3"
e="$4"
mkdir -p "$e"
test "$(git -C "$source_dir" rev-parse HEAD)" = "$SOURCE_SHA"
test -z "$(git -C "$source_dir" status --porcelain)"
test "$(git -C "$source_dir" rev-parse HEAD:src/editor-kit.js)" = a3bfdf7fe235a25e204f3669c3f792d6db93dfdb
test "$(git -C "$source_dir" rev-parse HEAD:src/flow-editor.js)" = b414b901bbb7ea5cad5f7602cd832978a4a1573c
test ! -e "$candidate_dir"
cp -a "$source_dir" "$candidate_dir"
git -C "$candidate_dir" apply --check "$patch"
git -C "$candidate_dir" apply "$patch"
test "$(git -C "$candidate_dir" diff --name-only)" = "$(printf '%s\n' src/editor-kit.js src/flow-editor.js)"
git -C "$candidate_dir" diff --check
(cd "$candidate_dir" && npm run build && npm run check) > "$e/build.log" 2>&1
git -C "$candidate_dir" status --porcelain > "$e/candidate-diff.txt"
python3 - "$e/candidate-diff.txt" <<'PY'
import sys
rows=open(sys.argv[1]).read().splitlines()
paths=[r[3:] for r in rows]
assert {'src/editor-kit.js','src/flow-editor.js'}.issubset(paths),paths
assert all(p in ('src/editor-kit.js','src/flow-editor.js') or p.startswith('dist/') for p in paths),paths
assert not any(' -> ' in p for p in paths),paths
PY
git -C "$candidate_dir" add src/editor-kit.js src/flow-editor.js dist
GIT_AUTHOR_DATE=2026-12-25T00:00:00Z GIT_COMMITTER_DATE=2026-12-25T00:00:00Z git -C "$candidate_dir" -c user.name='EC CI candidate' -c user.email='ec-ci@example.invalid' -c commit.gpgsign=false commit -m 'EC editor lazy sections candidate (runner only)' > "$e/local-commit.log"
test -z "$(git -C "$candidate_dir" status --porcelain)"
candidate_sha="$(git -C "$candidate_dir" rev-parse HEAD)"
printf 'CANDIDATE_SHA=%s\n' "$candidate_sha" >> "$GITHUB_ENV"
printf '%s\n' "source_sha=$SOURCE_SHA" "candidate_sha=$candidate_sha" "candidate_tree=$(git -C "$candidate_dir" rev-parse HEAD^{tree})" "harness_sha=$GITHUB_SHA" "run_id=$GITHUB_RUN_ID" "attempt=$GITHUB_RUN_ATTEMPT" > "$e/manifest.txt"
sha256sum "$patch" > "$e/patch-sha256.txt"
(cd "$candidate_dir" && sha256sum src/editor-kit.js src/flow-editor.js dist/energy-cockpit.js tools/browser-ci/package-lock.json) > "$e/candidate-sha256.txt"

