"use client";

import { Mail, Pencil, Phone, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmptyState, Glass } from "@/components/glass/glass";
import { GlassTable } from "@/components/glass/table";
import { curatorTable } from "./table-class";
import { StatusBadge, type StatusTone } from "@/components/glass/status-badge";
import { Avatar } from "@/components/ui/avatar";
import { Field, fieldClass, Modal, ModalActions } from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { fundingText, type Student, type StudentStatus } from "@/lib/data";
import { contactErrors, type StudentContact } from "@/lib/curator/data";
import { curatorApi } from "@/lib/curator/client";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const STATUS_TONE: Record<StudentStatus, StatusTone> = {
  Активен: "success",
  Академ: "warning",
  Отчислен: "danger",
};

export function StudentStatusBadge({ status }: { status: StudentStatus }) {
  return (
    <StatusBadge tone={STATUS_TONE[status]} dot>
      {valueLabel(status)}
    </StatusBadge>
  );
}

const dash = <span className="text-blk-muted">—</span>;

/**
 * Студенты кураторской группы: ФИО, статус, основа обучения, email входа и
 * контакты (телефон, контактный email — правит куратор). Статус, группу и
 * email входа меняет только администрация.
 */
export function StudentsPanel({
  roster,
  contacts,
  contactsError,
  onSaved,
}: {
  roster: Student[];
  contacts: StudentContact[];
  contactsError: string | null;
  onSaved: (c: StudentContact) => void;
}) {
  const [editing, setEditing] = useState<Student | null>(null);
  const byId = new Map(contacts.map((c) => [c.studentId, c]));

  if (!roster.length)
    return <EmptyState icon={<Users className="size-6 text-blk-muted" />} text={tr("teacher.curator.no_students")} />;

  const editButton = (s: Student) => (
    <button
      type="button"
      onClick={() => setEditing(s)}
      disabled={contactsError !== null}
      aria-label={tr("teacher.curator.edit_contacts_for", { name: s.name })}
      title={tr("teacher.curator.edit_contacts")}
      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-blk-border text-[#c9c9cf] transition-colors hover:bg-(--blk-surface-2) hover:text-blk-text disabled:opacity-40"
    >
      <Pencil aria-hidden className="size-4" />
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      {contactsError && (
        <p role="status" className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-2.5 text-sm text-amber-200">
          {contactsError}
        </p>
      )}

      {/* Телефон: карточки */}
      <ul className="flex flex-col gap-2 md:hidden" aria-label={tr("teacher.curator.part_students")}>
        {roster.map((s) => {
          const c = byId.get(s.id);
          return (
            <li key={s.id}>
              <Glass className="flex flex-col gap-3 rounded-2xl p-4">
                <div className="flex items-start gap-3">
                  <Avatar seed={s.id} name={s.name} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{s.name}</p>
                    <p className="font-mono text-xs text-blk-muted">{s.id}</p>
                  </div>
                  {editButton(s)}
                </div>
                <div className="flex flex-wrap gap-2">
                  <StudentStatusBadge status={s.status} />
                  {s.funding && <StatusBadge tone="neutral">{valueLabel(fundingText(s.funding))}</StatusBadge>}
                </div>
                <dl data-selectable className="grid gap-1.5 text-sm">
                  <ContactLine icon={Mail} label={tr("teacher.curator.login_email")} value={s.email} />
                  <ContactLine icon={Phone} label={tr("teacher.curator.phone")} value={c?.phone} />
                  <ContactLine icon={Mail} label={tr("teacher.curator.contact_email")} value={c?.email} />
                </dl>
              </Glass>
            </li>
          );
        })}
      </ul>

      {/* Шире — таблица */}
      <Glass className="hidden overflow-hidden rounded-[var(--g-radius-card)] md:block">
        <GlassTable className={curatorTable("min-w-[960px]")}>
          <thead>
            <tr>
              <th className="pl-5">{tr("teacher.curator.col_student")}</th>
              <th>{tr("teacher.curator.col_status")}</th>
              <th>{tr("teacher.curator.col_funding")}</th>
              <th>{tr("teacher.curator.login_email")}</th>
              <th>{tr("teacher.curator.phone")}</th>
              <th>{tr("teacher.curator.contact_email")}</th>
              <th className="pr-5">
                <span className="sr-only">{tr("teacher.curator.edit_contacts")}</span>
              </th>
            </tr>
          </thead>
          <tbody data-selectable>
            {roster.map((s) => {
              const c = byId.get(s.id);
              return (
                <tr key={s.id}>
                  <td className="pl-5">
                    <div className="flex items-center gap-3">
                      <Avatar seed={s.id} name={s.name} />
                      <div className="min-w-0">
                        <div className="font-medium text-blk-text">{s.name}</div>
                        <div className="font-mono text-xs text-blk-muted">{s.id}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <StudentStatusBadge status={s.status} />
                  </td>
                  <td>{s.funding ? valueLabel(fundingText(s.funding)) : dash}</td>
                  <td className="[overflow-wrap:anywhere]">{s.email || dash}</td>
                  <td className="whitespace-nowrap">{c?.phone || dash}</td>
                  <td className="[overflow-wrap:anywhere]">{c?.email || dash}</td>
                  <td className="pr-5 text-right">{editButton(s)}</td>
                </tr>
              );
            })}
          </tbody>
        </GlassTable>
      </Glass>

      {editing && (
        <ContactModal
          student={editing}
          contact={byId.get(editing.id)}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            onSaved(c);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function ContactLine({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Mail;
  label: string;
  value?: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-blk-muted" />
      <dt className="sr-only">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{value || <span className="text-blk-muted">—</span>}</dd>
    </div>
  );
}

function ContactModal({
  student,
  contact,
  onClose,
  onSaved,
}: {
  student: Student;
  contact?: StudentContact;
  onClose: () => void;
  onSaved: (c: StudentContact) => void;
}) {
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [errors, setErrors] = useState<{ phone?: true; email?: true }>({});
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const next = contactErrors(phone, email);
    setErrors(next);
    if (next.phone || next.email) return;
    setPending(true);
    try {
      const saved = await curatorApi.saveContact(student.id, phone, email);
      toast.success(tr("teacher.curator.contacts_saved"), { description: student.name });
      onSaved(saved);
    } catch (err) {
      setPending(false);
      toastDataError(err, tr("teacher.curator.contacts_error"));
    }
  }

  return (
    <Modal title={tr("teacher.curator.edit_contacts")} onClose={onClose} closeOnBackdrop={false} sheet>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={pending} className="flex flex-col gap-4 px-6 py-5">
          <p className="text-sm text-blk-muted">
            <span className="font-medium text-blk-text">{student.name}</span>
            {" · "}
            {tr("teacher.curator.contacts_hint")}
          </p>
          <Field
            label={tr("teacher.curator.phone")}
            error={errors.phone ? tr("teacher.curator.phone_invalid") : undefined}
          >
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+7 700 000 00 00"
              maxLength={24}
              className={fieldClass}
            />
          </Field>
          <Field
            label={tr("teacher.curator.contact_email")}
            error={errors.email ? tr("teacher.curator.email_invalid") : undefined}
          >
            <input
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              maxLength={254}
              className={fieldClass}
            />
          </Field>
        </fieldset>
        <ModalActions submitLabel={tr("teacher.curator.save")} onCancel={onClose} pending={pending} />
      </form>
    </Modal>
  );
}
