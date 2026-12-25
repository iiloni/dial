# Dial Brand Integration Handoff (Orchestrator / Codex)

1. Copy `dial-brand/` into the standalone `dial` repository.
2. Wire `shared/dial-brand-tokens.json` for Cream (`#FFF9F0`) / Dark Espresso (`#191310`) neutral UI surfaces.
3. Select `stable`, `preview`, or `dev` icon/lockup paints at build time via `VITE_APP_CHANNEL`.
4. Run `node dial-brand/tools/render-validation.cjs` and `python3 dial-brand/tools/validate-and-proofs.py` in CI.
