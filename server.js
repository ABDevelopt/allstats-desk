/* eslint-disable @typescript-eslint/no-require-imports */
// Keep native thread pools minimal on CloudLinux shared hosting (strict NPROC limits).
process.env.OMP_NUM_THREADS = process.env.OMP_NUM_THREADS || "1";
process.env.OPENBLAS_NUM_THREADS = process.env.OPENBLAS_NUM_THREADS || "1";
process.env.MKL_NUM_THREADS = process.env.MKL_NUM_THREADS || "1";

const dns = require("dns");
const http = require("http");
const net = require("net");
const next = require("next");

// Shared hosting (cPanel/CloudLinux) often drops IPv6 egress; prefer IPv4 to avoid Node fetch failures.
if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}
if (typeof net.setDefaultAutoSelectFamily === "function") {
  net.setDefaultAutoSelectFamily(false);
}

const dev = process.env.NODE_ENV === "development";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = Number.parseInt(process.env.PORT || "3050", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    const server = http.createServer(async (req, res) => {
      try {
        await handle(req, res);
      } catch (err) {
        console.error("Unhandled request error:", err);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end("Internal Server Error");
        }
      }
    });

    // Hardening against Slowloris and socket exhaustion (90s allows slow BPS PDF transfers)
    server.headersTimeout = 10_000;
    server.requestTimeout = 90_000;
    server.keepAliveTimeout = 5_000;
    server.maxHeadersCount = 64;

    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`> Received ${signal}, shutting down Allstats Desk gracefully...`);

      const forceExitTimer = setTimeout(() => {
        console.error("> Graceful shutdown timed out, forcing exit.");
        if (typeof server.closeAllConnections === "function") {
          server.closeAllConnections();
        }
        process.exit(1);
      }, 5_000);
      if (typeof forceExitTimer.unref === "function") {
        forceExitTimer.unref();
      }

      server.close(async (closeErr) => {
        if (closeErr) {
          console.error("Error while closing HTTP server:", closeErr);
        }
        try {
          if (typeof app.close === "function") {
            await app.close();
          }
        } catch (appCloseErr) {
          console.error("Error while closing Next.js app:", appCloseErr);
        }
        clearTimeout(forceExitTimer);
        process.exit(closeErr ? 1 : 0);
      });

      if (typeof server.closeIdleConnections === "function") {
        server.closeIdleConnections();
      }
    };

    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));

    server.listen(port, hostname, () => {
      const trustProxy = (process.env.TRUST_PROXY || "none").trim().toLowerCase();
      if (process.env.NODE_ENV === "production" && trustProxy === "none") {
        console.warn(
          "> [security] TRUST_PROXY=none in production: behind a reverse proxy all clients share one rate-limit bucket ('direct'). Set TRUST_PROXY=single-proxy or cloudflare.",
        );
      }
      console.log(`> Allstats Desk ready on http://${hostname}:${port}`);
    });
  })
  .catch((err) => {
    console.error("Failed to prepare Next.js app:", err);
    process.exit(1);
  });
