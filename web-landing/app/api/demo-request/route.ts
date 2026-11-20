import { NextResponse } from "next/server";

type DemoRequest = {
  name: string;
  email: string;
  company: string;
  role?: string;
  products?: string;
  message?: string;
};

const MAX = { name: 120, email: 200, company: 160, role: 120, products: 200, message: 2000 };

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Accepts a demo request. Forwards it to DEMO_REQUEST_WEBHOOK_URL when one is
 * configured; otherwise answers `delivered: false` so the form falls back to
 * the visitor's email client. A request is never silently dropped.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Honeypot: real visitors never fill this field.
  if (clean(body.website, 200)) return NextResponse.json({ ok: true });

  const data: DemoRequest = {
    name: clean(body.name, MAX.name),
    email: clean(body.email, MAX.email),
    company: clean(body.company, MAX.company),
    role: clean(body.role, MAX.role),
    products: clean(body.products, MAX.products),
    message: clean(body.message, MAX.message),
  };

  const errors: Record<string, string> = {};
  if (!data.name) errors.name = "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.email = "Enter a valid work email.";
  if (!data.company) errors.company = "Enter your company.";
  if (Object.keys(errors).length) return NextResponse.json({ errors }, { status: 422 });

  const webhook = process.env.DEMO_REQUEST_WEBHOOK_URL;
  if (!webhook) {
    return NextResponse.json({ delivered: false, reason: "not-configured" });
  }

  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "demo_request", receivedAt: new Date().toISOString(), ...data }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Webhook answered ${res.status}`);
  } catch {
    return NextResponse.json({ delivered: false, reason: "upstream" }, { status: 502 });
  }

  return NextResponse.json({ delivered: true });
}
