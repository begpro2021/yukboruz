/** Xatboshi, belgili ro'yxat yoki tartibli qadamlar. */
export type Block = string | string[] | { steps: string[] };
export type Section = [title: string, ...blocks: Block[]];

export interface Page {
  title: string;
  lead: string;
  sections: Section[];
}

/** {app}, {operator} va {contacts} joylarini plugin.ts to'ldiradi. */
export interface LegalTexts {
  languages: string;
  updated: string;
  draft: string;
  contact: { title: string; text: string; missing: string };
  privacy: Page;
  terms: Page;
  deletion: Page;
}
