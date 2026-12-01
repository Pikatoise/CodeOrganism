export function profileWindow(snapshot, metric) {
  const { startMs, endMs, sessionId, nodes, measurements, capabilities, loss, range } = snapshot;
  if (!sessionId || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs)
    throw new Error("The snapshot has no measurement window.");
  const duration = range?.coveredMs ?? endMs - startMs;
  if (!Number.isSafeInteger(duration) || duration <= 0 || duration > endMs - startMs)
    throw new Error("The snapshot has invalid range coverage.");
  const capability = capabilities.find(row => row.metric === metric);
  if (!capability) throw new Error(`The session does not collect ${metric}.`);

  const labels = new Map(nodes.map(node => [node.id, node.label]));
  const methods = new Map(nodes.filter(node => node.kind === "method").map(node =>
    [node.id, { label: `${labels.get(node.parentId)} / ${node.label}`, identity: node.identity }]));
  const readings = new Map();
  for (const row of measurements) {
    if (row.metric === metric && methods.has(row.nodeId)) readings.set(row.nodeId, row);
  }
  const losses = loss.filter(item => item.metric == null || item.metric === metric).map(item => item.kind);
  return { sessionId, startMs, endMs, duration, methods, readings, capability, losses };
}

function rate(window, reading) {
  return reading.value / window.duration * 1000;
}

function stableIdentity(identity) {
  return identity && /^[0-9a-f-]{36}$/i.test(identity.moduleVersionId) &&
    Number.isInteger(identity.metadataToken) && (identity.metadataToken >>> 24) === 6 &&
    [identity.assembly, identity.assemblyVersion, identity.typeName, identity.name, identity.signature].every(value => typeof value === "string" && value.length) &&
    typeof identity.culture === "string" && typeof identity.publicKeyToken === "string" &&
    Number.isInteger(identity.genericArity) && identity.genericArity >= 0;
}

function pairMethods(base, current) {
  const sameSession = base.sessionId === current.sessionId;
  if (sameSession) {
    const ids = new Set([...base.methods.keys(), ...current.methods.keys()]);
    return { pairs: [...ids].map(id => ({ before: id, after: id })),
      added: [...current.methods.keys()].filter(id => !base.methods.has(id)).length,
      removed: [...base.methods.keys()].filter(id => !current.methods.has(id)).length, ambiguous: 0, unknown: 0 };
  }
  const remaining = [new Map(base.methods), new Map(current.methods)];
  const result = { pairs: [], added: 0, removed: 0, ambiguous: 0, unknown: 0 };
  if (!remaining.some(methods => [...methods.values()].some(row => stableIdentity(row.identity))))
    throw new Error("Choose two windows from the same session or export snapshots with stable method identities.");
  for (const [match, getKey] of [
    ["same build", id => JSON.stringify([id.moduleVersionId.toLowerCase(), id.metadataToken])],
    ["cross-build signature", id => JSON.stringify([
      id.assembly.toLowerCase(), id.culture.toLowerCase(), id.publicKeyToken.toLowerCase(), id.typeName, id.name, id.signature, id.genericArity
    ])]
  ]) {
    const [left, right] = remaining.map(methods => {
      const groups = new Map();
      for (const [id, method] of methods) {
        if (!stableIdentity(method.identity)) continue;
        const key = getKey(method.identity);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(id);
      }
      return groups;
    });
    for (const [key, candidates] of left) {
      const matches = right.get(key);
      if (!matches) continue;
      if (candidates.length === 1 && matches.length === 1)
        result.pairs.push({ before: candidates[0], after: matches[0], match });
      else result.ambiguous += candidates.length + matches.length;
      for (const id of candidates) remaining[0].delete(id);
      for (const id of matches) remaining[1].delete(id);
    }
  }
  for (const [index, methods] of remaining.entries()) for (const method of methods.values()) {
    if (!stableIdentity(method.identity)) result.unknown++;
    else if (index === 0) result.removed++;
    else result.added++;
  }
  return result;
}

export function compareWindows(base, current) {
  if (base.capability.method !== current.capability.method || base.capability.unit !== current.capability.unit ||
      base.capability.quality !== current.capability.quality)
    throw new Error("The windows use different measurement methods or units.");

  const matches = pairMethods(base, current);
  const rows = [];
  let missing = 0;
  let partial = 0;
  let differentQuality = 0;
  for (const pair of matches.pairs) {
    const id = pair.after;
    const method = current.methods.get(id) ?? base.methods.get(pair.before);
    const before = base.readings.get(pair.before);
    const after = current.readings.get(id);
    if (!Number.isFinite(before?.value) || !Number.isFinite(after?.value)) {
      missing++;
      continue;
    }
    if (!before.complete || !after.complete) {
      partial++;
      continue;
    }
    if (before.quality !== after.quality) {
      differentQuality++;
      continue;
    }
    const baseline = rate(base, before);
    const value = rate(current, after);
    const version = pair.match === "cross-build signature"
      ? `${base.methods.get(pair.before).identity.assemblyVersion} -> ${method.identity.assemblyVersion}` : undefined;
    rows.push({ method: method.label, id, quality: after.quality, baseline, current: value, delta: value - baseline,
      relative: baseline > 0 && Number.isFinite((value - baseline) / baseline) ? (value - baseline) / baseline : null,
      ...(pair.match ? { match: pair.match } : {}), ...(version ? { version } : {}) });
  }
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.id.localeCompare(b.id));
  const { pairs, ...identities } = matches;
  return { rows, compared: pairs.length, missing, partial, differentQuality, identities };
}
