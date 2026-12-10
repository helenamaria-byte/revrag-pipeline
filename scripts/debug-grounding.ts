import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { GoogleGenAI } from "@google/genai";
(async () => {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  const res = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
    contents: 'Use Google Search to research this now. Find publicly reported MAU for PhonePe India. Return ONLY JSON {"figures":[{"metric":"MAU","value":0,"as_of":"","source_url":"","quote":""}]}',
    config: { tools: [{ googleSearch: {} }], temperature: 0.1 },
  });
  console.log("n candidates:", res.candidates?.length);
  for (const c of res.candidates ?? []) {
    const gm = c.groundingMetadata;
    console.log("gm keys:", gm ? Object.keys(gm) : gm, "chunks:", gm?.groundingChunks?.length, "queries:", gm?.webSearchQueries?.length);
    console.log("parts:", c.content?.parts?.map((p) => Object.keys(p).join("+")).join(" | "));
  }
  console.log("text has redirect:", /vertexaisearch/.test(res.text ?? ""));
})();
