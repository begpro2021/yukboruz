import type { Request } from "express";
import { z } from "zod";

/** Ro'yxatdan nechta yozuv so'ralgani. "Yana ko'rsatish" bosilganda ilova sonini oshirib, qayta so'raydi. */
export function listSize(request: Request, usual = 100): number {
  return z.coerce.number().int().min(1).max(500).default(usual).parse(request.query.limit);
}

/** Bazadan bitta ortiq so'raladi: ortig'i kesiladi va ro'yxatning davomi borligini bildiradi. */
export function cutList<T>(rows: T[], size: number) {
  return { rows: rows.slice(0, size), more: rows.length > size };
}
