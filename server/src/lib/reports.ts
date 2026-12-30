import { ReportReason, ReportStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.js";

export const reportFields = {
  reason: z.nativeEnum(ReportReason),
  note: z.string().trim().max(500).optional(),
};

type Complaint = {
  reporterId: string | null;
  targetId: string;
  cargoId: string | null;
  reason: ReportReason;
  note?: string | undefined;
};

/**
 * Bir odam bir narsa haqida qayta yozsa, ikkinchi shikoyat ochilmaydi, ko'rilmagani yangilanadi.
 * Mehmonning kimligi noma'lum: bitta e'longa har sababdan bittadan ortiq ko'rilmagan mehmon shikoyati turmaydi,
 * lekin keyingi mehmon oldingisining izohini o'chira olmaydi, uniki ostiga qo'shiladi.
 */
export async function fileReport({ note, reason, ...about }: Complaint): Promise<void> {
  const guest = !about.reporterId;
  const waiting = await prisma.report.findFirst({
    where: { ...about, ...(guest ? { reason } : {}), status: ReportStatus.NEW },
    select: { id: true, note: true },
  });
  if (!waiting) {
    await prisma.report.create({ data: { ...about, reason, note: note || null } });
    return;
  }
  const old = waiting.note;
  const both = !old || !note ? note || old : !guest ? note : old.includes(note) ? old : `${old}\n${note}`.slice(0, 2000);
  await prisma.report.update({ where: { id: waiting.id }, data: { reason, note: both } });
}
