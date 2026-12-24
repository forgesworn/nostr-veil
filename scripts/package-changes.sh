#!/usr/bin/env bash
set -euo pipefail

# These are the npm packlist inputs and the sources of the compiled dist/.
# npm also includes the root README and licence automatically.
paths=(
  package.json package-lock.json .npmignore .gitignore
  ':(glob,icase)readme*' ':(glob,icase)licen[cs]e*' ':(glob,icase)copying*'
  llms.txt llms-full.txt bin dist src tsconfig.json tsconfig.build.json
  ':(exclude,glob)src/**/*.test.ts'
)

# --paths prints them one per line, as Anvil's COMMIT_PATHS takes them, so the
# version bump and the changelog count the same commits this check does: a
# feat that changes only the demo, the website or the research does not
# release the package.
if [[ "${1:-}" == --paths ]]; then
  printf '%s\n' "${paths[@]}"
  exit 0
fi

# Match Anvil's selection of the latest reachable semantic-version tag.
release=$(git tag --merged HEAD --sort=-v:refname |
  awk '/^v?[0-9]+\.[0-9]+\.[0-9]+$/ && !found { print; found=1 }')
if [[ -z "$release" ]]; then
  echo true
  exit 0
fi

changes=$(git diff --no-ext-diff --no-renames --name-only "$release" HEAD -- "${paths[@]}")
if [[ -n "$changes" ]]; then
  echo true
else
  echo false
fi
