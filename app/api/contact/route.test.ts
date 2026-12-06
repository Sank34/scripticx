import { beforeEach, describe, expect, it, vi } from "vitest";

import { OPTIONS, POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  single: vi.fn(),
  notify: vi.fn(),
  queueAdmin: vi.fn(),
  queueAcknowledgement: vi.fn(),
}));

vi.mock("@/lib/supabaseServer", () => ({
  createAdminSupabase: () => ({ from: () => ({ insert: mocks.insert }) }),
}));

vi.mock("@/lib/server/requestSecurity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/requestSecurity")>()),
  enforceRateLimit: vi.fn(),
}));

vi.mock("@/lib/contact-notifications", () => ({
  createContactSubmittedNotifications: mocks.notify,
}));

vi.mock("@/lib/mail/service", () => ({
  queueContactAdminEmails: mocks.queueAdmin,
  queueContactAcknowledgementEmail: mocks.queueAcknowledgement,
}));

function contactRequest(topic: string, origin?: string) {
  return new Request("https://platform.scripticx.org/api/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(origin && { Origin: origin }) },
    body: JSON.stringify({
      name: "Test customer",
      email: "customer@example.org",
      description: "I would like a quote for a business website.",
      topic,
      locale: "en",
    }),
  });
}

describe("contact submission topics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insert.mockReturnValue({ select: () => ({ single: mocks.single }) });
    mocks.single.mockResolvedValue({ data: { id: "abcdef12-0000" }, error: null });
  });

  it.each(["website_quote", "feedback"])("persists and confirms a %s request", async (topic) => {
    const response = await POST(contactRequest(topic));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ submitted: true, reference: "ABCDEF12" });
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ topic }));
    expect(mocks.queueAdmin).toHaveBeenCalledWith(expect.objectContaining({ topic }));
  });

  it("does not confirm or notify anyone when saving a quote fails", async () => {
    mocks.single.mockResolvedValue({ data: null, error: new Error("Write failed") });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await POST(contactRequest("website_quote"));

      expect(response.status).toBe(500);
      expect(mocks.queueAdmin).not.toHaveBeenCalled();
      expect(mocks.notify).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("accepts a finance inquiry from the landing site and allows the browser to read the response", async () => {
    const origin = "https://www.scripticx.org";
    const preflight = OPTIONS(new Request("https://platform.scripticx.org/api/contact", {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
    }));

    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);

    const response = await POST(contactRequest("finance_inquiry", origin));
    expect(response.status).toBe(201);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ topic: "finance_inquiry" }));
  });

  it("rejects cross-origin submissions from outside the ScripticX sites", async () => {
    const response = await POST(contactRequest("technical_inquiry", "https://example.org"));

    expect(response.status).toBe(403);
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
