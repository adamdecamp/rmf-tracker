import { PICKER_SELECT_MAX, WHO, WAS } from "@/lib/people";
import { KeyedSelect } from "@/components/ui";

export type Person = { id: number; display_name: string; username?: string };

/** True when the people are too many for a plain list in each form, so pickers share one PeopleList instead. */
export const manyPeople = (people: readonly Person[]) => people.length > PICKER_SELECT_MAX;

/** The suggestions for every PersonPicker given the same `list`; render it once on the page (it renders nothing for a short list). */
export function PeopleList({ id, people }: { id: string; people: readonly Person[] }) {
  if (!manyPeople(people)) return null;
  return <datalist id={id}>{people.map((p) => <option key={p.id} value={p.username ? `${p.display_name} (${p.username})` : p.display_name} />)}</datalist>;
}

/**
 * Choose a person: a plain list for a short list of people, or a text box with the shared suggestions (`list`, a
 * PeopleList on the page) for a long one, which the server action reads back through `n(fd, name)`.
 * `empty` labels the no-one choice; without it, choosing someone is required.
 */
export function PersonPicker({ name, people, list, value, empty, label }: { name: string; people: readonly Person[]; list: string; value?: number | null | undefined; empty?: string; label?: string }) {
  if (!manyPeople(people)) return (
    <KeyedSelect name={name} required={!empty} defaultValue={value ?? ""} aria-label={label}>
      {empty ? <option value="">{empty}</option> : <option value="" disabled>Choose…</option>}
      {people.map((p) => <option key={p.id} value={p.id}>{p.username ? `${p.display_name} (${p.username})` : p.display_name}</option>)}
    </KeyedSelect>
  );
  const cur = value ? people.find((p) => p.id === value) : undefined;
  const shown = cur ? (cur.username ? `${cur.display_name} (${cur.username})` : cur.display_name) : "";
  return (
    <>
      <input key={shown} name={name + WHO} list={list} defaultValue={shown} required={!empty} autoComplete="off" aria-label={label}
        placeholder={empty ? `Name or username (empty: ${empty.toLowerCase()})` : "Name or username"} />
      {value ? <input type="hidden" name={name + WAS} value={value} /> : null}
    </>
  );
}
