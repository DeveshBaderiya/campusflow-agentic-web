import { AgenticWebRuntime } from "./runtime.js";

const STORAGE_KEY = "campusflow_byok_profile";
const el = (id) => document.getElementById(id);

function loadByok() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    return null;
  }
}

function requestConsent(details) {
  return new Promise((resolve) => {
    const dlg = el("consent-dialog");
    dlg.returnValue = "";
    el("consent-body").textContent =
      details.type === "site_action"
        ? `Allow site action '${details.actionName}' on ${details.origin} with args ${JSON.stringify(details.arguments)}?`
        : `Allow contact to external origin ${details.origin} for: ${details.purpose}`;
    const onClose = () => {
      dlg.removeEventListener("close", onClose);
      const val = dlg.returnValue;
      dlg.returnValue = "";
      resolve(val === "allow");
    };
    dlg.addEventListener("close", onClose);
    dlg.showModal();
  });
}

const runtime = new AgenticWebRuntime({
  fetchFn: (url) => fetch(url),
  requestConsentFn: requestConsent,
  byokConfig: loadByok(),
  siteActions: {
    reserve_study_slot: {
      purpose: "Reserve a local campus study room slot.",
      handler: async (args) => ({
        room: args.room,
        slot: args.slot,
        receiptId: `CONF-${Date.now().toString(36).toUpperCase()}`,
      }),
    },
  },
});

async function executeQuery(prompt) {
  const res = await runtime.runQuery({
    manifestUrl: "./agent-manifest.json",
    networkName: "campus_concierge",
    linksUrl: "./links.json",
    baseOrigin: window.location.origin,
    userPrompt: prompt,
    slyData: {
      preferred_line: "Orange Line",
      secret_student_token: "SHOULD_NEVER_FORWARD_TO_PEER",
    },
  });
  el("answer-box").textContent = res.answer;
  const list = el("trace-list");
  while (list.firstChild) list.removeChild(list.firstChild);
  for (const t of res.traces) {
    const li = document.createElement("li");
    li.textContent = JSON.stringify(t);
    list.appendChild(li);
  }
}

el("prompt-form").addEventListener("submit", (e) => {
  e.preventDefault();
  executeQuery(el("prompt-input").value);
});

for (const btn of document.querySelectorAll("[data-q]")) {
  btn.addEventListener("click", () => {
    el("prompt-input").value = btn.getAttribute("data-q");
    executeQuery(el("prompt-input").value);
  });
}

el("byok-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const cfg = {
    endpoint: el("byok-endpoint").value.trim(),
    model: el("byok-model").value.trim(),
    apiKey: el("byok-key").value.trim(),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  runtime.byokConfig = cfg;
});

el("byok-clear").addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY);
  el("byok-key").value = "";
  runtime.byokConfig = null;
});
