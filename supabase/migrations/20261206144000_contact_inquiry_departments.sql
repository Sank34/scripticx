alter table public.contact_messages
  drop constraint if exists contact_messages_topic_check,
  add constraint contact_messages_topic_check check (
    topic in (
      'bug', 'feature', 'account', 'feedback', 'other', 'website_quote',
      'general_inquiry', 'technical_inquiry', 'communications_inquiry', 'finance_inquiry'
    )
  );
