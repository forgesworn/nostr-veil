#!/usr/bin/env bash
set -euo pipefail

# Match Anvil's selection of the latest reachable semantic-version tag.
release=$(git tag --merged HEAD --sort=-v:refname |
  awk '/^v?[0-9]+\.[0-9]+\.[0-9]+$/ && !found { print; found=1 }')
if [[ -z "$release" ]]; then
  echo true
  exit 0
fi

# These are the npm packlist inputs and the sources of the compiled dist/.
# npm also includes the root README and licence automatically.
changes=$(git diff --no-ext-diff --no-renames --name-only "$release" HEAD -- \
  package.json package-lock.json .npmignore .gitignore \
  ':(glob,icase)readme*' ':(glob,icase)licen[cs]e*' ':(glob,icase)copying*' \
  llms.txt llms-full.txt bin dist src tsconfig.json tsconfig.build.json \
  ':(exclude,glob)src/**/*.test.ts')
if [[ -n "$changes" ]]; then
  echo true
else
  echo false
fi
