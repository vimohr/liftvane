#!/usr/bin/env bash
# Git pre-commit hook: typecheck, lint and test before every commit.
# Install with: ln -sf ../../scripts/pre-commit.sh .git/hooks/pre-commit
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
npm run --silent check
