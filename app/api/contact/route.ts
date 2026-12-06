import { NextResponse } from "next/server";

import { createContactSubmittedNotifications } from "@/lib/contact-notifications";
import { contactTopics } from "@/lib/contact-topics";
import {
  queueContactAcknowledgementEmail,
  queueContactAdminEmails,
} from "@/lib/mail/service";
import { createAdminSupabase, createServerSupabase } from "@/lib/supabaseServer";
import {
  enforceRateLimit,
  getBearerToken,
  HttpError,
  jsonObject,
  requestIpKey,
  readJsonBody,
  stringField,
  requireUser,
} from "@/lib/server/requestSecurity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TOPICS = new Set<string>(contactTopics);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const landingOrigins = new Set(["https://www.scripticx.org", "https://scripticx.org"]);

if (process.env.NODE_ENV === "development") {
  landingOrigins.add("http://localhost:3000");
  landingOrigins.add("http://127.0.0.1:3000");
}

type ContactReplyRow = {
  id: string;
  contact_id: string;
  sender_name: string;
  sender_address: string;
  subject: string;
  content: string;
  mode: "html" | "plain";
  created_at: string;
};

export async function GET(request: Request) {
  try {
    const { user } = await requireUser(request);
    const admin = createAdminSupabase();
    const { data: messages, error: messagesError } = await admin
      .from("contact_messages")
      .select("id, topic, description, status, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (messagesError) throw messagesError;

    const contactIds = (messages || []).map((message) => message.id);
    let replies: ContactReplyRow[] = [];
    if (contactIds.length) {
      const { data, error } = await admin
        .from("contact_message_replies")
        .select("id, contact_id, sender_name, sender_address, subject, content, mode, created_at")
        .in("contact_id", contactIds)
        .order("created_at", { ascending: true });
      if (error && error.code !== "42P01" && error.code !== "PGRST205") throw error;
      replies = (data || []) as ContactReplyRow[];
    }

    const repliesByContact = new Map<string, ContactReplyRow[]>();
    replies.forEach((reply) => {
      const current = repliesByContact.get(reply.contact_id) || [];
      current.push(reply);
      repliesByContact.set(reply.contact_id, current);
    });

    return NextResponse.json({
      requests: (messages || []).map((message) => ({
        ...message,
        reference: message.id.slice(0, 8).toUpperCase(),
        replies: repliesByContact.get(message.id) || [],
      })),
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Could not load contact history:", error);
    return NextResponse.json({ error: "Could not load support history" }, { status: 500 });
  }
}

export function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !landingOrigins.has(origin)) {
    return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  }

  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin && !landingOrigins.has(origin)) {
    return NextResponse.json({ error: "Unsupported origin" }, { status: 403, headers: { Vary: "Origin" } });
  }

  const response = await submitContact(request);
  response.headers.append("Vary", "Origin");
  if (origin && landingOrigins.has(origin)) {
    response.headers.set("Access-Control-Allow-Origin", origin);
  }

  return response;
}

async function submitContact(request: Request) {
  try {
    const body = jsonObject(await readJsonBody(request, 36_000));
    const admin = createAdminSupabase();
    const token = getBearerToken(request);
    let userId: string | null = null;
    let verifiedEmail: string | null = null;
    let verifiedName: string | null = null;

    if (token) {
      const authClient = createServerSupabase();
      const {
        data: { user },
      } = await authClient.auth.getUser(token);

      if (user) {
        userId = user.id;
        verifiedEmail = user.email || null;
        const { data: profile } = await admin
          .from("profiles")
          .select("username")
          .eq("id", user.id)
          .maybeSingle<{ username: string | null }>();
        verifiedName = profile?.username || null;
      }
    }

    const rateKey = userId ? `user:${userId}` : `ip:${requestIpKey(request)}`;
    await enforceRateLimit({
      key: rateKey,
      action: "contact_submit",
      limit: 5,
      windowSeconds: 60 * 60,
    });

    const name = verifiedName || stringField(body.name, {
      min: 2,
      max: 80,
      tooShortMessage: "Please enter your name.",
      tooLongMessage: "That name is too long.",
    });
    const email = (
      verifiedEmail || stringField(body.email, {
        min: 5,
        max: 254,
        tooShortMessage: "Please enter a valid email address.",
        tooLongMessage: "That email address is too long.",
      })
    ).toLowerCase();
    const topic = stringField(body.topic, {
      min: 2,
      max: 30,
      tooShortMessage: "Please select a topic.",
    });
    const description = stringField(body.description, {
      min: 10,
      max: 5_000,
      tooShortMessage: "Your message is too short! Tell us a bit more.",
      tooLongMessage: "Your message is too long. Please keep it under 5,000 characters.",
    });
    const locale = body.locale === "ro" ? "ro" : "en";

    if (!EMAIL_PATTERN.test(email)) {
      throw new HttpError(400, "Please enter a valid email address.");
    }
    if (!TOPICS.has(topic)) {
      throw new HttpError(400, "Please select a valid topic.");
    }

    const { data: contact, error } = await admin
      .from("contact_messages")
      .insert({
        user_id: userId,
        name,
        email,
        topic,
        description,
      })
      .select("id")
      .single<{ id: string }>();
    if (error) throw error;

    let confirmationQueued = false;
    const mailResults = await Promise.allSettled([
      queueContactAdminEmails({
        contactId: contact.id,
        name,
        email,
        topic,
        description,
      }),
      queueContactAcknowledgementEmail({
        contactId: contact.id,
        name,
        email,
        topic,
        locale,
      }),
    ]);
    confirmationQueued =
      mailResults[1]?.status === "fulfilled" && mailResults[1].value === true;
    mailResults.forEach((result) => {
      if (result.status !== "rejected") return;
      // Contact persistence is authoritative; an email outage must never make
      // the user retry and create a duplicate contact message.
      console.error("Could not queue contact email:", result.reason);
    });

    try {
      await createContactSubmittedNotifications(admin, {
        contactId: contact.id,
        name,
        topic,
        userId,
        locale,
      });
    } catch (notificationError) {
      console.error("Could not create contact notifications:", notificationError);
    }

    return NextResponse.json(
      {
        submitted: true,
        confirmationQueued,
        reference: contact.id.slice(0, 8).toUpperCase(),
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Contact submission failed:", error);
    return NextResponse.json({ error: "Could not submit message" }, { status: 500 });
  }
}
