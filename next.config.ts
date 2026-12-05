import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

function getLocalNetworkHosts(): string[] {
  const hosts = new Set<string>(["localhost", "127.0.0.1"]);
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

const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: getLocalNetworkHosts(),
  serverExternalPackages: [
    "@huggingface/transformers",
    "onnxruntime-node",
    "pino",
    "thread-stream",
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
