import express from "express";
import axios from "axios";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const app = express();
const port = 3000;

const reject = (res) => {
  res.status(400).send("Please provide a valid url");
};

const isPrivateAddress = (address) => {
  const normalized = address.startsWith("::ffff:") ? address.slice(7) : address;
  if (normalized === "::1" || normalized === "0.0.0.0") return true;
  const lower = normalized.toLowerCase();
  if (
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  )
    return true;

  const parts = normalized.split(".").map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)
  ) {
    return false;
  }

  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
};

app.get("/proxy", async (req, res) => {
  const rawUrl = req.query.url;
  if (typeof rawUrl !== "string" || !rawUrl.startsWith("https://")) {
    reject(res);
    return;
  }

  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    reject(res);
    return;
  }

  const hostname = target.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    target.username ||
    target.password ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    /^\d+$/.test(hostname)
  ) {
    reject(res);
    return;
  }

  try {
    const addresses = isIP(hostname)
      ? [{ address: hostname }]
      : await lookup(hostname, { all: true });
    if (
      addresses.length === 0 ||
      addresses.some((entry) => isPrivateAddress(entry.address))
    ) {
      reject(res);
      return;
    }
  } catch {
    reject(res);
    return;
  }

  try {
    const response = await axios.get(target.toString(), {
      maxRedirects: 0,
      timeout: 15000,
      responseType: "text",
    });
    res.status(response.status).send(response.data);
  } catch {
    res.status(502).send("Upstream request failed");
  }
});

app.listen(port, () => console.log(`Proxy listening on port ${port}`));
