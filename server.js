import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ratesHandler from "./api/rates.js";
import quoteHandler from "./api/quote.js";
import walletHandler from "./api/wallet.js";
import manifestHandler from "./api/actions-manifest.js";
import actionsPayHandler from "./api/actions-pay.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv(path.join(__dirname, ".env.local"));
loadDotEnv(path.join(__dirname, ".env"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  const p = url.pathname;

  if (p === "/api/rates") return ratesHandler(req, res);
  if (p === "/api/quote") return quoteHandler(req, res);
  if (p === "/api/wallet") return walletHandler(req, res);
  if (p === "/actions.json" || p === "/api/actions-manifest") return manifestHandler(req, res);
  if (p === "/api/actions/pay" || p === "/api/actions-pay") return actionsPayHandler(req, res);

  const safePath = p === "/" ? "/index.html" : p;
  const fullPath = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    const indexPath = path.join(PUBLIC_DIR, "index.html");
    if (fs.existsSync(indexPath)) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(fs.readFileSync(indexPath));
      return;
    }
    res.statusCode = 404;
    res.end("Not found");
    return;
  }

  const ext = path.extname(fullPath);
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  res.end(fs.readFileSync(fullPath));
});

const PORT = Number(process.env.PORT || 3102);
server.listen(PORT, "127.0.0.1", () => {
  console.log(`PayAnySol running at http://127.0.0.1:${PORT}`);
});
