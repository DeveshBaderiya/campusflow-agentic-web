# CampusFlow — Open Agentic Web Website (`cognizant-agenticweb`)

Conforms to the **Minimum Viable Specification for a Worldwide Agentic Web (MVP Profile 0.3)**.

> **AI Coding Assistant Disclosure:** Built with assistance from Google Antigravity (Gemini 4 Hydrogen).

## Conformance Artifacts

- `public/agent-manifest.json` — Machine-readable index of published agent networks, inference router capability, and peer origin policy.
- `public/campus_concierge.network.json` — Resolved, data-only Neuro SAN compatible network definition with `sly_data_policy` allowlists and bounded `execution_limits`.
- `public/links.json` & `public/peer/*` — Symbolic peer-network bindings and peer transit agent network for demonstrating cross-site browser composition.
- `public/runtime.js` — Portable browser runtime enforcing schema validation, cycle/depth/invocation limits, explicit consent modals, caller-only BYOK keys, and `sly_data` private-context isolation.
- `vercel.json` — Ready-to-deploy CORS configuration (`Access-Control-Allow-Origin: *`).

## Run Locally & Test Conformance

```bash
npm test
npm start
# Open http://127.0.0.1:8769
```
