import type { Snapshot } from "./graph/layout";

type PreparedWindow = {
  sessionId: string; startMs: number; endMs: number; duration: number; losses: string[];
};
export type DeltaRow = {
  method: string; id: string; quality: string; baseline: number; current: number; delta: number; relative: number | null;
  match?: string; version?: string;
};
export type DiffReport = {
  rows: DeltaRow[]; compared: number; missing: number; partial: number; differentQuality: number;
  identities: { added: number; removed: number; ambiguous: number; unknown: number };
};
export function profileWindow(snapshot: Snapshot, metric: string): PreparedWindow;
export function compareWindows(baseline: PreparedWindow, current: PreparedWindow): DiffReport;
