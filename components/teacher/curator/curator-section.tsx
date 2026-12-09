"use client";

import dynamic from "next/dynamic";
import {
  CalendarDays,
  ChartColumn,
  Download,
  FileCheck2,
  LoaderCircle,
  Megaphone,
  Users,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, Glass, GlassSkeleton } from "@/components/glass/glass";
import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import { primaryButtonClass, secondaryButtonClass } from "@/components/ui/modal";
import { useShownScreens } from "@/components/ui/lazy-screens";
import { toastDataError } from "@/components/ui/data-error-toast";
import { groupLine, type Group } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import {
  curatedGroups,
  curatorRoster,
  groupSummary,
  studentProgress,
  withGroupData,
  type GroupData,
  type StudentContact,
} from "@/lib/curator/data";
import { curatorApi } from "@/lib/curator/client";
import { tr } from "@/lib/i18n";
import { useTeacherId } from "../data";
import { StudentsPanel } from "./curator-students";
import { ProgressPanel } from "./curator-progress";

const SchedulePanel = dynamic(
  () => import("./curator-schedule").then((m) => m.SchedulePanel),
  { ssr: false, loading: () => <GlassSkeleton className="h-40 rounded-2xl" /> },
);
const PaymentsPanel = dynamic(
  () => import("./curator-payments").then((m) => m.PaymentsPanel),
  { ssr: false, loading: () => <GlassSkeleton className="h-40 rounded-2xl" /> },
);
const CertificatesPanel = dynamic(
  () => import("./curator-certificates").then((m) => m.CertificatesPanel),
  { ssr: false, loading: () => <GlassSkeleton className="h-40 rounded-2xl" /> },
);
const AnnouncementModal = dynamic(
  () =>
    import("@/components/notifications-center/announcement-modal").then(
      (m) => m.AnnouncementModal,
    ),
  { ssr: false },
);

type Part = "students" | "progress" | "schedule" | "payments" | "certificates";

const PARTS: { id: Part; icon: typeof Users; label: () => string }[] = [
  { id: "students", icon: Users, label: () => tr("teacher.curator.part_students") },
  { id: "progress", icon: ChartColumn, label: () => tr("teacher.curator.part_progress") },
  { id: "schedule", icon: CalendarDays, label: () => tr("teacher.curator.part_schedule") },
  { id: "payments", icon: Wallet, label: () => tr("teacher.curator.part_payments") },
  { id: "certificates", icon: FileCheck2, label: () => tr("teacher.curator.part_certificates") },
];

/** Есть ли у преподавателя кураторские группы (пункт меню «Моя группа»). */
export function useIsCurator() {
  const db = useDatabase();
  const teacherId = useTeacherId();
  return curatedGroups(db, teacherId).length > 0;
}

/**
 * «Моя группа» (/teacher#curator) — только у куратора группы
 * (groups.curator_id). Несколько групп — по вкладке на каждую.
 */
export function CuratorSection({ now }: { now: Date | null }) {
  const db = useDatabase();
  const teacherId = useTeacherId();
  const groups = curatedGroups(db, teacherId);
  const [picked, setPicked] = useState<string | null>(null);
  const group = groups.find((g) => g.id === picked) ?? groups[0];

  if (!group)
    return <EmptyState icon={<Users className="size-6 text-blk-muted" />} text={tr("teacher.curator.no_groups")} />;

  return (
    <div className="flex flex-col gap-5">
      {groups.length > 1 && (
        <GlassTabs label={tr("teacher.curator.groups_label")} className="w-full overflow-x-auto sm:w-fit">
          {groups.map((g) => (
            <GlassTab
              key={g.id}
              active={g.id === group.id}
              onClick={() => setPicked(g.id)}
              className="flex-1 font-mono sm:flex-none"
            >
              {g.id}
            </GlassTab>
          ))}
        </GlassTabs>
      )}
      <CuratorGroup key={group.id} group={group} now={now} />
    </div>
  );
}

type Loaded =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: GroupData };

function CuratorGroup({ group, now }: { group: Group; now: Date | null }) {
  const db = useDatabase();
  const [part, setPart] = useState<Part>("students");
  const shown = useShownScreens<Part>(part);
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [version, setVersion] = useState(0);
  const [contacts, setContacts] = useState<StudentContact[]>([]);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const roster = curatorRoster(db, group.id);
  const ids = roster.map((s) => s.id);
  const idsKey = ids.join(",");

  useEffect(() => {
    let alive = true;
    const studentIds = idsKey ? idsKey.split(",") : [];
    curatorApi
      .groupData(db, group.id, studentIds)
      .then((data) => alive && setLoaded({ status: "ready", data }))
      .catch((e: unknown) => {
        if (alive)
          setLoaded({
            status: "error",
            message: (e as Error)?.message || tr("teacher.curator.load_error"),
          });
      });
    curatorApi
      .contacts(studentIds)
      .then((c) => {
        if (!alive) return;
        setContacts(c);
        setContactsError(null);
      })
      .catch((e: unknown) => alive && setContactsError((e as Error)?.message ?? ""));
    return () => {
      alive = false;
    };
    // db — только для демо (там данные уже в снимке); перечитываем по группе и составу
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id, idsKey, version]);

  const full = useMemo(
    () => withGroupData(db, loaded.status === "ready" ? loaded.data : null),
    [db, loaded],
  );
  const progress = useMemo(
    () => (loaded.status === "ready" ? roster.map((s) => studentProgress(full, s)) : []),
    // roster — производное от full / db
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [full, loaded.status, idsKey],
  );
  const summary = groupSummary(progress);

  async function exportExcel() {
    if (exporting || loaded.status !== "ready") return;
    setExporting(true);
    try {
      const { downloadCuratorWorkbook } = await import("./curator-export");
      await downloadCuratorWorkbook({ db: full, group, progress, contacts });
      await curatorApi.logExport(group.id, roster.length).catch(() => undefined);
      toast.success(tr("teacher.curator.export_done"));
    } catch (e) {
      toastDataError(e, tr("teacher.curator.export_error"));
    } finally {
      setExporting(false);
    }
  }

  const line = groupLine(db, group.id);

  return (
    <div className="flex flex-col gap-4">
      <Glass className="flex flex-col gap-4 rounded-[var(--g-radius-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-blk-muted uppercase">
            {tr("teacher.curator.title")}
          </p>
          <h2 className="mt-1 text-xl font-semibold break-words">{line}</h2>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <Stat
              label={tr("teacher.curator.stat_students")}
              value={String(roster.filter((s) => s.status === "Активен").length)}
            />
            <Stat
              label={tr("teacher.curator.stat_attendance")}
              value={
                loaded.status !== "ready"
                  ? "…"
                  : summary.attendance === null
                    ? "—"
                    : `${summary.attendance}%`
              }
            />
            <Stat
              label={tr("teacher.curator.stat_risk")}
              value={loaded.status !== "ready" ? "…" : String(summary.risk)}
              danger={summary.risk > 0}
            />
          </dl>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:shrink-0 sm:justify-end">
          <button
            type="button"
            onClick={() => setComposing(true)}
            className={`${secondaryButtonClass} justify-center whitespace-nowrap`}
          >
            <Megaphone aria-hidden className="size-4" />
            {tr("teacher.curator.announce")}
          </button>
          <button
            type="button"
            onClick={exportExcel}
            disabled={exporting || loaded.status !== "ready"}
            aria-busy={exporting}
            className={`${primaryButtonClass} justify-center whitespace-nowrap disabled:opacity-60`}
          >
            {exporting ? (
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
            ) : (
              <Download aria-hidden className="size-4" />
            )}
            {tr("teacher.curator.export")}
          </button>
        </div>
      </Glass>

      <GlassTabs label={tr("teacher.curator.parts_label")} className="w-full flex-wrap sm:w-fit">
        {PARTS.map(({ id, icon, label }) => (
          <GlassTab
            key={id}
            id={`curator-tab-${id}`}
            panel={`curator-panel-${id}`}
            icon={icon}
            active={part === id}
            onClick={() => setPart(id)}
            className="shrink-0"
          >
            {label()}
          </GlassTab>
        ))}
      </GlassTabs>

      {loaded.status === "error" && (
        <EmptyState text={loaded.message}>
          <button type="button" onClick={() => setVersion((v) => v + 1)} className={secondaryButtonClass}>
            {tr("teacher.curator.retry")}
          </button>
        </EmptyState>
      )}

      <Panel id="students" active={part}>
        <StudentsPanel
          roster={roster}
          contacts={contacts}
          contactsError={contactsError}
          onSaved={(c) =>
            setContacts((list) => [...list.filter((x) => x.studentId !== c.studentId), c])
          }
        />
      </Panel>
      <Panel id="progress" active={part}>
        {loaded.status === "loading" ? <PanelSkeleton /> : loaded.status === "ready" && <ProgressPanel rows={progress} />}
      </Panel>
      <Panel id="schedule" active={part}>
        {shown("schedule") &&
          (loaded.status === "loading" ? <PanelSkeleton /> : <SchedulePanel db={full} group={group.id} now={now} />)}
      </Panel>
      <Panel id="payments" active={part}>
        {shown("payments") && <PaymentsPanel roster={roster} />}
      </Panel>
      <Panel id="certificates" active={part}>
        {shown("certificates") && <CertificatesPanel roster={roster} />}
      </Panel>

      {composing && <AnnouncementModal groups={[group.id]} onClose={() => setComposing(false)} />}
    </div>
  );
}

function Panel({ id, active, children }: { id: Part; active: Part; children: React.ReactNode }) {
  return (
    <div
      id={`curator-panel-${id}`}
      role="tabpanel"
      aria-labelledby={`curator-tab-${id}`}
      hidden={active !== id}
    >
      {children}
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-3">
      <GlassSkeleton className="h-14 rounded-2xl" />
      <GlassSkeleton className="h-40 rounded-2xl" />
    </div>
  );
}

function Stat({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-blk-muted">{label}</dt>
      <dd className={`font-semibold tabular-nums ${danger ? "text-[#ff8a94]" : "text-blk-text"}`}>{value}</dd>
    </div>
  );
}
