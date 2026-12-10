import { q } from "./db";
import { DEFAULT_ICP, Icp } from "./constants";

export async function getIcp(): Promise<Icp> {
  const rows = await q<{ value: Partial<Icp> }>(`SELECT value FROM settings WHERE key='icp'`);
  return { ...DEFAULT_ICP, ...(rows[0]?.value ?? {}) };
}

export async function saveIcp(icp: Partial<Icp>): Promise<Icp> {
  const merged = { ...(await getIcp()), ...icp };
  await q(
    `INSERT INTO settings(key, value) VALUES ('icp', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
    [JSON.stringify(merged)],
  );
  return merged;
}

export type Sender = { sender_name: string; sender_title: string; sender_company: string; sender_email: string };
const DEFAULT_SENDER: Sender = { sender_name: "", sender_title: "", sender_company: "RevRag", sender_email: "" };

export async function getSender(): Promise<Sender> {
  const rows = await q<{ value: Partial<Sender> }>(`SELECT value FROM settings WHERE key='sender'`);
  const v = { ...DEFAULT_SENDER, ...(rows[0]?.value ?? {}) };
  return { ...v, sender_company: v.sender_company?.trim() || "RevRag" };
}

export async function saveSender(patch: Partial<Sender>): Promise<Sender> {
  const merged = { ...(await getSender()), ...patch };
  await q(
    `INSERT INTO settings(key, value) VALUES ('sender', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
    [JSON.stringify(merged)],
  );
  return merged;
}
