export const supportTopics = ["bug", "feature", "account", "feedback", "other"] as const;
export const websiteQuoteTopic = "website_quote";
export const inquiryTopics = ["general_inquiry", "technical_inquiry", "communications_inquiry", "finance_inquiry"] as const;
export const contactTopics = [...supportTopics, websiteQuoteTopic, ...inquiryTopics] as const;
export const websiteQuoteLabels = { ro: "Ofertă pentru un site web", en: "Website quote request" } as const;
export const inquiryTopicLabels = {
  ro: {
    general_inquiry: "Solicitare generală",
    technical_inquiry: "Solicitare tehnică",
    communications_inquiry: "PR și comunicare",
    finance_inquiry: "Financiar",
  },
  en: {
    general_inquiry: "General enquiry",
    technical_inquiry: "Technical enquiry",
    communications_inquiry: "PR and communications",
    finance_inquiry: "Finance",
  },
} as const;

export type ContactTopic = (typeof contactTopics)[number];

export function getContactTopicLabel(topic: string, locale: "ro" | "en") {
  if (topic === websiteQuoteTopic) return websiteQuoteLabels[locale];
  const inquiry = inquiryTopics.find((allowedTopic) => allowedTopic === topic);
  return inquiry ? inquiryTopicLabels[locale][inquiry] : topic;
}
