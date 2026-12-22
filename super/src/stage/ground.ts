export const GROUNDS = ['mud', 'hall', 'arena'] as const;
export type Ground = (typeof GROUNDS)[number];
