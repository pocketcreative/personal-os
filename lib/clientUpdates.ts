// The Updates list at the top of the client skills page. Skill updates come
// from the newest "## What's new" line in each skill. GHL and SOP updates are
// the hand-written list below: add one at the top when we change something a
// client should know about, and keep small fixes out.
// Sent only by the email-gated share API, never imported by a client component.
export type UpdateKind = 'skills' | 'ghl' | 'sop';
export interface ClientUpdate {
  id: string;
  kind: UpdateKind;
  date: string; // YYYY-MM-DD
  title: string;
  summary: string;
  steps: string[];
  link?: { label: string; url: string };
  prompt?: string; // pasted into Claude Code; skill updates use the page's own Update prompt
}

const doc = (id: string) => `https://docs.google.com/document/d/${id}/edit`;

export const GHL_TEMPLATE = {
  version: '18',
  date: '2026-12-26',
  url: 'https://affiliates.gohighlevel.com/?fp_ref=30daysbonustrial&share=UFo1l5Qzlnn7NRzysGlW',
};

// One change inside a workflow the client already filled in. Tested 25 Dec 2026
// on a published workflow: GHL only accepts edits in Draft, and leads waiting
// inside keep their place.
function ghlPrompt(workflow: string, change: string, keep = 'my messages'): string {
  return `Update one thing in my GHL. In my workflow "${workflow}", ${change}. Don't change ${keep}, the waiting times or anything else. First, tell me what you will change and wait for my yes. When I say yes: if the workflow is published, set it to Draft, make the change, then publish it again. If it was already in Draft, leave it in Draft. Then read it back and tell me if everything else is still the same.`;
}

const MANUAL_UPDATES: ClientUpdate[] = [
  {
    id: 'ghl-17', kind: 'ghl', date: '2026-12-25',
    title: 'Leads no longer get two questions at once',
    summary: 'The lead magnet message now only sends the link. Your AI setter asks the first question.',
    steps: [
      'Copy the update prompt and paste it into Claude Code. Claude needs to be connected to your GHL (Claude Set-up Guide, Step 3).',
      'Check what Claude says it will change, then say yes. It keeps your link and the rest of your message.',
      'Don\'t load the GHL template again. It can replace your messages.',
    ],
    prompt: ghlPrompt('3. AI Reply Handling', 'in the step "Send Lead Magnet", delete the question at the end of the message and keep my link and the rest of that message exactly as they are', 'my other messages'),
  },
  {
    id: 'sop-ai-setter-2026-12-25', kind: 'sop', date: '2026-12-25',
    title: 'AI Setter SOP: 2 new steps',
    summary: 'Pause the agent for 1 hour after a booking, and add Human Handover so it can pass a lead to you.',
    steps: ['Open the SOP and go to "Setup Actions".', 'Add both steps to your agent in GHL.'],
    link: { label: 'Open the SOP', url: doc('1fs6n9d7Y17574TMKmoprMAkR6ikn4w0wdUU3PynO-zA') },
  },
  {
    id: 'ghl-16', kind: 'ghl', date: '2026-12-24',
    title: 'Weekly nurture messages only go out in the day',
    summary: 'They now send between 7:30am and 9:30pm.',
    steps: [
      'Copy the update prompt and paste it into Claude Code. Claude needs to be connected to your GHL (Claude Set-up Guide, Step 3).',
      'Check what Claude says it will change, then say yes. It keeps your messages.',
      'Don\'t load the GHL template again. It can replace your messages.',
    ],
    prompt: ghlPrompt('1. Nurture Sequence Weekly', 'set the sending hours to 7:30am to 9:30pm, every day'),
  },
  {
    id: 'sop-ad-management-2026-12-24', kind: 'sop', date: '2026-12-24',
    title: 'Ad Management SOP: when to stop an ad',
    summary: 'An ad is judged on cost once it has spent $100. The checks are now in the order you should do them.',
    steps: ['Read the new order before your next ad check.'],
    link: { label: 'Open the SOP', url: doc('1luuxGUniN4DFVvQUeg_bfcMGbr5BeEN3_O27JPnpf6I') },
  },
  {
    id: 'sop-editing-2026-12-24', kind: 'sop', date: '2026-12-24',
    title: 'Editing SOP: where captions go',
    summary: 'Short videos: captions sit below your chin. Long videos: captions sit at the bottom.',
    steps: ['Use this for your next edit. Older videos are fine as they are.'],
    link: { label: 'Open the SOP', url: doc('1Vb8h05FlCTHiKHgUvZmoYMd7xUr3IXw8TtdGZ9szwW4') },
  },
];

// Same names as the AI Skills Installation SOP.
const SKILL_NAMES: Record<string, string> = {
  'topic-ideation': 'Topic ideation',
  'ai-short-form-scriptwriting': 'Short-form scriptwriting',
  'my-ad-copy-buddy': 'Ad copy',
  'static-copy-buddy': 'Image ad copy',
  'static-creative-designer': 'Image ad design',
  'text-reel-copywriter': 'Text reel copy',
  'text-reel-storyboard': 'Text reel storyboard',
  humanizer: 'Humanizer',
  'video-editor-client': 'Video editing',
  'lead-magnet-creator-ebook': 'Lead magnet',
  'new-lead-message-copywriter': 'New lead messages',
  'appointment-setter-agent': 'AI setter',
  'reminder-sequence-copywriter': 'Reminders',
  'value-sequence-copywriter-sms-email': 'Value messages',
  'confirmation-page-video-copywriter': 'Pre-frame video',
  'ad-manage': 'Ad manager',
};

export function skillName(slug: string): string {
  return SKILL_NAMES[slug] ?? slug.replace(/-/g, ' ');
}

const SKILL_STEPS = [
  'Copy the update prompt with the button.',
  'Paste it into Claude Code, in your Acquire Clients License folder.',
  'Close and reopen Claude Code.',
];
const EXTRA_STEPS: Record<string, string[]> = {
  'appointment-setter-agent': ['Run the AI setter skill again, then paste the new prompt into your agent in GHL.'],
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// The first "- **24 Dec 2026:** text" line under "## What's new".
export function newestNote(content: string): { date: string; text: string } | null {
  const section = content.match(/^## What['’]s new\s*\n([\s\S]*?)(?=^#|(?![\s\S]))/m)?.[1];
  const m = section?.match(/^- \*\*(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}):\*\* (.+)$/m);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (!month) return null;
  return { date: `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`, text: m[4].trim() };
}

export function buildClientUpdates(skills: { slug: string; content: string }[]): ClientUpdate[] {
  const fromSkills = skills.flatMap((s): ClientUpdate[] => {
    const note = newestNote(s.content ?? '');
    return note ? [{
      id: `skill-${s.slug}-${note.date}`, kind: 'skills', date: note.date, title: skillName(s.slug), summary: note.text,
      steps: [...SKILL_STEPS, ...(EXTRA_STEPS[s.slug] ?? [])],
    }] : [];
  });
  return [...MANUAL_UPDATES, ...fromSkills].sort((a, b) => b.date.localeCompare(a.date));
}
