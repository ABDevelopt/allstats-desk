import { networkInterfaces } from "node:os";

function getLocalNetworkHosts() {
  const hosts = new Set(["localhost", "127.0.0.1"]);
  const nets = networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal && entry.address) {
        hosts.add(entry.address);
      }
    }
  }
  return [...hosts];
}

/** @type {import("next").NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: getLocalNetworkHosts(),
  serverExternalPackages: [
    "@huggingface/transformers",
    "onnxruntime-node",
    "pino",
    "thread-stream",
    "unpdf",
    "pdf-lib",
  ],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.bps.go.id",
      },
    ],
  },
};

export default nextConfig;
