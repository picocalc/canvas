export function wouldCreateCycle(nodes, edges, fromId, toId) {
  if (fromId === toId) return true;
  const adj = new Map();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  });
  if (adj.has(fromId)) adj.get(fromId).push(toId);

  const visited = new Set();
  const stack = [toId];
  while (stack.length > 0) {
    const curr = stack.pop();
    if (curr === fromId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const nxt of adj.get(curr) || []) {
      stack.push(nxt);
    }
  }
  return false;
}

export function topoSort(nodes, edges) {
  const inDeg = new Map();
  const adj = new Map();
  nodes.forEach((n) => {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  });
  edges.forEach((e) => {
    if (adj.has(e.from) && inDeg.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDeg.set(e.to, inDeg.get(e.to) + 1);
    }
  });
  const queue = [];
  inDeg.forEach((deg, id) => {
    if (deg === 0) queue.push(id);
  });
  const order = [];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const nxt of adj.get(id) || []) {
      inDeg.set(nxt, inDeg.get(nxt) - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
  }
  // Append any cyclic nodes at the end for iterative mode
  nodes.forEach((n) => {
    if (!order.includes(n.id)) order.push(n.id);
  });
  return order;
}

export function autoArrangeDAG(nodes, edges) {
  const layer = new Map();
  const inDeg = new Map();
  const adj = new Map();
  nodes.forEach((n) => {
    layer.set(n.id, 0);
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  });
  edges.forEach((e) => {
    if (adj.has(e.from) && inDeg.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDeg.set(e.to, inDeg.get(e.to) + 1);
    }
  });
  const queue = [];
  inDeg.forEach((d, id) => { if (d === 0) queue.push(id); });
  while (queue.length > 0) {
    const id = queue.shift();
    const curL = layer.get(id);
    for (const nxt of adj.get(id) || []) {
      layer.set(nxt, Math.max(layer.get(nxt), curL + 1));
      inDeg.set(nxt, inDeg.get(nxt) - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
  }
  const byLayer = new Map();
  nodes.forEach((n) => {
    const l = layer.get(n.id) || 0;
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l).push(n);
  });

  const updated = [...nodes];
  let xCursor = 60;
  const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
  sortedLayers.forEach((l) => {
    const group = byLayer.get(l);
    let yCursor = 80;
    let maxW = 280;
    group.forEach((n) => {
      const idx = updated.findIndex((u) => u.id === n.id);
      if (idx !== -1) {
        updated[idx] = { ...updated[idx], x: xCursor, y: yCursor };
        yCursor += (n.h || 200) + 40;
        maxW = Math.max(maxW, n.w || 280);
      }
    });
    xCursor += maxW + 80;
  });
  return updated;
}
