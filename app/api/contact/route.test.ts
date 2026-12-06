import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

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

function contactRequest(topic: string) {
  return new Request("https://platform.scripticx.org/api/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
});
