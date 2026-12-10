// Quick check that a Gemini key + model work with Google Search grounding. Usage: npm run smoke:gemini
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { grounded } from "../src/lib/gemini";

(async () => {
  const t = Date.now();
  try {
    const r = await grounded<{ figures: unknown[] }>(
      'Find publicly reported monthly active users (MAU) for PhonePe India. Return ONLY JSON {"figures":[{"metric":"MAU","value":0,"as_of":"","source_url":"","quote":""}]}',
    );
    console.log(`OK in ${Date.now() - t} ms; ${r.sources.length} grounded sources:`, r.sources.slice(0, 5).map((s) => s.domain).join(", "));
    console.log("Parsed:", JSON.stringify(r.data).slice(0, 600));
  } catch (e) {
    console.log("ERROR:", String((e as Error).message).slice(0, 500));
    process.exit(1);
  }
})();
