"use client";

import { useMemo, useState, type FormEvent } from "react";
import { saveProfile, type Account } from "@/lib/account-api";
import { COUNTRIES, MAX_LENGTH, parseProfileUpdate, type ProfileFields } from "@/lib/profile";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Field, focusField, Message } from "../ui";
import { accountChanged, failureMessage } from "./failure";

type Name = keyof ProfileFields;
type Values = Record<Name, string>;
const NAMES: Name[] = ["displayName", "pronouns", "preferredLanguage", "city", "region", "countryCode"];

const LANGUAGES = [
  { value: "nsi", label: "Nigerian Sign Language" },
  { value: "ase", label: "American Sign Language" },
  { value: "bfi", label: "British Sign Language" },
  { value: "en", label: "English" },
  { value: "pcm", label: "Nigerian Pidgin" },
  { value: "ha", label: "Hausa" },
  { value: "ig", label: "Igbo" },
  { value: "yo", label: "Yoruba" },
  { value: "ar", label: "Arabic" },
  { value: "fr", label: "French" },
];
const NONE = { value: "", label: "Choose one" };

const ERRORS: Record<Name, string> = {
  displayName: `Enter a name of up to ${MAX_LENGTH.displayName} characters.`,
  pronouns: `Use up to ${MAX_LENGTH.pronouns} characters.`,
  preferredLanguage: "Choose a language from the list.",
  city: `Use up to ${MAX_LENGTH.city} characters.`,
  region: `Use up to ${MAX_LENGTH.region} characters.`,
  countryCode: "Choose a country from the list.",
};

const valuesOf = (profile: ProfileFields) =>
  Object.fromEntries(NAMES.map((name) => [name, profile[name] ?? ""])) as Values;
const errorsFor = (fields: string[]) =>
  Object.fromEntries(NAMES.filter((name) => fields.includes(name)).map((name) => [name, ERRORS[name]])) as Partial<Values>;

export function Details({ account }: { account: Account }) {
  const { confirm, refresh } = useAccount();
  const [values, setValues] = useState(() => valuesOf(account.profile));
  const [errors, setErrors] = useState<Partial<Values>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    const list = [...COUNTRIES].map((code) => ({ value: code, label: names.of(code) ?? code }));
    return [NONE, ...list.sort((a, b) => a.label.localeCompare(b.label, "en"))];
  }, []);
  const saved = account.profile.preferredLanguage;
  // A language saved some other way stays selectable, so saving can't quietly drop it.
  const languages = [
    NONE,
    ...LANGUAGES,
    ...(saved && !LANGUAGES.some(({ value }) => value === saved) ? [{ value: saved, label: saved }] : []),
  ];

  const bind = (name: Name) => ({
    name,
    value: values[name],
    error: errors[name],
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [name]: value }));
      setDone(null);
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setProblem(null);
    setDone(null);
    const refuse = (fields: string[]) => {
      setErrors(errorsFor(fields));
      const first = NAMES.find((name) => fields.includes(name));
      if (first) focusField(form, first);
    };
    const checked = parseProfileUpdate(values);
    if (!checked.ok) return refuse(checked.fields);
    setErrors({});
    setBusy(true);
    const result = await saveProfile(checked.changes);
    setBusy(false);
    if (result.ok) {
      confirm(result.data);
      setValues(valuesOf(result.data.profile));
      return setDone("Your details are saved.");
    }
    if (result.fields.length > 0) return refuse(result.fields);
    if (accountChanged(result)) await refresh();
    setProblem(failureMessage(result, "Your details weren’t saved."));
  }

  return (
    <section className={styles.section} aria-labelledby="details-heading">
      <h2 id="details-heading">Your details</h2>
      <form className={styles.form} noValidate onSubmit={submit}>
        <div className={styles.pair}>
          <Field label="Display name" autoComplete="name" {...bind("displayName")} />
          <Field label="Pronouns" optional autoComplete="off" {...bind("pronouns")} />
        </div>
        <Field label="Preferred language" optional options={languages} {...bind("preferredLanguage")} />
        <div className={styles.pair}>
          <Field label="City" optional autoComplete="address-level2" {...bind("city")} />
          <Field label="State or region" optional autoComplete="address-level1" {...bind("region")} />
        </div>
        <Field label="Country" optional autoComplete="country" options={countries} {...bind("countryCode")} />
        <Message problem={problem} done={done} />
        <button className={styles.primary} disabled={busy}>
          {busy ? "Saving…" : "Save details"}
        </button>
      </form>
    </section>
  );
}
