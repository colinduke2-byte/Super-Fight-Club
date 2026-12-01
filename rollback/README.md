# Rollback for v70 publish

- `v69-live.html`: the live artifact page as read on 2026-11-24 (version 1793403886-89ca), sha256 e750deb3... It includes the artifact service's wrapper; prefer rebuilding from source below.
- Source of truth: branch `release/v69` = 2e964e4. Rebuild: `git checkout release/v69 && npm ci && npm run artifact` -> dist/super-fight-club.html, then publish that file to https://claude.ai/artifact/6jy1SBiWnaLn7jakZNhtSH.
