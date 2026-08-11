import { eq } from "drizzle-orm";
import { db } from "../src/db/index.js";
import { admins } from "../src/db/schema.js";
import { hashPassword } from "../src/auth/password.js";

const [email, password] = process.argv.slice(2);

if (!email || !password) {
  console.error("Usage: npx tsx scripts/create-admin.ts <email> <password>");
  process.exit(1);
}

const existing = await db.select().from(admins).where(eq(admins.email, email)).limit(1);

if (existing.length > 0) {
  console.log(`Admin ${email} already exists — nothing to do.`);
} else {
  await db.insert(admins).values({
    email,
    passwordHash: await hashPassword(password),
  });
  console.log(`Created admin: ${email}`);
}

process.exit(0);
