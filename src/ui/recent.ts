/** Small most-recent-first lists kept in the browser (recent views, recent commands). */
const read = <T,>(key: string): T[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};

function remember<T>(key: string, item: T, max: number): T[] {
  const same = JSON.stringify(item);
  const next = [item, ...read<T>(key).filter((x) => JSON.stringify(x) !== same)].slice(0, max);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* storage full or blocked: recents are a convenience */
  }
  return next;
}

const VIEWS = 'solfa-recent-views';
const COMMANDS = 'solfa-recent-commands';

/** Views are the player ids shown together, in score order. */
export const recentViews = () => read<string[]>(VIEWS).filter((v) => Array.isArray(v));
export const rememberView = (playerIds: string[]) => remember(VIEWS, playerIds, 12);

export const recentCommands = () => read<string>(COMMANDS).filter((v) => typeof v === 'string');
export const rememberCommand = (id: string) => remember(COMMANDS, id, 6);
