import type { Project } from '../model/types';

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';

export function pickFile(accept: string): Promise<File> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) resolve(f);
    };
    input.click();
  });
}

export function isProject(x: unknown): x is Project {
  const p = x as Project;
  return !!p && p.format === 'solfa' && Array.isArray(p.players) && Array.isArray(p.flows) && Array.isArray(p.layouts);
}
