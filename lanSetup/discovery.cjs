const { createSocket } = require("node:dgram");
const { randomBytes } = require("node:crypto");
const { hostname, networkInterfaces } = require("node:os");

const port = 17634;
const query = /^MOVYO_DISCOVER_V1 ([a-f0-9]{32})$/;
const reply = /^MOVYO_SERVER_V1 ([a-f0-9]{32}) ([A-Za-z0-9._-]{1,63})$/;

function startDiscoveryResponder({ address = "0.0.0.0", port: listenPort = port, name = hostname() } = {}) {
  const server = createSocket("udp4");
  const label = name.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 63) || "Movyo";
  server.on("message", (message, sender) => {
    if (message.length !== 50) return;
    const match = query.exec(message.toString("latin1"));
    if (!match) return;
    server.send(`MOVYO_SERVER_V1 ${match[1]} ${label}`, sender.port, sender.address, () => {});
  });
  server.bind(listenPort, address);
  return server;
}

function broadcasts() {
  const destinations = new Set(["255.255.255.255"]);
  for (const links of Object.values(networkInterfaces())) {
    for (const link of links || []) {
      if (link.family !== "IPv4" || link.internal) continue;
      const mask = link.netmask.split(".").map(Number);
      if (mask[3] >= 254) continue;
      destinations.add(link.address.split(".").map((part, index) => Number(part) | (255 ^ mask[index])).join("."));
    }
  }
  return [...destinations];
}

function discoverServers({ destinations = broadcasts(), targetPort = port, timeout = 1800 } = {}) {
  return new Promise((resolve) => {
    const socket = createSocket("udp4");
    const nonce = randomBytes(16).toString("hex");
    const results = new Map();
    const timer = setTimeout(finish, timeout);
    function finish() {
      clearTimeout(timer);
      try { socket.close(); } catch {}
      resolve([...results.values()]);
    }
    socket.once("error", finish);
    socket.on("message", (data, sender) => {
      if (sender.port !== targetPort || data.length > 120) return;
      const match = reply.exec(data.toString("latin1"));
      if (match?.[1] === nonce) {
        results.set(sender.address, { name: match[2], origin: `https://${sender.address}:17633` });
      }
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      for (const address of destinations) socket.send(`MOVYO_DISCOVER_V1 ${nonce}`, targetPort, address, () => {});
    });
  });
}

module.exports = { startDiscoveryResponder, discoverServers };
