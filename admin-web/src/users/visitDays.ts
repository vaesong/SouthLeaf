import { beijingParts, formatDate } from "../content/format";

export interface DatedVisit {
  id: string;
  occurredAt: string;
}

export interface VisitDay<T extends DatedVisit> {
  key: string;
  label: string;
  sub: string;
  meta: string;
  visits: T[];
}

export interface PageRank {
  page: string;
  label: string;
  count: number;
  percent: number;
}

function sameDay(
  left: NonNullable<ReturnType<typeof beijingParts>>,
  right: NonNullable<ReturnType<typeof beijingParts>>,
) {
  return left.year === right.year && left.month === right.month && left.day === right.day;
}

function dayKey(parts: NonNullable<ReturnType<typeof beijingParts>>) {
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

function byTime<T extends DatedVisit>(left: T, right: T) {
  const delta = Date.parse(left.occurredAt) - Date.parse(right.occurredAt);
  if (delta !== 0 && !Number.isNaN(delta)) return delta;
  return left.id.localeCompare(right.id);
}

/** Newest Beijing day first. Within a day, earliest visit first. */
export function groupVisitsByDay<T extends DatedVisit>(
  visits: readonly T[],
  now = new Date(),
): VisitDay<T>[] {
  const today = beijingParts(now);
  const yesterday = beijingParts(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const groups = new Map<
    string,
    { parts: NonNullable<ReturnType<typeof beijingParts>>; visits: T[] }
  >();
  const unknown: T[] = [];

  for (const visit of visits) {
    const parts = beijingParts(visit.occurredAt);
    if (!parts) {
      unknown.push(visit);
      continue;
    }
    const key = dayKey(parts);
    const group = groups.get(key);
    if (group) group.visits.push(visit);
    else groups.set(key, { parts, visits: [visit] });
  }

  const days = [...groups.entries()]
    .sort((left, right) => (left[0] < right[0] ? 1 : left[0] > right[0] ? -1 : 0))
    .map(([key, group]) => {
      const ordered = [...group.visits].sort(byTime);
      const when =
        today && sameDay(group.parts, today)
          ? "今天"
          : yesterday && sameDay(group.parts, yesterday)
            ? "昨天"
            : "";
      const sub = [group.parts.weekday, when].filter(Boolean).join(" · ");
      const meta = [sub, `${ordered.length} 次`].filter(Boolean).join(" · ");
      return {
        key,
        label: formatDate(ordered[0].occurredAt),
        sub,
        meta,
        visits: ordered,
      };
    });

  if (unknown.length > 0) {
    days.push({
      key: "unknown",
      label: "时间待定",
      sub: "",
      meta: `${unknown.length} 次`,
      visits: [...unknown].sort(byTime),
    });
  }
  return days;
}

/** Ranks visited pages by descending hit count, with percentage relative to top page. */
export function rankVisitPages<T extends { page: string }>(
  visits: readonly T[],
  labelOf: (page: string) => string,
): PageRank[] {
  const counts = new Map<string, number>();
  for (const visit of visits) {
    counts.set(visit.page, (counts.get(visit.page) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .map(([page, count]) => ({ page, label: labelOf(page), count }))
    .sort(
      (left, right) => right.count - left.count || left.label.localeCompare(right.label, "zh-CN"),
    );
  const top = ranked[0]?.count ?? 1;
  return ranked.map((item) => ({
    ...item,
    percent: Math.max(8, Math.round((item.count / top) * 100)),
  }));
}

/** Extracts the first non-empty line of a staff note for display next to the user title. */
export function noteTitleTag(note: string | null | undefined, maxLength = 20): string {
  if (!note) return "";
  const firstLine =
    note
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  if (!firstLine) return "";
  const chars = [...firstLine];
  if (chars.length <= maxLength) return firstLine;
  return `${chars.slice(0, maxLength).join("")}…`;
}
