"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Mail, X } from "lucide-react";
import { CONTACT_EMAIL, DEMO_EVENT } from "@/lib/constants/site";
import { Wordmark } from "./Wordmark";
import { cn } from "@/lib/utils/cn";

type Status = "idle" | "sending" | "sent" | "fallback";
type Fields = Record<"name" | "email" | "company" | "role" | "products" | "message", string>;

const EMPTY: Fields = { name: "", email: "", company: "", role: "", products: "", message: "" };

function mailtoFor(f: Fields) {
  const body = [
    `Name: ${f.name}`,
    `Company: ${f.company}`,
    `Role: ${f.role || "-"}`,
    `Products: ${f.products || "-"}`,
    "",
    f.message,
  ].join("\n");
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Napsoroq demo request — ${f.company}`)}&body=${encodeURIComponent(body)}`;
}

/** Single demo-request dialog for the page, opened by DEMO_EVENT. */
export function DemoDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Partial<Fields>>({});
  const [status, setStatus] = useState<Status>("idle");

  useEffect(() => {
    const open = () => {
      setStatus((s) => (s === "sent" || s === "fallback" ? "idle" : s));
      ref.current?.showModal();
    };
    window.addEventListener(DEMO_EVENT, open);
    return () => window.removeEventListener(DEMO_EVENT, open);
  }, []);

  const set = (k: keyof Fields) => (e: { target: { value: string } }) =>
    setFields((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const local: Partial<Fields> = {};
    if (!fields.name.trim()) local.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) local.email = "Enter a valid work email.";
    if (!fields.company.trim()) local.company = "Enter your company.";
    setErrors(local);
    if (Object.keys(local).length) return;

    setStatus("sending");
    try {
      const res = await fetch("/api/demo-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...fields, website: form.get("website") }),
      });
      if (res.ok) {
        const j = (await res.json()) as { delivered?: boolean; ok?: boolean };
        if (j.delivered || j.ok) {
          setStatus("sent");
          setFields(EMPTY);
        } else {
          setStatus("fallback");
        }
        return;
      }
      if (res.status === 422) {
        const j = (await res.json()) as { errors?: Partial<Fields> };
        setErrors(j.errors ?? {});
        setStatus("idle");
        return;
      }
      setStatus("fallback");
    } catch {
      setStatus("fallback");
    }
  }

  const input =
    "w-full rounded-[3px] border border-white/12 bg-ink-950/60 px-3.5 py-3 text-[0.9375rem] text-paper placeholder:text-steel-500 transition-colors focus:border-resin focus:outline-none";

  const field = (k: keyof Fields, label: string, opts: { type?: string; required?: boolean; auto?: string } = {}) => (
    <label className="block">
      <span className="label mb-2 block text-steel-400">
        {label}
        {opts.required && <span className="text-resin"> *</span>}
      </span>
      <input
        name={k}
        type={opts.type ?? "text"}
        autoComplete={opts.auto}
        value={fields[k]}
        onChange={set(k)}
        aria-invalid={!!errors[k]}
        aria-describedby={errors[k] ? `${k}-err` : undefined}
        className={cn(input, errors[k] && "border-bad")}
      />
      {errors[k] && (
        <span id={`${k}-err`} className="mt-1.5 block text-sm text-bad">
          {errors[k]}
        </span>
      )}
    </label>
  );

  return (
    <dialog
      ref={ref}
      aria-labelledby="demo-title"
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto w-[min(640px,calc(100vw-32px))] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-[4px] border border-white/10 bg-ink-900 p-0 text-paper shadow-2xl"
    >
      <div className="relative p-6 sm:p-10">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-[3px] text-steel-400 hover:bg-white/5 hover:text-paper"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
        <Wordmark className="text-sm text-steel-300" />
        <h2 id="demo-title" className="mt-8 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
          See Napsoroq on your products.
        </h2>
        <p className="mt-3 max-w-md text-steel-400">
          Tell us what you mould. We will walk you through orders, production, stock and invoicing with products like yours.
        </p>

        {status === "sent" ? (
          <div className="mt-10 flex items-start gap-4 border-t border-white/10 pt-8" role="status">
            <span className="mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-ok/15 text-ok">
              <Check className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-medium">Request received.</p>
              <p className="mt-1 text-steel-400">We will reply to your work email to arrange a time.</p>
            </div>
          </div>
        ) : status === "fallback" ? (
          <div className="mt-10 border-t border-white/10 pt-8" role="status">
            <p className="font-medium">Send it from your email instead.</p>
            <p className="mt-1 text-steel-400">
              Online requests are not connected yet. Your details are filled in, so it is one click.
            </p>
            <a
              href={mailtoFor(fields)}
              className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-[3px] bg-resin px-6 font-medium text-ink-950 hover:bg-resin-bright"
            >
              <Mail className="h-4 w-4" aria-hidden="true" /> Email {CONTACT_EMAIL}
            </a>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-8 grid gap-5 sm:grid-cols-2">
            {field("name", "Name", { required: true, auto: "name" })}
            {field("email", "Work email", { type: "email", required: true, auto: "email" })}
            {field("company", "Company", { required: true, auto: "organization" })}
            {field("role", "Role", { auto: "organization-title" })}
            <div className="sm:col-span-2">{field("products", "What do you mould? (preforms, caps, closures…)")}</div>
            <label className="block sm:col-span-2">
              <span className="label mb-2 block text-steel-400">Anything we should know</span>
              <textarea name="message" rows={3} value={fields.message} onChange={set("message")} className={input} />
            </label>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
            <div className="flex flex-col-reverse gap-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-steel-500">We only use these details to arrange your demo.</p>
              <button
                type="submit"
                disabled={status === "sending"}
                className="inline-flex min-h-12 items-center justify-center rounded-[3px] bg-resin px-7 font-medium text-ink-950 transition-colors hover:bg-resin-bright disabled:opacity-60"
              >
                {status === "sending" ? "Sending…" : "Request a Demo"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
