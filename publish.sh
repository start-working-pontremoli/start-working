#!/usr/bin/env bash
# Builds src/ into dist/ (one minified HTML file per page with CSS + JS inlined, plus the images
# and data it uses) and publishes dist/ as the gh-pages branch on origin.
set -euo pipefail
cd "$(dirname "$0")"

[ -d node_modules ] || npm ci
node build.mjs
touch dist/.nojekyll
[ -f src/CNAME ] && cp src/CNAME dist/

rev=$(git rev-parse --short HEAD)
msg="Publish main@$rev"
git diff --quiet HEAD -- src build.mjs || msg="$msg + uncommitted changes"

# Commit dist/ on top of the existing gh-pages history, without touching the working tree.
git fetch -q origin gh-pages || true
parent=$(git rev-parse -q --verify origin/gh-pages || true)
export GIT_INDEX_FILE=$(mktemp -u)
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git --work-tree=dist add -A .
tree=$(git write-tree)
if [ -n "$parent" ] && [ "$tree" = "$(git rev-parse "$parent^{tree}")" ]; then
  echo "gh-pages already up to date"; exit 0
fi
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "$msg")
git push origin "$commit:refs/heads/gh-pages"
echo "Published $msg ($(git rev-parse --short "$commit"))"
