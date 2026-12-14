import fs from "node:fs";
import path from "node:path";
import { api } from "@/services/api";
import type { Book } from "@/types/api";

export const PHASE = process.env.INTEGRATION_PHASE ?? "1";
export const LLM = process.env.INTEGRATION_LLM!;
export const fixture = (name: string) => path.join(process.env.FIXTURE_DIR!, name);
export const pdfFile = (name: string, uploadName = name) => new File([fs.readFileSync(fixture(name))], uploadName, { type: "application/pdf" });
export const readState = () => JSON.parse(fs.readFileSync(process.env.STATE_FILE!, "utf8"));
export const writeState = (s: object) => fs.writeFileSync(process.env.STATE_FILE!, JSON.stringify(s));

export async function waitForBook(id: string, want: Book["status"][] = ["ready"], timeoutMs = 25_000): Promise<Book> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const b = await api.book(id);
    if (want.includes(b.status)) return b;
    if (b.status === "failed" && !want.includes("failed")) throw new Error(`book failed: ${b.status_detail}`);
    if (Date.now() > end) throw new Error(`timed out waiting for ${want} (status ${b.status})`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
export const llmLog = async (): Promise<{ system: string; user: string; model: string; auth: string; max_tokens: number; history: { role: string; content: string }[] }[]> =>
  (await fetch(`${LLM}/_requests`)).json();
