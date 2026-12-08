import { ParatextType } from '../types/model';

/**
 * Space around a paratext (rubric) in the printed edition. A rubric is not one thing: a feast or a genre label
 * ("<IN NATIVITATE DOMINI>", "TROPHA") heads everything below it, a "VERSVS" belongs to the line right after it, a
 * "TER" or "UT SUPRA" belongs to the line before it, and a stage direction stands on its own. The distances say so,
 * subtly: a few points, in units of the setting `pdfParatextSpacing`.
 *
 *  - `heading`  (Festtag, Feier, Gesang): more room below, some above. Heads what follows.
 *  - `forward`  (Formteil, not retro; e.g. VERSVS, PSALMUS): more room above, less below. Belongs to the next line.
 *  - `backward` (any type marked retro; e.g. TER, BIS, ET CETERA): no extra room above, more below. Belongs to the line before.
 *  - `neutral`  (Aufführung and everything else): more room above and below.
 *
 * `before` is added above the paratext (only after a line of notation or another paratext; a section start brings its own
 * space), `after` changes the space below (negative: less). Where two paratexts meet, the larger of the first one's `after`
 * and the second one's `before` counts, not the sum (like collapsing margins).
 */
export type ParatextRole = 'heading' | 'forward' | 'backward' | 'neutral';

export interface ParatextSpacing { role: ParatextRole; before: number; after: number; }

const FACTORS: Record<ParatextRole, { before: number; after: number }> = {
  heading: { before: 0.5, after: 0.6 },
  forward: { before: 0.6, after: -0.2 },
  backward: { before: 0, after: 0.6 },
  neutral: { before: 0.7, after: 0.7 },
};

export function paratextRole(type: string | undefined, retro: boolean | undefined): ParatextRole {
  if (retro) return 'backward';
  switch (type) {
    case ParatextType.Festtag:
    case ParatextType.Feier:
    case ParatextType.Gesang: return 'heading';
    case ParatextType.Formteil: return 'forward';
    default: return 'neutral';
  }
}

/** The extra distances in pt for a paratext, given the base spacing of the print (`pdfParatextSpacing`). */
export function paratextSpacing(type: string | undefined, retro: boolean | undefined, baseSpacing: number): ParatextSpacing {
  const role = paratextRole(type, retro);
  const f = FACTORS[role];
  return { role, before: f.before * baseSpacing, after: f.after * baseSpacing };
}
