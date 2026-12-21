#!/usr/bin/env node
// Usage: node scripts/create-user.mjs <username> <password> [email|-] [admin|user]
import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [, , rawUsername, password, rawEmail = "-", rawRole = "user"] = process.argv;
if (!rawUsername || !password) {
  console.error("Usage: node scripts/create-user.mjs <username> <password> [email|-] [admin|user]");
  process.exit(1);
}
const username = rawUsername.trim().toLowerCase();
if (!/^[a-zA-Z0-9._-]{3,24}$/.test(username)) {
  console.error("Username must be 3–24 characters (letters, numbers, ., _, -).");
  process.exit(1);
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}
const email = rawEmail && rawEmail !== "-" ? rawEmail.trim().toLowerCase() : undefined;
if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Invalid email address.");
  process.exit(1);
}
const role = rawRole === "admin" ? "admin" : "user";
const tier = email ? "t2" : "t1";
const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
const usersFile = path.join(dataDir, "users.json");

let users = [];
try {
  const parsed = JSON.parse(readFileSync(usersFile, "utf8"));
  if (Array.isArray(parsed)) users = parsed;
} catch {
  users = [];
}

if (users.some((u) => (u.username || "").toLowerCase() === username)) {
  console.error(`Username already exists: ${username}`);
  process.exit(1);
}
if (email && users.some((u) => (u.email || "").toLowerCase() === email)) {
  console.error(`Email already exists: ${email}`);
  process.exit(1);
}

const salt = randomBytes(16).toString("hex");
const derived = scryptSync(password, salt, 64).toString("hex");
const user = {
  id: `${Date.now()}-${randomBytes(3).toString("hex")}`,
  tier,
  username,
  ...(email ? { email, emailVerified: false } : {}),
  passwordHash: `scrypt$${salt}$${derived}`,
  role,
  createdAt: new Date().toISOString(),
};

users.push(user);
mkdirSync(path.dirname(usersFile), { recursive: true });
writeFileSync(usersFile, JSON.stringify(users, null, 2) + "\n", "utf8");
console.log(`Created ${tier.toUpperCase()} ${role} user ${username}${email ? ` (${email})` : ""} in ${usersFile}`);
