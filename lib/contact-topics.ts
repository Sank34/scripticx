export const supportTopics = ["bug", "feature", "account", "feedback", "other"] as const;
export const websiteQuoteTopic = "website_quote";
export const contactTopics = [...supportTopics, websiteQuoteTopic] as const;
export const websiteQuoteLabels = { ro: "Ofertă pentru un site web", en: "Website quote request" } as const;

export type ContactTopic = (typeof contactTopics)[number];
