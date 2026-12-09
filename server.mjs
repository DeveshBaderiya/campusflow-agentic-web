import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const cleanPath = (req.url || "/").split("?")[0];
  const rel = cleanPath === "/" ? "index.html" : cleanPath.slice(1);
  const target = path.resolve(PUBLIC_DIR, rel);
  if (!target.startsWith(PUBLIC_DIR) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(target);
  const ctype =
    ext === ".html" ? "text/html" : ext === ".css" ? "text/css" : ext === ".js" ? "application/javascript" : "application/json";
  res.writeHead(200, { "Content-Type": `${ctype}; charset=utf-8` });
  res.end(fs.readFileSync(target));
});

const port = Number(process.env.PORT || 8769);
server.listen(port, "127.0.0.1", () => {
  console.log(`CampusFlow Open Agentic Web serving on http://127.0.0.1:${port}`);
});
