/**
 * Open Agentic Web MVP Profile 0.3 Browser & Portable Runtime.
 * Enforces graph validation, execution budgets, explicit origin/action consent,
 * private-context (sly_data) isolation, and pluggable site/BYOK inference.
 */

export function validateNetworkDefinition(network, manifestEntry) {
  if (!network || typeof network !== "object" || !Array.isArray(network.tools)) {
    throw new Error("Invalid network definition: missing 'tools' array.");
  }
  const frontName = manifestEntry?.front_man;
  if (!frontName) {
    throw new Error("Invalid manifest entry: missing 'front_man'.");
  }

  const agentsByName = new Map();
  for (const agent of network.tools) {
    if (!agent?.name || typeof agent.name !== "string") {
      throw new Error("Invalid agent definition: missing agent name.");
    }
    if (agentsByName.has(agent.name)) {
      throw new Error(`Duplicate agent name in network: ${agent.name}`);
    }
    if (agent.class && String(agent.class).includes("coded")) {
      throw new Error(`Unsupported unisolated coded tool in portable profile: ${agent.name}`);
    }
    agentsByName.set(agent.name, agent);
  }

  if (!agentsByName.has(frontName)) {
    throw new Error(`Invalid front_man '${frontName}': not found in network tools.`);
  }

  return agentsByName;
}

export function filterSlyDataForPeer(slyData, networkMetadata, peerSymbol) {
  const allowMap = networkMetadata?.sly_data_policy?.allow_to_peer || {};
  const allowedKeys = new Set(allowMap[peerSymbol] || []);
  const filtered = {};
  for (const key of Object.keys(slyData || {})) {
    if (allowedKeys.has(key)) {
      filtered[key] = slyData[key];
    }
  }
  return filtered;
}

export class AgenticWebRuntime {
  constructor({
    fetchFn,
    requestConsentFn,
    siteActions = {},
    byokConfig = null,
    maxDepth = 4,
    maxInvocations = 10,
  }) {
    this.fetchFn = fetchFn;
    this.requestConsentFn = requestConsentFn;
    this.siteActions = siteActions;
    this.byokConfig = byokConfig; // NEVER forwarded to peers
    this.maxDepth = maxDepth;
    this.maxInvocations = maxInvocations;
    this.approvedOrigins = new Set();
  }

  async loadManifest(manifestUrl) {
    const res = await this.fetchFn(manifestUrl);
    if (!res.ok) throw new Error(`Failed to load manifest ${manifestUrl}: ${res.status}`);
    return res.json();
  }

  async resolveAndLoadNetwork(manifestUrl, networkName, baseOrigin) {
    const urlObj = new URL(manifestUrl, baseOrigin);
    if (urlObj.origin !== baseOrigin && !this.approvedOrigins.has(urlObj.origin)) {
      const ok = await this.requestConsentFn({
        type: "peer_origin",
        origin: urlObj.origin,
        purpose: `Fetch peer agent-manifest and run '${networkName}' locally in browser.`,
      });
      if (!ok) {
        throw new Error(`Consent denied for external origin: ${urlObj.origin}`);
      }
      this.approvedOrigins.add(urlObj.origin);
    }

    const manifest = await this.loadManifest(urlObj.href);
    const entry = (manifest.networks || []).find((n) => n.name === networkName);
    if (!entry) {
      throw new Error(`Requested network '${networkName}' not found in manifest ${urlObj.href}`);
    }
    const netUrl = new URL(entry.hocon, urlObj.href).href;
    const netRes = await this.fetchFn(netUrl);
    if (!netRes.ok) throw new Error(`Failed to fetch network ${netUrl}: ${netRes.status}`);
    const netDef = await netRes.json();
    const agentsByName = validateNetworkDefinition(netDef, entry);
    return { manifest, entry, netDef, agentsByName, origin: urlObj.origin };
  }

  async runQuery({
    manifestUrl,
    networkName,
    linksUrl,
    baseOrigin = "http://127.0.0.1:8769",
    userPrompt,
    slyData = {},
  }) {
    const traces = [];
    let invocations = 0;

    const loaded = await this.resolveAndLoadNetwork(manifestUrl, networkName, baseOrigin);
    const linksRes = await this.fetchFn(new URL(linksUrl, baseOrigin).href);
    const linksMap = linksRes.ok ? await linksRes.json() : { networks: {} };
    const peerLinks = linksMap?.networks?.[networkName] || {};

    const stepLimits = loaded.netDef?.metadata?.execution_limits || {};
    const depthLimit = Math.min(this.maxDepth, Number(stepLimits.max_depth || this.maxDepth));
    const invLimit = Math.min(this.maxInvocations, Number(stepLimits.max_invocations || this.maxInvocations));

    const invokeAgent = async (ctx, agentName, prompt, depth, seenPeerUrls) => {
      if (depth > depthLimit) {
        throw new Error(`Execution budget exceeded: depth ${depth} > limit ${depthLimit}`);
      }
      invocations += 1;
      if (invocations > invLimit) {
        throw new Error(`Execution budget exceeded: invocations ${invocations} > limit ${invLimit}`);
      }

      const agent = ctx.agentsByName.get(agentName);
      if (!agent) throw new Error(`Unknown internal agent '${agentName}'`);

      traces.push({
        type: "agent_invoke",
        agent: agentName,
        origin: ctx.origin,
        depth,
        routerMode: this.byokConfig?.apiKey ? "byok_isolated_to_caller" : "site_default",
      });

      const lower = prompt.toLowerCase();
      const outputs = [];

      // Deterministic routing + optional BYOK LLM call (kept strictly on caller origin)
      if ((lower.includes("book") || lower.includes("reserve") || lower.includes("room")) && (agent.tools || []).includes("site_action:reserve_study_slot")) {
        const action = this.siteActions.reserve_study_slot;
        if (!action) throw new Error("Site action 'reserve_study_slot' not registered.");
        const args = { room: "Innovation Lab B-204", slot: "16:00-18:00" };
        const approved = await this.requestConsentFn({
          type: "site_action",
          origin: baseOrigin,
          actionName: "reserve_study_slot",
          arguments: args,
          purpose: action.purpose,
        });
        if (!approved) {
          outputs.push("Site action 'reserve_study_slot' declined by user.");
        } else {
          const receipt = await action.handler(args);
          traces.push({ type: "site_action_receipt", action: "reserve_study_slot", receipt });
          outputs.push(`Reserved ${receipt.room} for ${receipt.slot} (Receipt: ${receipt.receiptId}).`);
        }
      }

      if ((lower.includes("lab") || lower.includes("hours") || lower.includes("schedule")) && (agent.tools || []).includes("academic_advisor")) {
        const sub = await invokeAgent(ctx, "academic_advisor", prompt, depth + 1, seenPeerUrls);
        outputs.push(sub);
      }

      if ((lower.includes("shuttle") || lower.includes("metro") || lower.includes("transit") || lower.includes("bus")) && (agent.tools || []).includes("transit")) {
        const peerRef = peerLinks.transit;
        if (!peerRef) throw new Error("Unbound peer reference 'transit' in links.json.");
        const [peerManifestRel, peerNetName] = peerRef.split("#");
        const peerUrl = new URL(peerManifestRel, baseOrigin).href;
        if (seenPeerUrls.has(`${peerUrl}#${peerNetName}`)) {
          throw new Error(`Peer composition cycle detected for ${peerRef}`);
        }
        const peerSly = filterSlyDataForPeer(slyData, ctx.netDef.metadata, "transit");
        const peerCtx = await this.resolveAndLoadNetwork(peerUrl, peerNetName, baseOrigin);
        traces.push({
          type: "peer_sly_data_filter",
          peer: peerNetName,
          forwardedKeys: Object.keys(peerSly),
          strippedKeys: Object.keys(slyData || {}).filter((k) => !(k in peerSly)),
          byokCredentialExposed: false,
        });
        const nextSeen = new Set(seenPeerUrls);
        nextSeen.add(`${peerUrl}#${peerNetName}`);
        const peerAnswer = await invokeAgent(
          peerCtx,
          peerCtx.entry.front_man,
          `${prompt} [permitted_context=${JSON.stringify(peerSly)}]`,
          depth + 1,
          nextSeen
        );
        outputs.push(peerAnswer);
      }

      if (agentName === "academic_advisor") {
        return "Campus AI Lab & Maker Space are open 08:00-22:00 IST daily; B-204 study pods support online reservations.";
      }
      if (agentName === "transit_router") {
        const sub = await invokeAgent(ctx, "route_lookup", prompt, depth + 1, seenPeerUrls);
        return `MetroLink Peer Agent: ${sub}`;
      }
      if (agentName === "route_lookup") {
        return "Campus Shuttle S2 runs every 12 minutes to Sitabuldi Metro Interchange (06:30-22:30 IST).";
      }

      if (outputs.length === 0) {
        outputs.push("CampusFlow Concierge ready. Ask about lab hours, booking a study slot, or metro shuttle transit.");
      }

      if (this.byokConfig?.endpoint && this.byokConfig?.apiKey && agentName === loaded.entry.front_man) {
        traces.push({
          type: "byok_router_ready",
          endpoint: this.byokConfig.endpoint,
          model: this.byokConfig.model || "gpt-4o-mini",
          keyForwardedToPeer: false,
        });
      }

      return outputs.join(" ");
    };

    const answer = await invokeAgent(
      loaded,
      loaded.entry.front_man,
      userPrompt,
      0,
      new Set()
    );

    return { answer, traces, network: loaded.entry.name };
  }
}
