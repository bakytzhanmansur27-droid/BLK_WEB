"use client";

import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { ROOM_TYPES, type RoomInput, type RoomType } from "@/lib/data";
import { useRooms } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Props = {
  title: string;
  submitLabel: string;
  initial?: RoomInput;
  /** id редактируемой аудитории — чтобы не считать её номер занятым */
  editId?: string;
  onClose: () => void;
  onSubmit: (values: RoomInput) => Promise<void> | void;
};

type Errors = Partial<Record<"name" | "building" | "capacity", string>>;

export function RoomModal({
  title,
  submitLabel,
  initial,
  editId,
  onClose,
  onSubmit,
}: Props) {
  const rooms = useRooms();
  const [values, setValues] = useState({
    name: initial?.name ?? "",
    building: initial?.building ?? "Главный корпус",
    capacity: String(initial?.capacity ?? 30),
    type: initial?.type ?? ("Лекционная" as RoomType),
  });
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  const buildings = [...new Set(rooms.map((r) => r.building))].sort((a, b) =>
    a.localeCompare(b, "ru"),
  );

  function update<K extends keyof typeof values>(
    key: K,
    value: (typeof values)[K],
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const name = values.name.trim();
    const building = values.building.trim().replace(/\s+/g, " ");
    const capacity = Number(values.capacity);

    const next: Errors = {};
    if (!name) next.name = tr("admin.room_modal.ukazhite_nomer_ili_nazvanie");
    else if (
      rooms.some(
        (r) => r.id !== editId && r.name.toLowerCase() === name.toLowerCase(),
      )
    )
      next.name = tr("admin.room_modal.takaya_auditoriya_uzhe_est");
    if (!building) next.building = tr("admin.room_modal.ukazhite_korpus");
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000)
      next.capacity = tr("admin.room_modal.ot_1_do_1000_mest");

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() =>
      onSubmit({ name, building, capacity, type: values.type }),
    );
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <Field label={tr("common.verify_view.nomer")} error={errors.name}>
            <input
              autoFocus
              value={values.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="412"
              className={fieldClass}
            />
          </Field>
          <Field label={tr("admin.room_modal.vmestimost_mest")} error={errors.capacity}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={1000}
              value={values.capacity}
              onChange={(e) => update("capacity", e.target.value)}
              className={fieldClass}
            />
          </Field>
          <div className="col-span-2">
            <Field label={tr("admin.room_modal.korpus")} error={errors.building}>
              <input
                list="room-buildings"
                value={values.building}
                onChange={(e) => update("building", e.target.value)}
                placeholder="Главный корпус"
                className={fieldClass}
              />
              <datalist id="room-buildings">
                {buildings.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={tr("common.announcement_modal.tip")}>
              <select
                value={values.type}
                onChange={(e) => update("type", e.target.value as RoomType)}
                className={fieldClass}
              >
                {ROOM_TYPES.map((t) => (
                  <option key={t}>{valueLabel(t)}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <ModalActions
          submitLabel={submitLabel}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
