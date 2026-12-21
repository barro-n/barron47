#!/usr/bin/env node
// Usage: node scripts/create-user.mjs <email> <password> [admin|user]
import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [, , rawEmail, password, rawRole = "user"] = process.argv;
if (!rawEmail || !password) {
  console.error("Usage: node scripts/create-user.mjs <email> <password> [admin|user]");
  process.exit(1);
}
const email = rawEmail.trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Invalid email address.");
  process.exit(1);
}
if (password.length < 10) {
  console.error("Password must be at least 10 characters.");
  process.exit(1);
}
const role = rawRole === "admin" ? "admin" : "user";
const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
const usersFile = path.join(dataDir, "users.json");

let users = [];
try {
  const parsed = JSON.parse(readFileSync(usersFile, "utf8"));
  if (Array.isArray(parsed)) users = parsed;
} catch {
  users = [];
}

if (users.some((u) => (u.email || "").toLowerCase() === email)) {
  console.error(`User already exists for ${email}`);
  process.exit(1);
}

const salt = randomBytes(16).toString("hex");
const derived = scryptSync(password, salt, 64).toString("hex");
const user = {
  id: `${Date.now()}-${randomBytes(3).toString("hex")}`,
  email,
  username: email.split("@")[0] || email,
  passwordHash: `scrypt$${salt}$${derived}`,
  role,
  createdAt: new Date().toISOString(),
  mfaEnabled: false,
  mfaSecretEnc: null,
  recoveryCodeHashes: [],
};

users.push(user);
mkdirSync(path.dirname(usersFile), { recursive: true });
writeFileSync(usersFile, JSON.stringify(users, null, 2) + "\n", "utf8");
console.log(`Created ${role} user ${email} in ${usersFile}`);
