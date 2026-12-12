/**
 * The "Set up AI" walkthrough: getting an Anthropic API key with as few taps as
 * possible. Each step links straight to the right page of the Claude Console.
 */
export interface AiSetupStep {
  id: 'account' | 'credits' | 'workspace' | 'key' | 'paste';
  title: string;
  /** Short paragraphs, in order. */
  body: readonly string[];
  links: readonly { label: string; url: string }[];
}

const CONSOLE = 'https://platform.claude.com';

export const AI_SETUP_STEPS: readonly AiSetupStep[] = [
  {
    id: 'account',
    title: 'Sign in to the Claude Console',
    body: [
      'The Claude Console is where Anthropic sells AI by use. It’s a separate account from the Claude app, but you can sign up with the same email.',
      'Sign in or sign up, then come back here.',
    ],
    links: [{ label: 'Open the Claude Console', url: `${CONSOLE}/` }],
  },
  {
    id: 'credits',
    title: 'Add a little credit',
    body: [
      'AI is paid per use. Categorizing a first import costs about 1¢ to $1, so $5 lasts a long time.',
      'Tap Buy credits, enter $5 and confirm. Credits expire after a year.',
      'On a Claude Max or Team plan? You can link your plan here instead and use its monthly credit.',
    ],
    links: [{ label: 'Open Billing', url: `${CONSOLE}/settings/billing` }],
  },
  {
    id: 'workspace',
    title: 'Cap what Monarchy can spend',
    body: [
      'Optional, but recommended. Tap Create workspace and name it Monarchy.',
      'Then open Spend limits and give the Monarchy workspace a $5 monthly limit. A key in that workspace can never spend more.',
    ],
    links: [
      { label: 'Open Workspaces', url: `${CONSOLE}/settings/workspaces` },
      { label: 'Open Spend limits', url: `${CONSOLE}/spending/spend-limits` },
    ],
  },
  {
    id: 'key',
    title: 'Create the key',
    body: [
      'Tap Create key. Name it Monarchy and, if you made the workspace, choose it. Leave the rest as it is.',
      'Copy the key. The Console shows it only once.',
    ],
    links: [{ label: 'Open API keys', url: `${CONSOLE}/keys/api-keys` }],
  },
  {
    id: 'paste',
    title: 'Paste it here',
    body: [
      'With the key copied, tap Paste key.',
      'It’s stored only on this phone, and never shown again apart from its last 4 characters.',
    ],
    links: [],
  },
];

/** A walkthrough left longer ago than this starts over. */
const RESUME_WINDOW_MS = 30 * 60 * 1000;

export interface AiSetupProgress {
  step: number;
  /** ISO time the step was reached. */
  at: string;
}

/** The step to reopen the walkthrough at, or null to start over. */
export function resumeAiSetup(progress: AiSetupProgress | null, now: Date): number | null {
  if (progress === null) return null;
  const { step, at } = progress;
  if (!Number.isInteger(step) || step < 0 || step >= AI_SETUP_STEPS.length) return null;
  const age = now.getTime() - new Date(at).getTime();
  return age >= 0 && age <= RESUME_WINDOW_MS ? step : null;
}
