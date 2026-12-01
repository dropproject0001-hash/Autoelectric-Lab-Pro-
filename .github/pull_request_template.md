## Summary
- Describe the change and why it is needed.

## Verification Checklist
- [ ] `npm run lint` (`tsc --noEmit` with strict mode) passes
- [ ] `npm run rules:verify` passes (if Firestore rules/blueprint changed)
- [ ] `npm test` passes cleanly without local secrets
- [ ] `npm run build` succeeds and `api/_bundle.mjs` is up to date
- [ ] No secrets, `.env` files, or API keys are included in the diff
