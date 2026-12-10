"use client";

import { useLoad } from "@/components/useLoad";
import Link from "next/link";
import { useCallback, useState, type DragEvent } from "react";
import { PIPELINE_STAGES, segmentLabel } from "@/lib/constants";
import { api, errMsg } from "@/components/api";
import type { BoardCard } from "@/components/types";
import { Empty, ErrorBox, Loading, PageHeader, VerdictBadge, btnSecondary, input } from "@/components/ui";

const stageLabel = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default function PipelinePage() {
  const [cards, setCards] = useState<BoardCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ companies: BoardCard[] }>("/api/board");
      setCards(r.companies ?? []);
    } catch (e) {
      setError(errMsg(e));
      setCards((c) => c ?? []);
    }
  }, []);

  useLoad(load);

  async function update(id: number, patch: Partial<Pick<BoardCard, "stage" | "owner" | "notes">>) {
    const prev = cards;
    setCards((cs) => (cs ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)));
    try {
      await api("/api/board", { method: "PATCH", body: { company_id: id, ...patch } });
      setError(null);
    } catch (e) {
      setCards(prev);
      setError(errMsg(e));
    }
  }

  function onDrop(e: DragEvent, stage: string) {
    e.preventDefault();
    setDragOver(null);
    const id = Number(e.dataTransfer.getData("text/plain"));
    const card = cards?.find((c) => c.id === id);
    if (card && (card.stage ?? "new") !== stage) void update(id, { stage });
  }

  return (
    <div>
      <PageHeader
        title="Pipeline"
        subtitle="Drag cards between stages, or use the stage menu on each card."
        actions={
          <button className={btnSecondary} onClick={load}>
            Refresh
          </button>
        }
      />
      <ErrorBox error={error} onRetry={load} />
      {cards == null ? (
        <Loading />
      ) : cards.length === 0 ? (
        <Empty title="The board is empty">
          Run the pipeline from the <Link className="text-indigo-600 hover:underline" href="/">Dashboard</Link>; qualified companies land in “New”.
        </Empty>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {PIPELINE_STAGES.map((stage) => {
            const col = cards.filter((c) => (c.stage ?? "new") === stage).sort((a, b) => (b.score_total ?? -1) - (a.score_total ?? -1));
            return (
              <div
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(stage);
                }}
                onDragLeave={() => setDragOver((s) => (s === stage ? null : s))}
                onDrop={(e) => onDrop(e, stage)}
                className={`flex w-64 shrink-0 flex-col rounded-lg border p-2 transition ${
                  dragOver === stage ? "border-indigo-400 bg-indigo-50" : "border-gray-200 bg-gray-100/70"
                }`}
              >
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">{stageLabel(stage)}</span>
                  <span className="rounded-full bg-white px-2 text-xs text-gray-500">{col.length}</span>
                </div>
                <div className="flex min-h-24 flex-col gap-2">
                  {col.map((c) => (
                    <BoardCardView key={c.id} card={c} onUpdate={(p) => update(c.id, p)} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BoardCardView({ card, onUpdate }: { card: BoardCard; onUpdate: (p: Partial<Pick<BoardCard, "stage" | "owner" | "notes">>) => void }) {
  const [editing, setEditing] = useState(false);
  const [owner, setOwner] = useState(card.owner ?? "");
  const [notes, setNotes] = useState(card.notes ?? "");

  return (
    <div
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(card.id));
        e.dataTransfer.effectAllowed = "move";
      }}
      className="cursor-grab rounded-md border border-gray-200 bg-white p-2.5 text-sm shadow-xs active:cursor-grabbing"
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/company/${card.id}`} className="font-medium text-gray-900 hover:text-indigo-700 hover:underline">
          {card.name}
        </Link>
        {card.score_total != null && <span className="rounded bg-indigo-50 px-1.5 text-xs font-semibold text-indigo-700">{card.score_total}</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
        {segmentLabel(card.segment)} <VerdictBadge verdict={card.verdict} />
      </div>
      {!editing && (card.owner || card.notes) && (
        <div className="mt-1.5 text-xs text-gray-600">
          {card.owner && <div>Owner: {card.owner}</div>}
          {card.notes && <div className="line-clamp-3 whitespace-pre-wrap text-gray-500">{card.notes}</div>}
        </div>
      )}
      {editing ? (
        <div className="mt-2 space-y-1.5">
          <input className={`${input} w-full text-xs`} placeholder="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
          <textarea className={`${input} min-h-16 w-full text-xs`} placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex gap-2">
            <button
              className="rounded bg-indigo-600 px-2 py-1 text-xs font-medium text-white hover:bg-indigo-700"
              onClick={() => {
                onUpdate({ owner, notes });
                setEditing(false);
              }}
            >
              Save
            </button>
            <button className="rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <select
            className="flex-1 rounded border border-gray-300 px-1.5 py-0.5 text-xs"
            value={card.stage ?? "new"}
            onChange={(e) => onUpdate({ stage: e.target.value })}
            aria-label="Move to stage"
          >
            {PIPELINE_STAGES.map((s) => (
              <option key={s} value={s}>
                {stageLabel(s)}
              </option>
            ))}
          </select>
          <button className="text-xs text-indigo-600 hover:underline" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      )}
    </div>
  );
}
