// Palette lifted from deadlines-ui-direction.html — deep purple at rest, electric
// pink as deadlines close in.
export const colors = {
  night: '#0B0317',
  deep: '#23073F',
  surface: 'rgba(255,255,255,0.07)',
  surfaceStrong: 'rgba(255,255,255,0.11)',
  border: 'rgba(255,255,255,0.14)',
  borderSoft: 'rgba(255,255,255,0.08)',

  purple: '#7A1FC0',
  purpleLt: '#B06CFF',
  pink: '#FF6FCB',
  pinkHot: '#FF45BA',
  peri: '#7C93FF',
  mint: '#34E5B0',

  text: '#F7F2FB',
  muted: '#C2A9D8',
  faint: '#8E7AAE',
} as const;

// Urgency → accent color. Used for the left bar + countdown chip on each card.
export type Urgency = 'ember' | 'amber' | 'cyan';

export function urgencyForLead(msUntilDue: number): Urgency {
  const days = msUntilDue / 86_400_000;
  if (days <= 1) return 'ember'; // hot pink — due today / overdue
  if (days <= 2) return 'amber'; // purple — soon
  return 'cyan'; // periwinkle — comfortable
}

export const urgencyColor: Record<Urgency, string> = {
  ember: colors.pinkHot,
  amber: colors.purpleLt,
  cyan: colors.peri,
};

export const radius = { card: 20, chip: 9, fab: 29 } as const;
