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
