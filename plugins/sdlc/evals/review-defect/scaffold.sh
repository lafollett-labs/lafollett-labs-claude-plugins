#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=/dev/null
source "$(dirname "$0")/../lib/catalog.sh"
start_catalog
branch_page_titles floor '[...titles]'
git push -q -u origin HEAD
