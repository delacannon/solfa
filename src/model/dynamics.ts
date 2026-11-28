/** What each dynamic marking is called and asks of the player. */
export const DYNAMICS: Record<string, { name: string; meaning: string }> = {
  ppp: { name: 'pianississimo', meaning: 'As soft as possible — barely audible.' },
  pp: { name: 'pianissimo', meaning: 'Very soft.' },
  p: { name: 'piano', meaning: 'Soft.' },
  mp: { name: 'mezzo-piano', meaning: 'Moderately soft — a little quieter than normal.' },
  mf: { name: 'mezzo-forte', meaning: 'Moderately loud — the normal, comfortable level.' },
  f: { name: 'forte', meaning: 'Loud.' },
  ff: { name: 'fortissimo', meaning: 'Very loud.' },
  fff: { name: 'fortississimo', meaning: 'As loud as possible.' },
  fp: { name: 'forte-piano', meaning: 'Loud attack, then immediately soft.' },
  sf: { name: 'sforzando', meaning: 'A sudden strong accent on this note only.' },
  sfz: { name: 'sforzando', meaning: 'A sudden strong accent on this note only.' },
  fz: { name: 'forzando', meaning: 'Forced — a strong accent on this note.' },
  rf: { name: 'rinforzando', meaning: 'Reinforced — a short swell on this note or phrase.' },
  rfz: { name: 'rinforzando', meaning: 'Reinforced — a short swell on this note or phrase.' },
  sff: { name: 'sforzando (fortissimo)', meaning: 'A sudden, very strong accent.' },
  sffz: { name: 'sforzando (fortissimo)', meaning: 'A sudden, very strong accent.' },
  n: { name: 'niente', meaning: 'Nothing — fade to or start from silence.' },
};

export const describeDynamic = (text: string) => DYNAMICS[text] ?? { name: text, meaning: 'Dynamic marking.' };
