import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AgenticWebRuntime, filterSlyDataForPeer, validateNetworkDefinition } from "../public/runtime.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

function makeLocalFetch(baseOrigin) {
  return async (href) => {
    const u = new URL(href, baseOrigin);
    const rel = u.pathname.replace(/^\//, "");
    const target = path.join(PUBLIC_DIR, rel);
    if (!fs.existsSync(target)) return { ok: false, status: 404 };
    const data = JSON.parse(fs.readFileSync(target, "utf-8"));
    return { ok: true, status: 200, json: async () => data };
  };
}

test("Section 6 conformance: local agent + peer transit composition + sly_data isolation", async () => {
  const runtime = new AgenticWebRuntime({
    fetchFn: makeLocalFetch("http://127.0.0.1:8769"),
    requestConsentFn: async () => true,
    byokConfig: { endpoint: "https://api.example.com/v1", model: "gemini-4-hydrogen", apiKey: "SECRET_BYOK" },
  });

  const out = await runtime.runQuery({
    manifestUrl: "/agent-manifest.json",
    networkName: "campus_concierge",
    linksUrl: "/links.json",
    baseOrigin: "http://127.0.0.1:8769",
    userPrompt: "Check lab hours and metro shuttle transit",
    slyData: { preferred_line: "Orange Line", secret_auth_token: "PRIVATE_123" },
  });

  assert.match(out.answer, /Campus AI Lab/);
  assert.match(out.answer, /MetroLink Peer Agent/);
  const slyTrace = out.traces.find((t) => t.type === "peer_sly_data_filter");
  assert.deepEqual(slyTrace.forwardedKeys, ["preferred_line"]);
  assert.deepEqual(slyTrace.strippedKeys, ["secret_auth_token"]);
  assert.equal(slyTrace.byokCredentialExposed, false);
});

test("Section 6 conformance: site action requires consent and produces receipt", async () => {
  let asked = false;
  const runtime = new AgenticWebRuntime({
    fetchFn: makeLocalFetch("http://127.0.0.1:8769"),
    requestConsentFn: async (d) => {
      if (d.type === "site_action") asked = true;
      return true;
    },
    siteActions: {
      reserve_study_slot: {
        purpose: "Reserve room",
        handler: async (args) => ({ ...args, receiptId: "CONF-TEST" }),
      },
    },
  });

  const out = await runtime.runQuery({
    manifestUrl: "/agent-manifest.json",
    networkName: "campus_concierge",
    linksUrl: "/links.json",
    baseOrigin: "http://127.0.0.1:8769",
    userPrompt: "Please reserve a study room",
  });
  assert.equal(asked, true);
  assert.match(out.answer, /CONF-TEST/);
});

test("Section 6 conformance: denies unapproved external origin and invalid networks", async () => {
  const runtime = new AgenticWebRuntime({
    fetchFn: makeLocalFetch("http://127.0.0.1:8769"),
    requestConsentFn: async () => false,
  });

  await assert.rejects(
    () => runtime.resolveAndLoadNetwork("https://external-peer.example/agent-manifest.json", "campus_transit", "http://127.0.0.1:8769"),
    /Consent denied/
  );

  assert.throws(
    () => validateNetworkDefinition({ tools: [{ name: "a" }] }, { front_man: "missing" }),
    /Invalid front_man/
  );

  const filtered = filterSlyDataForPeer({ secret: "x", preferred_line: "Aqua" }, { sly_data_policy: { allow_to_peer: { transit: ["preferred_line"] } } }, "transit");
  assert.deepEqual(filtered, { preferred_line: "Aqua" });
});
